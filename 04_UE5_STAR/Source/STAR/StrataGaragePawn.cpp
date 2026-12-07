#include "StrataGaragePawn.h"
#include "SStrataGarageUI.h"
#include "StrataLiveryComponent.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "GameFramework/PlayerController.h"
#include "Engine/GameViewportClient.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialInterface.h"
#include "Components/PrimitiveComponent.h"
#include "Widgets/SWeakWidget.h"
#include "Misc/Paths.h"
#include "StrataPaint.h"
#include "CollisionQueryParams.h"
#include "Engine/Canvas.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Kismet/KismetRenderingLibrary.h"
#include "MediaPlayer.h"
#include "MediaTexture.h"
#include "MediaCaptureSupport.h"
#include "TextureResource.h"
#include "StrataWipe.h"
#include "StrataHands.h"
#include "SStrataHandOverlay.h"
#include "Widgets/SViewport.h"
#include "Framework/Application/SlateApplication.h"
#include "EngineUtils.h"
#include "Engine/DirectionalLight.h"
#include "Engine/RectLight.h"
#include "Engine/SkyLight.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/StaticMesh.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/RectLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"


// =====================================================================================================================
// Hand control in the garage (web pointer.js PointerHub): the tracker page (StrataHands) sends the cursor hand and the
// second hand. The cursor hand drives the real mouse, so the Slate UI and the garage's own mouse handling work as with
// a mouse: thumb-index pinch = left button (click, paint, drag), fist = right-button drag at the palm (rotate the bike),
// both hands pinching = wheel (zoom). An open palm held still opens the radial menu at the palm centre; its items follow
// the tool; pinch picks, a fist (or moving well away) closes it. The state belongs to the pawn (HandState).
struct FStrataGarageHandState
{
	bool bWasOn = false;
	bool bDown = false, bGrab = false, bTwo = false, bPinchPrev = false, bActive = false;
	float TwoDist = 0.f, Charge = 0.f, LostT = 0.f;
	FVector2D LastAbs = FVector2D::ZeroVector, PalmPrev = FVector2D(-1.0, -1.0);
	TWeakObjectPtr<UStrataHandsSubsystem> Hands;
	/** what the overlay widget draws, filled every frame */
	TSharedRef<FStrataHandOverlay> Data = MakeShared<FStrataHandOverlay>();
	TSharedPtr<SStrataHandOverlay> Overlay;
	TWeakObjectPtr<UGameViewportClient> VC;
};

namespace GarageHand
{
	using FState = FStrataGarageHandState;

	static void SendMove(FState& G, const FVector2D& Abs)
	{
		FSlateApplication& A = FSlateApplication::Get();
		A.SetCursorPos(Abs);
		FPointerEvent E(FSlateApplicationBase::CursorUserIndex, FSlateApplicationBase::CursorPointerIndex, Abs, G.LastAbs, A.GetPressedMouseButtons(), EKeys::Invalid, 0.f, A.GetModifierKeys());
		A.ProcessMouseMoveEvent(E);
		G.LastAbs = Abs;
	}
	static void SendButton(const FVector2D& Abs, const FKey& Key, bool bPress)
	{
		FSlateApplication& A = FSlateApplication::Get();
		TSet<FKey> Pressed = A.GetPressedMouseButtons();
		if (bPress) Pressed.Add(Key); else Pressed.Remove(Key);
		FPointerEvent E(FSlateApplicationBase::CursorUserIndex, FSlateApplicationBase::CursorPointerIndex, Abs, Abs, Pressed, Key, 0.f, A.GetModifierKeys());
		if (bPress) A.ProcessMouseButtonDownEvent(nullptr, E); else A.ProcessMouseButtonUpEvent(E);
	}
	static void SendWheel(const FVector2D& Abs, float Delta)
	{
		FSlateApplication& A = FSlateApplication::Get();
		FPointerEvent E(FSlateApplicationBase::CursorUserIndex, FSlateApplicationBase::CursorPointerIndex, Abs, Abs, A.GetPressedMouseButtons(), EKeys::MouseWheelAxis, Delta, A.GetModifierKeys());
		A.ProcessMouseWheelOrGestureEvent(E, nullptr);
	}
	/** let go of everything the hand holds (hand lost, radial opened, switched off) */
	static void ReleaseAll(FState& G)
	{
		if (G.bDown) { SendButton(G.LastAbs, EKeys::LeftMouseButton, false); G.bDown = false; }
		if (G.bGrab) { SendButton(G.LastAbs, EKeys::RightMouseButton, false); G.bGrab = false; }
		G.bTwo = false;
	}

	static void Setup(FState& G, AStrataGaragePawn* Pawn)
	{
		G.Hands = UStrataHandsSubsystem::Get(Pawn);
		if (UGameViewportClient* VC = Pawn->GetWorld()->GetGameViewport())
		{
			G.VC = VC;
			G.Overlay = SNew(SStrataHandOverlay).Data(G.Data);
			VC->AddViewportWidgetContent(G.Overlay.ToSharedRef(), 40);
		}
	}
	static void Teardown(FState& G)
	{
		ReleaseAll(G);
		if (G.Overlay.IsValid() && G.VC.IsValid()) G.VC->RemoveViewportWidgetContent(G.Overlay.ToSharedRef());
		G.Overlay.Reset();
		if (UStrataHandsSubsystem* H = G.Hands.Get()) H->bWantVideo = false;
	}

	// ---- radial menu ("圆盘选区"): items by tool
	static const TCHAR* ZoneEn[5] = { TEXT("L FAIRING"), TEXT("R FAIRING"), TEXT("TANK SPINE"), TEXT("RIM RINGS"), TEXT("TRIM") };
	static const TCHAR* ZoneCn[5] = { TEXT("左侧整流罩"), TEXT("右侧整流罩"), TEXT("油箱脊板"), TEXT("轮圈"), TEXT("橙色辅件") };

	static const TArray<FStrataScheme>& LabList(AStrataGaragePawn* P) { return P->PickSchemes.Num() ? P->PickSchemes : P->LabSchemes; }

	static FLinearColor Disp(const FColor& C) { return FLinearColor(C.R / 255.f, C.G / 255.f, C.B / 255.f, 1.f); }
	static FLinearColor ZoneSwatch(const FStrataZone& Z, const FLinearColor& Factory) { return Z.bHasColor ? Disp(Z.Color) : Factory; }

	/** fills the overlay's items for the current tool; false if there is nothing to offer */
	static bool BuildItems(AStrataGaragePawn* P, FStrataHandOverlay& O)
	{
		O.Items.Reset();
		const int32 Tool = P->GetTool();
		const FLinearColor Factory(0.55f, 0.62f, 0.62f, 1.f);
		auto Add = [&O](const FString& En, const FString& Cn, bool bSw, FLinearColor Sw, bool bOn) { FStrataRadialItem I; I.En = En; I.Cn = Cn; I.bSwatch = bSw; I.Swatch = Sw; I.bOn = bOn; O.Items.Add(I); };
		O.CentreEn = TEXT("CLOSE"); O.CentreCn = TEXT("关闭");
		if (Tool == 0)
		{
			O.Title = TEXT("SURFACES"); O.TitleCn = TEXT("选择部件");
			const FStrataLivery* Lv = P->Livery() ? &P->Livery()->Get() : nullptr;
			for (int32 i = 0; i < 5; ++i) Add(ZoneEn[i], ZoneCn[i], Lv != nullptr, Lv ? ZoneSwatch(Lv->Zones[i], Factory) : Factory, P->GetSelectedZone() == i);
			O.CentreEn = TEXT("FULL VIEW"); O.CentreCn = TEXT("整车视角");
		}
		else if (Tool == 1)
		{
			O.Title = TEXT("PAINT KIT"); O.TitleCn = TEXT("喷漆颜色");
			const auto& Inks = StrataPalette::Inks();
			for (int32 i = 0; i < Inks.Num(); ++i)
			{
				const bool bSolv = i == Inks.Num() - 1;
				Add(Inks[i].Value, bSolv ? TEXT("擦除") : TEXT(""), true, bSolv ? FLinearColor(0.85f, 0.85f, 0.84f, 1.f) : Disp(Inks[i].Key), bSolv ? P->IsErase() : (!P->IsErase() && P->Ink == i));
			}
		}
		else if (Tool == 2)
		{
			O.Title = TEXT("DECAL KIT"); O.TitleCn = TEXT("贴花图案");
			const TArray<FString>& Names = StrataPalette::DecalNames();
			for (int32 i = 0; i < Names.Num() && i < SStrataHandOverlay::MaxItems; ++i) Add(FString::Printf(TEXT("%02d"), i + 1), Names[i], false, FLinearColor::White, P->DecalKind == i);
		}
		else if (Tool == 3)
		{
			O.Title = TEXT("PRESETS"); O.TitleCn = TEXT("整车方案");
			for (const FStrataPreset& Pr : StrataPalette::Presets())
				if (O.Items.Num() < SStrataHandOverlay::MaxItems) Add(Pr.Name, Pr.Cn, true, Pr.Zones.Num() ? ZoneSwatch(Pr.Zones[0], Factory) : Factory, false);
		}
		else
		{
			O.Title = TEXT("COLOR LAB"); O.TitleCn = TEXT("配色方案");
			for (const FStrataScheme& S : LabList(P))
				if (O.Items.Num() < SStrataHandOverlay::MaxItems) Add(S.Name, S.Cn, true, S.Zones.Num() ? ZoneSwatch(S.Zones[0], Factory) : Factory, false);
			if (O.Items.Num() == 0) { P->Toast(TEXT("先上传图片或用摄像头取色，再用圆盘选方案")); return false; }
		}
		return O.Items.Num() > 0;
	}

	static void Pick(AStrataGaragePawn* P, int32 i)
	{
		const int32 Tool = P->GetTool();
		if (i == -1) { if (Tool == 0) P->ResetView(); return; }
		if (i < 0) return;
		if (Tool == 0) { P->SelectZone(i); P->Toast(FString::Printf(TEXT("%s  %s"), ZoneEn[i], ZoneCn[i])); }
		else if (Tool == 1) { P->SetInk(i); P->Toast(FString::Printf(TEXT("喷漆  %s"), *StrataPalette::Inks()[i].Value)); }
		else if (Tool == 2) { P->SetDecalKind(i); P->Toast(FString::Printf(TEXT("贴花  %s"), *StrataPalette::DecalNames()[i])); }
		else if (Tool == 3)
		{
			const FStrataPreset& Pr = StrataPalette::Presets()[i];
			if (UStrataLiverySubsystem* L = P->Livery())
			{
				L->Change([&Pr](FStrataLivery& Lv) { for (int32 k = 0; k < 5 && k < Pr.Zones.Num(); ++k) Lv.Zones[k] = Pr.Zones[k]; });
				P->Toast(FString::Printf(TEXT("%s  已应用"), *Pr.Name));
			}
		}
		else
		{
			const TArray<FStrataScheme>& List = LabList(P);
			if (List.IsValidIndex(i)) P->ApplyScheme(List[i], P->PickSchemes.Num() ? FString(TEXT("物品")) : P->LabSource);
		}
	}

	static void Tick(FState& G, AStrataGaragePawn* Pawn, float Dt)
	{
		FStrataHandOverlay& O = *G.Data;
		O.PickedT = FMath::Max(0.f, O.PickedT - Dt);
		UStrataHandsSubsystem* Comp = G.Hands.Get();
		static const FStrataGarageHands NoHands;
		const FStrataGarageHands& H = Comp ? Comp->Garage() : NoHands;
		// hand control on (START, H in the race, or the page started sending; also on arriving back from the race):
		// the camera window opens with it
		const bool bOn = Comp && Comp->IsOn();
		if (bOn && !G.bWasOn) Pawn->SetCamWinOpen(true);
		G.bWasOn = bOn;
		const bool bLive = Comp && Comp->IsLive() && !Pawn->IsRiding();
		TSharedPtr<SViewport> VW = G.VC.IsValid() ? G.VC->GetGameViewportWidget() : nullptr;
		if (!bLive || !VW.IsValid() || !H.P.bOn)
		{
			G.LostT += Dt;
			if (G.bActive && (G.LostT > 0.25f || !bLive))
			{
				ReleaseAll(G);
				G.bActive = false; G.Charge = 0.f; G.PalmPrev = FVector2D(-1.0, -1.0);
				O.bCursor = false; O.bRadial = false; O.Charge = 0.f;
			}
			return;
		}
		G.LostT = 0.f; G.bActive = true;
		const FGeometry& Geo = VW->GetCachedGeometry();
		const FVector2D LS = FVector2D(Geo.GetLocalSize());
		if (LS.X < 10.0 || LS.Y < 10.0) return;
		auto Abs = [&Geo, &LS](float X, float Y) { return FVector2D(Geo.LocalToAbsolute(FVector2D(FMath::Clamp(X, 0.f, 1.f) * LS.X, FMath::Clamp(Y, 0.f, 1.f) * LS.Y))); };
		const FStrataHandPt& P = H.P;
		const FVector2D Cur(P.X, P.Y), Palm(P.GX, P.GY);
		const FVector2D CurAbs = Abs(P.X, P.Y), PalmAbs = Abs(P.GX, P.GY);
		O.bCursor = true; O.Cursor = Cur; O.Palm = Palm; O.bPinch = P.bPinch; O.bGrab = P.bFist;

		// ---- radial menu open: pinch picks, fist / far away closes
		if (O.bRadial)
		{
			O.OpenT += Dt;
			const FVector2D D((Cur.X - O.Centre.X) * LS.X, (Cur.Y - O.Centre.Y) * LS.Y);
			const float R = (float)D.Size(), Rin = SStrataHandOverlay::R0(LS.Y), Rout = SStrataHandOverlay::R1(LS.Y);
			const int32 N = O.Items.Num();
			if (R < Rin) O.Hover = -1;
			else if (R < Rout * 1.35f)
			{
				float A = FMath::Atan2((float)D.X, (float)-D.Y);            // 0 = up, clockwise
				if (A < 0.f) A += 2.f * PI;
				O.Hover = FMath::RoundToInt(A / (2.f * PI / N)) % N;
			}
			else O.Hover = -2;
			if (P.bPinch && !G.bPinchPrev && O.OpenT > 0.2f)
			{
				const int32 Hv = O.Hover;
				O.bRadial = false; O.Picked = Hv; O.PickedT = 0.4f;
				Pick(Pawn, Hv);
			}
			else if (P.bFist || R > Rout * 2.4f) O.bRadial = false;
			G.bPinchPrev = P.bPinch;
			SendMove(G, CurAbs);
			G.Charge = 0.f; O.Charge = 0.f;
			return;
		}

		// ---- open palm held still -> radial menu at the palm
		const bool bOpenPalm = P.Gesture == TEXT("Open_Palm") && P.Score > 0.55f && !P.bPinch && !P.bFist;
		const float Speed = G.PalmPrev.X >= 0.0 ? (float)FVector2D::Distance(Palm, G.PalmPrev) / FMath::Max(Dt, 1e-3f) : 0.f;   // screens / s
		G.PalmPrev = Palm;
		if (bOpenPalm && !G.bDown && !G.bGrab && Speed < 0.45f) G.Charge += Dt / 0.6f;
		else G.Charge = FMath::Max(0.f, G.Charge - Dt * 3.f);
		O.Charge = FMath::Clamp(G.Charge, 0.f, 1.f);
		if (G.Charge >= 1.f)
		{
			G.Charge = 0.f; O.Charge = 0.f;
			if (BuildItems(Pawn, O))
			{
				ReleaseAll(G);
				// keep the whole disc on screen
				const float Rout = SStrataHandOverlay::R1(LS.Y) + 30.f;
				O.Centre = FVector2D(FMath::Clamp(Palm.X, Rout / LS.X, 1.0 - Rout / LS.X), FMath::Clamp(Palm.Y, Rout / LS.Y, 1.0 - Rout / LS.Y));
				O.bRadial = true; O.OpenT = 0.f; O.Hover = -1;
				G.bPinchPrev = P.bPinch;
				return;
			}
		}

		// ---- fist: right-button drag at the palm (rotate the bike)
		if (P.bFist)
		{
			if (!G.bGrab)
			{
				if (G.bDown) { SendButton(G.LastAbs, EKeys::LeftMouseButton, false); G.bDown = false; }
				SendMove(G, PalmAbs);
				SendButton(PalmAbs, EKeys::RightMouseButton, true);
				G.bGrab = true;
			}
			else SendMove(G, PalmAbs);
			G.bPinchPrev = false; O.bTwo = false;
			return;
		}
		if (G.bGrab) { SendButton(G.LastAbs, EKeys::RightMouseButton, false); G.bGrab = false; }

		// ---- both hands pinching: zoom with the wheel as the hands spread / close
		if (P.bPinch && H.S.bOn && H.S.bPinch)
		{
			const float Dist = (float)FVector2D::Distance(FVector2D(H.S.X * LS.X, H.S.Y * LS.Y), FVector2D(P.X * LS.X, P.Y * LS.Y));
			if (!G.bTwo)
			{
				if (G.bDown) { SendButton(G.LastAbs, EKeys::LeftMouseButton, false); G.bDown = false; }
				G.bTwo = true; G.TwoDist = FMath::Max(Dist, 1.f);
			}
			else if (Dist > G.TwoDist * 1.08f) { SendWheel(G.LastAbs, 1.f); G.TwoDist = Dist; }
			else if (Dist < G.TwoDist * 0.92f) { SendWheel(G.LastAbs, -1.f); G.TwoDist = Dist; }
			O.bTwo = true; G.bPinchPrev = true;
			return;
		}
		if (G.bTwo) { G.bTwo = false; O.bTwo = false; if (P.bPinch) { G.bPinchPrev = P.bPinch; return; } }

		// ---- pointing / pinching: the left button
		SendMove(G, CurAbs);
		if (P.bPinch && !G.bDown && !G.bPinchPrev) { SendButton(CurAbs, EKeys::LeftMouseButton, true); G.bDown = true; }
		else if (!P.bPinch && G.bDown) { SendButton(CurAbs, EKeys::LeftMouseButton, false); G.bDown = false; }
		G.bPinchPrev = P.bPinch;
	}
}

// =====================================================================================================================
// LOADOUT scene previews (web stage.js SCENES / RIGS / PROPS): the route cards dress the garage as each realm, so the
// bike can be looked at in that light before the ride. STUDIO is the garage as built (cove + studio lights); the other
// six hide the cove and put up a gradient sky, a floor with the turntable marks, height fog, the realm's light rig and
// a few big quiet volumes built from engine shapes (positions from the web: three (x, y, z) m -> UE (x, z, y) * 100).
struct FStrataGarageStageState;
namespace GarageStage
{
	struct FRig
	{
		const TCHAR *SkyTop, *SkyBot, *Fog; float FogNear, FogFar;
		const TCHAR* Floor; float FloorRough, FloorMetal;
		const TCHAR* Hemi; float HemiI;
		const TCHAR* Key; float KeyI; FVector KeyPos;
		const TCHAR* Rim; float RimI;
		const TCHAR* Fill; float FillI;
		float Bloom;
		const TCHAR* Marks; float MarksA;
	};
	static const FRig Rigs[7] = {
		{ TEXT("f6f6f4"), TEXT("ecece9"), TEXT("eeeeeb"), 14, 40, TEXT("efefec"), 0.92f, 0.f, TEXT("ffffff"), 1.15f, TEXT("ffffff"), 0.f, FVector(3, 9, 4), TEXT("cfe9ee"), 1.1f, TEXT("ffffff"), 0.55f, 0.f, TEXT("1a1a1d"), 0.5f },
		{ TEXT("1a1830"), TEXT("0b0d14"), TEXT("14162a"), 6, 26, TEXT("0e1519"), 0.12f, 0.3f, TEXT("5b5b9a"), 0.7f, TEXT("b9c7ff"), 1.6f, FVector(-2, 8, 3), TEXT("36e0cc"), 2.2f, TEXT("7a5ad0"), 0.8f, 0.7f, TEXT("36e0cc"), 0.35f },
		{ TEXT("9a8aa8"), TEXT("d9b48c"), TEXT("c9a58a"), 8, 34, TEXT("c9a072"), 1.f, 0.f, TEXT("f3e1cc"), 1.2f, TEXT("ffe2bc"), 3.2f, FVector(1, 10, 2), TEXT("b9a6e8"), 0.8f, TEXT("ffd9b0"), 0.5f, 0.35f, TEXT("5a4128"), 0.4f },
		{ TEXT("2b2338"), TEXT("16121e"), TEXT("231c2e"), 7, 30, TEXT("2a2530"), 0.55f, 0.6f, TEXT("7a6c9c"), 0.8f, TEXT("ffcf9e"), 2.4f, FVector(4, 9, 1), TEXT("ff6a2b"), 1.6f, TEXT("9a86c8"), 0.7f, 0.5f, TEXT("ff6a2b"), 0.35f },
		{ TEXT("9fb6d6"), TEXT("5c6478"), TEXT("7f8aa0"), 10, 38, TEXT("5d5f66"), 0.85f, 0.f, TEXT("dfe9ff"), 1.2f, TEXT("fff4e6"), 2.8f, FVector(-4, 7, -6), TEXT("bfe6ff"), 1.4f, TEXT("c8b8e8"), 0.6f, 0.45f, TEXT("e9eef8"), 0.4f },
		{ TEXT("2c3656"), TEXT("e3a77f"), TEXT("8a7486"), 12, 46, TEXT("25252b"), 0.4f, 0.2f, TEXT("a9b6e0"), 0.9f, TEXT("ffc59a"), 2.2f, FVector(-6, 4, -8), TEXT("ff2e63"), 1.4f, TEXT("7fa6ff"), 0.7f, 0.6f, TEXT("ffffff"), 0.3f },
		{ TEXT("0c1022"), TEXT("1f2648"), TEXT("111833"), 10, 40, TEXT("121521"), 0.3f, 0.3f, TEXT("5a6cc0"), 0.7f, TEXT("d6e4ff"), 1.6f, FVector(2, 9, 3), TEXT("12c2d6"), 2.4f, TEXT("3a4cff"), 0.5f, 0.9f, TEXT("12c2d6"), 0.5f },
	};

	struct FState
	{
		int32 Current = 0;
		bool bCaptured = false;
		TWeakObjectPtr<AActor> Stage;
		TWeakObjectPtr<UDirectionalLightComponent> Key;
		TWeakObjectPtr<URectLightComponent> Box, Rim, Fill;
		TWeakObjectPtr<USkyLightComponent> Sky;
		TWeakObjectPtr<AActor> Cove;
		TWeakObjectPtr<APostProcessVolume> Post;
		FLinearColor KeyC, BoxC, RimC, FillC; float KeyI = 0, BoxI = 0, RimI = 0, FillI = 0, SkyI = 0, Bloom = 0; FRotator KeyRot;
	};

	static FLinearColor Hex(const TCHAR* H) { return FLinearColor(FColor::FromHex(H)); }       // sRGB hex -> linear
	static FVector UE(float X, float Y, float Z) { return FVector(X, Z, Y) * 100.f; }          // three metres -> UE cm

	static void Capture(FState& S, UWorld* W)
	{
		if (S.bCaptured) return;
		for (TActorIterator<AActor> It(W); It; ++It)
		{
			AActor* A = *It;
			if (ADirectionalLight* D = Cast<ADirectionalLight>(A)) { S.Key = Cast<UDirectionalLightComponent>(D->GetLightComponent()); }
			else if (ARectLight* R = Cast<ARectLight>(A))
			{
				URectLightComponent* C = R->RectLightComponent;
				const FVector L = A->GetActorLocation();
				if (L.Z > 500.f) S.Box = C; else if (L.Y > 0.f) S.Rim = C; else S.Fill = C;
			}
			else if (ASkyLight* K = Cast<ASkyLight>(A)) S.Sky = K->GetLightComponent();
			else if (APostProcessVolume* P = Cast<APostProcessVolume>(A)) S.Post = P;
			else if (AStaticMeshActor* M = Cast<AStaticMeshActor>(A))
			{
				UStaticMesh* SM = M->GetStaticMeshComponent() ? M->GetStaticMeshComponent()->GetStaticMesh() : nullptr;
				if (SM && SM->GetName().Contains(TEXT("Cove"))) S.Cove = M;
			}
		}
		if (S.Key.IsValid()) { S.KeyC = S.Key->GetLightColor(); S.KeyI = S.Key->Intensity; S.KeyRot = S.Key->GetOwner()->GetActorRotation(); }
		if (S.Box.IsValid()) { S.BoxC = S.Box->GetLightColor(); S.BoxI = S.Box->Intensity; }
		if (S.Rim.IsValid()) { S.RimC = S.Rim->GetLightColor(); S.RimI = S.Rim->Intensity; }
		if (S.Fill.IsValid()) { S.FillC = S.Fill->GetLightColor(); S.FillI = S.Fill->Intensity; }
		if (S.Sky.IsValid()) S.SkyI = S.Sky->Intensity;
		if (S.Post.IsValid()) S.Bloom = S.Post->Settings.BloomIntensity;
		S.bCaptured = true;
	}

	/** builds a realm's volumes into one actor; meshes of a kind share an instanced component per material */
	struct FBuilder
	{
		AActor* Owner = nullptr;
		UStaticMesh *Cube = nullptr, *Sphere = nullptr, *Cyl = nullptr, *Cone = nullptr, *Plane = nullptr;
		UMaterialInterface *PropBase = nullptr, *ShaftBase = nullptr, *SkyBase = nullptr;
		TMap<FString, UInstancedStaticMeshComponent*> Ism;

		UMaterialInstanceDynamic* Prop(const TCHAR* Col, float Rough, float Metal = 0.f, const TCHAR* Emi = nullptr, float EmK = 0.f)
		{
			UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(PropBase, Owner);
			M->SetVectorParameterValue(TEXT("Color"), Hex(Col)); M->SetScalarParameterValue(TEXT("Rough"), Rough); M->SetScalarParameterValue(TEXT("Metal"), Metal);
			if (Emi) { M->SetVectorParameterValue(TEXT("Emissive"), Hex(Emi)); M->SetScalarParameterValue(TEXT("EmK"), EmK); }
			return M;
		}
		void Add(UStaticMesh* Mesh, UMaterialInterface* Mat, const FTransform& T, bool bShadow = true)
		{
			const FString Key = FString::Printf(TEXT("%p_%p"), Mesh, Mat);
			UInstancedStaticMeshComponent*& C = Ism.FindOrAdd(Key);
			if (!C)
			{
				C = NewObject<UInstancedStaticMeshComponent>(Owner);
				C->SetStaticMesh(Mesh); C->SetMaterial(0, Mat);
				C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(bShadow);
				C->SetupAttachment(Owner->GetRootComponent());
				C->RegisterComponent();
			}
			C->AddInstance(T, true);
		}
		/** three BoxGeometry(w, h, d) at (x, y, z), optional rotation about three z (radians) */
		void Box(float w, float h, float d, float x, float y, float z, UMaterialInterface* M, float RotZ = 0.f)
		{
			Add(Cube, M, FTransform(FRotator(FMath::RadiansToDegrees(RotZ), 0.f, 0.f), UE(x, y, z), FVector(w, d, h)));
		}
		/** a tube between two UE points */
		void Tube(const FVector& A, const FVector& B, float R, UMaterialInterface* M)
		{
			const FVector D = B - A;
			Add(Cyl, M, FTransform(FRotationMatrix::MakeFromZ(D).Rotator(), (A + B) * 0.5f, FVector(R * 2.f, R * 2.f, D.Size() / 100.f)));
		}
		UStaticMeshComponent* Single(UStaticMesh* Mesh, UMaterialInterface* M, const FTransform& T)
		{
			UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(Owner);
			C->SetStaticMesh(Mesh); C->SetMaterial(0, M); C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(false);
			C->SetupAttachment(Owner->GetRootComponent()); C->SetRelativeTransform(T); C->RegisterComponent();
			return C;
		}
		void Shaft(float Top, float Bottom, float H, const TCHAR* Col, float A, float x, float y, float z)
		{
			UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(ShaftBase, Owner);
			M->SetVectorParameterValue(TEXT("Col"), Hex(Col)); M->SetScalarParameterValue(TEXT("A"), A);
			const float R = (Top + Bottom) * 0.5f;
			Single(Cyl, M, FTransform(FRotator::ZeroRotator, UE(x, y, z), FVector(R * 2.f, R * 2.f, H)));
		}
	};

	static void Props(FBuilder& B, int32 Id)
	{
		if (Id == 1)          // river
		{
			UMaterialInterface* Rock = B.Prop(TEXT("2c2840"), 0.95f); UMaterialInterface* Conc = B.Prop(TEXT("3a3548"), 0.95f);
			for (int32 i = 0; i < 14; ++i)
			{
				const float a = (i / 14.f) * 2.f * PI + 0.3f, r = 9.f + (i % 3) * 3.f, s = 1.5f + (i % 4) * 0.9f;
				B.Add(B.Sphere, Rock, FTransform(FRotator(i * 57.f, i * 114.f, i * 171.f), UE(FMath::Cos(a) * r, s * 0.4f, FMath::Sin(a) * r - 2.f), FVector(s * 2.1f, s * 1.7f, s * 1.9f)));
			}
			B.Box(1.6f, 9.f, 1.6f, -5.5f, 4.5f, -6.f, Conc); B.Box(1.6f, 9.f, 1.6f, 5.5f, 4.5f, -6.f, Conc); B.Box(13.f, 1.3f, 1.8f, 0.f, 6.f, -6.f, Conc);
			UMaterialInterface* Glow = B.Prop(TEXT("0a2a28"), 0.6f, 0.f, TEXT("36e0cc"), 3.f);
			for (int32 i = 0; i < 26; ++i)
			{
				const float a = i * 2.39f, r = 4.f + (i % 5) * 1.4f, h = 0.5f + (i % 3) * 0.3f;
				B.Add(B.Cone, Glow, FTransform(FRotator(0.f, 0.f, FMath::RadiansToDegrees(FMath::Sin((float)i) * 0.4f)), UE(FMath::Cos(a) * r, 0.3f, FMath::Sin(a) * r - 3.f), FVector(0.12f, 0.12f, h)), false);
			}
		}
		else if (Id == 2)     // under desert
		{
			UMaterialInterface* Sand = B.Prop(TEXT("c69c6e"), 1.f); UMaterialInterface* Bone = B.Prop(TEXT("e6dccb"), 0.8f);
			for (int32 i = 0; i < 7; ++i) { const float R = 6.f + i; B.Add(B.Sphere, Sand, FTransform(FRotator::ZeroRotator, UE((i - 3) * 7.f, -0.4f, -14.f - (i % 2) * 6.f), FVector(R * 2.f, R * 2.f, R * 2.f * 0.18f))); }
			for (int32 i = 0; i < 8; ++i)
			{
				// rib arches: half tori standing across the way (web TorusGeometry(r, 0.18, .., PI), turned a quarter about y)
				const float R = 2.6f - i * 0.12f, cz = -3.f - i * 1.4f;
				FVector Prev = FVector::ZeroVector;
				for (int32 k = 0; k <= 12; ++k)
				{
					const float t = PI * k / 12.f;
					const FVector P = UE(-6.f, R * FMath::Sin(t), cz - R * FMath::Cos(t));
					if (k) B.Tube(Prev, P, 0.18f, Bone);
					Prev = P;
				}
			}
			B.Box(0.6f, 0.35f, 12.f, -6.f, 2.7f, -8.f, Bone);
			B.Shaft(1.2f, 2.4f, 11.f, TEXT("ffe2bc"), 0.18f, 0.f, 5.5f, 0.f);
		}
		else if (Id == 3)     // giant pipe
		{
			UMaterialInterface* Rust = B.Prop(TEXT("9a4426"), 0.7f, 0.45f); UMaterialInterface* Conc = B.Prop(TEXT("3d3646"), 0.95f);
			FVector Prev = FVector::ZeroVector;
			for (int32 k = 0; k <= 30; ++k)
			{
				const float t = 1.2f * PI * k / 30.f, x = 10.f * FMath::Cos(t), y = 10.f * FMath::Sin(t), c = FMath::Cos(-0.3f), s = FMath::Sin(-0.3f);
				const FVector P = UE(3.f + x * c - y * s, -2.f + x * s + y * c, -12.f);
				if (k) B.Tube(Prev, P, 1.7f, Rust);
				Prev = P;
			}
			const FVector Up(-FMath::Sin(0.35f), 0.f, FMath::Cos(0.35f));      // three: cylinder up y, tilted about z
			const FVector C = UE(-8.f, 8.f, -9.f);
			B.Tube(C - FVector(Up.X, 0.f, Up.Z) * 1500.f, C + FVector(Up.X, 0.f, Up.Z) * 1500.f, 1.3f, Rust);
			B.Box(30.f, 16.f, 1.f, 0.f, 8.f, -20.f, Conc);
		}
		else if (Id == 4)     // the breach
		{
			UMaterialInterface* Conc = B.Prop(TEXT("7d7f88"), 0.95f);
			const float z = -9.f, W = 26.f, H = 16.f, hw = 3.4f, hy = 4.2f;
			B.Box(W / 2 - hw, H, 1.4f, -(hw + (W / 2 - hw) / 2), H / 2, z, Conc);
			B.Box(W / 2 - hw, H, 1.4f, (hw + (W / 2 - hw) / 2), H / 2, z, Conc);
			B.Box(hw * 2, H - hy - hw, 1.4f, 0.f, hy + hw + (H - hy - hw) / 2, z, Conc);
			B.Box(hw * 2, hy - hw + 0.6f, 1.4f, 0.f, (hy - hw + 0.6f) / 2, z, Conc);
			for (int32 i = 0; i < 18; ++i) { const float a = (i / 18.f) * 2.f * PI; B.Box(0.6f + (i % 3) * 0.4f, 0.5f, 1.6f, FMath::Cos(a) * hw, hy + FMath::Sin(a) * hw, z, Conc, a); }
			// daylight through the hole
			UMaterialInstanceDynamic* Day = UMaterialInstanceDynamic::Create(B.SkyBase, B.Owner);
			Day->SetVectorParameterValue(TEXT("Top"), Hex(TEXT("f4f8ff"))); Day->SetVectorParameterValue(TEXT("Bot"), Hex(TEXT("f4f8ff")));
			B.Single(B.Plane, Day, FTransform(FRotator(0.f, 0.f, -90.f), UE(0.f, hy, z - 4.f), FVector(14.f, 14.f, 1.f)));
			B.Box(4.f, 0.5f, 30.f, 7.f, 2.2f, -14.f, Conc);
		}
		else if (Id == 5)     // dead city
		{
			UMaterialInterface* Conc = B.Prop(TEXT("4d5266"), 0.9f);
			UMaterialInterface* NeonA = B.Prop(TEXT("200814"), 0.6f, 0.f, TEXT("ff2e63"), 8.f);
			UMaterialInterface* NeonB = B.Prop(TEXT("04161a"), 0.6f, 0.f, TEXT("12c2d6"), 8.f);
			for (int32 i = 0; i < 26; ++i)
			{
				const float a = -PI * 0.95f + (i / 26.f) * PI * 0.9f, r = 18.f + (i * 7) % 20, h = 8.f + (i * 13) % 26, w = 3.f + (i % 4) * 1.5f;
				const float x = FMath::Cos(a) * r, zz = FMath::Sin(a) * r;
				B.Box(w, h, w, x, h / 2, zz, Conc);
				if (i % 3 == 0) B.Box(w + 0.05f, 0.15f, w + 0.05f, x, h * 0.7f, zz, (i % 2) ? NeonA : NeonB);
			}
			UMaterialInterface* Dash = B.Prop(TEXT("d9d9d9"), 0.6f);
			for (int32 i = 0; i < 10; ++i) B.Box(0.15f, 0.01f, 1.2f, 0.f, 0.005f, 3.f - i * 3.f, Dash);
		}
		else if (Id == 6)     // beacon
		{
			UMaterialInterface* Conc = B.Prop(TEXT("2a2f44"), 0.9f);
			UMaterialInterface* Ring = B.Prop(TEXT("03161a"), 0.5f, 0.f, TEXT("12c2d6"), 10.f);
			B.Box(2.4f, 6.f, 2.4f, 0.f, 3.f, -12.f, Conc);
			B.Shaft(0.6f, 0.6f, 60.f, TEXT("7ff6ff"), 0.5f, 0.f, 30.f, -12.f);
			for (int32 i = 1; i <= 3; ++i)          // the web's fourth ring runs right through the full-view camera here
			{
				const float R = i * 2.6f; const int32 N = 24 + i * 12;
				FVector Prev = FVector::ZeroVector;
				for (int32 k = 0; k <= N; ++k)
				{
					const float t = 2.f * PI * k / N;
					const FVector P = UE(R * FMath::Cos(t), 0.04f, -12.f + R * FMath::Sin(t));
					if (k) B.Tube(Prev, P, 0.04f, Ring);
					Prev = P;
				}
			}
		}
	}

	static void Set(FState& S, UWorld* W, int32 Id)
	{
		if (!W) return;
		Id = FMath::Clamp(Id, 0, 6);
		Capture(S, W);
		if (S.Stage.IsValid()) S.Stage->Destroy();
		S.Stage.Reset();
		S.Current = Id;
		const bool bStudio = Id == 0;
		if (S.Cove.IsValid()) S.Cove->SetActorHiddenInGame(!bStudio);
		if (bStudio)
		{
			if (S.Key.IsValid()) { S.Key->SetLightColor(S.KeyC); S.Key->SetIntensity(S.KeyI); S.Key->GetOwner()->SetActorRotation(S.KeyRot); }
			for (TWeakObjectPtr<URectLightComponent> L : { S.Box, S.Rim, S.Fill }) if (L.IsValid()) { L->SetSpecularScale(1.f); L->SetVolumetricScatteringIntensity(1.f); }
			if (S.Box.IsValid()) { S.Box->SetLightColor(S.BoxC); S.Box->SetIntensity(S.BoxI); }
			if (S.Rim.IsValid()) { S.Rim->SetLightColor(S.RimC); S.Rim->SetIntensity(S.RimI); }
			if (S.Fill.IsValid()) { S.Fill->SetLightColor(S.FillC); S.Fill->SetIntensity(S.FillI); }
			if (S.Sky.IsValid()) { S.Sky->SetIntensity(S.SkyI); S.Sky->RecaptureSky(); }
			if (S.Post.IsValid()) S.Post->Settings.BloomIntensity = S.Bloom;
			return;
		}
		const FRig& R = Rigs[Id];
		// lights: the web rig's intensities scaled to the garage's own (key 45 lux ~ web 2.4, rim 900 cd ~ 1.1, fill 1400 cd ~ 0.55)
		if (S.Key.IsValid())
		{
			S.Key->SetLightColor(Hex(R.Key)); S.Key->SetIntensity(R.KeyI * 19.f);
			S.Key->GetOwner()->SetActorRotation((-UE(R.KeyPos.X, R.KeyPos.Y, R.KeyPos.Z)).Rotation());
		}
		// no specular from the big studio panels: on the realms' glossy floors they showed as huge glowing patches
		for (TWeakObjectPtr<URectLightComponent> L : { S.Box, S.Rim, S.Fill }) if (L.IsValid()) { L->SetSpecularScale(0.f); L->SetVolumetricScatteringIntensity(0.f); }
		if (S.Box.IsValid()) { S.Box->SetLightColor(Hex(R.Hemi)); S.Box->SetIntensity(S.BoxI * 0.25f * R.HemiI); }
		if (S.Rim.IsValid()) { S.Rim->SetLightColor(Hex(R.Rim)); S.Rim->SetIntensity(R.RimI * 820.f); }
		if (S.Fill.IsValid()) { S.Fill->SetLightColor(Hex(R.Fill)); S.Fill->SetIntensity(R.FillI * 2545.f); }
		if (S.Post.IsValid()) S.Post->Settings.BloomIntensity = R.Bloom;

		FActorSpawnParameters P; P.ObjectFlags |= RF_Transient;
		AActor* A = W->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, P);
		if (!A) return;
		USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"));
		A->SetRootComponent(Root); Root->RegisterComponent();
		S.Stage = A;
		FBuilder B; B.Owner = A;
		B.Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
		B.Sphere = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
		B.Cyl = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
		B.Cone = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cone.Cone"));
		B.Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
		B.PropBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_GarageProp.M_GarageProp"));
		B.ShaftBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_GarageShaft.M_GarageShaft"));
		B.SkyBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_GarageSky.M_GarageSky"));
		UMaterialInterface* FloorBase = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Garage/Materials/M_GarageFloor.M_GarageFloor"));
		if (!B.Cube || !B.PropBase || !B.SkyBase || !FloorBase || !B.ShaftBase) { UE_LOG(LogTemp, Warning, TEXT("[STRATA] garage stage: materials missing (run ue_garage_stage.py)")); return; }
		// sky dome and floor
		UMaterialInstanceDynamic* Sky = UMaterialInstanceDynamic::Create(B.SkyBase, A);
		Sky->SetVectorParameterValue(TEXT("Top"), Hex(R.SkyTop)); Sky->SetVectorParameterValue(TEXT("Bot"), Hex(R.SkyBot));
		B.Single(B.Sphere, Sky, FTransform(FRotator::ZeroRotator, FVector::ZeroVector, FVector(160.f)));
		UMaterialInstanceDynamic* Fl = UMaterialInstanceDynamic::Create(FloorBase, A);
		Fl->SetVectorParameterValue(TEXT("Color"), Hex(R.Floor)); Fl->SetScalarParameterValue(TEXT("Rough"), R.FloorRough); Fl->SetScalarParameterValue(TEXT("Metal"), R.FloorMetal);
		Fl->SetVectorParameterValue(TEXT("MarkColor"), Hex(R.Marks)); Fl->SetScalarParameterValue(TEXT("MarkA"), R.MarksA);
		UStaticMeshComponent* FloorC = B.Single(B.Plane, Fl, FTransform(FRotator::ZeroRotator, FVector(0, 0, 0.3f), FVector(400.f, 400.f, 1.f)));
		FloorC->SetCastShadow(false);
		// fog: the web's linear fog (near / far, metres) as height fog that leaves the sky dome alone
		UExponentialHeightFogComponent* Fog = NewObject<UExponentialHeightFogComponent>(A);
		Fog->SetupAttachment(Root);
		Fog->SetFogInscatteringColor(Hex(R.Fog));
		Fog->SetFogDensity(1.6f / R.FogFar);
		Fog->SetFogHeightFalloff(0.02f);
		Fog->SetStartDistance(R.FogNear * 100.f);
		Fog->SetFogCutoffDistance(7000.f);
		Fog->RegisterComponent();
		Props(B, Id);
		if (S.Sky.IsValid()) { S.Sky->SetIntensity(S.SkyI * R.HemiI / 1.15f); S.Sky->RecaptureSky(); }
		UE_LOG(LogTemp, Display, TEXT("[STRATA] garage stage: %d (%d instanced sets)"), Id, B.Ism.Num());
	}
}

struct FStrataGarageStageState : GarageStage::FState {};

void AStrataGaragePawn::SetScene(int32 Id) { if (StageState.IsValid()) GarageStage::Set(*StageState, GetWorld(), Id); }
int32 AStrataGaragePawn::GetScene() const { return StageState.IsValid() ? StageState->Current : 0; }
UStrataHandsSubsystem* AStrataGaragePawn::Hands() const { return UStrataHandsSubsystem::Get(this); }
bool AStrataGaragePawn::IsRadialOpen() const { return HandState.IsValid() && HandState->Data->bRadial; }

AStrataGaragePawn::AStrataGaragePawn()
{
	PrimaryActorTick.bCanEverTick = true;
	AutoPossessPlayer = EAutoReceiveInput::Player0;
	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	RootComponent = Camera;
	// web garage: PerspectiveCamera(28) -> 28 degrees VERTICAL field of view
	Camera->bOverrideAspectRatioAxisConstraint = true;
	Camera->AspectRatioAxisConstraint = EAspectRatioAxisConstraint::AspectRatio_MaintainYFOV;
	Camera->SetFieldOfView(28.f);
	LiveryComp = CreateDefaultSubobject<UStrataLiveryComponent>(TEXT("Livery"));
}

UStrataLiverySubsystem* AStrataGaragePawn::Livery() const
{
	UGameInstance* GI = GetWorld() ? GetWorld()->GetGameInstance() : nullptr;
	return GI ? GI->GetSubsystem<UStrataLiverySubsystem>() : nullptr;
}

void AStrataGaragePawn::BeginPlay()
{
	Super::BeginPlay();
	SetCove(0.f, 0.f, 0.f, 99.f);
	SetupController();
	if (UGameViewportClient* VC = GetWorld()->GetGameViewport())
	{
		SAssignNew(UI, SStrataGarageUI).Owner(this);
		UIHost = SNew(SWeakWidget).PossiblyNullContent(UI);
		VC->AddViewportWidgetContent(UIHost.ToSharedRef(), 10);
	}
	// back from the race (GARAGE): its wipe is still covering, and sweeps out here instead of the fade from white
	UStrataHandsSubsystem* HS = Hands();
	if (HS && HS->HandOffWipe.IsValid())
	{
		if (UGameViewportClient* VC = GetWorld()->GetGameViewport())
		{
			HS->HandOffWipe->Phase = 1.f;
			VC->RemoveViewportWidgetContent(HS->HandOffWipe.ToSharedRef());       // dropped by the travel, or not: once
			VC->AddViewportWidgetContent(HS->HandOffWipe.ToSharedRef(), 60);
			ArriveT = 0.f;
		}
	}
	else if (APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0))
		if (PC->PlayerCameraManager) PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, 0.8f, FLinearColor::White, false, false);
	SelectZone(0, false, false);
	SetView(-1);
	CurYaw = Yaw; CurPitch = Pitch; CurDist = Dist; CurTarget = Target;
	StageState = MakeShared<FStrataGarageStageState>();
	HandState = MakeShared<FStrataGarageHandState>();
	GarageHand::Setup(*HandState, this);
}

void AStrataGaragePawn::EndPlay(const EEndPlayReason::Type Reason)
{
	if (HandState.IsValid()) GarageHand::Teardown(*HandState);
	if (ArriveT >= 0.f) DropArriveWipe();
	StopPick();
	if (Drag == EDrag::Stroke && LiveryComp && LiveryComp->Paint) LiveryComp->Paint->CancelStroke();
	if (UIHost.IsValid())
		if (UGameViewportClient* VC = GetWorld() ? GetWorld()->GetGameViewport() : nullptr)
			VC->RemoveViewportWidgetContent(UIHost.ToSharedRef());
	UIHost.Reset(); UI.Reset();
	Super::EndPlay(Reason);
}

void AStrataGaragePawn::DropArriveWipe()
{
	ArriveT = -1.f;
	UStrataHandsSubsystem* HS = Hands();
	if (!HS || !HS->HandOffWipe.IsValid()) return;
	if (UGameViewportClient* VC = GetWorld() ? GetWorld()->GetGameViewport() : nullptr) VC->RemoveViewportWidgetContent(HS->HandOffWipe.ToSharedRef());
	HS->HandOffWipe.Reset();
}

void AStrataGaragePawn::PossessedBy(AController* NewController)
{
	Super::PossessedBy(NewController);
	SetupController();
}

void AStrataGaragePawn::SetupController()
{
	APlayerController* PC = Cast<APlayerController>(GetController());
	if (!PC) return;
	PC->bShowMouseCursor = true;
	PC->bEnableClickEvents = true;
	PC->bEnableMouseOverEvents = true;
	FInputModeGameAndUI Mode;
	Mode.SetHideCursorDuringCapture(false);
	Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
	PC->SetInputMode(Mode);
}

void AStrataGaragePawn::SelectZone(int32 Z, bool bFocus, bool bFlash)
{
	SelectedZone = FMath::Clamp(Z, 0, 4);
	if (LiveryComp)
	{
		LiveryComp->Hovered = -1;
		LiveryComp->Selected = bFlash ? SelectedZone : -1;
	}
	FlashT = bFlash ? 0.f : -1.f;
	if (bFocus) SetView(SelectedZone);
}

// camera presets converted from the web garage's stage.js VIEWS
// (three.js yaw/pitch/dist around a target, y-up metres -> UE yaw/pitch/cm, z-up)
void AStrataGaragePawn::SetView(int32 View)
{
	struct FV { float Yaw, Pitch, Dist; FVector T; };
	static const FV Views[6] = {
		{ 41.8f, -17.f, 760.f, FVector(0, 0, 48) },        // full (a touch higher than the web pitch: UE has no setViewOffset)
		{ 0.f, -4.6f, 360.f, FVector(-10, -5, 50) },        // left fairing
		{ 180.f, -4.6f, 360.f, FVector(10, -5, 50) },       // right fairing
		{ 24.6f, -54.4f, 360.f, FVector(0, 0, 72) },        // tank spine (top)
		{ -18.4f, -6.9f, 340.f, FVector(-5, -70, 40) },     // rims
		{ 59.0f, -11.5f, 460.f, FVector(0, 0, 50) },        // trim
	};
	const FV& V = Views[FMath::Clamp(View + 1, 0, 5)];
	// shortest way round
	float Y = V.Yaw;
	while (Y - Yaw > 180.f) Y -= 360.f;
	while (Y - Yaw < -180.f) Y += 360.f;
	// x1.45: the web canvas is a shorter viewport with panels covering more of it; this matches the bike's on-screen size
	Yaw = Y; Pitch = V.Pitch; Dist = V.Dist * 1.7f; Target = V.T;
	IdleTime = 0.f;
}

void AStrataGaragePawn::ResetView()
{
	SetView(-1);
}

FVector AStrataGaragePawn::OrbitTarget()
{
	AActor* B = LiveryComp ? LiveryComp->GetBike() : nullptr;
	return (B ? B->GetActorTransform().TransformPosition(CurTarget) : CurTarget);
}

void AStrataGaragePawn::SetCove(float Gloss, float Grid, float Open, float Cut)
{
	UMaterialParameterCollection* C = UStrataLiverySubsystem::Collection();
	if (!C) return;
	UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("CoveGloss"), Gloss);
	UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("CoveGrid"), Grid);
	UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("CoveOpen"), Open);
	UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("CoveCut"), Cut);
}

void AStrataGaragePawn::Tick(float Dt)
{
	Super::Tick(Dt);
	StatusTime = FMath::Max(0.f, StatusTime - Dt);
	APlayerController* PC = Cast<APlayerController>(GetController());
	if (!PC) return;
	if (UStrataHandsSubsystem* H = Hands()) H->bWantVideo = bCamWin;
	if (HandState.IsValid()) GarageHand::Tick(*HandState, this, Dt);
	// the race's wipe: hold a beat while the garage settles, then sweep it out (phase 1 -> 2)
	if (ArriveT >= 0.f)
	{
		ArriveT += FMath::Min(Dt, 0.05f);
		UStrataHandsSubsystem* HS = Hands();
		if (HS && HS->HandOffWipe.IsValid()) HS->HandOffWipe->Phase = 1.f + FMath::Clamp((ArriveT - 0.35f) / 0.8f, 0.f, 1.f);
		if (ArriveT > 1.2f) DropArriveWipe();
	}
	if (RideT >= 0.f) { UpdateRide(Dt, PC); return; }

	// keyboard shortcuts
	const bool bCtrl = PC->IsInputKeyDown(EKeys::LeftControl) || PC->IsInputKeyDown(EKeys::RightControl);
	if (UStrataLiverySubsystem* L = Livery())
	{
		if (bCtrl && PC->WasInputKeyJustPressed(EKeys::Z)) { if (L->Undo()) Toast(TEXT("UNDO 撤销")); }
		if (bCtrl && PC->WasInputKeyJustPressed(EKeys::Y)) { if (L->Redo()) Toast(TEXT("REDO 重做")); }
	}
	const FKey Num[5] = { EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five };
	for (int32 i = 0; i < 5; ++i)
		if (PC->WasInputKeyJustPressed(Num[i])) SelectZone(i);
	if (PC->WasInputKeyJustPressed(EKeys::Enter)) Ride();
	if (PC->WasInputKeyJustPressed(EKeys::Escape)) { if (Drag != EDrag::None) CancelDrag(); SelectedDecal = -1; StopPick(); }
	if (Tool == 2 && (PC->WasInputKeyJustPressed(EKeys::Delete) || PC->WasInputKeyJustPressed(EKeys::BackSpace))) DeleteDecal();

	// selection outline follows undo / redo
	if (UStrataLiverySubsystem* L = Livery())
		if (!L->Get().Decals.IsValidIndex(SelectedDecal)) SelectedDecal = -1;
	if (LiveryComp) LiveryComp->SelectedDecal = Tool == 2 ? SelectedDecal : -1;

	UpdateOrbit(Dt, PC);
	TickPick(Dt);
}

void AStrataGaragePawn::UpdateOrbit(float Dt, APlayerController* PC)
{
	float Mx = 0, My = 0;
	const bool bHasMouse = PC->GetMousePosition(Mx, My);
	const FVector2D Mouse(Mx, My);
	const bool bDown = PC->IsInputKeyDown(EKeys::LeftMouseButton) || PC->IsInputKeyDown(EKeys::RightMouseButton);

	// PAINT / DECAL: a left press on the shell paints or places instead of orbiting (web stageCtl.down)
	const bool bLeftPress = PC->WasInputKeyJustPressed(EKeys::LeftMouseButton);
	bool bConsumed = false;
	if (bLeftPress && !bDragging && Drag == EDrag::None && (Tool == 1 || Tool == 2))
	{
		PointerDown(PC);
		bConsumed = Drag != EDrag::None;
		if (bConsumed) IdleTime = 0.f;
	}
	if (Drag != EDrag::None)
	{
		if (PC->IsInputKeyDown(EKeys::LeftMouseButton)) PointerMove(PC);
		else PointerUp();
	}
	if ((bLeftPress && !bConsumed) || PC->WasInputKeyJustPressed(EKeys::RightMouseButton))
	{
		if (Drag == EDrag::None) { bDragging = true; DownMouse = Mouse; LastMouse = Mouse; }
	}
	if (bDragging && bDown && bHasMouse)
	{
		const FVector2D D = Mouse - LastMouse;
		Yaw += D.X * 0.35f;
		Pitch = FMath::Clamp(Pitch - D.Y * 0.25f, -75.f, 3.f);
		LastMouse = Mouse;
		if (!D.IsNearlyZero()) IdleTime = 0.f;
	}
	if (bDragging && !bDown)
	{
		bDragging = false;
		// a click (not a drag) selects the surface under the cursor (select / finish / colour lab tools)
		if ((Tool == 0 || Tool == 3 || Tool == 4) && FVector2D::Distance(Mouse, DownMouse) < 6.f && PC->WasInputKeyJustReleased(EKeys::LeftMouseButton))
		{
			FHitResult Hit;
			if (PC->GetHitResultUnderCursor(ECC_Visibility, true, Hit))
			{
				const int32 Z = ZoneFromHit(Hit);
				if (Z >= 0) SelectZone(Z);
			}
		}
	}
	if (PC->WasInputKeyJustPressed(EKeys::MouseScrollUp)) { Dist = FMath::Clamp(Dist * 0.9f, 180.f, 1200.f); IdleTime = 0.f; }
	if (PC->WasInputKeyJustPressed(EKeys::MouseScrollDown)) { Dist = FMath::Clamp(Dist * 1.1f, 180.f, 1200.f); IdleTime = 0.f; }

	// hover highlight (select / finish / colour lab tools only)
	if (LiveryComp && !bHoverPick) LiveryComp->Hovered = -1;
	if (!bDragging && bHasMouse && LiveryComp && bHoverPick)
	{
		FHitResult Hit;
		LiveryComp->Hovered = PC->GetHitResultUnderCursor(ECC_Visibility, true, Hit) ? ZoneFromHit(Hit) : -1;
	}

	UpdateRing(PC);

	// slow turntable orbit when idle, like a showroom
	IdleTime += Dt;
	if (IdleTime > 6.f && Drag == EDrag::None && Tool != 1 && Tool != 2) Yaw += Dt * 5.f;

	// selection flash: three blinks over 1.25 s, then the highlight clears (main.js)
	if (FlashT >= 0.f && LiveryComp)
	{
		FlashT += Dt;
		LiveryComp->Pulse = FMath::Abs(FMath::Sin(FlashT * PI / 0.4f)) * FMath::Max(0.f, 1.f - FlashT / 1.25f);
		if (FlashT >= 1.25f) { FlashT = -1.f; LiveryComp->Selected = -1; }
	}

	CurTarget = FMath::VInterpTo(CurTarget, Target, Dt, 6.f);
	CurYaw = FMath::FInterpTo(CurYaw, Yaw, Dt, 9.f);
	CurPitch = FMath::FInterpTo(CurPitch, Pitch, Dt, 9.f);
	CurDist = FMath::FInterpTo(CurDist, Dist, Dt, 7.f);
	const FRotator R(CurPitch, CurYaw, 0.f);
	const FVector T = OrbitTarget();
	FVector P = T - R.Vector() * CurDist;
	P.Z = FMath::Max(P.Z, 22.f);
	FRotator Look = (T - P).Rotation();
	Look.Yaw += 1.3f; Look.Pitch -= 1.4f;   // web camera.setViewOffset: bike centred between tool rail / side panel / kit bar
	SetActorLocationAndRotation(P, Look);
}

int32 AStrataGaragePawn::ZoneFromHit(const FHitResult& Hit)
{
	AActor* A = Hit.GetActor();
	AActor* Bike = LiveryComp ? LiveryComp->GetBike() : nullptr;
	if (!A || !Bike) return -1;
	bool bPart = false, bWheel = false;
	for (AActor* P = A; P; P = P->GetAttachParentActor())
	{
		if (P->ActorHasTag(TEXT("STRATA_WHEEL_F")) || P->ActorHasTag(TEXT("STRATA_WHEEL_R"))) bWheel = true;
		if (P == Bike) { bPart = true; break; }
	}
	if (!bPart) return -1;
	if (bWheel) return 3;
	if (UPrimitiveComponent* C = Hit.GetComponent())
	{
		int32 Section = 0;
		UMaterialInterface* M = Hit.FaceIndex >= 0 ? C->GetMaterialFromCollisionFaceIndex(Hit.FaceIndex, Section) : nullptr;
		if (!M) M = C->GetMaterial(0);
		if (M && M->GetName().Contains(TEXT("Mech"))) return 4;
	}
	const FTransform T = Bike->GetActorTransform();
	const FVector N = T.InverseTransformVectorNoScale(Hit.ImpactNormal);
	const FVector P = T.InverseTransformPosition(Hit.ImpactPoint);
	if (FMath::Abs(N.X) > 0.52) return P.X < 0 ? 0 : 1;
	return 2;
}

void AStrataGaragePawn::PickImage()
{
	FString Path;
	if (!StrataPalette::PickImageFile(Path)) return;
	TArray<FColor> Px; int32 W = 0, H = 0;
	if (!StrataPalette::LoadImagePixels(Path, Px, W, H)) { Toast(TEXT("图片读取失败")); return; }
	LabPalette = StrataPalette::Extract(Px, W, H, 6);
	LabSchemes = StrataPalette::SchemesFromPalette(LabPalette);
	LabSource = FPaths::GetCleanFilename(Path);
	Toast(FString::Printf(TEXT("%d colours from %s"), LabPalette.Num(), *LabSource));
	if (UI.IsValid()) UI->RebuildLab();
}

// ====================================================================== tools
void AStrataGaragePawn::SetTool(int32 T)
{
	if (Drag != EDrag::None) CancelDrag();
	Tool = T;
	bHoverPick = T == 0 || T == 3 || T == 4;
	if (LiveryComp) { LiveryComp->BrushRadius = 0.f; if (!bHoverPick) LiveryComp->Hovered = -1; }
}

FColor AStrataGaragePawn::InkColor() const
{
	const auto& I = StrataPalette::Inks();
	return I[FMath::Clamp(Ink, 0, I.Num() - 2)].Key;
}

void AStrataGaragePawn::SetInk(int32 I)
{
	const int32 N = StrataPalette::Inks().Num();
	if (I >= N - 1) bSolvent = true;
	else { bSolvent = false; Ink = FMath::Clamp(I, 0, N - 2); }
}

void AStrataGaragePawn::ToggleLock()
{
	bLock = !bLock;
	Toast(bLock ? TEXT("笔刷只喷在当前选中的部件上") : TEXT("笔刷可以喷到整车"));
}

bool AStrataGaragePawn::HasStrokes() const { UStrataLiverySubsystem* L = Livery(); return L && L->Get().Strokes.Num() > 0; }
bool AStrataGaragePawn::HasDecals() const { UStrataLiverySubsystem* L = Livery(); return L && L->Get().Decals.Num() > 0; }

void AStrataGaragePawn::ClearSpray()
{
	UStrataLiverySubsystem* L = Livery();
	if (!L || !L->Get().Strokes.Num()) return;
	L->Change([](FStrataLivery& Lv) { Lv.Strokes.Reset(); });
	Toast(TEXT("喷涂已全部清空，可撤销"));
}

void AStrataGaragePawn::SetDecalKind(int32 K)
{
	DecalKind = FMath::Clamp(K, 0, 7);
	UStrataLiverySubsystem* L = Livery();
	if (L && L->Get().Decals.IsValidIndex(SelectedDecal))
		L->Change([this](FStrataLivery& Lv) { Lv.Decals[SelectedDecal].Kind = DecalKind; });
}

void AStrataGaragePawn::BeginDecalEdit()
{
	UStrataLiverySubsystem* L = Livery();
	if (!L || bEditOpen) return;
	EditBefore = L->Get(); bEditOpen = true;
}

void AStrataGaragePawn::SetDecalSize(float Cm)
{
	DecalSize = FMath::Clamp(FMath::RoundToFloat(Cm), 6.f, 45.f);
	UStrataLiverySubsystem* L = Livery();
	if (L && L->Get().Decals.IsValidIndex(SelectedDecal))
		L->Change([this](FStrataLivery& Lv) { Lv.Decals[SelectedDecal].Size = DecalSize; }, !bEditOpen, !bEditOpen);
}

void AStrataGaragePawn::SetDecalAngle(float Deg)
{
	DecalAngle = FMath::Clamp(FMath::RoundToFloat(Deg / 5.f) * 5.f, -180.f, 180.f);
	UStrataLiverySubsystem* L = Livery();
	if (L && L->Get().Decals.IsValidIndex(SelectedDecal))
		L->Change([this](FStrataLivery& Lv) { Lv.Decals[SelectedDecal].Angle = FMath::DegreesToRadians(DecalAngle); }, !bEditOpen, !bEditOpen);
}

void AStrataGaragePawn::EndDecalEdit()
{
	if (!bEditOpen) return;
	bEditOpen = false;
	if (UStrataLiverySubsystem* L = Livery())
		if (!(L->Get() == EditBefore)) { L->CheckpointFrom(EditBefore); L->Persist(); }
}

void AStrataGaragePawn::DeleteDecal()
{
	UStrataLiverySubsystem* L = Livery();
	if (!L || !L->Get().Decals.IsValidIndex(SelectedDecal)) return;
	const int32 I = SelectedDecal; SelectedDecal = -1;
	L->Change([I](FStrataLivery& Lv) { Lv.Decals.RemoveAt(I); });
	Toast(TEXT("贴花已删除，可撤销"));
}

void AStrataGaragePawn::ClearDecals()
{
	UStrataLiverySubsystem* L = Livery();
	if (!L || !L->Get().Decals.Num()) return;
	SelectedDecal = -1;
	L->Change([](FStrataLivery& Lv) { Lv.Decals.Reset(); });
	Toast(TEXT("贴花已全部清空，可撤销"));
}

void AStrataGaragePawn::ApplyScheme(const FStrataScheme& S, const FString& Source)
{
	if (UStrataLiverySubsystem* L = Livery())
		L->Change([&S](FStrataLivery& Lv) { for (int32 i = 0; i < 5 && i < S.Zones.Num(); ++i) Lv.Zones[i] = S.Zones[i]; });
	Toast(FString::Printf(TEXT("已应用 %s%s方案，可撤销"), *Source, *S.Cn));
}

bool AStrataGaragePawn::PickBike(APlayerController* PC, int32& OutZone, FVector& OutP, FVector& OutN)
{
	AActor* Bike = LiveryComp ? LiveryComp->GetBike() : nullptr;
	FVector O, D;
	if (!Bike || !PC->DeprojectMousePositionToWorld(O, D)) return false;
	FCollisionQueryParams Q(SCENE_QUERY_STAT(StrataPaintPick), true, this);
	Q.bReturnFaceIndex = true;
	FHitResult Hit;
	if (!GetWorld()->LineTraceSingleByChannel(Hit, O, O + D * 5000.f, ECC_Visibility, Q)) return false;
	OutZone = ZoneFromHit(Hit);
	if (OutZone < 0) return false;
	const FTransform T = Bike->GetActorTransform();
	FVector Nw = Hit.ImpactNormal;
	if (FVector::DotProduct(Nw, D) > 0.f) Nw = -Nw;     // the side we are looking at
	OutP = T.InverseTransformPosition(Hit.ImpactPoint);
	OutN = T.InverseTransformVectorNoScale(Nw).GetSafeNormal();
	return true;
}

int32 AStrataGaragePawn::DecalAt(const FVector& P) const
{
	UStrataLiverySubsystem* L = Livery();
	if (!L) return -1;
	const TArray<FStrataDecal>& Ds = L->Get().Decals;
	for (int32 i = Ds.Num() - 1; i >= 0; --i)
	{
		const FVector N = FVector(Ds[i].N).GetSafeNormal();
		const FVector d = P - FVector(Ds[i].P);
		const double Along = FVector::DotProduct(d, N);
		if (FMath::Abs(Along) < 8.0 && (d - N * Along).Size() < Ds[i].Size * 0.55) return i;
	}
	return -1;
}

void AStrataGaragePawn::PointerDown(APlayerController* PC)
{
	UStrataLiverySubsystem* L = Livery();
	UStrataPaintSystem* Paint = LiveryComp ? LiveryComp->Paint : nullptr;
	int32 Z; FVector P, N;
	if (!L || !PickBike(PC, Z, P, N) || Z > 2) return;    // only the painted shell takes spray and decals
	if (Tool == 1)
	{
		if (!Paint || !Paint->IsReady()) { Toast(TEXT("喷涂资源缺失：请先运行 ue_paint.py")); return; }
		const int32 LockZ = bLock && SelectedZone < 3 ? SelectedZone : -1;
		if (LockZ >= 0 && Z != LockZ) { Toast(TEXT("笔刷锁定在当前部件：先在 SELECT 里换部件，或关闭 LOCK")); return; }
		FStrataStroke St;
		St.Color = bSolvent ? FColor::Black : InkColor();
		St.Size = bSolvent ? BrushSize * 1.35f : BrushSize;
		St.Opacity = 1.f;
		St.bHard = bSolvent || bMarker;
		St.bErase = bSolvent;
		St.Zone = LockZ;
		Paint->BeginStroke(St);
		Paint->AddPoint(P, N);
		Drag = EDrag::Stroke;
	}
	else if (Tool == 2)
	{
		DragBefore = L->Get();
		int32 Idx = DecalAt(P);
		if (Idx < 0)
		{
			if (L->Get().Decals.Num() >= 16) { Toast(TEXT("最多 16 个贴花")); return; }
			FStrataDecal D;
			D.Kind = DecalKind; D.Color = InkColor(); D.Size = DecalSize; D.Angle = FMath::DegreesToRadians(DecalAngle);
			D.P = FVector3f(P); D.N = FVector3f(N); D.S = 1.f;
			L->Change([&D](FStrataLivery& Lv) { Lv.Decals.Add(D); }, false, false);
			Idx = L->Get().Decals.Num() - 1;
			bDecalMoved = true;
		}
		else
		{
			bDecalMoved = false;
			const FStrataDecal& D = L->Get().Decals[Idx];
			DecalKind = D.Kind; DecalSize = D.Size; DecalAngle = FMath::RoundToFloat(FMath::RadiansToDegrees(D.Angle) / 5.f) * 5.f;
		}
		SelectedDecal = Idx;
		Drag = EDrag::Decal;
	}
}

void AStrataGaragePawn::PointerMove(APlayerController* PC)
{
	int32 Z; FVector P, N;
	const bool bHit = PickBike(PC, Z, P, N) && Z <= 2;
	if (Drag == EDrag::Stroke)
	{
		UStrataPaintSystem* Paint = LiveryComp ? LiveryComp->Paint : nullptr;
		if (!Paint) return;
		if (bHit) Paint->AddPoint(P, N); else Paint->BreakRun();
	}
	else if (Drag == EDrag::Decal && bHit)
	{
		UStrataLiverySubsystem* L = Livery();
		if (!L || !L->Get().Decals.IsValidIndex(SelectedDecal)) return;
		const FStrataDecal& Cur = L->Get().Decals[SelectedDecal];
		if (FVector::DistSquared(FVector(Cur.P), P) < 0.04) return;
		L->Change([this, &P, &N](FStrataLivery& Lv) { FStrataDecal& D = Lv.Decals[SelectedDecal]; D.P = FVector3f(P); D.N = FVector3f(N); D.S = 1.f; }, false, false);
		bDecalMoved = true;
	}
}

void AStrataGaragePawn::PointerUp()
{
	const EDrag D = Drag; Drag = EDrag::None;
	UStrataLiverySubsystem* L = Livery();
	if (D == EDrag::Stroke)
	{
		FStrataStroke St;
		if (LiveryComp && LiveryComp->Paint && LiveryComp->Paint->EndStroke(St) && L)
			L->Change([&St](FStrataLivery& Lv) { Lv.Strokes.Add(St); });
	}
	else if (D == EDrag::Decal && bDecalMoved && L)
	{
		L->CheckpointFrom(DragBefore);
		L->Persist();
	}
}

void AStrataGaragePawn::CancelDrag()
{
	const EDrag D = Drag; Drag = EDrag::None;
	if (D == EDrag::Stroke && LiveryComp && LiveryComp->Paint) LiveryComp->Paint->CancelStroke();
	if (D == EDrag::Decal && bDecalMoved)
		if (UStrataLiverySubsystem* L = Livery())
		{
			const FStrataLivery B = DragBefore;
			L->Change([&B](FStrataLivery& Lv) { Lv = B; }, false);
		}
}

void AStrataGaragePawn::UpdateRing(APlayerController* PC)
{
	if (!LiveryComp) return;
	LiveryComp->BrushRadius = 0.f;
	if (Tool != 1 || bDragging) return;
	int32 Z; FVector P, N;
	if (PickBike(PC, Z, P, N) && Z <= 2)
	{
		LiveryComp->BrushPos = P;
		LiveryComp->BrushRadius = (bSolvent ? BrushSize * 1.35f : BrushSize) * 0.5f;
	}
}

// ====================================================================== COLOR LAB: camera pick
void AStrataGaragePawn::TogglePick()
{
	if (bPickOn) StopPick(); else StartPick();
}

void AStrataGaragePawn::StartPick()
{
	bPickOn = true; bPickLocked = false; bPickHas = false; PickT = 0.f;
	PickSchemes.Reset(); ++PickSerial;
	TArray<FMediaCaptureDeviceInfo> Devs;
	MediaCaptureSupport::EnumerateVideoCaptureDevices(Devs);
	if (!Devs.Num()) { PickStatus = TEXT("没有找到摄像头：请连接摄像头后再试。"); return; }
	if (!CamPlayer)
	{
		CamPlayer = NewObject<UMediaPlayer>(this);
		CamPlayer->PlayOnOpen = true;
		CamPlayer->SetLooping(false);
		CamTex = NewObject<UMediaTexture>(this);
		CamTex->AutoClear = true;
		CamTex->SetMediaPlayer(CamPlayer);
		CamTex->UpdateResource();
		CamRT = UKismetRenderingLibrary::CreateRenderTarget2D(this, 96, 72, RTF_RGBA8_SRGB, FLinearColor::Black, false);
	}
	// prefer a real webcam over virtual devices
	int32 Pick = 0;
	for (int32 i = 0; i < Devs.Num(); ++i)
		if (!Devs[i].DisplayName.ToString().Contains(TEXT("Virtual"))) { Pick = i; break; }
	if (!CamPlayer->OpenUrl(Devs[Pick].Url))
	{
		PickStatus = TEXT("无法打开摄像头：请检查 Windows 隐私设置里的相机权限。");
		return;
	}
	PickStatus = FString::Printf(TEXT("把物品举到圆圈里，颜色会自动识别；满意后点 LOCK 锁定，再点方案应用。（%s）"), *Devs[Pick].DisplayName.ToString());
}

void AStrataGaragePawn::StopPick()
{
	if (!bPickOn) return;
	bPickOn = false;
	if (CamPlayer) CamPlayer->Close();
}

void AStrataGaragePawn::TogglePickLock()
{
	bPickLocked = !bPickLocked;
	if (bPickLocked && bPickHas)
	{
		// copy the object colour into the lab bar too
		FStrataSwatch Sw; Sw.Color = PickRGB; Sw.Weight = 1.f;
		LabPalette = { Sw };
		LabSchemes = PickSchemes;
		LabSource = FString::Printf(TEXT("物品 %s"), *StrataPalette::Hex(PickRGB));
		if (UI.IsValid()) UI->RebuildLab();
	}
}

void AStrataGaragePawn::TickPick(float Dt)
{
	if (!bPickOn || !CamPlayer || !CamTex || !CamRT || bPickLocked) return;
	PickT += Dt;
	if (PickT < 0.2f || !CamPlayer->IsPlaying()) return;
	PickT = 0.f;
	if (CamTex->GetWidth() <= 4) return;
	// cover-fit the frame into 96 x 72, mirrored like the web preview
	UCanvas* Canvas = nullptr; FVector2D Size; FDrawToRenderTargetContext Ctx;
	UKismetRenderingLibrary::BeginDrawCanvasToRenderTarget(this, CamRT, Canvas, Size, Ctx);
	if (Canvas)
	{
		const float TA = (float)CamTex->GetWidth() / FMath::Max(1, (int32)CamTex->GetHeight()), RA = 96.f / 72.f;
		FVector2D UV0(0, 0), UVS(1, 1);
		if (TA > RA) { UVS.X = RA / TA; UV0.X = (1.f - UVS.X) * 0.5f; } else { UVS.Y = TA / RA; UV0.Y = (1.f - UVS.Y) * 0.5f; }
		Canvas->K2_DrawTexture(CamTex, FVector2D(0, 0), Size, FVector2D(UV0.X + UVS.X, UV0.Y), FVector2D(-UVS.X, UVS.Y), FLinearColor::White, BLEND_Opaque);
	}
	UKismetRenderingLibrary::EndDrawCanvasToRenderTarget(this, Ctx);
	TArray<FColor> Px;
	FTextureRenderTargetResource* R = CamRT->GameThread_GetRenderTargetResource();
	if (!R || !R->ReadPixels(Px) || Px.Num() < 96 * 72) return;
	for (FColor& C : Px) C.A = 255;
	const float Cx = 48.f, Cy = 36.f, Rad = 72.f * 0.15f;
	TArray<FStrataSwatch> Pal = StrataPalette::ExtractWeighted(Px, 96, 72, 3, [&](int32 x, int32 y)
		{ const float d = FMath::Sqrt(FMath::Square(x - Cx) + FMath::Square(y - Cy)) / Rad; return d > 1.f ? 0.f : 1.f - d * d * 0.7f; }, 1);
	if (!Pal.Num()) return;
	const FColor Top = Pal[0].Color;
	const FVector3f T(Top.R, Top.G, Top.B);
	PickAcc = bPickHas ? PickAcc + (T - PickAcc) * 0.5f : T;    // settle over a few samples
	bPickHas = true;
	const FColor Prev = PickRGB;
	PickRGB = FColor((uint8)FMath::RoundToInt(PickAcc.X), (uint8)FMath::RoundToInt(PickAcc.Y), (uint8)FMath::RoundToInt(PickAcc.Z), 255);
	if (PickRGB == Prev && PickSchemes.Num()) return;
	PickSchemes = StrataPalette::SchemesFromColor(PickRGB);
	++PickSerial;
}

void AStrataGaragePawn::Ride()
{
	if (RideT >= 0.f) return;
	if (ArriveT >= 0.f) DropArriveWipe();
	RideT = 0.f; bFaded = false; bLeaving = false;
	if (Drag != EDrag::None) CancelDrag();
	StopPick();
	if (LiveryComp) { LiveryComp->BrushRadius = 0.f; LiveryComp->SelectedDecal = -1; }
	RideFromLoc = GetActorLocation(); RideFromRot = GetActorRotation();
	if (UI.IsValid()) UI->SetVisibility(EVisibility::Collapsed);
	if (LiveryComp) { LiveryComp->Selected = -1; LiveryComp->Hovered = -1; }
	if (APlayerController* PC = Cast<APlayerController>(GetController())) PC->bShowMouseCursor = false;
	// the hand-over wipe (StrataWipe.h): the race level takes it over and sweeps it out
	UStrataHandsSubsystem* HS = Hands();
	if (UGameViewportClient* VC = GetWorld()->GetGameViewport(); VC && HS)
	{
		TSharedPtr<SStrataWipe>& W = HS->HandOffWipe;
		if (W.IsValid()) VC->RemoveViewportWidgetContent(W.ToSharedRef());
		W = SNew(SStrataWipe);
		VC->AddViewportWidgetContent(W.ToSharedRef(), 60);
	}
}

void AStrataGaragePawn::UpdateRide(float Dt, APlayerController* PC)
{
	// the camera stays on the bike from wherever it was: no swing out to the full view, just a slow push in on the
	// bike's centre while the hand-over wipe covers the screen (the race level opens on its own studio framing)
	RideT += Dt;
	const float k = 1.f - FMath::Exp(-Dt * 2.5f);
	CurTarget = FMath::Lerp(CurTarget, FVector(0, 0, 48), k);
	CurDist = FMath::Lerp(CurDist, CurDist * 0.9f, k);
	const FVector T = OrbitTarget();
	const FVector P = T - FRotator(CurPitch, CurYaw, 0.f).Vector() * CurDist;
	FRotator Look = (T - P).Rotation();
	const float Off = FMath::Max(0.f, 1.f - RideT / 0.6f);     // the UI offset goes with the UI
	Look.Yaw += 1.3f * Off; Look.Pitch -= 1.4f * Off;
	SetActorLocationAndRotation(P, Look);
	// slats sweep in; the loading card is up (and held) before the level change
	if (UStrataHandsSubsystem* HS = Hands())
		if (HS->HandOffWipe.IsValid()) HS->HandOffWipe->Phase = FMath::Clamp((RideT - 0.15f) / 0.7f, 0.f, 1.f);
	if (!bLeaving && RideT >= 1.1f)
	{
		bLeaving = true;
		UGameplayStatics::OpenLevel(this, RaceLevel);
	}
}

AStrataGarageGameMode::AStrataGarageGameMode()
{
	DefaultPawnClass = AStrataGaragePawn::StaticClass();
	PlayerControllerClass = APlayerController::StaticClass();
}
