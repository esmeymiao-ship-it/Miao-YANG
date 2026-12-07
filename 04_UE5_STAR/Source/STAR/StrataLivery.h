// STRATA | livery: the five garage surfaces, finish, weathering, undo/redo, save,
// and the automatic colour schemes (port of the web build's state.js + palette.js).
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/SaveGame.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "StrataLivery.generated.h"

class UMaterialParameterCollection;

UENUM(BlueprintType)
enum class EStrataFinish : uint8 { Matte, Satin, Metal };

USTRUCT(BlueprintType)
struct STAR_API FStrataZone
{
	GENERATED_BODY()
	/** false = factory paint */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Strata") bool bHasColor = false;
	/** sRGB */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Strata") FColor Color = FColor::White;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Strata") EStrataFinish Finish = EStrataFinish::Satin;

	FStrataZone() {}
	FStrataZone(FColor C, EStrataFinish F) : bHasColor(true), Color(C), Finish(F) {}
	bool operator==(const FStrataZone& O) const { return bHasColor == O.bHasColor && (!bHasColor || Color == O.Color) && Finish == O.Finish; }
};

/** one spray / marker stroke, in bike space (cm), replayed into the paint layer */
USTRUCT(BlueprintType)
struct STAR_API FStrataStroke
{
	GENERATED_BODY()
	UPROPERTY() FColor Color = FColor::White;
	/** brush diameter, cm */
	UPROPERTY() float Size = 9.f;
	UPROPERTY() float Opacity = 1.f;
	/** marker (hard edge) vs spray (speckled overspray) */
	UPROPERTY() bool bHard = false;
	UPROPERTY() bool bErase = false;
	/** -1 = anywhere, 0..2 = only on that surface (LOCK TO SURFACE) */
	UPROPERTY() int32 Zone = -1;
	UPROPERTY() TArray<FVector3f> P;
	UPROPERTY() TArray<FVector3f> N;
	/** 1 = this point starts a new run (jump / left the shell) */
	UPROPERTY() TArray<uint8> Brk;

	bool operator==(const FStrataStroke& O) const
	{
		return Color == O.Color && Size == O.Size && Opacity == O.Opacity && bHard == O.bHard && bErase == O.bErase && Zone == O.Zone
			&& P == O.P && N == O.N && Brk == O.Brk;
	}
};

/** a projected decal (motif from the atlas), in bike space (cm) */
USTRUCT(BlueprintType)
struct STAR_API FStrataDecal
{
	GENERATED_BODY()
	UPROPERTY() int32 Kind = 6;
	UPROPERTY() FColor Color = FColor::White;
	/** edge length, cm */
	UPROPERTY() float Size = 22.f;
	/** radians */
	UPROPERTY() float Angle = 0.f;
	UPROPERTY() FVector3f P = FVector3f::ZeroVector;
	UPROPERTY() FVector3f N = FVector3f(1, 0, 0);
	/** +1 / -1: which side of the shell it was placed from */
	UPROPERTY() float S = 1.f;

	bool operator==(const FStrataDecal& O) const
	{
		return Kind == O.Kind && Color == O.Color && Size == O.Size && Angle == O.Angle && P == O.P && N == O.N && S == O.S;
	}
};

USTRUCT(BlueprintType)
struct STAR_API FStrataLivery
{
	GENERATED_BODY()
	/** 0 fairing L, 1 fairing R, 2 tank spine, 3 rims, 4 trim */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Strata") TArray<FStrataZone> Zones;
	/** 0 = rust removed, 0.35 = factory, 1 = heavy */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Strata") float Rust = 0.35f;
	UPROPERTY() TArray<FStrataStroke> Strokes;
	UPROPERTY() TArray<FStrataDecal> Decals;

	FStrataLivery() { Zones.SetNum(5); }
	bool operator==(const FStrataLivery& O) const { return Zones == O.Zones && FMath::IsNearlyEqual(Rust, O.Rust) && Strokes == O.Strokes && Decals == O.Decals; }
	void Sanitize()
	{
		Zones.SetNum(5); Rust = FMath::Clamp(Rust, 0.f, 1.f);
		if (Decals.Num() > 16) Decals.SetNum(16);
		if (Strokes.Num() > 400) Strokes.RemoveAt(0, Strokes.Num() - 400);
		for (FStrataDecal& D : Decals) { D.Kind = FMath::Clamp(D.Kind, 0, 7); D.Size = FMath::Clamp(D.Size, 6.f, 45.f); }
	}
};

UCLASS()
class STAR_API UStrataLiverySave : public USaveGame
{
	GENERATED_BODY()
public:
	UPROPERTY() int32 Version = 1;
	UPROPERTY() FStrataLivery Livery;
};

struct STAR_API FStrataSwatch { FColor Color; float Weight = 0.f; FVector3d Lab; };
struct STAR_API FStrataScheme { FString Name; FString Cn; TArray<FStrataZone> Zones; };
struct STAR_API FStrataPreset { FString Name; FString Cn; TArray<FStrataZone> Zones; };

namespace StrataPalette
{
	STAR_API TArray<FStrataSwatch> Extract(TConstArrayView<FColor> Pixels, int32 W, int32 H, int32 K = 6);
	/** weighted variant (camera pick: only the circle in the middle counts); Stride 1 = every pixel */
	STAR_API TArray<FStrataSwatch> ExtractWeighted(TConstArrayView<FColor> Pixels, int32 W, int32 H, int32 K, TFunctionRef<float(int32, int32)> WeightAt, int32 Stride);
	STAR_API TArray<FStrataScheme> SchemesFromPalette(const TArray<FStrataSwatch>& Pal);
	STAR_API TArray<FStrataScheme> SchemesFromColor(FColor C);
	STAR_API FString ColorName(FColor C);
	STAR_API FString Hex(FColor C);
	/** PNG / JPG / BMP from disk, as sRGB BGRA8 pixels */
	STAR_API bool LoadImagePixels(const FString& Path, TArray<FColor>& Out, int32& W, int32& H);
	/** native "open file" dialog (Windows); false if cancelled */
	STAR_API bool PickImageFile(FString& OutPath);
	STAR_API const TArray<FStrataPreset>& Presets();
	/** spray cans of the paint kit (web main.js INKS); the last one is SOLVENT (eraser) */
	STAR_API const TArray<TPair<FColor, FString>>& Inks();
	/** decal motifs of the atlas (web decals.js DECALS) */
	STAR_API const TArray<FString>& DecalNames();
	/** the garage colour swatches; first entry (bHasColor = false) is FACTORY */
	STAR_API const TArray<TPair<FStrataZone, FString>>& Swatches();
}

DECLARE_MULTICAST_DELEGATE(FOnStrataLiveryChanged);

/** Owns the current livery for the whole game session (garage -> race). */
UCLASS()
class STAR_API UStrataLiverySubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()
public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	const FStrataLivery& Get() const { return Current; }
	/** record=false for continuous edits (slider drags); call Checkpoint() once before them */
	void Change(TFunctionRef<void(FStrataLivery&)> Mutate, bool bRecord = true, bool bSave = true);
	/** writes the save slot (after a run of Change(..., false, false) edits) */
	void Persist() { Save(); }
	void Checkpoint();
	/** records Before as one undo step (after a live drag that edited Current with bRecord = false) */
	void CheckpointFrom(const FStrataLivery& Before);
	bool Undo();
	bool Redo();
	bool CanUndo() const { return UndoStack.Num() > 0; }
	bool CanRedo() const { return RedoStack.Num() > 0; }

	/** writes the livery into MPC_Strata (zone colours, finishes, rust) */
	void PushToCollection(UObject* WorldContext) const;
	static UMaterialParameterCollection* Collection();

	FOnStrataLiveryChanged OnChanged;

private:
	FStrataLivery Current;
	TArray<FStrataLivery> UndoStack, RedoStack;
	void Save();
};
