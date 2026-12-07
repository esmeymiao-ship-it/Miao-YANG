// STRATA | projection painting in UV space (port of the web build's paint.js).
// The paintable shell's UV atlas has a baked position + normal map (bike space, cm),
// so a brush or a decal is tested in 3D for every texel: strokes flow across UV seams
// and never bleed onto unrelated UV islands. Layers live in render targets that the
// bike livery material composites over the paint job.
#pragma once

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "StrataLivery.h"
#include "StrataPaint.generated.h"

class UTextureRenderTarget2D;
class UMaterialInstanceDynamic;
class UMaterialInterface;

UCLASS()
class STAR_API UStrataPaintSystem : public UObject
{
	GENERATED_BODY()
public:
	/** loads the render targets / materials under /Game/Garage/Paint; false if the assets are missing */
	bool Init(UObject* WorldContext);
	bool IsReady() const { return bReady; }

	/** make the layers match the livery (replays strokes / decals only when they changed) */
	void Sync(const FStrataLivery& L);

	// live stroke (bike space, cm)
	void BeginStroke(const FStrataStroke& Style);
	void AddPoint(const FVector& P, const FVector& N);
	/** breaks the current run (cursor left the shell) */
	void BreakRun() { bHasLast = false; }
	/** commits the stroke into the paint layer; false if nothing was painted */
	bool EndStroke(FStrataStroke& Out);
	void CancelStroke();
	bool IsStroking() const { return bStroking; }
	const FStrataStroke& CurrentStyle() const { return Cur; }

	/** decal frame (web PaintSystem.decalFrame), U/V scaled to unit half-size */
	static void DecalFrame(const FStrataDecal& D, FVector& OutN, FVector& OutU, FVector& OutV);
	/** radius of the brush in cm for a style */
	static float BrushRadius(const FStrataStroke& S) { return S.Size * 0.5f * (S.bHard ? 1.f : 1.25f); }

private:
	struct FSeg { FVector3f A, B, N; };
	TWeakObjectPtr<UObject> Ctx;
	bool bReady = false;
	bool bStroking = false, bHasLast = false;
	FStrataStroke Cur;
	FVector3f LastP, LastN;

	UPROPERTY() UTextureRenderTarget2D* PaintC = nullptr;
	UPROPERTY() UTextureRenderTarget2D* PaintA = nullptr;
	UPROPERTY() UTextureRenderTarget2D* DecalC = nullptr;
	UPROPERTY() UTextureRenderTarget2D* DecalA = nullptr;
	UPROPERTY() UTextureRenderTarget2D* Stroke = nullptr;
	UPROPERTY() UTextureRenderTarget2D* Tmp = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* BrushMID = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* CommitMID = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* DecalMID = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* CopyMID = nullptr;

	TArray<FStrataStroke> AppliedStrokes;
	TArray<FStrataDecal> AppliedDecals;
	bool bDecalsApplied = false;

	void Clear(UTextureRenderTarget2D* RT);
	void Draw(UMaterialInstanceDynamic* M, UTextureRenderTarget2D* Out);
	/** Out = Tmp-rendered pass, then copied back (render targets cannot be read and written in one pass) */
	void PingPong(UMaterialInstanceDynamic* M, UTextureRenderTarget2D* Target);
	void DrawSegments(const TArray<FSeg>& Segs, const FStrataStroke& Style);
	void Commit(const FStrataStroke& Style);
	void RebuildPaint(const TArray<FStrataStroke>& Strokes);
	void RebuildDecals(const TArray<FStrataDecal>& Decals);
	void SetStrokePreview(bool bOn);
	static void SegmentsOf(const FStrataStroke& S, TArray<FSeg>& Out);
};
