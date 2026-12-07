// STRATA | combat layer for the full route (web race/combat.js), with realm-specific flyers:
//   river / desert / cave pipe: bats that flutter ahead of the bike, lock on (eyes flare) and swoop down your lane;
//                               a bigger brood bat hangs back and spits acid
//   city: drones that pace the bike, lock (red aim line) and fire bolts down the locked lane; heavy drones with spikes
// Everything lives in route space (metres ahead of the rider, lateral, height) so it keeps pace at any speed, and every
// attack is dodged by steering out of its lane or leaping off the bike. Player: left mouse fires at the cursor
// (aim assist), F / gamepad X fires at the most urgent threat. Hull 100, pick-ups on the road: repair, shield, overcharge.
#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "StrataCombat.generated.h"

class ARiverRider;
class UStaticMesh;
class UStaticMeshComponent;
class USceneComponent;
class UMaterialInterface;
class UMaterialInstanceDynamic;
class UPointLightComponent;

enum class EStrataFoe : uint8 { Bat, Brood, Drone, Heavy };

struct FStrataWave { float S, E; int32 N; bool bHeavy, bBats, bDone; };

struct FStrataEnemy
{
	EStrataFoe Kind = EStrataFoe::Drone;
	int32 Wave = 0, Index = 0;
	float Hp = 1, MaxHp = 1, Scale = 1;
	float Rel = 0, Lat = 0, H = 0;               // route space, metres
	float HomeRel = 0, HomeLat = 0, HomeH = 0;
	float Ph = 0, T = 0, FireT = 2, Charge = -1, AimLat = 0, FlashT = 0, Flap = 0;
	int32 Mode = 0;                               // bats: 0 hover, 1 swoop, 2 climb back
	float ModeT = 0, Dur = 1, Rel0 = 0, Lat0 = 0, H0 = 0;
	bool bLeaving = false, bDead = false, bSwoopHit = false;
	FVector Pos = FVector::ZeroVector, PrevPos = FVector::ZeroVector;
	USceneComponent* Root = nullptr;
	TArray<USceneComponent*> Parts;               // bats: wing in R/L, wing out R/L   drones: rotor R/L
	TArray<UMaterialInstanceDynamic*> BodyMats;
	TArray<UMaterialInstanceDynamic*> GlowMats;
	TArray<UMaterialInstanceDynamic*> EyeMats;
	UStaticMeshComponent* Line = nullptr; UMaterialInstanceDynamic* LineMat = nullptr;
	bool IsBat() const { return Kind == EStrataFoe::Bat || Kind == EStrataFoe::Brood; }
	bool IsBig() const { return Kind == EStrataFoe::Brood || Kind == EStrataFoe::Heavy; }
};

struct FStrataShot
{
	float Rel = 0, Lat = 0, H = 0, Rel0 = 0, Lat0 = 0, H0 = 0, AimLat = 0, T = 0, Dur = 1;
	bool bAcid = false, bDone = false;
	FVector Pos = FVector::ZeroVector;
	UStaticMeshComponent* Core = nullptr; UStaticMeshComponent* Halo = nullptr;
};

struct FStrataItem
{
	int32 Kind = 0;      // 0 repair, 1 shield, 2 overcharge
	float S = 0, Lat = 0, T = 0;
	bool bTaken = false, bDrop = false;
	USceneComponent* Root = nullptr; USceneComponent* Shape = nullptr; UStaticMeshComponent* Shell = nullptr;
};

struct FStrataFx { UStaticMeshComponent* Mesh = nullptr; UMaterialInstanceDynamic* Mat = nullptr; float T = 0, Life = 0.1f, R = 1; FLinearColor Col; };

UCLASS()
class STAR_API UStrataCombat : public UActorComponent
{
	GENERATED_BODY()
public:
	UStrataCombat();

	void Init(ARiverRider* InRider);
	void Reset();
	void Update(float Dt, bool bRunning);
	void Damage(float N, const TCHAR* Why);
	void ClearThreats(float Grace = 2.f);

	// ---- read by the HUD
	float Hp = 100, GhostHp = 100, ShieldT = 0, OverT = 0, HitT = 0;
	int32 Kills = 0, Dodges = 0, ShotDown = 0, Wrecks = 0; float DmgTaken = 0;
	FString Toast; float ToastT = 0; FLinearColor ToastColor = FLinearColor::White;
	TArray<FStrataEnemy> Enemies;
	TArray<FStrataShot> Shots;
	FVector2D Aim = FVector2D::ZeroVector; bool bAimValid = false, bHandAim = false, bHandLock = false;
	bool IsActive() const { return bReady; }

private:
	UPROPERTY() ARiverRider* Rider = nullptr;
	UPROPERTY() UStaticMesh* BatBody = nullptr;
	UPROPERTY() UStaticMesh* BatEyes = nullptr;
	UPROPERTY() UStaticMesh* BatWingIn = nullptr;
	UPROPERTY() UStaticMesh* BatWingOut = nullptr;
	UPROPERTY() UStaticMesh* DroneBody = nullptr;
	UPROPERTY() UStaticMesh* DroneEye = nullptr;
	UPROPERTY() UStaticMesh* DroneRotor = nullptr;
	UPROPERTY() UStaticMesh* DroneSpikes = nullptr;
	UPROPERTY() UStaticMesh* Sphere = nullptr;
	UPROPERTY() UStaticMesh* Cube = nullptr;
	UPROPERTY() UStaticMesh* Cylinder = nullptr;
	UPROPERTY() UMaterialInterface* GlowBase = nullptr;    // M_CityNeon: Col, K
	UPROPERTY() UMaterialInterface* FxBase = nullptr;      // M_EnemyFx: Col, K, Opacity, Fresnel (additive)
	UPROPERTY() UMaterialInterface* BodyBase = nullptr;    // M_EnemyBody: Tint, UseVC, Metal, Rough, Flash
	UPROPERTY() UStaticMeshComponent* Bubble = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* BubbleMat = nullptr;
	UPROPERTY() UPointLightComponent* BlastLight = nullptr;
	bool bReady = false;

	TArray<FStrataWave> Waves;
	TArray<FStrataItem> Items;
	TArray<FVector> FixedItems;    // (kind, s, lat)
	TArray<FStrataFx> Tracers, Blasts;
	float Cooldown = 0, Clock = 0, BlastLightT = 0, BlastPeak = 0, BubbleK = 2;

	FVector WorldAt(float Sm, float LatM, float HM) const;
	float RiderS() const;
	float RiderLat() const;
	float RoadLat(float Sm, float Want) const;
	bool Free(float A, float B) const;

	UStaticMeshComponent* MakeMesh(UStaticMesh* Mesh, USceneComponent* Parent, const FTransform& Rel = FTransform::Identity);
	UMaterialInstanceDynamic* Glow(UStaticMeshComponent* C, int32 Slot, const FLinearColor& Col, float K);
	UMaterialInstanceDynamic* FxMat(UStaticMeshComponent* C, const FLinearColor& Col, float K, float Opacity, float Fresnel = 0.f);
	void Beam(UStaticMeshComponent* C, const FVector& A, const FVector& B, float Thick);

	void Spawn(int32 W, int32 i);
	void Kill(int32 i, bool bByPlayer);
	void EnemyFire(FStrataEnemy& E);
	void ResolveShot(FStrataShot& Sh);
	void ResolveSwoop(FStrataEnemy& E);
	void AddItem(int32 Kind, float Sm, float LatM, bool bDrop = false);
	void Pickup(FStrataItem& It);
	void Shoot(const FVector& Origin, const FVector& Dir);
	void FireAtScreen(const FVector2D& P);
	void FireAuto();
	void Blast(const FVector& P, float R, const FLinearColor& Col);
	void Tracer(const FVector& From, const FVector& To, bool bOver);
	void Flash(const FLinearColor& Col, float A);
	void SetToast(const FString& T, const FLinearColor& C, float Dur = 2.6f) { Toast = T; ToastColor = C; ToastT = Dur; }
	void UpdateBat(FStrataEnemy& E, float Dt, bool bRunning);
	void UpdateDrone(FStrataEnemy& E, float Dt, bool bRunning);
	void PoseEnemy(FStrataEnemy& E, float Dt, float BankLat);
};
