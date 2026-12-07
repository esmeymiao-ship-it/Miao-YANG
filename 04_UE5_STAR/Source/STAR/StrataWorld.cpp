#include "StrataWorld.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/DirectionalLight.h"
#include "Engine/SkyLight.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "RiverRider.h"

namespace
{
	// outdoor calibration (tuned against the web screenshots)
	float CityExposureDrop = 1.6f;
	float CityFogScale = 1.0f;
	FLinearColor Hex(const TCHAR* H) { return FLinearColor(FColor::FromHex(H)); }
	// web map.js LOOKS: s, fog, near, far, sky, hemiS, hemiG, hemi, key, keyI, under, exp
	struct FRaw { float S; const TCHAR* Fog; float Near, Far; const TCHAR* Sky; const TCHAR* HS; const TCHAR* HG; float Hemi; const TCHAR* Key; float KeyI, Under, Exp; };
	const FRaw GLooks[] = {
		{ 0,    TEXT("0b141c"), 30, 210,  TEXT("0b141c"), TEXT("7fa6c8"), TEXT("1b2026"), 0.3f,  TEXT("bcd6ff"), 0.35f, 1, 1.35f },
		{ 230,  TEXT("0b141c"), 30, 210,  TEXT("0b141c"), TEXT("7fa6c8"), TEXT("1b2026"), 0.3f,  TEXT("bcd6ff"), 0.35f, 1, 1.35f },
		{ 300,  TEXT("2d2a27"), 45, 240,  TEXT("1e1c1b"), TEXT("9aa3b4"), TEXT("4a3c30"), 0.4f,  TEXT("ffe0bc"), 0.9f,  1, 1.55f },
		{ 1150, TEXT("2d2a27"), 45, 240,  TEXT("1e1c1b"), TEXT("9aa3b4"), TEXT("4a3c30"), 0.4f,  TEXT("ffe0bc"), 0.9f,  1, 1.55f },
		{ 1300, TEXT("6e5866"), 14, 200,  TEXT("2a2030"), TEXT("a891b8"), TEXT("5a4038"), 1.1f,  TEXT("ffd2b0"), 1.6f,  1, 1.05f },
		{ 1470, TEXT("6e5866"), 14, 200,  TEXT("2a2030"), TEXT("a891b8"), TEXT("5a4038"), 1.1f,  TEXT("ffd2b0"), 1.6f,  1, 1.05f },
		{ 1545, TEXT("c7a6b9"), 90, 1900, TEXT("c39ab4"), TEXT("dcc6ea"), TEXT("5f4b5e"), 1.15f, TEXT("ffc79a"), 2.6f,  0, 1.0f },
		{ 3040, TEXT("c7a6b9"), 90, 1900, TEXT("c39ab4"), TEXT("dcc6ea"), TEXT("5f4b5e"), 1.15f, TEXT("ffc79a"), 2.6f,  0, 1.0f },
		{ 3180, TEXT("b9575c"), 40, 820,  TEXT("b9575c"), TEXT("ffc0b0"), TEXT("5a2224"), 1.2f,  TEXT("ffb08a"), 2.2f,  0.55f, 1.0f },
		{ 9999, TEXT("b9575c"), 40, 820,  TEXT("b9575c"), TEXT("ffc0b0"), TEXT("5a2224"), 1.2f,  TEXT("ffb08a"), 2.2f,  0.55f, 1.0f },
	};
	// indoor stretches (pipe through the breach block, tunnel tower)
	const FVector2f GIndoor[] = { { 1672.f, 1768.f }, { 2596.f, 2644.f } };
	// web SUN_DIR (three) = (834, 334, -1138) -> UE (x, z, y)
	const FVector GSunDir = FVector(834.0, -1138.0, 334.0).GetSafeNormal();
	const FVector GUnderDir = FVector(0.35, 0.22, 1.0).GetSafeNormal();
	float Smooth(float x, float a, float b) { const float t = FMath::Clamp((x - a) / FMath::Max(b - a, 1e-3f), 0.f, 1.f); return t * t * (3.f - 2.f * t); }
}

AStrataAtmosphere::AStrataAtmosphere()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	for (const FRaw& R : GLooks)
	{
		FStrataLook L;
		L.S = R.S; L.Fog = Hex(R.Fog); L.Near = R.Near; L.Far = R.Far; L.Sky = Hex(R.Sky); L.HemiS = Hex(R.HS); L.HemiG = Hex(R.HG);
		L.Hemi = R.Hemi; L.Key = Hex(R.Key); L.KeyI = R.KeyI; L.Under = R.Under; L.Exp = R.Exp;
		Looks.Add(L);
	}
}

void AStrataAtmosphere::BeginPlay()
{
	Super::BeginPlay();
	Bind();
}

void AStrataAtmosphere::Bind()
{
	UWorld* W = GetWorld();
	if (!W) return;
	for (TActorIterator<AExponentialHeightFog> It(W); It && !Fog.IsValid(); ++It) Fog = It->GetComponent();
	for (TActorIterator<ADirectionalLight> It(W); It && !Sun.IsValid(); ++It) Sun = Cast<UDirectionalLightComponent>(It->GetLightComponent());
	for (TActorIterator<ASkyLight> It(W); It && !SkyL.IsValid(); ++It) SkyL = It->GetLightComponent();
	for (TActorIterator<APostProcessVolume> It(W); It && !Post.IsValid(); ++It) if (It->bUnbound) Post = *It;
	for (TActorIterator<APostProcessVolume> It(W); It && !Post.IsValid(); ++It) Post = *It;
	for (TActorIterator<ARiverRider> It(W); It && !Rider.IsValid(); ++It) Rider = *It;
	// the river level is hand-tuned: keep its values as the s = 0 reference
	if (Fog.IsValid() && RiverFogDensity < 0.f) RiverFogDensity = Fog->FogDensity;
	if (Sun.IsValid() && RiverSun < 0.f) RiverSun = Sun->Intensity;
	if (SkyL.IsValid() && RiverSky < 0.f) RiverSky = SkyL->Intensity;
	if (Post.IsValid()) Post->Settings.bOverride_AutoExposureBias = true;
	if (!WorldMPC) WorldMPC = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/Game/Realms/Materials/MPC_World.MPC_World"));
}

void AStrataAtmosphere::ApplyPreview()
{
	Bind();
	ApplyAt(PreviewS, 10.f);
}

void AStrataAtmosphere::Tick(float Dt)
{
	Super::Tick(Dt);
	if (!Rider.IsValid()) Bind();
	const ARiverRider* R = Cast<ARiverRider>(Rider.Get());
	ApplyAt(R ? R->GetS() / 100.f : PreviewS, Dt);
}

void AStrataAtmosphere::ApplyAt(float S, float Dt)
{
	int32 i = 0;
	while (i < Looks.Num() - 2 && S >= Looks[i + 1].S) ++i;
	const FStrataLook& A = Looks[i];
	const FStrataLook& B = Looks[i + 1];
	const float t = Smooth(S, A.S, B.S);
	auto Mix = [t](float a, float b) { return FMath::Lerp(a, b, t); };
	auto Col = [t](const FLinearColor& a, const FLinearColor& b) { return a + (b - a) * t; };
	const FStrataLook& L0 = Looks[0];

	bool bInside = false;
	for (const FVector2f& R : GIndoor) bInside |= S > R.X && S < R.Y;
	IndoorK += ((bInside ? 1.f : 0.f) - IndoorK) * FMath::Min(1.f, Dt * 4.f);

	const float Under = Mix(A.Under, B.Under);
	const float Far = Mix(A.Far, B.Far), Near = Mix(A.Near, B.Near);
	const FLinearColor FogC = Col(A.Fog, B.Fog);
	if (UExponentialHeightFogComponent* F = Fog.Get())
	{
		F->SetFogInscatteringColor(FogC);
		F->SetFogDensity(FMath::Max(RiverFogDensity, 1e-4f) * L0.Far / Far);
		F->SetStartDistance(Near * 100.f * 0.5f);
	}
	if (UDirectionalLightComponent* D = Sun.Get())
	{
		const float KeyI = Mix(A.KeyI, B.KeyI) * (1.f - IndoorK * 0.8f);
		D->SetIntensity(FMath::Max(RiverSun, 0.01f) * KeyI / L0.KeyI);
		D->SetLightColor(Col(A.Key, B.Key));
		const FVector Dir = FMath::Lerp(GUnderDir, GSunDir, 1.f - Under).GetSafeNormal();
		D->GetOwner()->SetActorRotation((-Dir).Rotation());
	}
	if (USkyLightComponent* K = SkyL.Get())
	{
		const float H = Mix(A.Hemi, B.Hemi) * (1.f - IndoorK * 0.45f);
		K->SetIntensity(FMath::Max(RiverSky, 0.01f) * H / L0.Hemi);
		K->SetLightColor(Col(A.HemiS, B.HemiS));
	}
	// outdoors (city / beacon) the river's cave calibration is far too bright: pull exposure and haze down
	const float Outdoor = 1.f - Under;
	if (APostProcessVolume* P = Post.Get())
		P->Settings.AutoExposureBias = ExposureBias0 + FMath::Log2(Mix(A.Exp, B.Exp) / L0.Exp) - CityExposureDrop * Outdoor;
	if (UExponentialHeightFogComponent* F = Fog.Get())
	{
		static float RiverFalloff = -1.f;
		if (RiverFalloff < 0.f) RiverFalloff = F->FogHeightFalloff;
		F->SetFogDensity(F->FogDensity * FMath::Lerp(1.f, CityFogScale, Outdoor));
		// outdoors the fog sits ~120 m below the city deck: flatten its falloff so distance haze hides the far ground plane
		F->SetFogHeightFalloff(FMath::Lerp(RiverFalloff, 0.0015f, Outdoor));
	}

	// realm layers (web realm.group.visible): river until s 330, desert 48..1600, city from 1416
	{
		static TWeakObjectPtr<UWorld> CachedWorld;
		static TArray<TWeakObjectPtr<AActor>> RiverActors, DesertActors, CityActors;
		static int32 RiverOn = -1, DesertOn = -1, CityOn = -1;
		if (CachedWorld.Get() != GetWorld())
		{
			CachedWorld = GetWorld(); RiverActors.Reset(); DesertActors.Reset(); CityActors.Reset(); RiverOn = DesertOn = CityOn = -1;
			for (TActorIterator<AActor> It(GetWorld()); It; ++It)
			{
				if (It->ActorHasTag(TEXT("REALM_RIVER"))) RiverActors.Add(*It);
				if (It->ActorHasTag(TEXT("REALM_DESERT"))) DesertActors.Add(*It);
				if (It->ActorHasTag(TEXT("REALM_CITY"))) CityActors.Add(*It);
			}
		}
		const int32 R = S < 330.f ? 1 : 0, D = (S > 48.f && S < 1600.f) ? 1 : 0;
		if (R != RiverOn) { RiverOn = R; for (auto& A2 : RiverActors) if (A2.IsValid()) A2->SetActorHiddenInGame(!R); }
		if (D != DesertOn) { DesertOn = D; for (auto& A2 : DesertActors) if (A2.IsValid()) A2->SetActorHiddenInGame(!D); }
		const int32 Cy = S > 1416.f ? 1 : 0;      // web city.js: visible from S0 - 420
		if (Cy != CityOn) { CityOn = Cy; for (auto& A2 : CityActors) if (A2.IsValid()) A2->SetActorHiddenInGame(!Cy); }
	}
	// sky dome (M_StrataSky reads these)
	if (UMaterialParameterCollection* C = WorldMPC)
	{
		UKismetMaterialLibrary::SetVectorParameterValue(this, C, TEXT("FogColor"), FogC);
		UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("Under"), Under);
		UKismetMaterialLibrary::SetScalarParameterValue(this, C, TEXT("RouteS"), S);
	}
}

// ---------------------------------------------------------------- scatter
AStrataScatter::AStrataScatter()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

void AStrataScatter::ClearKinds()
{
	for (UHierarchicalInstancedStaticMeshComponent* C : Kinds)
		if (C) { RemoveInstanceComponent(C); C->DestroyComponent(); }
	Kinds.Reset();
}

int32 AStrataScatter::AddKind(UStaticMesh* Mesh, const TArray<FTransform>& Instances, float CullDistance)
{
	if (!Mesh || !Instances.Num()) return 0;
	UHierarchicalInstancedStaticMeshComponent* C = NewObject<UHierarchicalInstancedStaticMeshComponent>(this, NAME_None, RF_Transactional);
	C->SetStaticMesh(Mesh);
	C->SetupAttachment(RootComponent);
	C->SetMobility(EComponentMobility::Static);
	C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	C->SetCullDistances(0, (int32)CullDistance);
	C->bAffectDistanceFieldLighting = true;
	C->SetCastShadow(CullDistance > 9000.f);
	AddInstanceComponent(C);
	C->RegisterComponent();
	C->AddInstances(Instances, false, true);
	Kinds.Add(C);
	Modify();
	return C->GetInstanceCount();
}
