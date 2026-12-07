#include "StrataSlateDraw.h"
#include "Rendering/DrawElements.h"
#include "Fonts/CompositeFont.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "Misc/Paths.h"

namespace StrataDraw
{
	FSlateFontInfo Font(const TCHAR* Weight, float Px)
	{
		static TSharedPtr<const FCompositeFont> Composite;
		if (!Composite.IsValid())
		{
			TSharedRef<FStandaloneCompositeFont> F = MakeShared<FStandaloneCompositeFont>();
			const FString D = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Fonts/"));
			F->DefaultTypeface.AppendFont(TEXT("Bold"), D + TEXT("BarlowCondensed-BoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			F->DefaultTypeface.AppendFont(TEXT("Black"), D + TEXT("BarlowCondensed-ExtraBoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			F->DefaultTypeface.AppendFont(TEXT("Upright"), D + TEXT("BarlowCondensed-SemiBold.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			FString Cjk = TEXT("C:/Windows/Fonts/msyh.ttc"), CjkB = TEXT("C:/Windows/Fonts/msyhbd.ttc");
			if (!FPaths::FileExists(Cjk)) Cjk = FPaths::ConvertRelativePathToFull(FPaths::EngineContentDir() / TEXT("Slate/Fonts/DroidSansFallback.ttf"));
			if (!FPaths::FileExists(CjkB)) CjkB = Cjk;
			FCompositeSubFont& Sub = F->SubTypefaces.AddDefaulted_GetRef();
			Sub.CharacterRanges.Add(FInt32Range(FInt32Range::BoundsType::Inclusive(0x2000), FInt32Range::BoundsType::Inclusive(0x206F)));
			Sub.CharacterRanges.Add(FInt32Range(FInt32Range::BoundsType::Inclusive(0x3000), FInt32Range::BoundsType::Inclusive(0x9FFF)));
			Sub.CharacterRanges.Add(FInt32Range(FInt32Range::BoundsType::Inclusive(0xFF00), FInt32Range::BoundsType::Inclusive(0xFFEF)));
			Sub.Typeface.AppendFont(TEXT("Bold"), CjkB, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			Sub.Typeface.AppendFont(TEXT("Black"), CjkB, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			Sub.Typeface.AppendFont(TEXT("Upright"), Cjk, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
			Composite = F;
		}
		return FSlateFontInfo(Composite, FMath::Max(6.f, Px * 0.75f), FName(Weight));
	}
	/** a filled polygon (fan from the first point); Col is a display (sRGB) colour */
	void Poly(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const TArray<FVector2f>& P, const FLinearColor& Col)
	{
		if (P.Num() < 3 || Col.A <= 0.001f) return;
		const FSlateRenderTransform& RT = G.GetAccumulatedRenderTransform();
		TArray<FSlateVertex> V; TArray<SlateIndex> I;
		for (const FVector2f& p : P)
		{
			FSlateVertex X; FMemory::Memzero(&X, sizeof(X));
			X.Position = RT.TransformPoint(p);
			X.Color = Col.ToFColor(false);
			V.Add(X);
		}
		for (int32 i = 1; i + 1 < V.Num(); ++i) { I.Add(0); I.Add((SlateIndex)i); I.Add((SlateIndex)(i + 1)); }
		FSlateDrawElement::MakeCustomVerts(Out, Layer, FSlateResourceHandle(), V, I, nullptr, 0, 0);
	}
	/** a ring segment between radii R0 and R1, angles A0..A1 (radians, 0 = up, clockwise) */
	void Arc(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, FVector2f C, float R0, float R1, float A0, float A1, const FLinearColor& Col)
	{
		if (Col.A <= 0.001f || A1 <= A0) return;
		const int32 N = FMath::Max(2, FMath::CeilToInt((A1 - A0) / 0.08f));
		const FSlateRenderTransform& RT = G.GetAccumulatedRenderTransform();
		TArray<FSlateVertex> V; TArray<SlateIndex> I;
		auto Add = [&](float A, float R) { FSlateVertex X; FMemory::Memzero(&X, sizeof(X)); X.Position = RT.TransformPoint(FVector2f(C.X + FMath::Sin(A) * R, C.Y - FMath::Cos(A) * R)); X.Color = Col.ToFColor(false); V.Add(X); };
		for (int32 k = 0; k <= N; ++k) { const float A = FMath::Lerp(A0, A1, (float)k / N); Add(A, R0); Add(A, R1); }
		for (int32 k = 0; k < N; ++k) { const SlateIndex b = (SlateIndex)(k * 2); I.Append({ b, (SlateIndex)(b + 1), (SlateIndex)(b + 2), (SlateIndex)(b + 1), (SlateIndex)(b + 3), (SlateIndex)(b + 2) }); }
		FSlateDrawElement::MakeCustomVerts(Out, Layer, FSlateResourceHandle(), V, I, nullptr, 0, 0);
	}
	void Ring(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, FVector2f C, float R, float W, const FLinearColor& Col, float Frac, bool bDashed)
	{
		if (!bDashed) { Arc(G, Out, Layer, C, R - W * 0.5f, R + W * 0.5f, 0.f, 2.f * PI * Frac, Col); return; }
		for (int32 k = 0; k < 12; ++k) Arc(G, Out, Layer, C, R - W * 0.5f, R + W * 0.5f, k * PI / 6.f, k * PI / 6.f + PI / 10.f, Col);
	}
	FVector2f Measure(const FString& T, const FSlateFontInfo& F) { return FVector2f(FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(T, F)); }
	void Text(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const FString& T, const FSlateFontInfo& F, FVector2f Pos, const FLinearColor& Col)
	{
		const FVector2f Sz = Measure(T, F);
		FSlateDrawElement::MakeText(Out, Layer, G.ToPaintGeometry(Sz, FSlateLayoutTransform(Pos)), T, F, ESlateDrawEffect::None, Col);
	}
	void TextC(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const FString& T, const FSlateFontInfo& F, FVector2f C, const FLinearColor& Col)
	{
		const FVector2f Sz = Measure(T, F);
		FSlateDrawElement::MakeText(Out, Layer, G.ToPaintGeometry(Sz, FSlateLayoutTransform(C - Sz * 0.5f)), T, F, ESlateDrawEffect::None, Col);
	}
}
