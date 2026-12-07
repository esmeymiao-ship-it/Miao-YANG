// STRATA | full four-realm route: lighting that follows the rider (web race/map.js LOOKS) and
// instanced desert scatter (web desert_real.js) built in the editor from the converted glTF.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "StrataWorld.generated.h"

class UExponentialHeightFogComponent;
class UDirectionalLightComponent;
class USkyLightComponent;
class APostProcessVolume;
class UMaterialParameterCollection;
class UHierarchicalInstancedStaticMeshComponent;
class UStaticMesh;

/** one lighting keyframe along the route (three.js values, s in metres) */
USTRUCT()
struct FStrataLook
{
	GENERATED_BODY()
	float S = 0.f;
	FLinearColor Fog, Sky, HemiS, HemiG, Key;
	float Near = 30.f, Far = 210.f, Hemi = 0.3f, KeyI = 0.35f, Under = 1.f, Exp = 1.35f;
};

UCLASS()
class STAR_API AStrataAtmosphere : public AActor
{
	GENERATED_BODY()
public:
	AStrataAtmosphere();
	virtual void Tick(float DeltaSeconds) override;

	/** route progress (m) used in the editor preview / when no rider is found */
	UPROPERTY(EditAnywhere, Category = "Strata") float PreviewS = 0.f;
	/** calibration against the river level's hand-tuned values at s = 0 */
	UPROPERTY(EditAnywhere, Category = "Strata") float SunLuxPerKey = 8.f;
	UPROPERTY(EditAnywhere, Category = "Strata") float SkyPerHemi = 1.f;
	UPROPERTY(EditAnywhere, Category = "Strata") float FogDensityK = 2.f;
	UPROPERTY(EditAnywhere, Category = "Strata") float ExposureBias0 = 0.4f;
	/** applies the look for S right now (also usable from Python in the editor) */
	UFUNCTION(BlueprintCallable, CallInEditor, Category = "Strata") void ApplyPreview();
	void ApplyAt(float S, float Dt);

protected:
	virtual void BeginPlay() override;
	virtual bool ShouldTickIfViewportsOnly() const override { return false; }

private:
	TArray<FStrataLook> Looks;
	float IndoorK = 0.f;
	float RiverFogDensity = -1.f, RiverSun = -1.f, RiverSky = -1.f;
	TWeakObjectPtr<UExponentialHeightFogComponent> Fog;
	TWeakObjectPtr<UDirectionalLightComponent> Sun;
	TWeakObjectPtr<USkyLightComponent> SkyL;
	TWeakObjectPtr<APostProcessVolume> Post;
	TWeakObjectPtr<AActor> Rider;
	UPROPERTY() UMaterialParameterCollection* WorldMPC = nullptr;
	void Bind();
};

/** instanced scatter (rocks, bushes, dead trees) split in 50 m cells for culling */
UCLASS()
class STAR_API AStrataScatter : public AActor
{
	GENERATED_BODY()
public:
	AStrataScatter();
	/** called from ue_map.py: one mesh kind with its instances (world transforms) */
	UFUNCTION(BlueprintCallable, Category = "Strata") int32 AddKind(UStaticMesh* Mesh, const TArray<FTransform>& Instances, float CullDistance);
	UFUNCTION(BlueprintCallable, Category = "Strata") void ClearKinds();
	UPROPERTY(VisibleAnywhere, Category = "Strata") TArray<UHierarchicalInstancedStaticMeshComponent*> Kinds;
};
