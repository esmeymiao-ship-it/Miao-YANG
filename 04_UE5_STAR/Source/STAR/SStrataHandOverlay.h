// STRATA | garage hand overlay: the hand cursor (web #hand-cursor: cyan ring pointing, pink pinching, lime grabbing,
// dashed with two hands), the charge ring while an open palm holds still, and the radial menu ("圆盘选区") that opens at
// the palm centre. Its items follow the tool: surfaces (SELECT), inks (PAINT), decals (DECAL), presets (FINISH),
// schemes (COLOR LAB). The garage's hand input (StrataGarageHandInput) fills FStrataHandOverlay every frame; this leaf
// widget only draws it.
#pragma once

#include "CoreMinimal.h"
#include "Widgets/SLeafWidget.h"

struct FStrataRadialItem
{
	FString En, Cn;
	bool bSwatch = false;
	FLinearColor Swatch = FLinearColor::White;     // display (sRGB) colour
	bool bOn = false;                              // the current choice
};

struct FStrataHandOverlay
{
	// cursor, palm and radial centre in viewport units 0..1
	bool bCursor = false, bPinch = false, bGrab = false, bTwo = false, bOverUI = false;
	FVector2D Cursor = FVector2D::ZeroVector, Palm = FVector2D::ZeroVector;
	/** 0..1 while an open palm holds still (the radial opens at 1) */
	float Charge = 0.f;
	// radial
	bool bRadial = false;
	FVector2D Centre = FVector2D::ZeroVector;
	float OpenT = 0.f;                   // seconds since it opened (expand animation)
	int32 Hover = -2;                    // -2 none, -1 centre, else item
	FString Title, TitleCn, CentreEn, CentreCn;
	TArray<FStrataRadialItem> Items;
	/** flash the picked item for a moment after the menu closed */
	int32 Picked = -2; float PickedT = 0.f;
};

class STAR_API SStrataHandOverlay : public SLeafWidget
{
public:
	SLATE_BEGIN_ARGS(SStrataHandOverlay) {}
		SLATE_ARGUMENT(TSharedPtr<const FStrataHandOverlay>, Data)
	SLATE_END_ARGS()
	void Construct(const FArguments& InArgs);
	virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D(1.f, 1.f); }
	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& G, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const override;

	static constexpr int32 MaxItems = 8;
	/** radii in viewport units for a viewport of height H */
	static float R0(float H) { return 58.f * H / 1080.f; }
	static float R1(float H) { return 188.f * H / 1080.f; }

private:
	TSharedPtr<const FStrataHandOverlay> Data;
};
