#include "RiverRider.h"
#include "Components/SplineComponent.h"
#include "GameFramework/SpringArmComponent.h"
#include "Camera/CameraComponent.h"
#include "Components/InputComponent.h"
#include "EngineUtils.h"
#include "Engine/Engine.h"
#include "Kismet/GameplayStatics.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "StrataLiveryComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "StrataRoute.h"
#include "StrataCombat.h"
#include "StrataHUD.h"
#include "StrataAudio.h"
#include "StrataHands.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Misc/PackageName.h"
#include "Components/PoseableMeshComponent.h"
#include "Components/RectLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Engine/GameViewportClient.h"
#include "UObject/UObjectIterator.h"
#include "StrataWipe.h"
#include "SStrataRaceMenu.h"
#include "Misc/ConfigCacheIni.h"
#include "HAL/IConsoleManager.h"
#include "Framework/Application/SlateApplication.h"

namespace RacerPose
{
	static constexpr float Scale = 0.86f;                   // of real size
	static const FVector Pivot(-30.f, 0.f, 76.f);           // on the seat, pawn frame (cm)
	static const FVector Grip(42.f, 30.f, 63.f);            // wrist on the bar grip, +Y side
	static const FVector Ankle(-18.f, 17.f, 33.f);          // ankle over the peg, +Y side
}

ARiverRider::ARiverRider()
{
	PrimaryActorTick.bCanEverTick = true;
	AutoPossessPlayer = EAutoReceiveInput::Player0;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent = Root;
	BikeMount = CreateDefaultSubobject<USceneComponent>(TEXT("BikeMount"));
	BikeMount->SetupAttachment(Root);

	Arm = CreateDefaultSubobject<USpringArmComponent>(TEXT("Arm"));
	Arm->SetupAttachment(Root);
	Arm->TargetArmLength = 560.f;
	Arm->SocketOffset = FVector(0.f, 0.f, 170.f);
	Arm->SetRelativeRotation(FRotator(-9.f, 0.f, 0.f));
	Arm->bDoCollisionTest = false;
	Arm->bEnableCameraLag = true;
	Arm->CameraLagSpeed = 9.f;
	Arm->bEnableCameraRotationLag = true;
	Arm->CameraRotationLagSpeed = 7.f;
	Arm->bInheritRoll = false;

	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Arm);
	Camera->SetFieldOfView(82.f);

	LiveryComp = CreateDefaultSubobject<UStrataLiveryComponent>(TEXT("Livery"));
	Combat = CreateDefaultSubobject<UStrataCombat>(TEXT("Combat"));
	Synth = CreateDefaultSubobject<UStrataSynth>(TEXT("Synth"));
	Synth->SetupAttachment(Root);
}

// ---------------------------------------------------------------------------------------------------------------
// Race intro (web race/main.js INTRO + studio.js setTransition): the garage's white studio cove stands on the start
// line with the bike in it. START (Enter / Space / click, or both hands held up for a second) turns it holographic:
// glossy floor, neon grid running out, the walls split open at eye height with mist riding the edges, the floor
// dissolves from the rim in, the camera swings from the studio framing down to the chase camera and the world's own
// exposure and fog come up as the studio's go. Then a 3-2-1 count and the ride starts.
// The state belongs to the rider (ARiverRider::Intro) while the intro runs.
struct FStrataIntroState
{
	int32 Phase = 0;                                         // StrataIntro::EPhase
	float T = 0.f, WarpT = 0.f, CountT = 0.f, GripT = 0.f, LastBeep = 4.f, CamE = 0.f;
	TWeakObjectPtr<UStaticMeshComponent> Cove, MistA, MistB, MistF;
	TWeakObjectPtr<UMaterialInstanceDynamic> CoveMat, MistMat;
	TArray<TWeakObjectPtr<ULightComponent>> Lights; TArray<float> LightI;
	TArray<TWeakObjectPtr<UExponentialHeightFogComponent>> Fogs; TArray<float> FogD;
	TArray<TWeakObjectPtr<UPrimitiveComponent>> Hidden;      // world geometry that would stand inside the studio
	TSharedPtr<SStrataWipe> Wipe;                            // the garage hand-over wipe, sweeping out
	TWeakObjectPtr<UGameViewportClient> WipeVC;
	int32 Frames = 0; float WipeT = 0.f;
};

namespace StrataIntro
{
	enum EPhase : int32 { Studio = 0, Warp = 1, Count = 2, Done = 3 };
	using FState = FStrataIntroState;
	static constexpr float WarpSeconds = 4.6f;
	static constexpr float CountSeconds = 3.2f;

	static FState* Get(const ARiverRider* R) { return R ? R->Intro.Get() : nullptr; }
	static float Seg(float p, float a, float b) { return FMath::SmoothStep(a, b, p); }

	static void ShowWorld(FState& St)
	{
		for (TWeakObjectPtr<UPrimitiveComponent>& P : St.Hidden) if (P.IsValid()) P->SetHiddenInGame(false);
		St.Hidden.Reset();
	}

	static void Clear(FState& St)
	{
		ShowWorld(St);
		for (TWeakObjectPtr<UStaticMeshComponent> C : { St.Cove, St.MistA, St.MistB, St.MistF }) if (C.IsValid()) C->DestroyComponent();
		for (TWeakObjectPtr<ULightComponent>& L : St.Lights) if (L.IsValid()) L->DestroyComponent();
		for (int32 i = 0; i < St.Fogs.Num(); ++i) if (St.Fogs[i].IsValid()) { St.Fogs[i]->SetVisibility(true); St.Fogs[i]->SetFogDensity(St.FogD[i]); }
		St.Lights.Reset(); St.Fogs.Reset();
	}

	static void DropWipe(FState& St)
	{
		if (St.Wipe.IsValid() && St.WipeVC.IsValid()) St.WipeVC->RemoveViewportWidgetContent(St.Wipe.ToSharedRef());
		St.Wipe.Reset();
	}

	static void End(ARiverRider* R)
	{
		if (FState* St = Get(R))
		{
			DropWipe(*St);
			Clear(*St);
			if (R->Camera) { R->Camera->SetRelativeTransform(FTransform::Identity); R->Camera->SetFieldOfView(78.f); R->Camera->PostProcessBlendWeight = 0.f; }
		}
		R->Intro.Reset();
	}

	// garage full view (StrataGaragePawn SetView(-1)) in the rider's frame: the garage bike faces -Y, the rider's +X
	static FTransform StudioCamera(const ARiverRider* R, float T, float& OutHFov)
	{
		const float Yaw = 41.8f + 90.f + FMath::RadiansToDegrees(FMath::Sin(T * 0.13f) * 0.25f);
		const float Pitch = -17.f + FMath::RadiansToDegrees(FMath::Sin(T * 0.09f) * 0.03f);
		const float Dist = 1292.f - FMath::Min(1.f, T * 0.05f) * 100.f;
		const FTransform Base = R->Root->GetComponentTransform();
		const FVector Tgt = Base.TransformPosition(FVector(0.f, 0.f, 48.f));
		const FQuat Rot = Base.GetRotation() * FRotator(Pitch, Yaw, 0.f).Quaternion();
		// the garage camera's 28 degree vertical field of view, as a horizontal one for this viewport
		FVector2D VP(1920.f, 1080.f);
		if (UGameViewportClient* GV = R->GetWorld() ? R->GetWorld()->GetGameViewport() : nullptr) GV->GetViewportSize(VP);
		OutHFov = FMath::RadiansToDegrees(2.f * FMath::Atan(FMath::Tan(FMath::DegreesToRadians(14.f)) * VP.X / FMath::Max(1.f, VP.Y)));
		return FTransform(Rot, Tgt - Rot.GetForwardVector() * Dist);
	}

	static ULightComponent* AddRect(ARiverRider* R, FState& St, const FVector& Loc, const FRotator& Rot, float Cd, float W, float H, const FLinearColor& Col, bool bShadow)
	{
		URectLightComponent* L = NewObject<URectLightComponent>(R);
		L->SetupAttachment(R->Root);
		L->SetRelativeLocationAndRotation(Loc, Rot);
		L->SetIntensityUnits(ELightUnits::Candelas); L->SetIntensity(Cd);
		L->SetSourceWidth(W); L->SetSourceHeight(H); L->SetAttenuationRadius(2600.f);
		L->SetLightColor(Col); L->SetCastShadows(bShadow);
		L->RegisterComponent();
		St.Lights.Add(L); St.LightI.Add(Cd);
		return L;
	}

	static void Begin(ARiverRider* R)
	{
		End(R);
		UStaticMesh* CoveMesh = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/Garage/Cove/garage_cove/StaticMeshes/StudioCove.StudioCove"));
		UMaterialInterface* CoveBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_StudioCoveRace.M_StudioCoveRace"));
		if (!CoveMesh || !CoveBase || !R->Root) return;
		TSharedPtr<FState> P = MakeShared<FState>();
		FState& St = *P;
		R->Intro = P;

		UStaticMeshComponent* Cove = NewObject<UStaticMeshComponent>(R, TEXT("IntroCove"));
		Cove->SetStaticMesh(CoveMesh);
		Cove->SetupAttachment(R->Root);
		Cove->SetRelativeLocation(FVector(0.f, 0.f, 2.f));          // just above the water the bike stands on
		Cove->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Cove->SetCastShadow(false);
		UMaterialInstanceDynamic* CM = UMaterialInstanceDynamic::Create(CoveBase, R);
		// the garage cove's walls are lit by its captured sky and big key; here only the local studio lights reach, which
		// left a dark band round the cove's bend: carry the walls on their own white fill instead
		CM->SetScalarParameterValue(TEXT("WallFill"), 1.7f);
		for (int32 i = 0; i < FMath::Max(1, Cove->GetNumMaterials()); ++i) Cove->SetMaterial(i, CM);
		Cove->RegisterComponent();
		St.Cove = Cove; St.CoveMat = CM;

		// mist rings riding the opening edges, and one following the floor cut
		UStaticMesh* Cyl = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
		UMaterialInterface* MistBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_CoveMist.M_CoveMist"));
		if (Cyl && MistBase)
		{
			UMaterialInstanceDynamic* MM = UMaterialInstanceDynamic::Create(MistBase, R);
			St.MistMat = MM;
			auto Ring = [&](const TCHAR* Name)
			{
				UStaticMeshComponent* M = NewObject<UStaticMeshComponent>(R, Name);
				M->SetStaticMesh(Cyl); M->SetMaterial(0, MM);
				M->SetupAttachment(R->Root);
				M->SetCollisionEnabled(ECollisionEnabled::NoCollision); M->SetCastShadow(false);
				M->SetVisibility(false);
				M->RegisterComponent();
				return M;
			};
			St.MistA = Ring(TEXT("IntroMistA")); St.MistB = Ring(TEXT("IntroMistB")); St.MistF = Ring(TEXT("IntroMistF"));
		}

		// the garage's studio lights, carried over in the rider's frame (garage (x, y) -> rider (-y, x))
		AddRect(R, St, FVector(0.f, 0.f, 620.f), FRotator(-90.f, 0.f, 0.f), 2600.f, 520.f, 380.f, FLinearColor::White, true);            // softbox
		AddRect(R, St, FVector(-380.f, -520.f, 260.f), FRotator(-18.f, -36.f + 90.f, 0.f), 900.f, 120.f, 300.f, FLinearColor(0.85f, 0.93f, 1.f), false);   // rim
		AddRect(R, St, FVector(560.f, -620.f, 260.f), FRotator(-14.f, 41.8f + 90.f, 0.f), 1400.f, 420.f, 300.f, FLinearColor::White, false);             // fill
		// key: the garage's directional key as a big soft spot from the same side
		{
			USpotLightComponent* K = NewObject<USpotLightComponent>(R);
			K->SetupAttachment(R->Root);
			const FVector Dir = FVector(-2.2f, -4.2f, -5.6f).GetSafeNormal();      // garage (-4.2, -2.2, -5.6) turned into the rider's frame
			K->SetRelativeLocationAndRotation(-Dir * 1100.f + FVector(0.f, 0.f, 40.f), Dir.Rotation());
			K->SetIntensityUnits(ELightUnits::Candelas); K->SetIntensity(24000.f);
			K->SetOuterConeAngle(34.f); K->SetInnerConeAngle(20.f); K->SetSourceRadius(90.f); K->SetAttenuationRadius(3000.f);
			K->RegisterComponent();
			St.Lights.Add(K); St.LightI.Add(24000.f);
		}
		// studio exposure on the camera, fading out as the world's comes up
		if (UCameraComponent* Cam = R->Camera)
		{
			FPostProcessSettings& PP = Cam->PostProcessSettings;
			PP.bOverride_AutoExposureMethod = true; PP.AutoExposureMethod = EAutoExposureMethod::AEM_Manual;
			PP.bOverride_AutoExposureApplyPhysicalCameraExposure = true; PP.AutoExposureApplyPhysicalCameraExposure = false;
			PP.bOverride_AutoExposureBias = true; PP.AutoExposureBias = -4.8f;
			PP.bOverride_BloomIntensity = true; PP.BloomIntensity = 0.35f;
			Cam->PostProcessBlendWeight = 1.f;
		}
		// the river's banks, arches and rocks around the start line stand inside the 13 m cove and showed as a dark band
		// across its walls: hide them while the studio is closed (they come back just before the walls open)
		{
			const FVector C = R->Root->GetComponentLocation();
			const FSphere Ball(C, 1500.f);
			for (TObjectIterator<UPrimitiveComponent> It; It; ++It)
			{
				UPrimitiveComponent* Pc = *It;
				if (Pc->GetWorld() != R->GetWorld() || !Pc->IsRegistered() || Pc->bHiddenInGame || !Pc->IsVisible()) continue;
				AActor* O = Pc->GetOwner();
				if (!O || O == R || O->IsAttachedTo(R) || Pc->IsAttachedTo(R->Root)) continue;
				if (Cast<UStaticMeshComponent>(Pc) == nullptr || Pc->Bounds.SphereRadius > 200000.f) continue;   // not the sky dome
				if (!FMath::SphereAABBIntersection(Ball, Pc->Bounds.GetBox())) continue;
				Pc->SetHiddenInGame(true); St.Hidden.Add(Pc);
			}
		}
		// no world fog inside the studio
		for (TObjectIterator<UExponentialHeightFogComponent> It; It; ++It)
			if (It->GetWorld() == R->GetWorld()) { St.Fogs.Add(*It); St.FogD.Add(It->FogDensity); It->SetFogDensity(0.f); It->SetVisibility(false); }   // incl. its second layer and volumetric fog
		// the garage's wipe, covering, as on the last garage frame: it sweeps out once the level is running smoothly
		if (UGameViewportClient* GV = R->GetWorld()->GetGameViewport())
		{
			UStrataHandsSubsystem* HS = UStrataHandsSubsystem::Get(R);
			St.Wipe = HS && HS->HandOffWipe.IsValid() ? HS->HandOffWipe : SNew(SStrataWipe);
			if (HS) HS->HandOffWipe.Reset();
			St.Wipe->Phase = 1.f; St.WipeVC = GV;
			GV->RemoveViewportWidgetContent(St.Wipe.ToSharedRef());      // still up from the garage, or dropped by the travel: either way, once
			GV->AddViewportWidgetContent(St.Wipe.ToSharedRef(), 60);
		}
		// the very first frame must already be the studio framing (else one frame of the dark river from the chase camera)
		{
			float HFov = 48.f;
			R->Camera->SetWorldTransform(StudioCamera(R, 0.f, HFov));
			R->Camera->SetFieldOfView(HFov);
		}
		UE_LOG(LogTemp, Display, TEXT("[STRATA] intro: studio on the start line (%d lights, %d fog, %d hidden)"), St.Lights.Num(), St.Fogs.Num(), St.Hidden.Num());
	}

	static void StartWarp(ARiverRider* R)
	{
		FState* St = Get(R);
		if (!St || St->Phase != Studio) return;
		St->Phase = Warp; St->WarpT = 0.f;
		if (R->Synth) { R->Synth->Whoosh(); R->Synth->Tone(180.f, 720.f, 1.4f, 0.12f, UStrataSynth::Sine); }
	}

	// one frame of the intro; false once the ride is running
	static bool Step(ARiverRider* R, float Dt, bool bStartPressed)
	{
		FState* St = Get(R);
		if (!St) return false;
		St->T += Dt; ++St->Frames;
		if (St->Wipe.IsValid())
		{
			// hold the card for the first few (hitchy) frames, then sweep the slats out over the studio
			if (St->Frames > 4) St->WipeT += Dt;
			St->Wipe->Phase = 1.f + FMath::Clamp((St->WipeT - 0.15f) / 0.85f, 0.f, 1.f);
			if (St->Wipe->Phase >= 2.f) DropWipe(*St);
		}
		if (St->Phase == Studio)
		{
			if (St->Wipe.IsValid()) bStartPressed = false;      // not before the studio is in view
			const bool bHands = R->Hands && R->Hands->IsLive() && R->Hands->bLeft && R->Hands->bRight;
			St->GripT = bHands ? St->GripT + Dt : 0.f;
			if (bStartPressed || St->GripT > 1.f) StartWarp(R);
		}
		float p = 0.f, e = 0.f;
		if (St->Phase == Warp)
		{
			St->WarpT += Dt;
			p = FMath::Min(1.f, St->WarpT / WarpSeconds);
			const float u = FMath::Clamp((p - 0.2f) / 0.78f, 0.f, 1.f);
			e = u * u * u * (u * (u * 6.f - 15.f) + 10.f);
		}
		if (St->Phase >= Count) { p = 1.f; e = 1.f; }

		if (St->Phase <= Warp)
		{
			if (p > 0.15f && St->Hidden.Num()) ShowWorld(*St);   // the world is back before the walls start to open
			// setTransition(p)
			const float Open = FMath::Pow(Seg(p, 0.18f, 0.72f), 1.6f);
			// the floor starts dissolving from its rim as soon as the walls open (the web's 30 m start lies outside this
			// cove, whose flat floor ends at 9 m: that left a hard-edged white disc floating in the dark world for a second)
			const float Cut = p < 0.28f ? 99.f : FMath::Lerp(9.6f, -0.5f, Seg(p, 0.28f, 0.92f));   // 9 m: where the flat floor meets the bend
			if (UMaterialInstanceDynamic* M = St->CoveMat.Get())
			{
				M->SetScalarParameterValue(TEXT("Gloss"), Seg(p, 0.f, 0.25f)); M->SetScalarParameterValue(TEXT("Grid"), Seg(p, 0.05f, 0.45f));
				M->SetScalarParameterValue(TEXT("Open"), Open); M->SetScalarParameterValue(TEXT("Cut"), Cut);
			}
			const float Fade = Seg(p, 0.6f, 0.95f);
			for (int32 i = 0; i < St->Lights.Num(); ++i) if (St->Lights[i].IsValid()) St->Lights[i]->SetIntensity(St->LightI[i] * (1.f - Fade));
			const float Edge = FMath::Max(0.f, Open * 21.f - 1.3f);
			const bool bOn = p > 0.16f && p < 0.98f;
			if (UMaterialInstanceDynamic* MM = St->MistMat.Get()) MM->SetScalarParameterValue(TEXT("A"), bOn ? FMath::Sin(FMath::Min(1.f, (p - 0.16f) / 0.8f) * PI) * 1.1f : 0.f);
			if (St->MistA.IsValid()) { St->MistA->SetVisibility(bOn); St->MistA->SetRelativeLocation(FVector(0, 0, (1.5f + Edge) * 100.f)); St->MistA->SetRelativeScale3D(FVector(25.2f, 25.2f, 3.2f)); }
			if (St->MistB.IsValid()) { St->MistB->SetVisibility(bOn); St->MistB->SetRelativeLocation(FVector(0, 0, FMath::Max(0.6f, 1.5f - Edge) * 100.f)); St->MistB->SetRelativeScale3D(FVector(25.2f, 25.2f, 3.2f)); }
			if (St->MistF.IsValid())
			{
				St->MistF->SetVisibility(bOn && Cut < 9.6f && Cut > 3.5f);
				St->MistF->SetRelativeScale3D(FVector(Cut * 2.f, Cut * 2.f, 1.6f * FMath::Clamp((Cut - 3.5f) / 6.f, 0.2f, 1.f)));
				St->MistF->SetRelativeLocation(FVector(0, 0, 50.f));
			}
			// fog and exposure: studio -> world
			for (int32 i = 0; i < St->Fogs.Num(); ++i) if (St->Fogs[i].IsValid()) { St->Fogs[i]->SetVisibility(e > 0.02f); St->Fogs[i]->SetFogDensity(St->FogD[i] * e); }
			// camera: studio framing -> chase camera
			float HFov = 48.f;
			const FTransform StudioCam = StudioCamera(R, St->T, HFov);
			const FTransform Sock = R->Arm->GetSocketTransform(USpringArmComponent::SocketName);
			// orbit the bike on the way: both framings as (aim point, yaw, pitch, distance) around the bike in the rider's
			// frame, blended, so the bike stays the subject in the middle of the frame the whole way (a straight blend of
			// the two camera positions swung the bike out of shot half-way)
			const FTransform Base = R->Root->GetComponentTransform();
			const FVector T0 = Base.TransformPosition(FVector(0.f, 0.f, 48.f));
			const FVector Bike = Base.TransformPosition(FVector(0.f, 0.f, 70.f));
			const FVector SF = Sock.GetRotation().GetForwardVector();
			const FVector T1 = Sock.GetLocation() + SF * FMath::Max(100.f, (float)FVector::DotProduct(Bike - Sock.GetLocation(), SF));
			auto Polar = [&Base](const FVector& Cam, const FVector& Aim, float& Yaw, float& Pitch, float& Len)
			{
				const FVector V = Base.InverseTransformVectorNoScale(Cam - Aim);
				Len = (float)V.Size(); Yaw = FMath::Atan2((float)V.Y, (float)V.X); Pitch = FMath::Atan2((float)V.Z, (float)FVector2D(V.X, V.Y).Size());
			};
			float Y0, P0, L0, Y1, P1, L1;
			Polar(StudioCam.GetLocation(), T0, Y0, P0, L0);
			Polar(Sock.GetLocation(), T1, Y1, P1, L1);
			float DY = Y1 - Y0;
			while (DY > PI) DY -= 2.f * PI;
			while (DY < -PI) DY += 2.f * PI;
			const float Yb = Y0 + DY * e, Pb = FMath::Lerp(P0, P1, e), Lb = FMath::Lerp(L0, L1, e);
			const FVector Aim = FMath::Lerp(T0, T1, e);
			const FVector Pos = Aim + Base.TransformVectorNoScale(FVector(FMath::Cos(Pb) * FMath::Cos(Yb), FMath::Cos(Pb) * FMath::Sin(Yb), FMath::Sin(Pb)) * Lb);
			const FQuat Look = FRotationMatrix::MakeFromXZ(Aim - Pos, Base.GetRotation().GetUpVector()).ToQuat();
			const FTransform Cam(FQuat::Slerp(Look, Sock.GetRotation(), FMath::SmoothStep(0.85f, 1.f, e)), Pos);     // lands exactly on the chase camera
			R->Camera->SetWorldTransform(Cam);
			R->Camera->SetFieldOfView(FMath::Lerp(HFov, 78.f, e));
			R->Camera->PostProcessBlendWeight = 1.f - e;
			if (p >= 1.f)
			{
				Clear(*St);
				R->Camera->SetRelativeTransform(FTransform::Identity); R->Camera->SetFieldOfView(78.f); R->Camera->PostProcessBlendWeight = 0.f;
				St->Phase = Count; St->CountT = CountSeconds;
			}
			return true;
		}
		if (St->Phase == Count)
		{
			St->CountT -= Dt;
			const float Beat = FMath::CeilToFloat(St->CountT - 0.2f);
			if (Beat < St->LastBeep && Beat >= 0.f && R->Synth)
			{
				St->LastBeep = Beat;
				if (Beat > 0.f) R->Synth->Tone(660.f, 660.f, 0.14f, 0.2f, UStrataSynth::Triangle);
				else R->Synth->Tone(1320.f, 1320.f, 0.4f, 0.22f, UStrataSynth::Triangle);
			}
			if (St->CountT <= 0.2f) { St->Phase = Done; R->Intro.Reset(); return false; }
			return true;
		}
		return false;
	}
}

bool ARiverRider::GetIntroInfo(int32& Phase, float& Ui, float& Count, float& GripT) const
{
	const StrataIntro::FState* St = Intro.Get();
	if (!St && CountT > 0.f) { Phase = StrataIntro::Count; Ui = 0.f; Count = CountT; GripT = 0.f; return true; }   // RIDE AGAIN count
	if (!St || St->Phase >= StrataIntro::Done) return false;
	Phase = St->Phase;
	Ui = St->Phase == StrataIntro::Studio ? FMath::Min(1.f, St->T / 0.8f) : St->Phase == StrataIntro::Warp ? 1.f - FMath::Clamp(St->WarpT / 0.6f, 0.f, 1.f) : 0.f;
	Count = St->CountT; GripT = St->GripT;
	return true;
}

void ARiverRider::BeginPlay()
{
	Super::BeginPlay();
	FindLevelActors();
	// chase camera: close and low behind the real-size rider (set here so it does not depend on the class defaults)
	Arm->TargetArmLength = 360.f;
	Arm->SocketOffset = FVector(0.f, 0.f, 118.f);
	Arm->SetRelativeRotation(FRotator(-7.f, 0.f, 0.f));
	Arm->CameraLagSpeed = 11.f;
	Camera->SetFieldOfView(78.f);
	BuildRider();
	Hands = UStrataHandsSubsystem::Get(this);
	if (Hands) Hands->ClearLeaps();                          // no leap left over from the garage
	if (Route && Route->GetSplineLength() > 100000.f) Combat->Init(this);
	if (Synth) Synth->Start();
	ResetRide();
	if (bFull) { StrataIntro::Begin(this); Speed = 0.f; }      // opens in the garage studio, START dissolves it into the world
		if (APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0))
	{
		if (bFull)
		{
			// the full route has a gun: the mouse aims (crosshair cursor), keys still drive
			FInputModeGameAndUI Mode; Mode.SetHideCursorDuringCapture(false); Mode.SetLockMouseToViewportBehavior(EMouseLockMode::LockAlways);
			PC->SetInputMode(Mode);
			PC->bShowMouseCursor = true; PC->DefaultMouseCursor = EMouseCursor::Crosshairs; PC->CurrentMouseCursor = EMouseCursor::Crosshairs;
			if (!Cast<AStrataHUD>(PC->GetHUD())) PC->ClientSetHUD(AStrataHUD::StaticClass());
		}
		else { PC->SetInputMode(FInputModeGameOnly()); PC->bShowMouseCursor = false; }
		// no fade in: the race opens on the garage's last frame (same studio, same framing)
		if (PC->PlayerCameraManager && !bFull) PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, 1.2f, FLinearColor::White, false, false);
	}
}

void ARiverRider::EndPlay(const EEndPlayReason::Type Reason)
{
	CloseMenu();
	StrataIntro::End(this);       // leaving mid-intro: drop the studio and the wipe
	Super::EndPlay(Reason);
}

// =====================================================================================================================
// After the finish (web race/main.js showResult / setPause): the result a moment after the bike stops, Esc pauses,
// RIDE AGAIN restarts on the start line with a 3 s count (no studio this time), GARAGE wipes back to the garage (the
// garage takes the wipe over and sweeps it out, as the race does on the way in).
void ARiverRider::OpenMenu(bool bPause)
{
	APlayerController* PC = Cast<APlayerController>(GetController());
	UGameViewportClient* GV = GetWorld() ? GetWorld()->GetGameViewport() : nullptr;
	if (!PC || !GV || Menu.IsValid() || LeaveT >= 0.f) return;
	FStrataRunStats St;
	if (!bPause)
	{
		St.Time = RaceTime; St.Penalty = Penalty;
		St.Leaps = Leaps; St.LeapTotal = LeapTotal; St.Hits = Hits; St.Falls = Falls;
		if (Combat) { St.Kills = Combat->Kills; St.ShotDown = Combat->ShotDown; St.Dodges = Combat->Dodges; St.Hull = Combat->Hp; St.DmgTaken = Combat->DmgTaken; }
		// best total time, kept in the user's settings (web localStorage strata.best.full)
		float Best = 0.f;
		GConfig->GetFloat(TEXT("Strata"), TEXT("BestFull"), Best, GGameUserSettingsIni);
		const float Total = RaceTime + Penalty;
		St.bNewBest = Best <= 0.f || Total < Best - 0.005f;      // the same time again is not a new best
		if (St.bNewBest) { GConfig->SetFloat(TEXT("Strata"), TEXT("BestFull"), Total, GGameUserSettingsIni); GConfig->Flush(false, GGameUserSettingsIni); }
		St.Best = St.bNewBest ? Total : Best;
	}
	TWeakObjectPtr<ARiverRider> Self(this);
	Menu = SNew(SStrataRaceMenu).Mode(bPause ? EStrataRaceMenu::Pause : EStrataRaceMenu::Result).Stats(St)
		.HandHold_Lambda([Self]() { return Self.IsValid() ? Self->MenuGripT : 0.f; })
		.OnPrimary_Lambda([Self, bPause]()
		{
			if (!Self.IsValid()) return;
			if (bPause) Self->CloseMenu(); else Self->RideAgain();
		})
		.OnRestart_Lambda([Self]() { if (Self.IsValid()) Self->RideAgain(); })
		.OnGarage_Lambda([Self]() { if (Self.IsValid()) Self->LeaveToGarage(); });
	GV->AddViewportWidgetContent(Menu.ToSharedRef(), 50);
	PC->SetInputMode(FInputModeUIOnly().SetWidgetToFocus(Menu).SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock));
	PC->bShowMouseCursor = true;
	FSlateApplication::Get().SetAllUserFocus(Menu, EFocusCause::SetDirectly);
	if (bPause) UGameplayStatics::SetGamePaused(this, true);
	MenuGripT = 0.f;
}

void ARiverRider::CloseMenu()
{
	if (!Menu.IsValid()) return;
	if (UGameViewportClient* GV = GetWorld() ? GetWorld()->GetGameViewport() : nullptr) GV->RemoveViewportWidgetContent(Menu.ToSharedRef());
	Menu.Reset();
	MenuGripT = 0.f;
	if (GetWorld()) UGameplayStatics::SetGamePaused(this, false);
	if (APlayerController* PC = Cast<APlayerController>(GetController()))
	{
		PC->SetInputMode(FInputModeGameOnly());
		PC->bShowMouseCursor = false;
	}
}

void ARiverRider::RideAgain()
{
	CloseMenu();
	if (LeaveT >= 0.f) return;
	ResetRide();
	CountT = 3.2f; LastBeat = 9.f;                     // web reset(): state 'count', count 3.2
	if (Hands) Hands->ClearLeaps();
	// a cut, not a flight back from the finish: no motion blur / temporal smear on this frame, and the chase camera's
	// lag is off for the first moment of the count (TickFlow) so it starts right behind the bike
	if (APlayerController* PC = Cast<APlayerController>(GetController()))
		if (PC->PlayerCameraManager) PC->PlayerCameraManager->SetGameCameraCutThisFrame();
}

void ARiverRider::LeaveToGarage()
{
	CloseMenu();
	if (LeaveT >= 0.f) return;
	if (GarageLevel.IsNone()) { RideAgain(); return; }
	LeaveT = 0.f; bLeaving = false;
	// the hand-over wipe, this time race -> garage
	UGameViewportClient* GV = GetWorld()->GetGameViewport();
	if (GV && Hands)
	{
		TSharedPtr<SStrataWipe>& W = Hands->HandOffWipe;
		if (W.IsValid()) GV->RemoveViewportWidgetContent(W.ToSharedRef());
		W = SNew(SStrataWipe);
		W->Line1 = TEXT("GARAGE / 01  /  STUDIO");
		W->Line2 = TEXT("返回车库  ·  涂装与路线");
		GV->AddViewportWidgetContent(W.ToSharedRef(), 60);
	}
}

bool ARiverRider::TickFlow(float Dt)
{
	// the leave wipe: slats in over 0.7 s, then the garage opens under it
	if (LeaveT >= 0.f)
	{
		LeaveT += Dt;
		if (Hands && Hands->HandOffWipe.IsValid()) Hands->HandOffWipe->Phase = FMath::Clamp(LeaveT / 0.7f, 0.f, 1.f);
		if (LeaveT >= 0.85f && !bLeaving) { bLeaving = true; UGameplayStatics::OpenLevel(this, GarageLevel); }
	}
	// the result, a moment after the bike has rolled to a stop
	if (bStopped && !bResultShown && LeaveT < 0.f)
	{
		StopT += Dt;
		if (StopT > 0.9f) { bResultShown = true; OpenMenu(false); }
	}
	// both hands held up on the result for a second: ride again
	if (Menu.IsValid() && Menu->GetMode() == EStrataRaceMenu::Result)
	{
		const bool bHold = Hands && Hands->IsLive() && Hands->bLeft && Hands->bRight;
		MenuGripT = bHold ? MenuGripT + Dt : FMath::Max(0.f, MenuGripT - Dt * 2.f);
		if (MenuGripT >= 1.f) { RideAgain(); return true; }
	}
	// the restart count
	if (CountT > 0.f)
	{
		const bool bSnap = CountT > 3.0f;
		Arm->bEnableCameraLag = !bSnap; Arm->bEnableCameraRotationLag = !bSnap;
		CountT -= Dt;
		const float Beat = FMath::CeilToFloat(CountT - 0.2f);
		if (Beat < LastBeat && Beat >= 0.f && Synth)
		{
			LastBeat = Beat;
			if (Beat > 0.f) Synth->Tone(660.f, 660.f, 0.14f, 0.2f, UStrataSynth::Triangle);
			else Synth->Tone(1320.f, 1320.f, 0.4f, 0.22f, UStrataSynth::Triangle);
		}
		if (CountT <= 0.2f) { CountT = 0.f; Feedback(TEXT("GO"), FColor(60, 255, 160)); return false; }
		return true;
	}
	return false;
}

void ARiverRider::FindLevelActors()
{
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		AActor* A = *It;
		if (A->ActorHasTag(RouteTag) && !Route) Route = A->FindComponentByClass<USplineComponent>();
		if (A->ActorHasTag(BikeTag) && !Bike) Bike = A;
		if (A->ActorHasTag(FrontWheelTag)) FrontWheels.Add(A);
		if (A->ActorHasTag(RearWheelTag)) RearWheels.Add(A);
	}
	for (AActor* W : FrontWheels) WheelBase.Add(W->GetRootComponent()->GetRelativeRotation().Quaternion());
	for (AActor* W : RearWheels) WheelBase.Add(W->GetRootComponent()->GetRelativeRotation().Quaternion());
	if (Bike)
	{
		// the imported V01 faces -Y in its own space: turn it to face the pawn's +X
		Bike->AttachToComponent(BikeMount, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		Bike->SetActorRelativeRotation(FRotator(0.f, 90.f, 0.f));
		Bike->SetActorRelativeLocation(FVector::ZeroVector);
	}
	UE_LOG(LogTemp, Display, TEXT("[STRATA] rider: route=%s bike=%s wheels F%d R%d"),
		Route ? *Route->GetOwner()->GetName() : TEXT("none"), Bike ? *Bike->GetName() : TEXT("none"), FrontWheels.Num(), RearWheels.Num());
}

// testing: "strata.StartAt 3100" starts the next ride 3100 m along the full route (the finish is at 3175 m); 0 = the start
static TAutoConsoleVariable<float> CVarStrataStartAt(TEXT("strata.StartAt"), 0.f, TEXT("STRATA: metres along the full route to start the next ride at (0 = the start line)."));

void ARiverRider::ResetRide()
{
	StrataIntro::End(this);
	bFull = Route && Route->GetSplineLength() > 100000.f;
	if (bFull)
	{
		StartS = FMath::Max(StartS, StrataRoute::Start * 100.f);   // StartS can be raised to start further along (testing)
		if (const float At = CVarStrataStartAt.GetValueOnGameThread(); At > 0.f) StartS = At * 100.f;
		bGrounded = true; bJumping = false; bAssistUsed = false; bFinished = false; bStopped = false;
		Alt = Vy = AssistT = Penalty = RaceTime = Scrape = Drift = 0.f; Check = -1; Section = -1; Falls = 0; CheckS = StartS;
		Beams.Reset();
		for (const auto& B : StrataRoute::BeamDefs) Beams.Add({ B.S, B.bPractice, B.S < StartS / 100.f });
		bCrash = false; Hits = Leaps = LeapTotal = 0; LeapT = -1.f; CrashT = 0.f; Duck = 0.f; LastLeap = -99.f;
		Prompt.Reset(); BannerT = 0.f;
	}
	S = StartS; Lat = 0.f; Speed = CruiseSpeed * 0.5f; LatVel = 0.f; Lean = 0.f;
	if (bFull && Combat) Combat->Reset();
	CountT = 0.f; StopT = 0.f; MenuGripT = 0.f; bResultShown = false;
	LapStart = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	Place(0.f);
}

float ARiverRider::GetProgress() const
{
	return Route ? S / FMath::Max(1.f, Route->GetSplineLength()) : 0.f;
}

void ARiverRider::SetupPlayerInputComponent(UInputComponent* In)
{
	Super::SetupPlayerInputComponent(In);   // input is polled in ReadInput()
}

void ARiverRider::ReadInput()
{
	APlayerController* PC = Cast<APlayerController>(GetController());
	if (!PC) return;
	auto Down = [PC](std::initializer_list<FKey> Keys) { for (const FKey& K : Keys) if (PC->IsInputKeyDown(K)) return true; return false; };
	bUp = Down({ EKeys::W, EKeys::Up, EKeys::Gamepad_RightTrigger });
	bDown = Down({ EKeys::S, EKeys::Down, EKeys::Gamepad_LeftTrigger });
	bLeft = Down({ EKeys::A, EKeys::Left, EKeys::Gamepad_DPad_Left });
	bRight = Down({ EKeys::D, EKeys::Right, EKeys::Gamepad_DPad_Right });
	bBoost = Down({ EKeys::LeftShift, EKeys::Gamepad_RightShoulder });
	bLeapPressed = PC->WasInputKeyJustPressed(EKeys::SpaceBar) || PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Bottom);
	const float Stick = PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX);
	if (Stick < -0.3f) bLeft = true;
	if (Stick > 0.3f) bRight = true;
	SteerAxis = (bRight ? 1.f : 0.f) - (bLeft ? 1.f : 0.f);
	if (FMath::Abs(Stick) > 0.15f) SteerAxis = FMath::Clamp(Stick, -1.f, 1.f);
	// hands (web RaceInput.sample: keys win, the left hand fills in)
	if (Hands && PC->WasInputKeyJustPressed(EKeys::H) && bFull) Hands->Toggle();
	if (Hands && Hands->IsLive() && (Hands->bLeft || Hands->Lost < 0.3f))
	{
		if (SteerAxis == 0.f) SteerAxis = Hands->Steer;
		bDown = bDown || Hands->bBrake;
		bUp = bUp || (Hands->bThrottle && !Hands->bBrake);
	}
	if (Hands && Hands->TakeLeap()) bLeapPressed = true;
	if (LeaveT >= 0.f || Menu.IsValid()) return;                // leaving, or a menu has the keys
	if (PC->WasInputKeyJustPressed(EKeys::R)) { if (bFull) RideAgain(); else ResetRide(); }
	// Esc (in the editor's Play-in-Editor Esc stops the session, so P works too), gamepad Start
	if (PC->WasInputKeyJustPressed(EKeys::Escape) || PC->WasInputKeyJustPressed(EKeys::P) || PC->WasInputKeyJustPressed(EKeys::Gamepad_Special_Right))
	{
		if (!bFull) { if (!GarageLevel.IsNone()) UGameplayStatics::OpenLevel(this, GarageLevel); }
		else if (StrataIntro::Get(this)) LeaveToGarage();            // still in the studio: straight back
		else if (bStopped) OpenMenu(false);
		else OpenMenu(true);
	}
}

void ARiverRider::Tick(float Dt)
{
	Super::Tick(Dt);
	ReadInput();
	if (!Route) return;
	Dt = FMath::Min(Dt, 0.05f);
	// menus, the restart count, the leave wipe (before the intro: Esc in the studio leaves through it too)
	if (bFull && TickFlow(Dt))
	{
		Speed = 0.f; bLeapPressed = false;
		if (Synth) Synth->UpdateBike(Dt, 0.f, 0.2f, EStrataSurface::Water, false, true);
		UpdateRider(Dt);
		return;
	}
	if (bFull && StrataIntro::Get(this))
	{
		APlayerController* PC = Cast<APlayerController>(GetController());
		const bool bStart = PC && (PC->WasInputKeyJustPressed(EKeys::Enter) || PC->WasInputKeyJustPressed(EKeys::SpaceBar)
			|| PC->WasInputKeyJustPressed(EKeys::LeftMouseButton) || PC->WasInputKeyJustPressed(EKeys::Gamepad_FaceButton_Bottom));
		if (StrataIntro::Step(this, Dt, bStart))
		{
			Speed = 0.f; bLeapPressed = false;
			if (Synth) Synth->UpdateBike(Dt, 0.f, 0.2f, EStrataSurface::Water, false, true);
			UpdateRider(Dt);
			return;
		}
		Feedback(TEXT("GO"), FColor(60, 255, 160));
	}
	if (bLeapPressed && LeapT < 0.f) { LeapT = 0.f; LastLeap = RaceTime; if (Synth) Synth->Leap(); }
	if (bFull) { StepFull(Dt); UpdateRider(Dt); return; }

	// ---- longitudinal: auto-cruise, W accelerates, S brakes, Shift/Space boosts
	const float Target = bDown ? 0.f : (bBoost ? BoostSpeed : (bUp ? MaxSpeed : CruiseSpeed));
	const float Rate = bDown ? Brake : (Target > Speed ? Accel * (bBoost ? 1.6f : 1.f) : Accel * 0.8f);
	Speed = FMath::FInterpConstantTo(Speed, Target, Dt, Rate);

	// ---- lateral: A/D steer in route space, soft walls
	const float Steer = SteerAxis;
	const float SpeedK = FMath::Clamp(Speed / MaxSpeed, 0.25f, 1.2f);
	LatVel = FMath::FInterpTo(LatVel, Steer * SteerSpeed * SpeedK, Dt, 6.f);
	Lat += LatVel * Dt;
	if (FMath::Abs(Lat) > HalfWidth)
	{
		Lat = FMath::Sign(Lat) * HalfWidth;
		LatVel *= -0.25f;
		Speed *= FMath::Pow(0.35f, Dt); // scraping the bank costs speed
	}
	Lean = FMath::FInterpTo(Lean, -Steer * MaxLean * SpeedK, Dt, 5.f);

	S += Speed * Dt;
	const float Len = Route->GetSplineLength();
	if (S >= Len)
	{
		const double Now = GetWorld()->GetTimeSeconds();
		LastLap = Now - LapStart; ++Laps;
		S = StartS; Lat *= 0.5f; LapStart = Now;
	}

	WheelAngle = FMath::Fmod(WheelAngle + FMath::RadiansToDegrees(Speed * Dt / WheelRadius), 360.f);
	Bob += Dt * (2.f + Speed / 900.f);
	Place(Dt);
	UpdateRider(Dt);
	if (Synth) Synth->UpdateBike(Dt, Speed / 100.f, bUp || bBoost ? 1.f : bDown ? 0.f : 0.55f, EStrataSurface::Water, false, true);

	if (GEngine)
	{
		GEngine->AddOnScreenDebugMessage(1, 0.f, FColor(150, 235, 255),
			FString::Printf(TEXT("STRATA | %3.0f km/h   %3.0f%%   lap %d   last %.1fs   [W/S speed  A/D steer  Shift boost  Space leap  R reset  Esc garage]"),
				GetSpeedKmh(), GetProgress() * 100.f, Laps, LastLap));
	}
}

void ARiverRider::Place(float Dt)
{
	if (!Route) return;
	const float Len = Route->GetSplineLength();
	const float Sc = FMath::Clamp(S, 0.f, Len);
	const FVector P = Route->GetLocationAtDistanceAlongSpline(Sc, ESplineCoordinateSpace::World);
	FVector T = Route->GetTangentAtDistanceAlongSpline(Sc, ESplineCoordinateSpace::World).GetSafeNormal();
	const FVector Right = FVector::CrossProduct(FVector::UpVector, T).GetSafeNormal();
	FVector Pos = P + Right * Lat;
	if (!bFull || Sc < 30000.f) Pos.Z = FMath::Max(Pos.Z, WaterZ) + 3.f + FMath::Sin(Bob) * 1.5f;
	else Pos.Z += 3.f + Alt * 100.f;
	const FRotator Yaw = T.Rotation();
	SetActorLocationAndRotation(Pos, FRotator(Yaw.Pitch, Yaw.Yaw, 0.f));
	BikeMount->SetRelativeRotation(FRotator(0.f, FMath::RadiansToDegrees(FMath::Atan2(LatVel, FMath::Max(Speed, 300.f))) * 0.6f, Lean));

	// wheel axle = bike-local X -> spin is a roll of the pivot actor
	const FQuat Spin(FVector::XAxisVector, FMath::DegreesToRadians(WheelSpinSign * WheelAngle));
	int32 i = 0;
	for (AActor* W : FrontWheels) { if (W && WheelBase.IsValidIndex(i)) W->SetActorRelativeRotation(Spin * WheelBase[i]); ++i; }
	for (AActor* W : RearWheels) { if (W && WheelBase.IsValidIndex(i)) W->SetActorRelativeRotation(Spin * WheelBase[i]); ++i; }
}

// ====================================================================== full route (web race/main.js step)
float ARiverRider::CurvatureAt(float Sm) const
{
	const float Len = Route->GetSplineLength();
	const FVector a = Route->GetTangentAtDistanceAlongSpline(FMath::Clamp((Sm - 3.f) * 100.f, 0.f, Len), ESplineCoordinateSpace::World).GetSafeNormal2D();
	const FVector b = Route->GetTangentAtDistanceAlongSpline(FMath::Clamp((Sm + 3.f) * 100.f, 0.f, Len), ESplineCoordinateSpace::World).GetSafeNormal2D();
	// signed yaw change per metre, positive = turning right (UE yaw grows clockwise seen from above)
	return FMath::Atan2(a.X * b.Y - a.Y * b.X, a.X * b.X + a.Y * b.Y) / 6.f;
}

FVector ARiverRider::WorldAt(float Sm, float LatM, float HM) const
{
	if (!Route) return FVector::ZeroVector;
	const float D = FMath::Clamp(Sm * 100.f, 0.f, Route->GetSplineLength());
	const FVector P = Route->GetLocationAtDistanceAlongSpline(D, ESplineCoordinateSpace::World);
	const FVector T = Route->GetTangentAtDistanceAlongSpline(D, ESplineCoordinateSpace::World).GetSafeNormal2D();
	return P + FVector(-T.Y, T.X, 0.f) * (LatM * 100.f) + FVector(0.f, 0.f, HM * 100.f);
}

void ARiverRider::Respawn(bool bWreck)
{
	S = CheckS; Lat = 0.f; Alt = 0.f; Vy = 0.f; bGrounded = true; bJumping = false; AssistT = 0.f;
	Speed = 1200.f; Penalty += 3.f;
	if (CheckS < StrataRoute::AssistE * 100.f) bAssistUsed = false;
	for (FBeam& B : Beams) if (B.S > CheckS / 100.f) B.bDone = false;
	bCrash = false; Duck = 0.f;
	if (!bWreck)
	{
		++Falls;
		Feedback(TEXT("RECOVER  回到检查点，罚时 3 秒"), FColor(255, 46, 99));
		if (Combat) Combat->Damage(10.f, TEXT("fall"));      // may wreck (and respawn again, as a wreck)
	}
	if (Combat) Combat->ClearThreats(2.5f);
}

void ARiverRider::Wreck()
{
	if (!Combat) return;
	++Combat->Wrecks; Penalty += 2.f;
	if (Synth) Synth->Fall();
	Respawn(true);
	Combat->Hp = 70.f;
	Feedback(TEXT("WRECKED  车体损毁：回到检查点，罚时 5 秒，修复到 70"), FColor(255, 46, 99));
}

void ARiverRider::StepFull(float Dt)
{
	using namespace StrataRoute;
	const float Sm = S / 100.f, Prev = Sm;
	const float W = WidthAt(Sm);
	const uint8 Edge = ZoneAt(Sm).Edge;
	const bool bOutro = bFinished;
	auto In = [](float s, float a, float b) { return s >= a && s < b; };
	float Sp = Speed / 100.f, L = Lat / 100.f;

	// ---- speed: section target, W / S trim, boost zone locks 34 m/s
	float Target = bOutro ? 0.f : Sections[SectionAt(Sm)].Target;
	if (bCrash)
	{
		CrashTime -= Dt;
		const bool bUnder = Sm < CrashBeam + 2.5f;
		Duck += (((CrashTime < 0.25f && bUnder) ? 1.f : 0.f) - Duck) * FMath::Min(1.f, Dt * 8.f);
		if (CrashTime > 0.f) Target = 0.f; else if (bUnder) Target = FMath::Min(Target, 7.f); else if (Duck < 0.05f) bCrash = false;
	}
	if (bDown && !bOutro) Target = FMath::Min(Target, FMath::Max(8.f, Target * 0.5f));
	else if ((bUp || bBoost) && !bOutro) Target *= bBoost ? 1.3f : 1.18f;
	if (Edge == 0 && FMath::Abs(L) > W / 2.f) Target = FMath::Min(Target, 13.f);
	if (Hands && Hands->IsLive() && Hands->Lost > 0.3f) Target = FMath::Min(Target, 10.f);     // left hand out of view: ease off
	if (In(Sm, BoostS, BoostE)) Target = 34.f;
	const float Up = In(Sm, BoostS, BoostE) ? 16.f : 9.f;
	Sp += FMath::Clamp(Target - Sp, -(bOutro ? 9.f : 16.f) * Dt, Up * Dt);
	if (Scrape > 0.f) Sp *= 1.f - 0.9f * Dt;

	// ---- steering + curve drift
	const float Steer = SteerAxis;
	Drift = bGrounded && !bJumping ? FMath::Clamp(-CurvatureAt(Sm) * Sp * Sp * 0.22f * (Edge == 1 ? 0.55f : 1.f), -2.8f, 2.8f) : 0.f;
	if (AssistT > 0.f) { AssistT -= Dt; L *= 1.f - FMath::Min(1.f, Dt * 2.5f); }
	else L += (Steer * 6.2f + Drift) * Dt;
	const float NewSm = Sm + Sp * Dt;

	// ---- edges: the bike never leaves the map. Every edge holds it on the road: the banks just past the river / desert
	// road, the spine bridge and the pipe top at their rims (scraping, slowing, with a nudge back in), walls in the city.
	Scrape = 0.f;
	if (Edge == 0)
	{
		const float Lim = W / 2.f + 1.2f;
		if (FMath::Abs(L) > Lim) { L = FMath::Sign(L) * Lim; Scrape = 0.6f; }
	}
	if (Edge == 3 || Edge == 2) { const float Lim = W / 2.f - 0.8f; if (FMath::Abs(L) > Lim) { L = FMath::Sign(L) * Lim; Scrape = 1.f; } }
	if (Edge == 1)
	{
		const float Lim = W / 2.f - 0.35f;
		if (FMath::Abs(L) > Lim)
		{
			L = FMath::Sign(L) * Lim; Scrape = 1.f;
			if (AssistT <= 0.f)
			{
				AssistT = 0.45f;          // a short pull back towards the middle
				if (BannerT <= 0.f) Feedback(Sm > 1100.f ? TEXT("EDGE  管道边缘：已拉回") : TEXT("EDGE  脊椎边缘：已拉回"), FColor(255, 179, 107));
			}
		}
	}

	// ---- breach jump: preset arc over the gap; too slow, it still carries the bike over (no falling out of the map)
	if (!bJumping && bGrounded && Prev < JumpS && NewSm >= JumpS)
	{
		bJumping = true;
		if (Sp < 18.f) { Sp = 18.f; Feedback(TEXT("JUMP  速度偏低，勉强飞过断口"), FColor(255, 179, 107)); }
		else Feedback(TEXT("JUMP  冲出破口"));
		if (Synth) Synth->Whoosh();
	}
	if (bJumping)
	{
		const float u = FMath::Clamp((NewSm - JumpS) / (JumpE - JumpS), 0.f, 1.f);
		Alt = 4.f * 3.2f * u * (1.f - u); L *= 1.f - FMath::Min(1.f, Dt * 3.f);
		if (u >= 1.f) { bJumping = false; Alt = 0.f; Feedback(TEXT("LANDED  落地，进入城市")); if (Synth) Synth->Land(1.f); }
	}
	if (!bGrounded) { Vy -= 18.f * Dt; Alt += Vy * Dt; }

	Speed = Sp * 100.f; Lat = L * 100.f; S = NewSm * 100.f;
	LatVel = Steer * 620.f;
	if (!bGrounded && Alt < -9.f) { Respawn(); }

	// ---- low beams: judged where the rider's head meets the beam's front face
	for (FBeam& B : Beams)
	{
		const float Face = B.S - BeamFace;
		if (B.bDone || !(Prev < Face && S / 100.f >= Face)) continue;
		B.bDone = true;
		if (!B.bPractice) ++LeapTotal;
		const bool bAir = LeapT >= 0.f;
		if (bAir && 0.45f + LeapHeight() > BeamTop)
		{
			if (!B.bPractice) ++Leaps;
			Feedback(B.bPractice ? TEXT("CLEAR  练习成功：就是这个时机") : TEXT("CLEAR  离车越障成功"));
			if (Synth) Synth->Tone(660.f, 1320.f, 0.25f, 0.18f, UStrataSynth::Triangle);
			continue;
		}
		const float Since = RaceTime - LastLeap;
		const FString Why = bAir ? TEXT("LATE  离车太晚") : (Since < LeapDur + 1.5f ? TEXT("EARLY  离车太早，已经落回座位") : TEXT("MISSED  没有离车"));
		// the beam is solid: the bike stops with the rider against it, the rider is thrown back, then ducks under
		S = Face * 100.f; Speed = 0.f; bCrash = true; CrashTime = 1.f; CrashBeam = B.S; LeapT = -1.f; CrashT = 1.1f;
		if (Synth) Synth->Hit();
		if (B.bPractice) { Feedback(Why + TEXT("。练习梁不扣分，下一道是真的"), FColor(127, 227, 255)); continue; }
		++Hits; Penalty += 2.f;
		Feedback(Why + TEXT("，撞上低梁"), FColor(255, 46, 99));
		if (Combat) Combat->Damage(12.f, TEXT("beam"));
	}
	const float NewSmB = S / 100.f;
	(void)NewSmB;

	// ---- checkpoints, sections, finish
	for (int32 i = 0; i < UE_ARRAY_COUNT(Checkpoints); ++i)
		if (i > Check && Prev < Checkpoints[i] && NewSm >= Checkpoints[i])
		{ Check = i; CheckS = Checkpoints[i] * 100.f; Feedback(FString::Printf(TEXT("CHECKPOINT %d / %d"), i + 1, (int32)UE_ARRAY_COUNT(Checkpoints)), FColor(150, 235, 255)); if (Synth) Synth->Checkpoint(); }
	const int32 Sec = SectionAt(NewSm);
	if (Sec != Section) { Section = Sec; if (RaceTime > 1.f) Feedback(Sections[Sec].Name, FColor(150, 235, 255)); }
	if (!bOutro) RaceTime += Dt;
	if (!bOutro && NewSm >= Finish) { if (Synth) { Synth->Checkpoint(); Synth->Tone(1760.f, 1760.f, 0.5f, 0.16f, UStrataSynth::Triangle, 0.25f); } bFinished = true; LastLap = RaceTime + Penalty; Feedback(FString::Printf(TEXT("FINISH  %.1f s  (+%.0f s)"), RaceTime, Penalty)); }
	if (bOutro && (Sp < 0.6f || NewSm >= Stop - 1.f)) { Speed = 0.f; bStopped = true; }

	Lean = FMath::FInterpTo(Lean, -(Steer * 0.32f + Drift * 0.05f) * 57.3f, Dt, 8.f);
	WheelAngle = FMath::Fmod(WheelAngle + FMath::RadiansToDegrees(Speed * Dt / WheelRadius), 360.f);
	Bob += Dt * (2.f + Speed / 900.f);
	Place(Dt);
	if (bJumping)   // nose up on take-off, down on landing
	{
		const float u = FMath::Clamp((NewSm - JumpS) / (JumpE - JumpS), 0.f, 1.f);
		AddActorLocalRotation(FRotator(FMath::RadiansToDegrees(0.22f * (1.f - 2.f * u)), 0.f, 0.f));
	}

	// camera rises over the beams (web pose(): bump near the camera's own progress)
	{
		const float CamS = S / 100.f - 5.6f;
		float Bump = 0.f;
		for (const FBeam& B : Beams) Bump = FMath::Max(Bump, 1.f - FMath::SmoothStep(1.5f, 8.f, FMath::Abs(CamS - B.S)));
		CamBump += (Bump - CamBump) * (1.f - FMath::Exp(-Dt * (Bump > 0.f ? 10.f : 5.f)));
		Arm->SocketOffset = FVector(0.f, 0.f, 118.f + CamBump * 115.f + (!bGrounded ? 100.f : 0.f) + LeapHeight() * 60.f);   // follows the rider up in a leap
	}
	Prompt.Reset(); bPromptWin = false;
	{
		const FBeam* Next = nullptr;
		for (const FBeam& B : Beams) if (!B.bDone && B.S - BeamFace > S / 100.f) { Next = &B; break; }
		const float D = Next ? Next->S - BeamFace - S / 100.f : 99.f;
		if (Next && D < 50.f && !bOutro)
		{
			// seconds after take-off during which the shins are above the beam top
			const float Need = (BeamTop - 0.45f) / LeapPeak, Disc = FMath::Sqrt(FMath::Max(0.f, 1.f - Need));
			const float Sp2 = Speed / 100.f, Lo = Sp2 * (1.f - Disc) / 2.f * LeapDur, Hi = Sp2 * (1.f + Disc) / 2.f * LeapDur;
			const bool bWin = D >= Lo && D <= Hi;
			Prompt = FString::Printf(TEXT("%s   %4.1f m   %s"), bWin ? TEXT(">>> LEAP NOW <<<") : (Next->bPractice ? TEXT("PRACTICE") : TEXT("LEAP")), D,
				Next->bPractice ? TEXT("练习梁：进入窗口时按空格离车，失败不扣分") : TEXT("低梁将至：按空格离车"));
			bPromptWin = bWin;
			if (bWin && !bLeapWinBeeped && Synth) { Synth->Beep(true); bLeapWinBeeped = true; }
			if (!bWin && D > 20.f) bLeapWinBeeped = false;
		}
	}
	BannerT -= Dt;
	if (Synth)
	{
		EStrataSurface Surf = EStrataSurface::Road;
		if (!bGrounded || bJumping || LeapT >= 0.f) Surf = EStrataSurface::Air;
		else if (NewSm < 288.f) Surf = EStrataSurface::Water;
		else if (NewSm >= AssistS && NewSm < AssistE) Surf = EStrataSurface::Bone;
		else if (NewSm < 1174.f) Surf = EStrataSurface::Sand;
		else if (NewSm < JumpS) Surf = EStrataSurface::Pipe;
		const float Thr = !bOutro ? (bUp || bBoost ? 1.f : bDown ? 0.f : 0.55f) : 0.f;
		Synth->UpdateBike(Dt, Speed / 100.f, Thr, Surf, Scrape > 0.f, !bStopped);
	}
	// flyers, gun, hull (the HUD draws the status line, banner, prompt and result)
	if (Combat) Combat->Update(Dt, !bOutro);
}

// ====================================================================== rider figure: racing leathers, real size
// Rigid parts from mapwork/rider.mjs (/Game/Realms/Rider), placed between joints in pawn space (cm, X forward,
// Y right, Z up; the ground under the wheels is Z = 0). Arms and legs are solved with a two-bone IK onto the
// clip-on grips and the footpegs of the V01 (grips X 51 Z 62, seat top about Z 76, wheels r 33 at X ±87).
namespace
{
	namespace RiderJ
	{
		const FVector Pelvis(-30.f, 0.f, 84.f), Shoulders(11.f, 0.f, 116.f), Head(27.f, 0.f, 131.f);
		const FVector Shoulder(9.f, 19.f, 114.f), Grip(51.f, 30.f, 62.f), Hip(-28.f, 11.f, 82.f), Ankle(-18.f, 17.f, 33.f);
		const FVector Neck(12.f, 0.f, 124.f);                     // scarf anchor, behind the helmet
		constexpr float Torso = 52.f, Upper = 30.f, Fore = 31.f, Thigh = 43.f, Shin = 42.f, HeadPitch = -8.f;
	}
	FVector RiderSide(const FVector& V, float s) { return FVector(V.X, V.Y * s, V.Z); }
	/** two-bone IK: the middle joint between A and C, bent towards Pole */
	FVector SolveIK(const FVector& A, const FVector& C, float La, float Lb, const FVector& Pole)
	{
		const FVector D = C - A; const float Dist = FMath::Min(D.Size(), La + Lb - 0.1f); const FVector U = D.GetSafeNormal();
		const float X = (La * La - Lb * Lb + Dist * Dist) / (2.f * Dist), H = FMath::Sqrt(FMath::Max(0.f, La * La - X * X));
		const FVector P = (Pole - U * FVector::DotProduct(Pole, U)).GetSafeNormal();
		return A + U * X + P * H;
	}
}

void ARiverRider::BuildRider()
{
	auto Mesh = [](const TCHAR* N) { return LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("/Game/Realms/Rider/rider_ue/StaticMeshes/%s.%s"), N, N)); };
	UStaticMesh* MTorso = Mesh(TEXT("Rider_Torso")); UStaticMesh* MHelmet = Mesh(TEXT("Rider_Helmet"));
	UStaticMesh* MUpper = Mesh(TEXT("Rider_UpperArm")); UStaticMesh* MFore = Mesh(TEXT("Rider_Forearm"));
	UStaticMesh* MThigh = Mesh(TEXT("Rider_Thigh")); UStaticMesh* MShin = Mesh(TEXT("Rider_Shin")); UStaticMesh* MBoot = Mesh(TEXT("Rider_Boot"));
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	UMaterialInterface* Body = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Realms/Materials/M_EnemyBody.M_EnemyBody"));
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (!MTorso || !MHelmet || !MUpper || !MFore || !MThigh || !MShin || !MBoot || !Body || !Cube || !Base)
	{
		UE_LOG(LogTemp, Warning, TEXT("[STRATA] rider meshes missing (run ue_rider.py)"));
		return;
	}
	auto Lit = [this, Body](const FLinearColor& Tint, float UseVC, float Metal, float Rough)
	{
		UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(Body, this);
		M->SetVectorParameterValue(TEXT("Tint"), Tint); M->SetScalarParameterValue(TEXT("UseVC"), UseVC);
		M->SetScalarParameterValue(TEXT("Metal"), Metal); M->SetScalarParameterValue(TEXT("Rough"), Rough); M->SetScalarParameterValue(TEXT("Flash"), 0.f);
		return M;
	};
	SuitMat = Lit(FLinearColor::White, 1.f, 0.f, 0.42f);           // leathers (colours in the vertex colours)
	DarkMat = Lit(FLinearColor(0.03f, 0.03f, 0.035f), 0.f, 0.1f, 0.55f);
	UMaterialInstanceDynamic* HelmetMat = Lit(FLinearColor::White, 1.f, 0.05f, 0.12f);
	UMaterialInstanceDynamic* VisorMat = Lit(FLinearColor(0.02f, 0.02f, 0.03f), 0.f, 0.9f, 0.05f);
	ScarfMat = UMaterialInstanceDynamic::Create(Base, this); ScarfMat->SetVectorParameterValue(TEXT("Color"), FLinearColor(FColor::FromHex(TEXT("ff5a1f"))));

	RiderBody = NewObject<USceneComponent>(this, TEXT("RiderBody"));
	RiderBody->SetupAttachment(BikeMount);
	RiderBody->RegisterComponent();

	// the race-driver model (A0103: skinned, real size, posed on the V01 and that pose baked in as its rest pose by
	// rider_racer_prep.py; pawn frame, so it sits at the RiderBody origin). Falls back to the built-in parts.
	USkeletalMesh* Racer = nullptr;
	for (const TCHAR* P : { TEXT("/Game/Realms/Rider/Racer/rider_racer/SkeletalMeshes/Rider.Rider"), TEXT("/Game/Realms/Rider/Racer/SkeletalMeshes/Rider.Rider"), TEXT("/Game/Realms/Rider/Racer/Rider.Rider") })
		if (!Racer && FPackageName::DoesPackageExist(FString(P).LeftChop(6))) Racer = LoadObject<USkeletalMesh>(nullptr, P);
	if (Racer)
	{
		// poseable, so the arms and legs can be posed at runtime (hands on the grips, spread wide in a leap)
		UPoseableMeshComponent* SK = NewObject<UPoseableMeshComponent>(this, TEXT("RacerMesh"));
		SK->SetSkinnedAssetAndUpdate(Racer, false);
		SK->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		SK->SetupAttachment(RiderBody);
		// a little under real size, scaled about the seat so the rider stays sat on it
		SK->SetRelativeLocation(RacerPose::Pivot * (1.f - RacerPose::Scale));
		SK->SetRelativeScale3D(FVector(RacerPose::Scale));
		SK->SetBoundsScale(2.5f);
		SK->RegisterComponent();
		RacerMesh = SK;
		// colours until the model's own texture set is in: white suit, orange belt, black gloves and boots, gloss helmet
		UMaterialInstanceDynamic* Belt = Lit(FLinearColor(FColor::FromHex(TEXT("ff5a1f"))), 0.f, 0.f, 0.5f);
		UMaterialInstanceDynamic* Carbon = Lit(FLinearColor(0.025f, 0.025f, 0.03f), 0.f, 0.4f, 0.3f);
		UMaterialInstanceDynamic* Chrome = Lit(FLinearColor(0.6f, 0.6f, 0.62f), 0.f, 1.f, 0.08f);
		UMaterialInstanceDynamic* Leather = Lit(FLinearColor(0.85f, 0.85f, 0.83f), 0.f, 0.f, 0.48f);
		UMaterialInstanceDynamic* Shell = Lit(FLinearColor(0.02f, 0.02f, 0.022f), 0.f, 0.1f, 0.12f);
		const TArray<FName> Slots = SK->GetMaterialSlotNames();
		for (int32 k = 0; k < Slots.Num(); ++k)
		{
			const FString N = Slots[k].ToString().ToLower();
			UMaterialInterface* M = Leather;
			if (N.Contains(TEXT("visior"))) M = VisorMat;
			else if (N.Contains(TEXT("helmet"))) M = Shell;
			else if (N.Contains(TEXT("owiewki"))) M = Chrome;
			else if (N.Contains(TEXT("hans")) || N.Contains(TEXT("fabric"))) M = Carbon;
			else if (N.Contains(TEXT("belt"))) M = Belt;
			else if (N.Contains(TEXT("shoes")) || N.Contains(TEXT("default"))) M = DarkMat;
			// the model's own texture set (ue_racer_tex.py), where it has been imported
			const TCHAR* Set = N.Contains(TEXT("suit_top")) ? TEXT("suit_top") : N.Contains(TEXT("suit_bottom")) ? TEXT("suit_bottom") : N.Contains(TEXT("belt")) ? TEXT("belt")
				: N.Contains(TEXT("shoes")) ? TEXT("shoes") : N.Contains(TEXT("default")) ? TEXT("gloves") : N.Contains(TEXT("helmet")) ? TEXT("helmet")
				: N.Contains(TEXT("hans")) ? TEXT("hans") : N.Contains(TEXT("fabric")) ? TEXT("pads") : nullptr;
			if (Set)
			{
				const FString MIPath = FString::Printf(TEXT("/Game/Realms/Rider/Racer/Mat/MI_Racer_%s.MI_Racer_%s"), Set, Set);
				if (FPackageName::DoesPackageExist(MIPath.Left(MIPath.Find(TEXT(".")))))
					if (UMaterialInterface* Tex = LoadObject<UMaterialInterface>(nullptr, *MIPath)) M = UMaterialInstanceDynamic::Create(Tex, this);
			}
			SK->SetMaterial(k, M);
		}
		UE_LOG(LogTemp, Display, TEXT("[STRATA] rider: race-driver model %s (%d slots)"), *Racer->GetPathName(), Slots.Num());
	}
	auto Part = [&](UStaticMesh* M, const FVector& Loc, const FRotator& Rot, const FVector& Scale)
	{
		UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this);
		C->SetStaticMesh(M);
		const TArray<FName> Slots = C->GetMaterialSlotNames();
		for (int32 k = 0; k < Slots.Num(); ++k)
		{
			const FString N = Slots[k].ToString();
			C->SetMaterial(k, N.Contains(TEXT("Visor")) ? VisorMat : N.Contains(TEXT("Helmet")) ? HelmetMat : N.Contains(TEXT("Dark")) ? (UMaterialInterface*)DarkMat : (UMaterialInterface*)SuitMat);
		}
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetupAttachment(RiderBody);
		C->SetRelativeTransform(FTransform(Rot, Loc, Scale));
		C->RegisterComponent();
		RiderParts.Add(C);
		return C;
	};
	// a limb mesh runs along +Z from A, stretched to reach B; its outer face (+Y) turned towards Outer
	auto Limb = [&](UStaticMesh* M, const FVector& A, const FVector& B, float Design, const FVector& Outer)
	{
		Part(M, A, FRotationMatrix::MakeFromZY(B - A, Outer).Rotator(), FVector(1.f, 1.f, (B - A).Size() / Design));
	};
	using namespace RiderJ;
	if (!Racer) {
	Part(MTorso, Pelvis, FRotationMatrix::MakeFromZX(Shoulders - Pelvis, FVector::ForwardVector).Rotator(), FVector(1.f, 1.f, (Shoulders - Pelvis).Size() / Torso));
	Part(MHelmet, Head, FRotator(HeadPitch, 0.f, 0.f), FVector::OneVector);
	for (const float s : { -1.f, 1.f })
	{
		const FVector Out(0.f, s, 0.f);
		const FVector Sp = RiderSide(Shoulder, s), Gp = RiderSide(Grip, s);
		const FVector Ep = SolveIK(Sp, Gp, Upper, Fore, FVector(-0.2f, s, -0.8f));
		Limb(MUpper, Sp, Ep, Upper, Out); Limb(MFore, Ep, Gp, Fore, Out);
		const FVector H = RiderSide(Hip, s), A = RiderSide(Ankle, s);
		const FVector K = SolveIK(H, A, Thigh, Shin, FVector(1.f, s * 0.6f, 0.3f));
		Limb(MThigh, H, K, Thigh, Out); Limb(MShin, K, A, Shin, Out);
		Part(MBoot, A, FRotator(-11.f, 0.f, 0.f), FVector::OneVector);
	}
	}
	// scarf: a short ribbon from the neck, simulated in world space (verlet chain); the race driver goes without
	if (!Racer)
	for (int32 i = 0; i < 8; ++i)
	{
		UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this);
		C->SetStaticMesh(Cube); C->SetMaterial(0, ScarfMat);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetCastShadow(true);
		C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true); C->SetUsingAbsoluteScale(true);
		C->SetupAttachment(Root);
		C->RegisterComponent();
		ScarfParts.Add(C);
	}
	ScarfP.SetNum(9); ScarfPrev.SetNum(9);
	bScarfInit = false;
}

// Runtime pose of the race-driver model. Rest pose = sat on the bike (baked in Blender). Each frame the arms and legs
// are put on the grips / pegs with two-bone IK (the model is scaled down, so they would fall short otherwise), the
// spine leans in as far as it needs to, and in a leap the rider tucks up (knees to chest, hands out for balance).
namespace RacerPose
{
	static int32 Bone(const FReferenceSkeleton& R, const TCHAR* Name)
	{
		auto Key = [](const FString& In) { FString O; for (TCHAR c : In.ToLower()) if (FChar::IsAlnum(c)) O.AppendChar(c); return O; };
		const FString K = Key(Name);
		for (int32 i = 0; i < R.GetNum(); ++i) if (Key(R.GetBoneName(i).ToString()) == K) return i;
		return INDEX_NONE;
	}

	static void Apply(UPoseableMeshComponent* PM, float Fly)
	{
		USkinnedAsset* Asset = PM ? PM->GetSkinnedAsset() : nullptr;
		if (!Asset) return;
		const FReferenceSkeleton& R = Asset->GetRefSkeleton();
		const int32 N = R.GetNum();
		if (PM->BoneSpaceTransforms.Num() != N) return;
		TArray<FTransform> Local = R.GetRefBonePose();
		TArray<FTransform> CS; CS.SetNum(N);
		auto FK = [&](int32 From) { for (int32 i = From; i < N; ++i) { const int32 P = R.GetParentIndex(i); CS[i] = P == INDEX_NONE ? Local[i] : Local[i] * CS[P]; } };
		FK(0);
		auto Rot = [&](int32 i, const FQuat& Q)
		{
			if (i == INDEX_NONE) return;
			CS[i].SetRotation((Q * CS[i].GetRotation()).GetNormalized());
			const int32 P = R.GetParentIndex(i);
			Local[i] = P == INDEX_NONE ? CS[i] : CS[i].GetRelativeTransform(CS[P]);
			FK(i + 1);
		};
		auto Aim = [&](int32 i, int32 c, const FVector& Dir, float W)
		{
			if (i == INDEX_NONE || c == INDEX_NONE || W <= 0.f) return;
			const FVector Cur = (CS[c].GetLocation() - CS[i].GetLocation()).GetSafeNormal();
			Rot(i, FQuat::Slerp(FQuat::Identity, FQuat::FindBetweenNormals(Cur, Dir.GetSafeNormal()), W));
		};
		auto TwoBone = [&](int32 u, int32 m, int32 e, const FVector& T, const FVector& Pole)
		{
			if (u == INDEX_NONE || m == INDEX_NONE || e == INDEX_NONE) return;
			const FVector A = CS[u].GetLocation();
			const float a = (CS[m].GetLocation() - A).Size(), b = (CS[e].GetLocation() - CS[m].GetLocation()).Size();
			FVector D = T - A; const float d = FMath::Clamp((float)D.Size(), FMath::Abs(a - b) + 0.5f, (a + b) * 0.999f); D = D.GetSafeNormal();
			FVector Pv = Pole - A; Pv -= D * FVector::DotProduct(Pv, D); Pv = Pv.GetSafeNormal();
			const float x = (a * a - b * b + d * d) / (2.f * d), h = FMath::Sqrt(FMath::Max(0.f, a * a - x * x));
			Aim(u, m, D * x + Pv * h, 1.f);
			Aim(m, e, A + D * d - CS[m].GetLocation(), 1.f);
		};
		// pawn-frame (RiderBody) points into mesh space
		const FVector L = Pivot * (1.f - Scale);
		auto M = [&](const FVector& B) { return (B - L) / Scale; };

		const int32 Spine = Bone(R, TEXT("spine1")), Neck = Bone(R, TEXT("neck")), Head = Bone(R, TEXT("head"));
		const float W = FMath::Clamp(Fly, 0.f, 1.f);
		struct FLimb { int32 U, Mi, E, F; };
		FLimb Arm[2], Leg[2]; float Side[2];
		const TCHAR* Sfx[2] = { TEXT("L"), TEXT("R") };
		for (int32 k = 0; k < 2; ++k)
		{
			Arm[k] = { Bone(R, *FString::Printf(TEXT("biceps.%s"), Sfx[k])), Bone(R, *FString::Printf(TEXT("forearm.%s"), Sfx[k])), Bone(R, *FString::Printf(TEXT("hand.%s"), Sfx[k])), INDEX_NONE };
			Leg[k] = { Bone(R, *FString::Printf(TEXT("hip.%s"), Sfx[k])), Bone(R, *FString::Printf(TEXT("shin.%s"), Sfx[k])), Bone(R, *FString::Printf(TEXT("foot.%s"), Sfx[k])), Bone(R, *FString::Printf(TEXT("toe.001.%s"), Sfx[k])) };
			Side[k] = Arm[k].U != INDEX_NONE && CS[Arm[k].U].GetLocation().Y < 0.f ? -1.f : 1.f;
		}
		const FVector NeckDir0 = Neck != INDEX_NONE && Head != INDEX_NONE ? CS[Head].GetLocation() - CS[Neck].GetLocation() : FVector::UpVector;

		// lean the spine in until both wrists can reach the grips
		if (Spine != INDEX_NONE && Arm[0].U != INDEX_NONE && Arm[1].U != INDEX_NONE && W < 1.f)
		{
			const FVector P = CS[Spine].GetLocation();
			const FVector V = (CS[Arm[0].U].GetLocation() + CS[Arm[1].U].GetLocation()) * 0.5f - P;
			auto Bend = [&](const FVector& X, float Bt) { const FVector Q = X - P; return P + FVector(Q.X * FMath::Cos(Bt) + Q.Z * FMath::Sin(Bt), Q.Y, -Q.X * FMath::Sin(Bt) + Q.Z * FMath::Cos(Bt)); };
			float Beta = 0.f;
			for (; Beta < FMath::DegreesToRadians(40.f); Beta += FMath::DegreesToRadians(2.f))
			{
				bool Ok = true;
				for (int32 k = 0; k < 2; ++k)
				{
					const FLimb& A = Arm[k];
					const float Reach = (CS[A.Mi].GetLocation() - CS[A.U].GetLocation()).Size() + (CS[A.E].GetLocation() - CS[A.Mi].GetLocation()).Size();
					if ((Bend(CS[A.U].GetLocation(), Beta) - M(FVector(Grip.X, Side[k] * Grip.Y, Grip.Z))).Size() > Reach * 0.97f) Ok = false;
				}
				if (Ok) break;
			}
			const FVector V2 = Bend(P + V, Beta) - P;
			Rot(Spine, FQuat::Slerp(FQuat::Identity, FQuat::FindBetweenNormals(V.GetSafeNormal(), V2.GetSafeNormal()), 1.f - W));
			Aim(Neck, Head, NeckDir0, 1.f - W);     // keep looking down the road
		}
		for (int32 k = 0; k < 2; ++k)
		{
			const float s = Side[k];
			const FLimb& A = Arm[k];
			if (A.U != INDEX_NONE)
			{
				// in the air: hands come off the bars, held out in front for balance, elbows bent and out
				const FVector T = FMath::Lerp(M(FVector(Grip.X, s * Grip.Y, Grip.Z)), M(FVector(26.f, s * 36.f, 92.f)), W);
				const FVector Pole = FMath::Lerp(M(FVector(-10.f, s * 70.f, 60.f)), M(FVector(-20.f, s * 80.f, 70.f)), W);
				TwoBone(A.U, A.Mi, A.E, T, Pole);
			}
			const FLimb& G = Leg[k];
			if (G.U != INDEX_NONE)
			{
				// in the air: knees tucked up towards the chest, feet drawn in under the seat
				const FVector T = FMath::Lerp(M(FVector(Ankle.X, s * Ankle.Y, Ankle.Z)), M(FVector(-36.f, s * 15.f, 54.f)), W);
				const FVector Pole = FMath::Lerp(M(FVector(90.f, s * 35.f, 70.f)), M(FVector(90.f, s * 30.f, 130.f)), W);
				TwoBone(G.U, G.Mi, G.E, T, Pole);
			}
		}
		PM->BoneSpaceTransforms = Local;
		PM->MarkRefreshTransformDirty();
	}
}

void ARiverRider::UpdateRider(float Dt)
{
	if (!RiderBody) return;
	RiderClock += Dt;
	if (LeapT >= 0.f) { LeapT += Dt; if (LeapT >= LeapDur) { LeapT = -1.f; if (Synth) Synth->Land(0.5f); } }
	const float p = LeapT >= 0.f ? LeapT / LeapDur : 0.f;
	const float Arc = LeapT >= 0.f ? FMath::Sin(p * PI) : 0.f;
	float Up = LeapHeight() * 100.f, Fwd = Arc * 30.f, PitchRad = -Arc * 0.45f;    // leaning forward over the bars
	if (CrashT > 0.f)    // knocked back by the beam, then recovering
	{
		CrashT = FMath::Max(0.f, CrashT - Dt);
		const float k = FMath::Sin(FMath::Min(1.f, CrashT / 1.1f) * PI);
		PitchRad += 0.8f * k; Fwd -= 32.f * k; Up += 8.f * k;
	}
	Up -= 34.f * Duck; PitchRad -= 0.45f * Duck; Fwd += 10.f * Duck;      // ducking under the beam
	// tucked jump while in the air: knees up and hands off the bars over the take-off, legs reaching back down for the pegs before touch-down
	const float Fly = LeapT >= 0.f ? FMath::SmoothStep(0.f, 1.f, FMath::Min(p / 0.2f, (1.f - p) / 0.3f)) : 0.f;
	PitchRad = FMath::Lerp(PitchRad, -0.08f, Fly);
	if (RacerMesh) RacerPose::Apply(RacerMesh, Fly);
	RiderBody->SetRelativeLocationAndRotation(FVector(Fwd, 0.f, Up), FRotator(FMath::RadiansToDegrees(PitchRad), 0.f, Lean * 0.3f));   // leans a little further into the turn than the bike

	if (ScarfParts.Num() == 0) return;
	// scarf: anchored at the neck, blown back by the ride
	const FVector Pos = GetActorLocation();
	FVector Vel = Dt > 1e-4f ? (Pos - PrevPos) / Dt / 100.f : FVector::ZeroVector;     // m/s
	PrevPos = Pos;
	if (Vel.SizeSquared() < 1.f || Vel.Size() > 200.f) Vel = GetActorForwardVector() * 1.6f;
	const FVector Anchor = RiderBody->GetComponentTransform().TransformPosition(RiderParts.Num() ? RiderJ::Neck : FVector(14.f, 0.f, 117.f)) / 100.f;   // m
	const int32 N = ScarfP.Num();
	if (!bScarfInit) { for (int32 i = 0; i < N; ++i) { ScarfP[i] = Anchor - Vel.GetSafeNormal() * (i * 0.1f); ScarfPrev[i] = ScarfP[i]; } bScarfInit = true; }
	const FVector Wind = -0.9f * Vel + FVector(FMath::Sin(RiderClock * 13.f) * 1.2f, 0.f, 0.5f);
	ScarfP[0] = Anchor;
	for (int32 i = 1; i < N; ++i)
	{
		FVector& Q = ScarfP[i];
		const FVector V = Q - ScarfPrev[i];
		ScarfPrev[i] = Q;
		Q += V * 0.86f + (Wind - Vel) * (Dt * Dt) + FVector(0.f, 0.f, -2.f * Dt * Dt);
	}
	for (int32 It = 0; It < 3; ++It)
		for (int32 i = 1; i < N; ++i)
		{
			const FVector D = ScarfP[i] - ScarfP[i - 1];
			ScarfP[i] = ScarfP[i - 1] + D.GetSafeNormal() * 0.1f;
		}
	for (int32 i = 0; i < ScarfParts.Num() && i + 1 < N; ++i)
	{
		const FVector A = ScarfP[i] * 100.f, B = ScarfP[i + 1] * 100.f, D = B - A;
		const float W = 2.f * 0.06f * (1.f - i / (float)N * 0.4f) * 100.f;
		const FRotator R = FRotationMatrix::MakeFromXZ(D.GetSafeNormal(), FVector::UpVector).Rotator();
		ScarfParts[i]->SetWorldLocationAndRotation((A + B) * 0.5f, R);
		ScarfParts[i]->SetWorldScale3D(FVector(FMath::Max(D.Size(), 1.f) / 100.f, 0.012f, W / 100.f));
	}
}
