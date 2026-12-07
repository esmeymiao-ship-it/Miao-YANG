// Flat vector panel for the STRATA UI: chamfered panels, skewed buttons, slanted tags,
// striped stat bars. Draws its own polygon (fill + optional gradient + outline) and
// can be clickable with a cyan hover ring, like the web garage's CSS clip-paths.
#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/DeclarativeSyntaxSupport.h"

enum class EStrataShape : uint8
{
	Rect,       // plain rectangle
	Chamfer,    // top-right and bottom-left corners cut (panels, cards)
	Skew,       // parallelogram leaning right (skewX(-14deg) buttons, kit label)
	TagR,       // right edge slanted (black "SURFACE / 01" tag)
	Diag,       // rectangle split on the diagonal: Fill top-left, Fill2 bottom-right (FACTORY swatch)
	Stripes,    // striped stat bar: Fill stripes up to Value, Fill2 after
};

class STAR_API SStrataBox : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SStrataBox)
		: _Shape(EStrataShape::Rect), _Cut(14.f), _LineWidth(1.f), _bDashed(false), _Value(1.f)
		, _Fill(FLinearColor::Transparent), _Line(FLinearColor::Transparent), _Padding(FMargin(0))
		, _HAlign(HAlign_Fill), _VAlign(VAlign_Fill)
	{}
		SLATE_ARGUMENT(EStrataShape, Shape)
		/** chamfer size / skew offset / tag slant, in slate units */
		SLATE_ARGUMENT(float, Cut)
		SLATE_ARGUMENT(float, LineWidth)
		SLATE_ARGUMENT(bool, bDashed)
		SLATE_ATTRIBUTE(float, Value)
		SLATE_ATTRIBUTE(FLinearColor, Fill)
		/** optional second colour: diagonal gradient (Fill -> Fill2), or the Diag / Stripes second colour */
		SLATE_ATTRIBUTE(FLinearColor, Fill2)
		SLATE_ATTRIBUTE(FLinearColor, Line)
		SLATE_ATTRIBUTE(FMargin, Padding)
		SLATE_ARGUMENT(EHorizontalAlignment, HAlign)
		SLATE_ARGUMENT(EVerticalAlignment, VAlign)
		SLATE_EVENT(FSimpleDelegate, OnClicked)
		SLATE_DEFAULT_SLOT(FArguments, Content)
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& AllottedGeometry, const FSlateRect& MyCullingRect,
		FSlateWindowElementList& OutDrawElements, int32 LayerId, const FWidgetStyle& InWidgetStyle, bool bParentEnabled) const override;
	virtual FReply OnMouseButtonDown(const FGeometry& MyGeometry, const FPointerEvent& MouseEvent) override;
	virtual FReply OnMouseButtonUp(const FGeometry& MyGeometry, const FPointerEvent& MouseEvent) override;
	virtual FCursorReply OnCursorQuery(const FGeometry& MyGeometry, const FPointerEvent& CursorEvent) const override;

private:
	EStrataShape Shape = EStrataShape::Rect;
	float Cut = 14.f, LineWidth = 1.f;
	bool bDashed = false, bPressed = false;
	TAttribute<float> Value;
	TAttribute<FLinearColor> Fill, Fill2, Line;
	FSimpleDelegate OnClicked;

	void Outline(FVector2f S, TArray<FVector2f>& Out) const;
	void PaintPolygon(const TArray<FVector2f>& P, FVector2f S, FLinearColor A, FLinearColor B, const FGeometry& G,
		FSlateWindowElementList& OutDrawElements, int32 Layer, float Opacity) const;
};
