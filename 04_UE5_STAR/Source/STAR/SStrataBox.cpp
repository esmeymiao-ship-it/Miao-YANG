#include "SStrataBox.h"
#include "Widgets/Layout/SBox.h"
#include "Rendering/DrawElements.h"
#include "Rendering/RenderingCommon.h"

void SStrataBox::Construct(const FArguments& InArgs)
{
	Shape = InArgs._Shape; Cut = InArgs._Cut; LineWidth = InArgs._LineWidth; bDashed = InArgs._bDashed;
	Value = InArgs._Value; Fill = InArgs._Fill; Fill2 = InArgs._Fill2; Line = InArgs._Line;
	OnClicked = InArgs._OnClicked;
	ChildSlot.HAlign(InArgs._HAlign).VAlign(InArgs._VAlign).Padding(InArgs._Padding)[ InArgs._Content.Widget ];
}

void SStrataBox::Outline(FVector2f S, TArray<FVector2f>& P) const
{
	const float c = FMath::Min(Cut, FMath::Min(S.X, S.Y) * 0.5f);
	switch (Shape)
	{
	case EStrataShape::Chamfer: P = { {0, 0}, {S.X - c, 0}, {S.X, c}, {S.X, S.Y}, {c, S.Y}, {0, S.Y - c} }; break;
	case EStrataShape::Skew:    P = { {c, 0}, {S.X, 0}, {S.X - c, S.Y}, {0, S.Y} }; break;
	case EStrataShape::TagR:    P = { {0, 0}, {S.X, 0}, {S.X - c, S.Y}, {0, S.Y} }; break;
	default:                    P = { {0, 0}, {S.X, 0}, {S.X, S.Y}, {0, S.Y} }; break;
	}
}

void SStrataBox::PaintPolygon(const TArray<FVector2f>& P, FVector2f S, FLinearColor A, FLinearColor B, const FGeometry& G,
	FSlateWindowElementList& Out, int32 Layer, float Opacity) const
{
	if (P.Num() < 3 || (A.A <= 0.001f && B.A <= 0.001f)) return;
	const FSlateRenderTransform& RT = G.GetAccumulatedRenderTransform();
	TArray<FSlateVertex> V; V.Reserve(P.Num());
	TArray<SlateIndex> I;
	for (const FVector2f& p : P)
	{
		FSlateVertex X;
		FMemory::Memzero(&X, sizeof(X));
		X.Position = RT.TransformPoint(p);
		const float t = FMath::Clamp((p.X / FMath::Max(1.f, S.X) + p.Y / FMath::Max(1.f, S.Y)) * 0.5f, 0.f, 1.f);
		FLinearColor C = FMath::Lerp(A, B, t); C.A *= Opacity;
		X.Color = C.ToFColor(true);
		V.Add(X);
	}
	for (int32 i = 1; i + 1 < P.Num(); ++i) { I.Add(0); I.Add((SlateIndex)i); I.Add((SlateIndex)(i + 1)); }
	FSlateDrawElement::MakeCustomVerts(Out, Layer, FSlateResourceHandle(), V, I, nullptr, 0, 0);
}

int32 SStrataBox::OnPaint(const FPaintArgs& Args, const FGeometry& G, const FSlateRect& Cull,
	FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const
{
	const FVector2f S = FVector2f(G.GetLocalSize());
	const float Op = Style.GetColorAndOpacityTint().A;
	const FLinearColor F = Fill.Get();
	const FLinearColor F2 = Fill2.IsSet() ? Fill2.Get() : F;

	if (Shape == EStrataShape::Diag)
	{
		PaintPolygon({ {0, 0}, {S.X, 0}, {0, S.Y} }, S, F, F, G, Out, Layer, Op);
		PaintPolygon({ {S.X, 0}, {S.X, S.Y}, {0, S.Y} }, S, F2, F2, G, Out, Layer, Op);
	}
	else if (Shape == EStrataShape::Stripes)
	{
		// repeating-linear-gradient(-55deg, colour 0 8px, transparent 8px 14px)
		const float Cutoff = FMath::Clamp(Value.Get(), 0.f, 1.f) * S.X;
		const float Lean = S.Y * 0.7f;
		for (float x = -Lean; x < S.X; x += 14.f)
		{
			const float x0 = FMath::Max(0.f, x), x1 = FMath::Min(S.X, x + 8.f);
			if (x1 <= 0.f) continue;
			const FLinearColor C = (x + 4.f < Cutoff) ? F : F2;
			// parallelogram stripe, clipped to the bar
			const float a = FMath::Clamp(x + Lean, 0.f, S.X), b = FMath::Clamp(x + 8.f + Lean, 0.f, S.X);
			PaintPolygon({ {a, 0}, {b, 0}, {x1, S.Y}, {x0, S.Y} }, S, C, C, G, Out, Layer, Op);
		}
	}
	else
	{
		TArray<FVector2f> P; Outline(S, P);
		PaintPolygon(P, S, F, F2, G, Out, Layer, Op);
		TArray<FVector2f> Ring = P; Ring.Add(P[0]);
		const FLinearColor L = Line.Get();
		if (L.A > 0.001f)
		{
			if (!bDashed)
			{
				FSlateDrawElement::MakeLines(Out, Layer + 1, G.ToPaintGeometry(), Ring, ESlateDrawEffect::None, L * FLinearColor(1, 1, 1, Op), true, LineWidth);
			}
			else
			{
				for (int32 i = 0; i + 1 < Ring.Num(); ++i)
				{
					const FVector2f A = Ring[i], B = Ring[i + 1];
					const float Len = (B - A).Size();
					for (float d = 0; d < Len; d += 8.f)
					{
						TArray<FVector2f> Seg = { A + (B - A) * (d / Len), A + (B - A) * (FMath::Min(d + 4.f, Len) / Len) };
						FSlateDrawElement::MakeLines(Out, Layer + 1, G.ToPaintGeometry(), Seg, ESlateDrawEffect::None, L * FLinearColor(1, 1, 1, Op), true, LineWidth);
					}
				}
			}
		}
		if (OnClicked.IsBound() && IsHovered())
		{
			// hover: cyan border + soft cyan glow ring (button:hover in style.css)
			FSlateDrawElement::MakeLines(Out, Layer + 1, G.ToPaintGeometry(), Ring, ESlateDrawEffect::None, FLinearColor(0.006f, 0.53f, 0.67f, 0.95f * Op), true, 1.5f);
		}
	}
	return SCompoundWidget::OnPaint(Args, G, Cull, Out, Layer + 2, Style, bParentEnabled);
}

FReply SStrataBox::OnMouseButtonDown(const FGeometry& MyGeometry, const FPointerEvent& MouseEvent)
{
	if (OnClicked.IsBound() && MouseEvent.GetEffectingButton() == EKeys::LeftMouseButton)
	{
		bPressed = true;
		return FReply::Handled().CaptureMouse(AsShared());
	}
	return FReply::Unhandled();
}

FReply SStrataBox::OnMouseButtonUp(const FGeometry& MyGeometry, const FPointerEvent& MouseEvent)
{
	if (bPressed && MouseEvent.GetEffectingButton() == EKeys::LeftMouseButton)
	{
		bPressed = false;
		if (MyGeometry.IsUnderLocation(MouseEvent.GetScreenSpacePosition())) OnClicked.ExecuteIfBound();
		return FReply::Handled().ReleaseMouseCapture();
	}
	return FReply::Unhandled();
}

FCursorReply SStrataBox::OnCursorQuery(const FGeometry& MyGeometry, const FPointerEvent& CursorEvent) const
{
	return OnClicked.IsBound() ? FCursorReply::Cursor(EMouseCursor::Hand) : FCursorReply::Unhandled();
}
