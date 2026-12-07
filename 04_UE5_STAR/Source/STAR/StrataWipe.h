// STRATA | the garage -> race hand-over wipe. Grey and white skewed slats (the garage UI's skew-button shape) sweep in over the
// garage from the right, hold a "loading route" card while the race level loads (the frame that freezes during the
// load is this card, so the pause reads as part of the animation), then sweep out to the left over the race level's
// opening studio frame. Phase 0..1 = slats in, 1 = covered, 1..2 = slats out.
// One widget instance travels from the garage into the race level (UStrataHandsSubsystem::HandOffWipe), so both draw
// exactly the same frame.
#pragma once

#include "CoreMinimal.h"
#include "Widgets/SLeafWidget.h"

class STAR_API SStrataWipe : public SLeafWidget
{
public:
	SLATE_BEGIN_ARGS(SStrataWipe) {}
	SLATE_END_ARGS()

	void Construct(const FArguments&) { SetVisibility(EVisibility::HitTestInvisible); }
	virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D(1.f, 1.f); }
	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& G, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const override;

	float Phase = 0.f;
	/** the card's two lines (garage -> race by default; the race sets its own on the way back) */
	FString Line1 = TEXT("ROUTE 01  /  DARK RIVER  ->  BEACON"), Line2 = TEXT("全程地图载入中  ·  V01 RUNNER 出发");

	static constexpr int32 Slats = 7;
	static float Ease(float x) { x = FMath::Clamp(x, 0.f, 1.f); return x < 0.5f ? 4.f * x * x * x : 1.f - FMath::Pow(-2.f * x + 2.f, 3.f) / 2.f; }
	/** 0 = slat i off screen right, 1 = in place */
	static float SlatIn(float P, int32 i) { return Ease(P * 1.7f - (Slats - 1 - i) * 0.1f); }
	/** 0 = in place, 1 = off screen left */
	static float SlatOut(float P, int32 i) { return Ease((P - 1.f) * 1.7f - i * 0.1f); }
};
