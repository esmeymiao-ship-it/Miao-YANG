#include "StrataCombat.h"
#include "RiverRider.h"
#include "StrataRoute.h"
#include "StrataAudio.h"
#include "StrataHands.h"
#include "Kismet/GameplayStatics.h"
#include "Components/SplineComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "GameFramework/PlayerController.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialInstanceDynamic.h"

namespace StrataCombatLocal
{
	constexpr float SC_HitLane = 1.05f, SC_ShotDmg = 18.f, SC_AcidDmg = 15.f, SC_BiteDmg = 10.f, SC_ShieldTime = 8.f, SC_OverTime = 8.f;
	const FLinearColor SC_ItemCol[3] = { FLinearColor(0.24f, 1.f, 0.54f), FLinearColor(0.25f, 0.82f, 1.f), FLinearColor(1.f, 0.24f, 0.94f) };
	const TCHAR* SC_ItemName[3] = { TEXT("REPAIR  修复 +35"), TEXT("SHIELD  护盾 8 秒"), TEXT("OVERCHARGE  超载 8 秒：射速翻倍、伤害翻倍") };
	const int32 SC_Order[6] = { 0, 1, 2, 0, 2, 1 };
	float SC_Rand() { return FMath::FRand(); }
	float SC_Smooth(float u) { u = FMath::Clamp(u, 0.f, 1.f); return u * u * (3.f - 2.f * u); }
	template <typename T> T* SC_LoadAsset(const TCHAR* Path) { return LoadObject<T>(nullptr, Path); }
	void SC_DestroyTree(USceneComponent* C)
	{
		if (!C) return;
		TArray<USceneComponent*> Kids; C->GetChildrenComponents(true, Kids);
		for (USceneComponent* K : Kids) if (K) K->DestroyComponent();
		C->DestroyComponent();
	}
}
using namespace StrataCombatLocal;

UStrataCombat::UStrataCombat()
{
	PrimaryComponentTick.bCanEverTick = false;     // driven by the rider's StepFull
}

// ====================================================================== setup
void UStrataCombat::Init(ARiverRider* InRider)
{
	Rider = InRider;
	BatBody = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_BatBody.Enemy_BatBody"));
	BatEyes = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_BatEyes.Enemy_BatEyes"));
	BatWingIn = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_BatWingIn.Enemy_BatWingIn"));
	BatWingOut = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_BatWingOut.Enemy_BatWingOut"));
	DroneBody = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_DroneBody.Enemy_DroneBody"));
	DroneEye = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_DroneEye.Enemy_DroneEye"));
	DroneRotor = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_DroneRotor.Enemy_DroneRotor"));
	DroneSpikes = SC_LoadAsset<UStaticMesh>(TEXT("/Game/Realms/Enemies/enemies_ue/StaticMeshes/Enemy_DroneSpikes.Enemy_DroneSpikes"));
	Sphere = SC_LoadAsset<UStaticMesh>(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	Cube = SC_LoadAsset<UStaticMesh>(TEXT("/Engine/BasicShapes/Cube.Cube"));
	Cylinder = SC_LoadAsset<UStaticMesh>(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	GlowBase = SC_LoadAsset<UMaterialInterface>(TEXT("/Game/Realms/Materials/M_CityNeon.M_CityNeon"));
	FxBase = SC_LoadAsset<UMaterialInterface>(TEXT("/Game/Realms/Materials/M_EnemyFx.M_EnemyFx"));
	BodyBase = SC_LoadAsset<UMaterialInterface>(TEXT("/Game/Realms/Materials/M_EnemyBody.M_EnemyBody"));
	bReady = Rider && BatBody && BatWingIn && BatWingOut && DroneBody && Sphere && Cube && Cylinder && GlowBase && FxBase && BodyBase;
	UE_LOG(LogTemp, Display, TEXT("[STRATA] combat ready=%d (bat %d drone %d glow %d fx %d body %d)"), bReady, BatBody != nullptr, DroneBody != nullptr, GlowBase != nullptr, FxBase != nullptr, BodyBase != nullptr);
	if (!bReady) return;

	Bubble = MakeMesh(Sphere, Rider->BikeMount, FTransform(FQuat::Identity, FVector(0.f, 0.f, 72.f), FVector(3.1f, 1.8f, 2.3f)));
	BubbleMat = FxMat(Bubble, FLinearColor(0.25f, 0.85f, 1.f), 2.f, 0.f, 1.f);
	Bubble->SetVisibility(false);
	BlastLight = NewObject<UPointLightComponent>(Rider);
	BlastLight->SetupAttachment(Rider->GetRootComponent());
	BlastLight->SetUsingAbsoluteLocation(true);
	BlastLight->SetIntensityUnits(ELightUnits::Candelas);
	BlastLight->SetIntensity(0.f); BlastLight->SetAttenuationRadius(1800.f); BlastLight->SetCastShadows(false);
	BlastLight->SetLightColor(FLinearColor(1.f, 0.6f, 0.3f));
	BlastLight->RegisterComponent();
	for (int32 i = 0; i < 10; ++i)
	{
		FStrataFx Fx; Fx.Mesh = MakeMesh(Cylinder, Rider->GetRootComponent());
		Fx.Mesh->SetUsingAbsoluteLocation(true); Fx.Mesh->SetUsingAbsoluteRotation(true); Fx.Mesh->SetUsingAbsoluteScale(true);
		Fx.Mat = FxMat(Fx.Mesh, FLinearColor(0.5f, 0.96f, 1.f), 8.f, 0.f);
		Fx.Mesh->SetVisibility(false); Fx.T = 0.f;
		Tracers.Add(Fx);
	}
}

UStaticMeshComponent* UStrataCombat::MakeMesh(UStaticMesh* Mesh, USceneComponent* Parent, const FTransform& Rel)
{
	UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(Rider);
	C->SetStaticMesh(Mesh);
	C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->SetGenerateOverlapEvents(false);
	C->SetCastShadow(false);
	C->SetupAttachment(Parent);
	C->SetRelativeTransform(Rel);
	C->RegisterComponent();
	return C;
}

UMaterialInstanceDynamic* UStrataCombat::Glow(UStaticMeshComponent* C, int32 Slot, const FLinearColor& Col, float K)
{
	UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(GlowBase, Rider);
	M->SetVectorParameterValue(TEXT("Col"), Col); M->SetScalarParameterValue(TEXT("K"), K);
	C->SetMaterial(Slot, M);
	return M;
}

UMaterialInstanceDynamic* UStrataCombat::FxMat(UStaticMeshComponent* C, const FLinearColor& Col, float K, float Opacity, float Fresnel)
{
	UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(FxBase, Rider);
	M->SetVectorParameterValue(TEXT("Col"), Col); M->SetScalarParameterValue(TEXT("K"), K);
	M->SetScalarParameterValue(TEXT("Opacity"), Opacity); M->SetScalarParameterValue(TEXT("Fresnel"), Fresnel);
	for (int32 i = 0; i < FMath::Max(1, C->GetNumMaterials()); ++i) C->SetMaterial(i, M);
	return M;
}

void UStrataCombat::Beam(UStaticMeshComponent* C, const FVector& A, const FVector& B, float Thick)
{
	const FVector D = B - A; const float L = FMath::Max(1.f, D.Size());
	C->SetWorldLocationAndRotation((A + B) * 0.5f, FRotationMatrix::MakeFromZ(D / L).Rotator());
	C->SetWorldScale3D(FVector(Thick / 100.f, Thick / 100.f, L / 100.f));
}

FVector UStrataCombat::WorldAt(float Sm, float LatM, float HM) const { return Rider->WorldAt(Sm, LatM, HM); }
float UStrataCombat::RiderS() const { return Rider->S / 100.f; }
float UStrataCombat::RiderLat() const { return Rider->Lat / 100.f; }

float UStrataCombat::RoadLat(float Sm, float Want) const
{
	const float W = StrataRoute::WidthAt(Sm);
	const float Lim = StrataRoute::ZoneAt(Sm).Edge == 1 ? FMath::Max(0.f, W / 2.f - 1.1f) : W / 2.f - 1.2f;
	return FMath::Clamp(Want, -Lim, Lim);
}

bool UStrataCombat::Free(float A, float B) const
{
	using namespace StrataRoute;
	for (const FBeamDef& D : BeamDefs) if (A < D.S + 50.f && B > D.S - 70.f) return false;
	if (A < JumpE + 30.f && B > JumpS - 90.f) return false;
	return true;
}

// ====================================================================== reset
void UStrataCombat::Reset()
{
	if (!bReady) return;
	using namespace StrataRoute;
	for (FStrataEnemy& E : Enemies) { if (E.Root) SC_DestroyTree(E.Root); if (E.Line) E.Line->DestroyComponent(); }
	Enemies.Reset();
	for (FStrataShot& Sh : Shots) { if (Sh.Core) SC_DestroyTree(Sh.Core); }
	Shots.Reset();
	for (FStrataItem& It : Items) if (It.Root) SC_DestroyTree(It.Root);
	Items.Reset();
	for (FStrataFx& B : Blasts) if (B.Mesh) B.Mesh->DestroyComponent();
	Blasts.Reset();
	Hp = GhostHp = 100.f; ShieldT = OverT = HitT = 0.f; Kills = Dodges = ShotDown = Wrecks = 0; DmgTaken = 0.f; ToastT = 0.f; Cooldown = 0.f;

	// waves: one every ~360 m, ~200 m long, never over a leap beam or the breach jump (web combat.js)
	Waves.Reset();
	int32 n = 0;
	for (float s = Start + 100.f; s < Finish - 160.f; s += 40.f)
	{
		const float e = s + 200.f;
		if (!Free(s, e)) continue;
		FStrataWave W; W.S = s; W.E = e; W.N = 2 + (n % 3 == 2 ? 2 : n % 2); W.bHeavy = n >= 2 && n % 2 == 0; W.bBats = s < BatsUntil;
		W.bDone = s < RiderS() - 1.f;
		Waves.Add(W); ++n; s += 320.f;
	}
	// road pick-ups every ~170 m
	int32 i = 0;
	for (float s = Start + 70.f; s < Finish - 40.f; s += 170.f)
	{
		if (!Free(s - 20.f, s + 20.f)) { s -= 120.f; continue; }
		if (s > RiderS()) AddItem(SC_Order[i % 6], s, RoadLat(s, (i % 2 ? 1.f : -1.f) * WidthAt(s) * 0.25f));
		++i;
	}
}

void UStrataCombat::ClearThreats(float Grace)
{
	// may run inside the shot / swoop loops (a hit that wrecks the bike): mark, the loops sweep them up
	for (FStrataShot& Sh : Shots) { Sh.bDone = true; if (Sh.Core) SC_DestroyTree(Sh.Core); Sh.Core = nullptr; }
	for (FStrataEnemy& E : Enemies)
	{
		E.Charge = -1.f; E.FireT = FMath::Max(E.FireT, Grace);
		if (E.Line) E.Line->SetVisibility(false);
		if (E.IsBat() && E.Mode != 0) { E.Mode = 0; E.Rel = E.HomeRel + 8.f; E.H = E.HomeH + 4.f; }
	}
}

// ====================================================================== enemies
void UStrataCombat::Spawn(int32 W, int32 i)
{
	const FStrataWave& Wave = Waves[W];
	FStrataEnemy E; E.Wave = W; E.Index = i; E.Ph = SC_Rand() * 6.28f; E.T = 0.f;
	const bool bDesert = RiderS() > 288.f;
	USceneComponent* Root = NewObject<USceneComponent>(Rider);
	Root->SetupAttachment(Rider->GetRootComponent());
	Root->SetUsingAbsoluteLocation(true); Root->SetUsingAbsoluteRotation(true); Root->SetUsingAbsoluteScale(true);
	Root->RegisterComponent();
	E.Root = Root;
	auto Body = [&](UStaticMeshComponent* C)
	{
		const TArray<FName> Slots = C->GetMaterialSlotNames();
		for (int32 k = 0; k < Slots.Num(); ++k)
		{
			const FString N = Slots[k].ToString();
			if (N.Contains(TEXT("Glow")) || N.Contains(TEXT("Rim")) || N.Contains(TEXT("Eye")))
			{
				FLinearColor Col; float K;
				if (N.Contains(TEXT("Eye"))) { Col = FLinearColor(1.f, 0.1f, 0.12f); K = 6.f; }
				else if (N.Contains(TEXT("Rim"))) { Col = E.Kind == EStrataFoe::Heavy ? FLinearColor(1.f, 0.54f, 0.12f) : FLinearColor(0.1f, 0.89f, 0.96f); K = 4.f; }
				else if (E.Kind == EStrataFoe::Brood) { Col = bDesert ? FLinearColor(1.f, 0.3f, 0.08f) : FLinearColor(0.7f, 0.3f, 1.f); K = 5.f; }
				else { Col = bDesert ? FLinearColor(1.f, 0.55f, 0.15f) : FLinearColor(0.2f, 0.9f, 1.f); K = bDesert ? 2.5f : 4.f; }
				UMaterialInstanceDynamic* G = Glow(C, k, Col, K);
				E.GlowMats.Add(G);
				if (N.Contains(TEXT("Eye"))) E.EyeMats.Add(G);
				continue;
			}
			UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(BodyBase, Rider);
			FLinearColor Tint(0.5f, 0.5f, 0.5f); float Metal = 0.f, Rough = 0.7f, UseVC = 1.f;
			if (N.Contains(TEXT("Fur"))) Tint = bDesert ? FLinearColor(0.32f, 0.22f, 0.13f) : FLinearColor(0.09f, 0.075f, 0.09f);
			else if (N.Contains(TEXT("Wing"))) { Tint = bDesert ? FLinearColor(0.42f, 0.26f, 0.16f) : FLinearColor(0.28f, 0.17f, 0.23f); Rough = 0.55f; }
			else if (N.Contains(TEXT("Hull"))) { Tint = FLinearColor(0.16f, 0.17f, 0.2f); Metal = 0.8f; Rough = 0.35f; UseVC = 0.f; }
			else if (N.Contains(TEXT("Plate"))) { Tint = FLinearColor(0.6f, 0.61f, 0.65f); Metal = 0.5f; Rough = 0.5f; UseVC = 0.f; }
			else { Tint = FLinearColor(0.03f, 0.03f, 0.035f); Metal = 0.3f; Rough = 0.5f; UseVC = 0.f; }
			if (E.Kind == EStrataFoe::Brood && N.Contains(TEXT("Fur"))) Tint = Tint * 0.7f;
			M->SetVectorParameterValue(TEXT("Tint"), Tint); M->SetScalarParameterValue(TEXT("UseVC"), UseVC);
			M->SetScalarParameterValue(TEXT("Metal"), Metal); M->SetScalarParameterValue(TEXT("Rough"), Rough); M->SetScalarParameterValue(TEXT("Flash"), 0.f);
			C->SetMaterial(k, M); E.BodyMats.Add(M);
		}
		C->SetCastShadow(true);
	};

	if (Wave.bBats)
	{
		const bool bBrood = Wave.bHeavy && i == 0;
		E.Kind = bBrood ? EStrataFoe::Brood : EStrataFoe::Bat;
		E.Hp = E.MaxHp = bBrood ? 5.f : 1.f;
		E.Scale = bBrood ? 2.6f : 1.6f;
		const int32 N = Wave.N + 2 + (Wave.bHeavy ? 1 : 0);
		E.Rel = 55.f + i * 5.f; E.Lat = (i % 2 ? 1.f : -1.f) * (3.f + i * 1.5f); E.H = 9.f;
		E.HomeRel = bBrood ? 26.f : 12.f + (i % 3) * 4.f + SC_Rand() * 3.f;
		E.HomeLat = bBrood ? 0.f : (i - (N - 1) / 2.f) * 2.4f;
		E.HomeH = bBrood ? 5.5f : 2.8f + (i % 2) * 1.6f;
		E.FireT = bBrood ? 2.5f : 2.2f + i * 1.1f + SC_Rand() * 1.5f;
		Body(MakeMesh(BatBody, Root));
		if (BatEyes) Body(MakeMesh(BatEyes, Root));
		for (int32 side = 0; side < 2; ++side)
		{
			const float sy = side == 0 ? 1.f : -1.f;
			UStaticMeshComponent* In = MakeMesh(BatWingIn, Root, FTransform(FQuat::Identity, FVector(0.f, 9.f * sy, 3.f), FVector(1.f, sy, 1.f)));
			Body(In); E.Parts.Add(In);
		}
		for (int32 side = 0; side < 2; ++side)
		{
			UStaticMeshComponent* Out = MakeMesh(BatWingOut, E.Parts[side], FTransform(FQuat::Identity, FVector(-4.f, 34.f, 2.f)));
			Body(Out); E.Parts.Add(Out);
		}
	}
	else
	{
		const bool bHeavy = Wave.bHeavy && i == 0;
		E.Kind = bHeavy ? EStrataFoe::Heavy : EStrataFoe::Drone;
		E.Hp = E.MaxHp = bHeavy ? 6.f : 3.f;
		E.Scale = bHeavy ? 2.3f : 1.6f;
		E.Rel = 75.f + i * 8.f; E.Lat = (i % 2 ? 1.f : -1.f) * (4.f + i * 2.f); E.H = 15.f;
		E.HomeRel = 13.f + (i % 3) * 5.f + SC_Rand() * 3.f;
		E.HomeLat = (i - (Wave.N - 1) / 2.f) * 3.4f;
		E.HomeH = 3.6f + (i % 2) * 2.2f + (bHeavy ? 1.f : 0.f);
		E.FireT = 1.6f + i * 0.9f + SC_Rand();
		Body(MakeMesh(DroneBody, Root));
		for (int32 side = 0; side < 2; ++side)
		{
			UStaticMeshComponent* R = MakeMesh(DroneRotor, Root, FTransform(FQuat::Identity, FVector(-5.f, (side == 0 ? 125.f : -125.f), 10.f)));
			Body(R); E.Parts.Add(R);
		}
		UStaticMeshComponent* Eye = MakeMesh(DroneEye, Root);
		Body(Eye); E.Parts.Add(Eye);
		if (bHeavy && DroneSpikes) Body(MakeMesh(DroneSpikes, Root));
	}
	Root->SetWorldScale3D(FVector(E.Scale));
	E.Line = MakeMesh(Cylinder, Rider->GetRootComponent());
	E.Line->SetUsingAbsoluteLocation(true); E.Line->SetUsingAbsoluteRotation(true); E.Line->SetUsingAbsoluteScale(true);
	E.LineMat = FxMat(E.Line, FLinearColor(1.f, 0.12f, 0.2f), 6.f, 0.f);
	E.Line->SetVisibility(false);
	E.Pos = E.PrevPos = WorldAt(RiderS() + E.Rel, E.Lat, E.H);
	Root->SetWorldLocation(E.Pos);
	Enemies.Add(E);
}

void UStrataCombat::Kill(int32 Idx, bool bByPlayer)
{
	FStrataEnemy& E = Enemies[Idx];
	E.bDead = true;
	const FVector P = E.Pos;
	if (E.Root) SC_DestroyTree(E.Root);
	if (E.Line) E.Line->DestroyComponent();
	E.Root = nullptr; E.Line = nullptr;
	if (!bByPlayer) return;
	const bool bBig = E.IsBig();
	Blast(P, bBig ? 4.5f : (E.IsBat() ? 2.f : 3.f), E.IsBat() ? (RiderS() > 288.f ? FLinearColor(1.f, 0.6f, 0.25f) : FLinearColor(0.4f, 0.9f, 1.f)) : FLinearColor(1.f, 0.69f, 0.35f));
	++Kills;
	if (Rider->Synth) Rider->Synth->Blast(bBig);
	switch (E.Kind)
	{
	case EStrataFoe::Bat: Rider->Feedback(E.Mode == 1 ? TEXT("SWOOP DOWN  俯冲中击落蝙蝠") : TEXT("BAT DOWN  蝙蝠已击落"), FColor(127, 246, 255)); break;
	case EStrataFoe::Brood: Rider->Feedback(TEXT("BROOD DOWN  巢母已击落"), FColor(127, 246, 255)); break;
	case EStrataFoe::Drone: Rider->Feedback(TEXT("DOWN  无人机已击毁"), FColor(127, 246, 255)); break;
	case EStrataFoe::Heavy: Rider->Feedback(TEXT("HEAVY DOWN  重型无人机已击毁"), FColor(127, 246, 255)); break;
	}
	const float Chance = bBig ? 0.9f : (E.IsBat() ? 0.2f : 0.35f);
	if (SC_Rand() < Chance)
	{
		const float s = RiderS() + FMath::Max(28.f, E.Rel + 10.f);
		const int32 Kinds[3] = { Hp < 55.f ? 0 : 1, Hp < 55.f ? 0 : 2, Hp < 55.f ? 1 : 0 };
		AddItem(Kinds[FMath::RandRange(0, 2)], s, RoadLat(s, E.Lat * 0.5f), true);
	}
}

void UStrataCombat::EnemyFire(FStrataEnemy& E)
{
	FStrataShot Sh; Sh.Rel = Sh.Rel0 = E.Rel; Sh.Lat = Sh.Lat0 = E.Lat; Sh.H = Sh.H0 = E.H; Sh.AimLat = E.AimLat;
	Sh.Dur = FMath::Clamp(E.Rel / 15.f, 1.1f, 2.2f); Sh.bAcid = E.IsBat();
	const FLinearColor Col = Sh.bAcid ? FLinearColor(0.45f, 1.f, 0.15f) : FLinearColor(1.f, 0.35f, 0.16f);
	Sh.Core = MakeMesh(Sphere, Rider->GetRootComponent(), FTransform(FQuat::Identity, FVector::ZeroVector, FVector(Sh.bAcid ? 0.5f : 0.4f)));
	Sh.Core->SetUsingAbsoluteLocation(true); Sh.Core->SetUsingAbsoluteRotation(true); Sh.Core->SetUsingAbsoluteScale(true);
	Glow(Sh.Core, 0, Col, 14.f);
	Sh.Halo = MakeMesh(Sphere, Sh.Core, FTransform(FQuat::Identity, FVector::ZeroVector, FVector(2.5f)));
	FxMat(Sh.Halo, Col, 3.f, 0.35f, 0.6f);
	Sh.Pos = E.Pos; Sh.Core->SetWorldLocation(Sh.Pos);
	Shots.Add(Sh);
	if (UStrataSynth* A = Rider->Synth)
	{
		if (Sh.bAcid) { A->Noise(UStrataSynth::Lowpass, 2200.f, 300.f, 0.3f, 0.35f); A->Tone(320.f, 120.f, 0.3f, 0.15f, UStrataSynth::Saw); }
		else A->Tone(340.f, 110.f, 0.35f, 0.18f, UStrataSynth::Saw);
	}
}

void UStrataCombat::ResolveShot(FStrataShot& Sh)
{
	Sh.bDone = true;
	const bool bLeapt = Rider->LeapT >= 0.f && Rider->LeapHeight() > 1.0f;
	const float D = FMath::Abs(RiderLat() - Sh.Lat);
	if (D < SC_HitLane && !bLeapt) { Damage(Sh.bAcid ? SC_AcidDmg : SC_ShotDmg, Sh.bAcid ? TEXT("acid") : TEXT("shot")); Blast(Sh.Pos, 1.2f, Sh.bAcid ? FLinearColor(0.45f, 1.f, 0.15f) : FLinearColor(1.f, 0.4f, 0.2f)); }
	else { ++Dodges; if (D < 3.2f || bLeapt) Rider->Feedback(bLeapt ? TEXT("DODGE  离车躲过") : TEXT("DODGE  转向躲过"), FColor(184, 240, 0)); }
	if (Sh.Core) SC_DestroyTree(Sh.Core);
	Sh.Core = nullptr;
}

void UStrataCombat::ResolveSwoop(FStrataEnemy& E)
{
	const bool bLeapt = Rider->LeapT >= 0.f && Rider->LeapHeight() > 1.0f;
	const float D = FMath::Abs(RiderLat() - E.Lat);
	if (D < SC_HitLane && !bLeapt) Damage(SC_BiteDmg, TEXT("bite"));
	else { ++Dodges; if (D < 3.2f || bLeapt) Rider->Feedback(bLeapt ? TEXT("DODGE  离车躲过俯冲") : TEXT("DODGE  转向躲过俯冲"), FColor(184, 240, 0)); }
}

void UStrataCombat::PoseEnemy(FStrataEnemy& E, float Dt, float BankLat)
{
	E.PrevPos = E.Pos;
	E.Pos = WorldAt(RiderS() + E.Rel, E.Lat, E.H);
	const FVector Cam = Rider->Camera->GetComponentLocation();
	FVector Look = (Cam - FVector(0.f, 0.f, 120.f)) - E.Pos;
	if (E.IsBat() && E.Mode == 2)
	{
		// climbing back over the camera: face where it flies (relative to the moving bike)
		const FVector Fwd = Rider->GetActorForwardVector();
		const FVector V = (E.Pos - E.PrevPos) - Fwd * (Rider->Speed * Dt);
		if (V.SizeSquared() > 1.f) Look = V;
	}
	FRotator R = FRotationMatrix::MakeFromXZ(Look.GetSafeNormal(), FVector::UpVector).Rotator();
	R.Roll += FMath::RadiansToDegrees(BankLat);
	if (E.IsBat() && E.Mode == 0) R.Pitch += 28.f;     // hovering bats rear up, showing the wing membranes to the rider
	E.Root->SetWorldLocationAndRotation(E.Pos, R);
	// hit flash
	E.FlashT = FMath::Max(0.f, E.FlashT - Dt);
	for (UMaterialInstanceDynamic* M : E.BodyMats) M->SetScalarParameterValue(TEXT("Flash"), E.FlashT > 0.f ? 1.f : 0.f);
	// lock line
	const bool bLine = E.Charge >= 0.f;
	E.Line->SetVisibility(bLine);
	if (bLine)
	{
		Beam(E.Line, E.Pos, WorldAt(RiderS() + 0.5f, E.AimLat, 1.0f), 4.f);
		E.LineMat->SetScalarParameterValue(TEXT("Opacity"), 0.35f + 0.65f * FMath::Abs(FMath::Sin(Clock * 18.f)));
	}
}

void UStrataCombat::UpdateBat(FStrataEnemy& E, float Dt, bool bRunning)
{
	const float Lim = StrataRoute::WidthAt(RiderS() + E.HomeRel) / 2.f + 3.f;
	const bool bBrood = E.Kind == EStrataFoe::Brood;
	if (!E.bLeaving && bRunning && RiderS() > Waves[E.Wave].E && E.Mode == 0) { E.bLeaving = true; E.Charge = -1.f; }
	float Bank = 0.f;
	if (E.Mode == 1)          // swoop: dive down the locked lane
	{
		E.ModeT += Dt; const float u = FMath::Min(1.f, E.ModeT / E.Dur);
		E.Rel = FMath::Lerp(E.Rel0, -1.f, u * u * (2.f - u));
		E.Lat = FMath::Lerp(E.Lat0, E.AimLat, FMath::Min(1.f, u * 1.25f));
		E.H = FMath::Lerp(E.H0, 1.15f, SC_Smooth(u));
		Bank = (E.AimLat - E.Lat) * 0.25f;
		if (u >= 1.f) { ResolveSwoop(E); E.Mode = 2; E.ModeT = 0.f; E.Rel0 = E.Rel; E.Lat0 = E.Lat; E.H0 = E.H; }
	}
	else if (E.Mode == 2)     // climb back over the camera and return to the formation ahead
	{
		E.ModeT += Dt; const float u = FMath::Min(1.f, E.ModeT / 1.9f), v = 1.f - u;
		const FVector2D P0(E.Rel0, E.H0), P1(-15.f, 10.f), P2(E.HomeRel, E.HomeH + 1.5f);
		const FVector2D P = P0 * v * v + P1 * 2.f * v * u + P2 * u * u;
		E.Rel = P.X; E.H = P.Y; E.Lat = FMath::Lerp(E.Lat0, E.HomeLat, SC_Smooth(u));
		if (u >= 1.f) { E.Mode = 0; E.FireT = 2.5f + SC_Rand() * 2.5f; }
	}
	else
	{
		float tRel, tLat, tH;
		if (E.bLeaving) { tRel = E.Rel + Dt * 30.f; tLat = E.Lat; tH = E.H + Dt * 8.f; }
		else
		{
			tRel = E.HomeRel + 2.5f * FMath::Sin(E.T * 1.3f + E.Ph) + 0.8f * FMath::Sin(E.T * 3.1f + 2.f * E.Ph);
			tLat = FMath::Clamp(E.HomeLat + 2.4f * FMath::Sin(E.T * 0.9f + E.Ph) + 0.7f * FMath::Sin(E.T * 3.7f + 1.3f * E.Ph), -Lim, Lim);
			tH = E.HomeH + 0.6f * FMath::Sin(E.T * 2.3f + E.Ph) + 0.18f * FMath::Sin(E.Flap);
		}
		const float k = E.bLeaving ? 1.f : 1.f - FMath::Exp(-Dt * (E.T < 2.f ? 1.8f : 3.f));
		E.Rel += (tRel - E.Rel) * k; E.Lat += (tLat - E.Lat) * k; E.H += (tH - E.H) * k;
		Bank = (tLat - E.Lat) * 0.2f;
		// lock on: the eyes flare and a red line marks the lane, then a swoop (small bats) or an acid spit (brood)
		if (bRunning && !E.bLeaving && E.T > 1.5f)
		{
			if (E.Charge < 0.f)
			{
				E.FireT -= Dt;
				if (E.FireT <= 0.f)
				{
					E.Charge = 0.f; E.AimLat = RiderLat();
					if (UStrataSynth* A = Rider->Synth) { A->Tone(2600.f, 3800.f, 0.22f, 0.07f, UStrataSynth::Square); A->Tone(3100.f, 2300.f, 0.18f, 0.05f, UStrataSynth::Square, 0.09f); }   // screech
				}
			}
			else
			{
				E.Charge += Dt;
				E.AimLat += (RiderLat() - E.AimLat) * FMath::Min(1.f, Dt * 2.5f);
				const float Need = bBrood ? 0.8f : 0.7f;
				if (E.Charge >= Need)
				{
					E.Charge = -1.f;
					if (bBrood) { EnemyFire(E); E.FireT = 2.4f + SC_Rand() * 1.4f; }
					else { if (Rider->Synth) Rider->Synth->Noise(UStrataSynth::Bandpass, 400.f, 2600.f, 0.6f, 0.35f); E.Mode = 1; E.ModeT = 0.f; E.Dur = FMath::Clamp(E.Rel / 16.f, 0.65f, 1.2f); E.Rel0 = E.Rel; E.Lat0 = E.Lat; E.H0 = E.H; }
				}
			}
		}
	}
	// wings: fast flapping, a swept glide while diving
	const float Hz = bBrood ? 3.6f : 8.f;
	float Inner, Outer;
	if (E.Mode == 1) { Inner = -12.f; Outer = 28.f; }
	else { E.Flap += Dt * Hz * 2.f * PI; Inner = 42.f * FMath::Sin(E.Flap) + 6.f; Outer = 30.f * FMath::Sin(E.Flap - 1.f) + 4.f; }
	if (E.Parts.Num() >= 4)
	{
		E.Parts[0]->SetRelativeRotation(FRotator(0.f, 0.f, Inner));
		E.Parts[1]->SetRelativeRotation(FRotator(0.f, 0.f, -Inner));
		E.Parts[2]->SetRelativeRotation(FRotator(0.f, 0.f, Outer));
		E.Parts[3]->SetRelativeRotation(FRotator(0.f, 0.f, Outer));
	}
	const float Ch = E.Charge >= 0.f ? E.Charge / 0.75f : (E.Mode == 1 ? 1.f : 0.f);
	for (UMaterialInstanceDynamic* M : E.GlowMats) M->SetScalarParameterValue(TEXT("K"), 3.f + Ch * 14.f);
	PoseEnemy(E, Dt, Bank);
}

void UStrataCombat::UpdateDrone(FStrataEnemy& E, float Dt, bool bRunning)
{
	const float Lim = StrataRoute::WidthAt(RiderS() + E.HomeRel) / 2.f + 5.f;
	if (!E.bLeaving && bRunning && RiderS() > Waves[E.Wave].E) { E.bLeaving = true; E.Charge = -1.f; }
	float tRel, tLat, tH;
	if (E.bLeaving) { tRel = E.Rel + Dt * 30.f; tLat = E.Lat; tH = E.H + Dt * 9.f; }
	else
	{
		tRel = E.HomeRel + FMath::Sin(E.T * 0.7f + E.Ph) * 3.f;
		tLat = FMath::Clamp(E.HomeLat + FMath::Sin(E.T * 0.45f + E.Ph) * 3.2f, -Lim, Lim);
		tH = E.HomeH + FMath::Sin(E.T * 1.6f + E.Ph) * 0.35f;
	}
	const float k = E.bLeaving ? 1.f : 1.f - FMath::Exp(-Dt * (E.T < 2.f ? 1.6f : 2.2f));
	E.Rel += (tRel - E.Rel) * k; E.Lat += (tLat - E.Lat) * k; E.H += (tH - E.H) * k;
	if (bRunning && !E.bLeaving && E.T > 2.f)
	{
		if (E.Charge < 0.f) { E.FireT -= Dt; if (E.FireT <= 0.f) { E.Charge = 0.f; E.AimLat = RiderLat(); if (Rider->Synth) Rider->Synth->Tone(880.f, 1760.f, 0.6f, 0.06f); } }
		else
		{
			E.Charge += Dt;
			E.AimLat += (RiderLat() - E.AimLat) * FMath::Min(1.f, Dt * 2.5f);     // tracks you while locking, then commits
			if (E.Charge >= 0.8f) { EnemyFire(E); E.Charge = -1.f; E.FireT = (E.Kind == EStrataFoe::Heavy ? 1.8f : 2.6f) + SC_Rand() * 1.6f; }
		}
	}
	const float Ch = E.Charge >= 0.f ? E.Charge / 0.8f : 0.f;
	for (UMaterialInstanceDynamic* M : E.EyeMats)     // the eye heats up while locking (rims keep their colour)
	{ M->SetScalarParameterValue(TEXT("K"), 6.f + Ch * 14.f); M->SetVectorParameterValue(TEXT("Col"), FLinearColor(1.f, 0.1f + Ch * 0.25f, 0.12f)); }
	if (E.Parts.Num() >= 3)
	{
		E.Parts[0]->AddLocalRotation(FRotator(0.f, Dt * 2400.f, 0.f));
		E.Parts[1]->AddLocalRotation(FRotator(0.f, -Dt * 2400.f, 0.f));
		E.Parts[2]->SetRelativeScale3D(FVector(1.f + Ch * 0.6f));
	}
	PoseEnemy(E, Dt, (tLat - E.Lat) * 0.15f);
}

// ====================================================================== items
void UStrataCombat::AddItem(int32 Kind, float Sm, float LatM, bool bDrop)
{
	FStrataItem It; It.Kind = Kind; It.S = Sm; It.Lat = LatM; It.bDrop = bDrop; It.T = SC_Rand() * 6.f;
	USceneComponent* Root = NewObject<USceneComponent>(Rider);
	Root->SetupAttachment(Rider->GetRootComponent());
	Root->SetUsingAbsoluteLocation(true); Root->SetUsingAbsoluteRotation(true); Root->SetUsingAbsoluteScale(true);
	Root->RegisterComponent();
	const float Sc = FMath::Clamp(Sm * 100.f, 0.f, Rider->Route->GetSplineLength());
	const FVector T = Rider->Route->GetTangentAtDistanceAlongSpline(Sc, ESplineCoordinateSpace::World);
	Root->SetWorldLocationAndRotation(WorldAt(Sm, LatM, 0.f), FRotator(0.f, T.Rotation().Yaw, 0.f));
	It.Root = Root;
	USceneComponent* Shape = NewObject<USceneComponent>(Rider);
	Shape->SetupAttachment(Root); Shape->SetRelativeLocation(FVector(0.f, 0.f, 125.f)); Shape->RegisterComponent();
	It.Shape = Shape;
	const FLinearColor Col = SC_ItemCol[Kind];
	UMaterialInstanceDynamic* M = nullptr;
	auto Part = [&](UStaticMesh* Mesh, const FTransform& Tr) { UStaticMeshComponent* C = MakeMesh(Mesh, Shape, Tr); if (!M) M = Glow(C, 0, Col, 6.f); else C->SetMaterial(0, M); };
	if (Kind == 0) { Part(Cube, FTransform(FQuat::Identity, FVector::ZeroVector, FVector(0.2f, 0.62f, 0.2f))); Part(Cube, FTransform(FQuat::Identity, FVector::ZeroVector, FVector(0.2f, 0.2f, 0.62f))); }
	else if (Kind == 1) Part(Cylinder, FTransform(FRotator(90.f, 0.f, 0.f).Quaternion(), FVector::ZeroVector, FVector(0.72f, 0.72f, 0.16f)));
	else Part(Cube, FTransform(FRotator(45.f, 0.f, 45.f).Quaternion(), FVector::ZeroVector, FVector(0.42f)));
	It.Shell = MakeMesh(Sphere, Shape, FTransform(FQuat::Identity, FVector::ZeroVector, FVector(1.24f)));
	FxMat(It.Shell, Col, 2.f, 0.5f, 1.f);
	FxMat(MakeMesh(Cylinder, Root, FTransform(FQuat::Identity, FVector(0.f, 0.f, 3.f), FVector(1.7f, 1.7f, 0.02f))), Col, 1.5f, 0.3f, 0.f);
	FxMat(MakeMesh(Cylinder, Root, FTransform(FQuat::Identity, FVector(0.f, 0.f, 60.f), FVector(0.5f, 0.5f, 1.2f))), Col, 1.5f, 0.15f, 1.f);
	Root->SetVisibility(false, true);
	Items.Add(It);
}

void UStrataCombat::Pickup(FStrataItem& It)
{
	It.bTaken = true;
	Blast(It.Shape->GetComponentLocation(), 1.2f, SC_ItemCol[It.Kind]);
	if (It.Root) SC_DestroyTree(It.Root);
	It.Root = nullptr;
	if (It.Kind == 0) Hp = FMath::Min(100.f, Hp + 35.f);
	if (It.Kind == 1) ShieldT = SC_ShieldTime;
	if (It.Kind == 2) OverT = SC_OverTime;
	SetToast(SC_ItemName[It.Kind], SC_ItemCol[It.Kind], 1.6f);
	if (UStrataSynth* A = Rider->Synth) { A->Tone(660.f, 1320.f, 0.25f, 0.2f, UStrataSynth::Triangle); A->Tone(990.f, 1980.f, 0.25f, 0.14f, UStrataSynth::Triangle, 0.08f); }
}

// ====================================================================== player gun
void UStrataCombat::Shoot(const FVector& Origin, const FVector& Dir)
{
	const bool bOver = OverT > 0.f;
	int32 BestE = -1, BestS = -1; float Bt = TNumericLimits<float>::Max();
	for (int32 i = 0; i < Enemies.Num(); ++i)
	{
		const FStrataEnemy& E = Enemies[i];
		if (E.bDead || E.T < 0.6f || E.bLeaving || (E.Mode == 2 && E.Rel < 3.f)) continue;
		const float R = E.IsBat() ? (E.Kind == EStrataFoe::Brood ? 1.9f : 1.1f) : 1.4f * (E.Kind == EStrataFoe::Heavy ? 1.45f : 1.f);
		const FVector D = (E.Pos - Origin) / 100.f; const float t = FVector::DotProduct(D, Dir);
		if (t < 2.f || t > 140.f) continue;
		const float Perp = (D - Dir * t).Size();
		if (Perp < R + 0.45f + t * 0.012f && t < Bt) { Bt = t; BestE = i; BestS = -1; }
	}
	for (int32 i = 0; i < Shots.Num(); ++i)
	{
		const FStrataShot& Sh = Shots[i];
		if (Sh.bDone) continue;
		const FVector D = (Sh.Pos - Origin) / 100.f; const float t = FVector::DotProduct(D, Dir);
		if (t < 2.f || t > 140.f) continue;
		if ((D - Dir * t).Size() < 0.55f + 0.45f + t * 0.012f && t < Bt) { Bt = t; BestS = i; BestE = -1; }
	}
	const FVector From = Rider->BikeMount->GetComponentTransform().TransformPosition(FVector(75.f, 0.f, 72.f));
	FVector To = Origin + Dir * 9000.f;
	if (BestE >= 0) To = Enemies[BestE].Pos;
	if (BestS >= 0) To = Shots[BestS].Pos;
	Tracer(From, To, bOver);
	Cooldown = bOver ? 0.09f : 0.18f;
	if (Rider->Synth) Rider->Synth->Tone(bOver ? 1400.f : 1000.f, bOver ? 500.f : 320.f, 0.09f, 0.14f, UStrataSynth::Square);
	if (BestS >= 0)
	{
		FStrataShot& Sh = Shots[BestS]; Sh.bDone = true; Blast(Sh.Pos, 0.8f, FLinearColor(1.f, 0.8f, 0.4f));
		if (Sh.Core) SC_DestroyTree(Sh.Core);
		Sh.Core = nullptr; ++ShotDown; HitT = 0.12f;
		if (Rider->Synth) Rider->Synth->Tone(2000.f, 600.f, 0.08f, 0.1f, UStrataSynth::Triangle);
	}
	else if (BestE >= 0)
	{
		FStrataEnemy& E = Enemies[BestE];
		E.Hp -= bOver ? 2.f : 1.f; E.FlashT = 0.12f; HitT = 0.12f;
		if (Rider->Synth) Rider->Synth->Tone(1500.f, 900.f, 0.06f, 0.12f, UStrataSynth::Square);
		if (E.Hp <= 0.f) Kill(BestE, true);
		else Blast(E.Pos, 0.6f, FLinearColor(0.6f, 0.95f, 1.f));
	}
}

void UStrataCombat::FireAtScreen(const FVector2D& P)
{
	APlayerController* PC = Cast<APlayerController>(Rider->GetController());
	FVector O, D;
	if (PC && PC->DeprojectScreenPositionToWorld(P.X, P.Y, O, D)) Shoot(O, D.GetSafeNormal());
}

void UStrataCombat::FireAuto()
{
	// aim at the most urgent threat: an incoming shot, else the nearest flyer
	const FVector O = Rider->Camera->GetComponentLocation();
	const FVector* Best = nullptr; float Bk = TNumericLimits<float>::Max();
	for (const FStrataShot& Sh : Shots) if (!Sh.bDone && Sh.Rel - 1000.f < Bk) { Bk = Sh.Rel - 1000.f; Best = &Sh.Pos; }
	for (const FStrataEnemy& E : Enemies)
	{
		if (E.bDead || E.T < 0.6f || E.bLeaving || (E.Mode == 2 && E.Rel < 3.f)) continue;
		const float Key = E.Mode == 1 ? E.Rel - 500.f : E.Rel;      // a diving bat comes before the rest
		if (Key < Bk) { Bk = Key; Best = &E.Pos; }
	}
	if (!Best) { Cooldown = 0.18f; return; }
	Shoot(O, (*Best - O).GetSafeNormal());
}

void UStrataCombat::Tracer(const FVector& From, const FVector& To, bool bOver)
{
	FStrataFx* Fx = nullptr;
	for (FStrataFx& T : Tracers) if (T.T <= 0.f) { Fx = &T; break; }
	if (!Fx) Fx = &Tracers[0];
	Fx->T = 0.1f; Fx->Mesh->SetVisibility(true);
	Fx->Mat->SetVectorParameterValue(TEXT("Col"), bOver ? FLinearColor(1.f, 0.42f, 0.96f) : FLinearColor(0.5f, 0.96f, 1.f));
	Fx->Mat->SetScalarParameterValue(TEXT("Opacity"), 1.f);
	Beam(Fx->Mesh, From, To, bOver ? 7.f : 5.f);
}

void UStrataCombat::Blast(const FVector& P, float R, const FLinearColor& Col)
{
	FStrataFx B; B.Mesh = MakeMesh(Sphere, Rider->GetRootComponent());
	B.Mesh->SetUsingAbsoluteLocation(true); B.Mesh->SetUsingAbsoluteRotation(true); B.Mesh->SetUsingAbsoluteScale(true);
	B.Mesh->SetWorldLocation(P); B.Mesh->SetWorldScale3D(FVector(0.6f));
	B.Mat = FxMat(B.Mesh, Col, 4.f, 1.f, 0.3f);
	B.T = 0.f; B.Life = 0.45f; B.R = R; B.Col = Col;
	Blasts.Add(B);
	if (R >= 1.5f && BlastLight)
	{
		BlastLight->SetWorldLocation(P); BlastLight->SetLightColor(Col); BlastPeak = 30000.f * R / 3.f; BlastLight->SetIntensity(BlastPeak); BlastLightT = 0.35f;
	}
}

void UStrataCombat::Flash(const FLinearColor& Col, float A)
{
	if (APlayerController* PC = Cast<APlayerController>(Rider->GetController()))
		if (PC->PlayerCameraManager) PC->PlayerCameraManager->StartCameraFade(A, 0.f, 0.35f, Col, false, false);
}

void UStrataCombat::Damage(float N, const TCHAR* Why)
{
	if (!bReady || Rider->bFinished) return;
	if (ShieldT > 0.f)
	{
		Flash(FLinearColor(0.25f, 0.82f, 1.f), 0.25f);
		BubbleK = 6.f; BubbleMat->SetScalarParameterValue(TEXT("K"), BubbleK);
		if (Rider->Synth) Rider->Synth->Tone(700.f, 1400.f, 0.2f, 0.2f, UStrataSynth::Triangle);
		Rider->Feedback(TEXT("SHIELD  护盾挡下了攻击"), FColor(127, 227, 255));
		return;
	}
	Hp = FMath::Max(0.f, Hp - N); DmgTaken += N;
	Flash(FLinearColor(1.f, 0.18f, 0.39f), 0.38f);
	const FString W(Why);
	if (Rider->Synth && (W == TEXT("shot") || W == TEXT("acid") || W == TEXT("bite"))) Rider->Synth->Hit();
	if (W == TEXT("shot")) Rider->Feedback(FString::Printf(TEXT("HIT  被击中 -%.0f"), N), FColor(255, 46, 99));
	else if (W == TEXT("acid")) Rider->Feedback(FString::Printf(TEXT("ACID  被酸液击中 -%.0f"), N), FColor(140, 255, 60));
	else if (W == TEXT("bite")) Rider->Feedback(FString::Printf(TEXT("BITE  被蝙蝠撞中 -%.0f"), N), FColor(255, 46, 99));
	if (Hp <= 0.f) Rider->Wreck();
}

// ====================================================================== per frame
void UStrataCombat::Update(float Dt, bool bRunning)
{
	if (!bReady) return;
	Clock += Dt;
	const float Sm = RiderS(), L = RiderLat();

	// pick-ups spin; collected when the bike passes through their lane
	for (FStrataItem& It : Items)
	{
		if (It.bTaken || !It.Root) continue;
		const bool bNear = FMath::Abs(It.S - Sm) < 160.f;
		It.Root->SetVisibility(bNear, true);
		if (!bNear) continue;
		It.T += Dt;
		It.Shape->SetRelativeLocationAndRotation(FVector(0.f, 0.f, 125.f + FMath::Sin(It.T * 2.5f) * 12.f), FRotator(0.f, FMath::RadiansToDegrees(It.T * 2.2f), 0.f));
		if (bRunning && Sm >= It.S - 0.6f && Sm <= It.S + 1.2f && FMath::Abs(L - It.Lat) < 1.5f && Rider->bGrounded && Rider->LeapT < 0.f) Pickup(It);
		else if (It.bDrop && Sm > It.S + 40.f) { It.bTaken = true; SC_DestroyTree(It.Root); It.Root = nullptr; }
	}
	Items.RemoveAll([](const FStrataItem& It) { return It.bTaken; });

	// buffs
	if (bRunning) { ShieldT = FMath::Max(0.f, ShieldT - Dt); OverT = FMath::Max(0.f, OverT - Dt); }
	Bubble->SetVisibility(ShieldT > 0.f);
	if (ShieldT > 0.f)
	{
		const float A = ShieldT > 2.f ? 1.f : (0.4f + 0.6f * (FMath::Sin(Clock * 20.f) > 0.f ? 1.f : 0.f)) * FMath::Min(1.f, ShieldT * 2.f);
		BubbleMat->SetScalarParameterValue(TEXT("Opacity"), A);
		BubbleK = FMath::Max(2.f, BubbleK - Dt * 12.f);
		BubbleMat->SetScalarParameterValue(TEXT("K"), BubbleK);
	}

	// waves
	if (bRunning)
		for (int32 w = 0; w < Waves.Num(); ++w)
		{
			FStrataWave& W = Waves[w];
			if (W.bDone || Sm < W.S || Sm >= W.E) continue;
			W.bDone = true;
			const int32 N = W.bBats ? W.N + 2 + (W.bHeavy ? 1 : 0) : W.N;
			for (int32 i = 0; i < N; ++i) Spawn(w, i);
			if (UStrataSynth* A = Rider->Synth) { A->Tone(520.f, 520.f, 0.18f, 0.2f, UStrataSynth::Square); A->Tone(520.f, 520.f, 0.18f, 0.2f, UStrataSynth::Square, 0.28f); }
			if (W.bBats) SetToast(W.bHeavy ? TEXT("WARNING  巢母蝙蝠来袭：它会吐酸液，小蝙蝠会俯冲撞你的车道") : TEXT("BATS  蝙蝠群来袭：眼睛变红就要俯冲了，转向或离车躲开，鼠标点击射击"),
				W.bHeavy ? FLinearColor(1.f, 0.45f, 0.2f) : FLinearColor(0.5f, 0.95f, 1.f));
			else SetToast(W.bHeavy ? TEXT("WARNING  重型无人机来袭：点击射击，或转向躲避") : TEXT("DRONES  无人机来袭：鼠标点击射击，F 自动瞄准，转向躲避火力"),
				W.bHeavy ? FLinearColor(1.f, 0.45f, 0.2f) : FLinearColor(0.5f, 0.95f, 1.f));
		}

	// flyers
	for (int32 i = 0; i < Enemies.Num(); ++i)
	{
		FStrataEnemy& E = Enemies[i];
		if (E.bDead) continue;
		E.T += Dt;
		if (E.IsBat()) UpdateBat(E, Dt, bRunning); else UpdateDrone(E, Dt, bRunning);
		if (E.bLeaving && (E.Rel > 140.f || E.H > 40.f)) Kill(i, false);
	}
	Enemies.RemoveAll([](const FStrataEnemy& E) { return E.bDead; });

	// enemy shots fly down their lane towards the bike
	for (FStrataShot& Sh : Shots)
	{
		if (Sh.bDone) continue;
		Sh.T += Dt; const float u = FMath::Min(1.f, Sh.T / Sh.Dur);
		Sh.Rel = Sh.Rel0 * (1.f - u);
		Sh.Lat = FMath::Lerp(Sh.Lat0, Sh.AimLat, FMath::Min(1.f, u * 1.15f));
		Sh.H = FMath::Lerp(Sh.H0, 1.05f, SC_Smooth(u));
		Sh.Pos = WorldAt(Sm + Sh.Rel, Sh.Lat, Sh.H);
		Sh.Core->SetWorldLocation(Sh.Pos);
		Sh.Core->SetWorldScale3D(FVector((Sh.bAcid ? 0.5f : 0.4f) * (1.f + FMath::Sin(Clock * 30.f) * 0.12f)));
		if (u >= 1.f) ResolveShot(Sh);
	}
	Shots.RemoveAll([](const FStrataShot& Sh) { return Sh.bDone; });

	// player gun: left mouse at the cursor, F / gamepad X at the most urgent threat
	Cooldown = FMath::Max(0.f, Cooldown - Dt);
	if (APlayerController* PC = Cast<APlayerController>(Rider->GetController()))
	{
		UStrataHandsSubsystem* HN = Rider->Hands;
		bHandAim = HN && HN->IsLive() && HN->bRight;
		bHandLock = false;
		if (bHandAim)
		{
			// hand aim is coarse: the crosshair is pulled onto the nearest target within reach (web combat.js)
			int32 VW = 0, VH = 0; PC->GetViewportSize(VW, VH);
			const FVector2D Raw(HN->X * VW, HN->Y * VH);
			const float Reach = 130.f * VH / 1080.f;
			float Bd = Reach; FVector2D Best = Raw; bool bAny = false;
			auto Try = [&](const FVector& P) { FVector2D S; if (PC->ProjectWorldLocationToScreen(P, S)) { const float d = FVector2D::Distance(S, Raw); if (d < Bd) { Bd = d; Best = S; bAny = true; } } };
			for (const FStrataEnemy& E : Enemies) if (!E.bDead && E.T > 0.6f && !E.bLeaving) Try(E.Pos);
			for (const FStrataShot& Sh : Shots) if (!Sh.bDone) Try(Sh.Pos);
			const float Pull = bAny ? 0.7f * (1.f - Bd / Reach) + 0.25f : 0.f;
			Aim = Raw + (Best - Raw) * Pull; bAimValid = true; bHandLock = bAny && Pull > 0.6f;
			if (bRunning && Cooldown <= 0.f && HN->bFire) FireAtScreen(Aim);
		}
		else
		{
			float X, Y; bAimValid = PC->GetMousePosition(X, Y);
			if (bAimValid) Aim = FVector2D(X, Y);
		}
		if (bRunning && Cooldown <= 0.f)
		{
			if (!bHandAim && bAimValid && PC->IsInputKeyDown(EKeys::LeftMouseButton)) FireAtScreen(Aim);
			else if (PC->IsInputKeyDown(EKeys::F) || PC->IsInputKeyDown(EKeys::Gamepad_FaceButton_Left)) FireAuto();
		}
	}
	for (FStrataFx& T : Tracers)
		if (T.T > 0.f) { T.T -= Dt; T.Mat->SetScalarParameterValue(TEXT("Opacity"), FMath::Max(0.f, T.T / 0.1f)); if (T.T <= 0.f) T.Mesh->SetVisibility(false); }
	for (FStrataFx& B : Blasts)
	{
		B.T += Dt; const float u = B.T / B.Life;
		B.Mesh->SetWorldScale3D(FVector(2.f * (0.3f + u * B.R)));
		B.Mat->SetScalarParameterValue(TEXT("Opacity"), FMath::Max(0.f, 1.f - u));
		if (u >= 1.f) { B.Mesh->DestroyComponent(); B.Mesh = nullptr; }
	}
	Blasts.RemoveAll([](const FStrataFx& B) { return B.Mesh == nullptr; });
	if (BlastLightT > 0.f) { BlastLightT -= Dt; BlastLight->SetIntensity(FMath::Max(0.f, BlastLightT / 0.35f) * BlastPeak); if (BlastLightT <= 0.f) BlastLight->SetIntensity(0.f); }
	HitT = FMath::Max(0.f, HitT - Dt);
	ToastT -= Dt;
	GhostHp += (Hp - GhostHp) * FMath::Min(1.f, Dt * (Hp < GhostHp ? 2.5f : 20.f));
}
