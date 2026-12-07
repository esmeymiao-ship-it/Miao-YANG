#include "StrataLiveryComponent.h"
#include "StrataLivery.h"
#include "StrataPaint.h"
#include "EngineUtils.h"
#include "Engine/World.h"
#include "Engine/GameInstance.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"

UStrataLiveryComponent::UStrataLiveryComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PostUpdateWork;   // after the bike has moved this frame
}

void UStrataLiveryComponent::BeginPlay()
{
	Super::BeginPlay();
	if (UGameInstance* GI = GetWorld() ? GetWorld()->GetGameInstance() : nullptr)
		if (UStrataLiverySubsystem* L = GI->GetSubsystem<UStrataLiverySubsystem>())
			ChangedHandle = L->OnChanged.AddLambda([this]() { bDirty = true; });
	Paint = NewObject<UStrataPaintSystem>(this);
	Paint->Init(this);
	bDirty = true;
}

void UStrataLiveryComponent::EndPlay(const EEndPlayReason::Type Reason)
{
	if (UGameInstance* GI = GetWorld() ? GetWorld()->GetGameInstance() : nullptr)
		if (UStrataLiverySubsystem* L = GI->GetSubsystem<UStrataLiverySubsystem>())
			L->OnChanged.Remove(ChangedHandle);
	Super::EndPlay(Reason);
}

AActor* UStrataLiveryComponent::GetBike()
{
	if (!Bike.IsValid() && GetWorld())
		for (TActorIterator<AActor> It(GetWorld()); It; ++It)
			if (It->ActorHasTag(BikeTag)) { Bike = *It; break; }
	return Bike.Get();
}

void UStrataLiveryComponent::TickComponent(float Dt, ELevelTick TickType, FActorComponentTickFunction* Fn)
{
	Super::TickComponent(Dt, TickType, Fn);
	UMaterialParameterCollection* C = UStrataLiverySubsystem::Collection();
	if (!C) return;
	UObject* W = this;
	if (bDirty)
	{
		if (UGameInstance* GI = GetWorld()->GetGameInstance())
			if (UStrataLiverySubsystem* L = GI->GetSubsystem<UStrataLiverySubsystem>())
			{
				L->PushToCollection(W);
				if (Paint && Paint->IsReady()) Paint->Sync(L->Get());
			}
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("Hi"), FLinearColor::FromSRGBColor(FColor(0x19, 0xe3, 0xf5)));
		bDirty = false;
	}
	if (AActor* B = GetBike())
	{
		const FTransform T = B->GetActorTransform();
		const FVector P = T.GetLocation();
		const FVector X = T.GetUnitAxis(EAxis::X), Y = T.GetUnitAxis(EAxis::Y), Z = T.GetUnitAxis(EAxis::Z);
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("RootPos"), FLinearColor((float)P.X, (float)P.Y, (float)P.Z, 0.f));
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("RootX"), FLinearColor((float)X.X, (float)X.Y, (float)X.Z, 0.f));
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("RootY"), FLinearColor((float)Y.X, (float)Y.Y, (float)Y.Z, 0.f));
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("RootZ"), FLinearColor((float)Z.X, (float)Z.Y, (float)Z.Z, 0.f));
	}
	// brush ring + selected decal outline (drawn by the livery material in bike space)
	UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("BrushPos"), FLinearColor((float)BrushPos.X, (float)BrushPos.Y, (float)BrushPos.Z, BrushRadius));
	{
		FLinearColor SC(0, 0, 0, 0), SU(0, 0, 0, 0), SV(0, 0, 0, 0), SN(0, 0, 0, 0);
		UGameInstance* GI = GetWorld()->GetGameInstance();
		UStrataLiverySubsystem* L = GI ? GI->GetSubsystem<UStrataLiverySubsystem>() : nullptr;
		if (L && L->Get().Decals.IsValidIndex(SelectedDecal))
		{
			const FStrataDecal& D = L->Get().Decals[SelectedDecal];
			FVector N, U, V;
			UStrataPaintSystem::DecalFrame(D, N, U, V);
			const float Half = FMath::Max(1.f, D.Size * 0.5f);
			SC = FLinearColor(D.P.X, D.P.Y, D.P.Z, 1.f);
			SU = FLinearColor((float)(U.X / Half), (float)(U.Y / Half), (float)(U.Z / Half), 0.f);
			SV = FLinearColor((float)(V.X / Half), (float)(V.Y / Half), (float)(V.Z / Half), 0.f);
			SN = FLinearColor((float)N.X, (float)N.Y, (float)N.Z, FMath::Clamp(D.Size * 0.35f, 2.f, 8.f));
		}
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("SelC"), SC);
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("SelU"), SU);
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("SelV"), SV);
		UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("SelN"), SN);
	}
	UKismetMaterialLibrary::SetScalarParameterValue(W, C, TEXT("Sel"), (float)Selected);
	UKismetMaterialLibrary::SetScalarParameterValue(W, C, TEXT("Hover"), (float)Hovered);
	UKismetMaterialLibrary::SetScalarParameterValue(W, C, TEXT("Pulse"), Pulse);
}
