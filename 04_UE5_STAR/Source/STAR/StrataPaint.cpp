#include "StrataPaint.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialParameterCollection.h"
#include "Kismet/KismetRenderingLibrary.h"
#include "Kismet/KismetMaterialLibrary.h"

namespace
{
	constexpr int32 GMaxSeg = 8;
	template <class T> T* LoadPaintAsset(const TCHAR* Name)
	{
		return LoadObject<T>(nullptr, *FString::Printf(TEXT("/Game/Garage/Paint/%s.%s"), Name, Name));
	}
	FLinearColor V4(const FVector3f& V, float W = 0.f) { return FLinearColor(V.X, V.Y, V.Z, W); }
	FLinearColor V4(const FVector& V, float W = 0.f) { return FLinearColor((float)V.X, (float)V.Y, (float)V.Z, W); }
}

bool UStrataPaintSystem::Init(UObject* WorldContext)
{
	Ctx = WorldContext;
	PaintC = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_PaintC"));
	PaintA = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_PaintA"));
	DecalC = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_DecalC"));
	DecalA = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_DecalA"));
	Stroke = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_Stroke"));
	Tmp = LoadPaintAsset<UTextureRenderTarget2D>(TEXT("RT_Tmp"));
	UMaterialInterface* MB = LoadPaintAsset<UMaterialInterface>(TEXT("M_PaintBrush"));
	UMaterialInterface* MC = LoadPaintAsset<UMaterialInterface>(TEXT("M_PaintCommit"));
	UMaterialInterface* MD = LoadPaintAsset<UMaterialInterface>(TEXT("M_PaintDecal"));
	UMaterialInterface* MK = LoadPaintAsset<UMaterialInterface>(TEXT("M_PaintCopy"));
	bReady = PaintC && PaintA && DecalC && DecalA && Stroke && Tmp && MB && MC && MD && MK;
	if (!bReady)
	{
		UE_LOG(LogTemp, Warning, TEXT("[STRATA] paint assets missing under /Game/Garage/Paint (run ue_paint.py)"));
		return false;
	}
	BrushMID = UMaterialInstanceDynamic::Create(MB, this);
	CommitMID = UMaterialInstanceDynamic::Create(MC, this);
	DecalMID = UMaterialInstanceDynamic::Create(MD, this);
	CopyMID = UMaterialInstanceDynamic::Create(MK, this);
	BrushMID->SetTextureParameterValue(TEXT("PrevTex"), Stroke);
	CommitMID->SetTextureParameterValue(TEXT("StrokeTex"), Stroke);
	CopyMID->SetTextureParameterValue(TEXT("Src"), Tmp);
	for (UTextureRenderTarget2D* RT : { PaintC, PaintA, DecalC, DecalA, Stroke, Tmp }) Clear(RT);
	AppliedStrokes.Reset(); AppliedDecals.Reset(); bDecalsApplied = false;
	SetStrokePreview(false);
	return true;
}

void UStrataPaintSystem::Clear(UTextureRenderTarget2D* RT)
{
	if (UObject* W = Ctx.Get()) UKismetRenderingLibrary::ClearRenderTarget2D(W, RT, FLinearColor(0, 0, 0, 0));
}

void UStrataPaintSystem::Draw(UMaterialInstanceDynamic* M, UTextureRenderTarget2D* Out)
{
	if (UObject* W = Ctx.Get()) UKismetRenderingLibrary::DrawMaterialToRenderTarget(W, Out, M);
}

void UStrataPaintSystem::PingPong(UMaterialInstanceDynamic* M, UTextureRenderTarget2D* Target)
{
	Draw(M, Tmp);
	Draw(CopyMID, Target);
}

void UStrataPaintSystem::SetStrokePreview(bool bOn)
{
	UObject* W = Ctx.Get();
	UMaterialParameterCollection* C = UStrataLiverySubsystem::Collection();
	if (!W || !C) return;
	const FLinearColor Col = FLinearColor::FromSRGBColor(Cur.Color);
	UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("StrokeCol"), FLinearColor(Col.R, Col.G, Col.B, Cur.bErase ? 1.f : 0.f));
	UKismetMaterialLibrary::SetVectorParameterValue(W, C, TEXT("StrokeOn"), FLinearColor(bOn ? 1.f : 0.f, Cur.Opacity, 0.f, 0.f));
}

// ---------------------------------------------------------------- strokes
void UStrataPaintSystem::DrawSegments(const TArray<FSeg>& Segs, const FStrataStroke& Style)
{
	if (!bReady || !Segs.Num()) return;
	BrushMID->SetScalarParameterValue(TEXT("Radius"), BrushRadius(Style));
	BrushMID->SetScalarParameterValue(TEXT("Spray"), Style.bHard ? 0.f : 1.f);
	BrushMID->SetScalarParameterValue(TEXT("Zone"), (float)Style.Zone);
	for (int32 i = 0; i < Segs.Num(); i += GMaxSeg)
	{
		const int32 Num = FMath::Min(GMaxSeg, Segs.Num() - i);
		for (int32 k = 0; k < GMaxSeg; ++k)
		{
			const FSeg& S = Segs[i + FMath::Min(k, Num - 1)];
			BrushMID->SetVectorParameterValue(*FString::Printf(TEXT("A%d"), k), V4(S.A));
			BrushMID->SetVectorParameterValue(*FString::Printf(TEXT("B%d"), k), V4(S.B));
			BrushMID->SetVectorParameterValue(*FString::Printf(TEXT("N%d"), k), V4(S.N));
		}
		BrushMID->SetScalarParameterValue(TEXT("Count"), (float)Num);
		PingPong(BrushMID, Stroke);
	}
}

void UStrataPaintSystem::Commit(const FStrataStroke& Style)
{
	const FLinearColor Col = FLinearColor::FromSRGBColor(Style.Color);
	CommitMID->SetVectorParameterValue(TEXT("Color"), FLinearColor(Col.R, Col.G, Col.B, 1.f));
	CommitMID->SetScalarParameterValue(TEXT("Opacity"), Style.Opacity);
	CommitMID->SetScalarParameterValue(TEXT("Erase"), Style.bErase ? 1.f : 0.f);
	CommitMID->SetTextureParameterValue(TEXT("PrevC"), PaintC);
	CommitMID->SetTextureParameterValue(TEXT("PrevA"), PaintA);
	CommitMID->SetScalarParameterValue(TEXT("Pass"), 0.f);
	PingPong(CommitMID, PaintC);
	CommitMID->SetScalarParameterValue(TEXT("Pass"), 1.f);
	PingPong(CommitMID, PaintA);
}

void UStrataPaintSystem::BeginStroke(const FStrataStroke& Style)
{
	if (!bReady) return;
	Cur = Style; Cur.P.Reset(); Cur.N.Reset(); Cur.Brk.Reset();
	bStroking = true; bHasLast = false;
	Clear(Stroke);
	SetStrokePreview(true);
}

void UStrataPaintSystem::AddPoint(const FVector& Pd, const FVector& Nd)
{
	if (!bStroking) return;
	const FVector3f P = FVector3f(Pd), N = FVector3f(Nd).GetSafeNormal();
	const float R = Cur.Size * 0.5f;
	uint8 Brk = 1;
	if (bHasLast)
	{
		const float Dist = FVector3f::Distance(LastP, P);
		if (Dist < R * 0.2f) return;
		Brk = (Dist > FMath::Max(R * 6.f, 6.f) || FVector3f::DotProduct(LastN, N) < 0.2f) ? 1 : 0;
	}
	Cur.P.Add(P); Cur.N.Add(N); Cur.Brk.Add(Brk);
	FSeg S;
	S.A = (Brk || !bHasLast) ? P : LastP;
	S.B = P;
	S.N = (Brk || !bHasLast) ? N : (LastN + N).GetSafeNormal();
	DrawSegments({ S }, Cur);
	LastP = P; LastN = N; bHasLast = true;
}

bool UStrataPaintSystem::EndStroke(FStrataStroke& Out)
{
	if (!bStroking) return false;
	bStroking = false;
	SetStrokePreview(false);
	if (!Cur.P.Num()) { Clear(Stroke); return false; }
	Commit(Cur);
	Clear(Stroke);
	AppliedStrokes.Add(Cur);    // the livery will contain exactly this stroke next: no replay needed
	Out = Cur;
	return true;
}

void UStrataPaintSystem::CancelStroke()
{
	bStroking = false;
	SetStrokePreview(false);
	if (bReady) Clear(Stroke);
}

void UStrataPaintSystem::SegmentsOf(const FStrataStroke& S, TArray<FSeg>& Out)
{
	Out.Reset();
	for (int32 i = 0; i < S.P.Num(); ++i)
	{
		const bool bBrk = !S.Brk.IsValidIndex(i) || S.Brk[i] || i == 0;
		FSeg G;
		G.B = S.P[i];
		G.A = bBrk ? S.P[i] : S.P[i - 1];
		G.N = bBrk ? S.N[i] : (S.N[i - 1] + S.N[i]).GetSafeNormal();
		Out.Add(G);
	}
}

void UStrataPaintSystem::RebuildPaint(const TArray<FStrataStroke>& Strokes)
{
	Clear(PaintC); Clear(PaintA);
	TArray<FSeg> Segs;
	for (const FStrataStroke& S : Strokes)
	{
		Clear(Stroke);
		SegmentsOf(S, Segs);
		DrawSegments(Segs, S);
		Commit(S);
	}
	Clear(Stroke);
	AppliedStrokes = Strokes;
}

// ---------------------------------------------------------------- decals
void UStrataPaintSystem::DecalFrame(const FStrataDecal& D, FVector& OutN, FVector& OutU, FVector& OutV)
{
	const FVector N = (FVector(D.N) * (D.S == 0.f ? 1.f : D.S)).GetSafeNormal();
	// UE is left-handed with z up: the same frame as the web's cross(up, n) is cross(n, up) here
	const FVector Up = FMath::Abs(N.Z) > 0.85 ? FVector(0, -1, 0) : FVector(0, 0, 1);
	const FVector U = FVector::CrossProduct(N, Up).GetSafeNormal();
	const FVector V = FVector::CrossProduct(U, N).GetSafeNormal();
	const float c = FMath::Cos(D.Angle), s = FMath::Sin(D.Angle);
	OutN = N;
	OutU = U * c + V * s;
	OutV = V * c - U * s;
}

void UStrataPaintSystem::RebuildDecals(const TArray<FStrataDecal>& Decals)
{
	Clear(DecalC); Clear(DecalA);
	for (const FStrataDecal& D : Decals)
	{
		FVector N, U, V;
		DecalFrame(D, N, U, V);
		const float Half = FMath::Max(1.f, D.Size * 0.5f);
		const int32 Kind = FMath::Clamp(D.Kind, 0, 7);
		const FLinearColor Col = FLinearColor::FromSRGBColor(D.Color);
		DecalMID->SetVectorParameterValue(TEXT("C"), V4(D.P));
		DecalMID->SetVectorParameterValue(TEXT("U"), V4(U / Half));
		DecalMID->SetVectorParameterValue(TEXT("V"), V4(V / Half));
		DecalMID->SetVectorParameterValue(TEXT("Nf"), V4(N));
		DecalMID->SetVectorParameterValue(TEXT("Nraw"), V4(D.N));
		DecalMID->SetScalarParameterValue(TEXT("Depth"), FMath::Clamp(D.Size * 0.35f, 2.f, 8.f));
		// atlas: 4 x 2 cells, row 0 at the top (UE textures have v = 0 at the top)
		DecalMID->SetVectorParameterValue(TEXT("Cell"), FLinearColor((Kind % 4) / 4.f, (Kind / 4) / 2.f, 0.25f, 0.5f));
		DecalMID->SetVectorParameterValue(TEXT("Color"), FLinearColor(Col.R, Col.G, Col.B, 1.f));
		DecalMID->SetTextureParameterValue(TEXT("PrevC"), DecalC);
		DecalMID->SetTextureParameterValue(TEXT("PrevA"), DecalA);
		DecalMID->SetScalarParameterValue(TEXT("Pass"), 0.f);
		PingPong(DecalMID, DecalC);
		DecalMID->SetScalarParameterValue(TEXT("Pass"), 1.f);
		PingPong(DecalMID, DecalA);
	}
	AppliedDecals = Decals;
	bDecalsApplied = true;
}

void UStrataPaintSystem::Sync(const FStrataLivery& L)
{
	if (!bReady || bStroking) return;
	if (!(L.Strokes == AppliedStrokes)) RebuildPaint(L.Strokes);
	if (!bDecalsApplied || !(L.Decals == AppliedDecals)) RebuildDecals(L.Decals);
}
