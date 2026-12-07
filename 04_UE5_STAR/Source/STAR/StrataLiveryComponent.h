// Feeds MPC_Strata every frame: livery (on change), bike root transform (zones are
// defined in bike space), selected / hovered surface for the garage highlight.
#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "StrataLiveryComponent.generated.h"

UCLASS(ClassGroup = (Strata), meta = (BlueprintSpawnableComponent))
class STAR_API UStrataLiveryComponent : public UActorComponent
{
	GENERATED_BODY()
public:
	UStrataLiveryComponent();
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	UPROPERTY(EditAnywhere, Category = "Strata") FName BikeTag = TEXT("STRATA_BIKE");
	/** -1 none, 0..4 surface */
	UPROPERTY(Transient) int32 Selected = -1;
	UPROPERTY(Transient) int32 Hovered = -1;
	/** highlight strength for Selected (the garage flashes it three times, then clears it) */
	UPROPERTY(Transient) float Pulse = 1.f;
	/** paint + decal layers (render targets) for this bike */
	UPROPERTY(Transient) class UStrataPaintSystem* Paint = nullptr;
	/** brush ring drawn on the shell (bike space, cm); radius <= 0 hides it */
	FVector BrushPos = FVector::ZeroVector;
	float BrushRadius = 0.f;
	/** decal outlined in the garage (-1 none) */
	int32 SelectedDecal = -1;

	AActor* GetBike();

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	TWeakObjectPtr<AActor> Bike;
	FDelegateHandle ChangedHandle;
	bool bDirty = true;
};
