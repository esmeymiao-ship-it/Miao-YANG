// STRATA | small Slate drawing helpers shared by the leaf widgets that paint by hand (hand overlay, hand-over wipe):
// the garage fonts, filled polygons and ring segments from custom vertices, measured text.
#pragma once

#include "CoreMinimal.h"
#include "Fonts/SlateFontInfo.h"

class FSlateWindowElementList;
struct FGeometry;

namespace StrataDraw
{
	/** the garage UI's fonts (Barlow Condensed + Microsoft YaHei for Chinese); Weight Bold / Black / Upright, size in px */
	STAR_API FSlateFontInfo Font(const TCHAR* Weight, float Px);
	/** a filled polygon (fan from the first point); Col is a display (sRGB) colour */
	STAR_API void Poly(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const TArray<FVector2f>& P, const FLinearColor& Col);
	/** a ring segment between radii R0 and R1, angles A0..A1 (radians, 0 = up, clockwise); display colour */
	STAR_API void Arc(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, FVector2f C, float R0, float R1, float A0, float A1, const FLinearColor& Col);
	STAR_API void Ring(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, FVector2f C, float R, float W, const FLinearColor& Col, float Frac = 1.f, bool bDashed = false);
	STAR_API FVector2f Measure(const FString& T, const FSlateFontInfo& F);
	/** text with its top left at Pos; Col is linear (MakeText) */
	STAR_API void Text(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const FString& T, const FSlateFontInfo& F, FVector2f Pos, const FLinearColor& Col);
	/** text centred on C; Col is linear */
	STAR_API void TextC(const FGeometry& G, FSlateWindowElementList& Out, int32 Layer, const FString& T, const FSlateFontInfo& F, FVector2f C, const FLinearColor& Col);
	/** sRGB bytes -> linear, for text */
	inline FLinearColor Lin(uint8 R, uint8 Gc, uint8 B, float A = 1.f) { FLinearColor C = FLinearColor::FromSRGBColor(FColor(R, Gc, B)); C.A = A; return C; }
}
