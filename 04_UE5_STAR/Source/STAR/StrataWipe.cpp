#include "StrataWipe.h"
#include "StrataSlateDraw.h"
#include "Rendering/DrawElements.h"

int32 SStrataWipe::OnPaint(const FPaintArgs&, const FGeometry& G, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle&, bool) const
{
	using namespace StrataDraw;
	if (Phase <= 0.f || Phase >= 2.f) return Layer;
	const FVector2f S = G.GetLocalSize();
	const float Sk = S.Y * 0.32f;                    // horizontal lean of each slat over the screen height
	const float Span = S.X + Sk;
	const float W = Span / Slats + 1.f;
	// grey and white slats (display colours: #c4c4c8 / #f4f4f1), a dark ink edge coming in, cyan going out;
	// Pink (kept as the name of the accent) is the darker grey of the card's foot and loading bar (#5c5c64)
	const FLinearColor Pale(0.769f, 0.769f, 0.784f, 1.f), White(0.957f, 0.957f, 0.945f, 1.f), Pink(0.361f, 0.361f, 0.392f, 1.f);
	const FLinearColor Edge(0.08f, 0.08f, 0.1f, 1.f), Cyan(0.07f, 0.85f, 1.f, 1.f);
	for (int32 i = 0; i < Slats; ++i)
	{
		const float In = Phase < 1.f ? SlatIn(Phase, i) : 1.f;
		const float Ou = Phase > 1.f ? SlatOut(Phase, i) : 0.f;
		if (In <= 0.f || Ou >= 1.f) continue;
		const float Shift = (1.f - In) * Span * 1.1f - Ou * Span * 1.1f;
		const float x0 = i * (W - 1.f) - Sk + Shift;
		Poly(G, Out, Layer, { { x0 + Sk, 0.f }, { x0 + Sk + W, 0.f }, { x0 + W, S.Y }, { x0, S.Y } }, (i % 2) ? White : Pale);
		// a bright leading edge while the slat is moving (orange coming in, cyan going out)
		const float Move = Phase < 1.f ? FMath::Sin(In * PI) : FMath::Sin(Ou * PI);
		if (Move > 0.02f)
		{
			const float e = 3.f + 3.f * Move;
			FLinearColor C = Phase < 1.f ? Edge : Cyan; C.A = Move;
			if (Phase < 1.f) Poly(G, Out, Layer + 1, { { x0 + Sk, 0.f }, { x0 + Sk + e, 0.f }, { x0 + e, S.Y }, { x0, S.Y } }, C);
			else Poly(G, Out, Layer + 1, { { x0 + Sk + W - e, 0.f }, { x0 + Sk + W, 0.f }, { x0 + W, S.Y }, { x0 + W - e, S.Y } }, C);
		}
	}
	// the card, once the slats have met (and until they part)
	const float TA = Phase < 1.f ? FMath::Clamp((Phase - 0.72f) / 0.28f, 0.f, 1.f) : FMath::Clamp(1.f - (Phase - 1.f) / 0.18f, 0.f, 1.f);
	if (TA > 0.f)
	{
		const float U = S.Y / 1080.f;
		const float Cx = S.X * 0.5f, Cy = S.Y * 0.5f;
		auto C = [TA](FLinearColor c) { c.A *= TA; return c; };
		// text colours are linear for MakeText; panel colours are display values (Quad converts)
		const FLinearColor InkT = FLinearColor::FromSRGBColor(FColor(20, 20, 24)), PinkT = FLinearColor::FromSRGBColor(FColor(150, 150, 158));
		const FLinearColor MuteT = FLinearColor::FromSRGBColor(FColor(110, 110, 118));
		const FSlateFontInfo Big = Font(TEXT("Black"), 64.f * U), Mid = Font(TEXT("Bold"), 22.f * U), Cn = Font(TEXT("Upright"), 17.f * U);
		const float Slide = (1.f - TA) * 30.f * U * (Phase < 1.f ? 1.f : -1.f);
		// the card: a white skewed panel with a pink foot, over the slats
		{
			const float PW = 660.f * U, PH = 250.f * U, PK = 40.f * U, Px = Cx - PW / 2 + Slide, Py = Cy - 120.f * U;
			Poly(G, Out, Layer + 2, { { Px + PK, Py }, { Px + PW + PK, Py }, { Px + PW - PK, Py + PH }, { Px - PK, Py + PH } }, C(White));
			Poly(G, Out, Layer + 2, { { Px - PK + 6.f * U, Py + PH - 8.f * U }, { Px + PW - PK + 6.f * U, Py + PH - 8.f * U }, { Px + PW - PK + 4.f * U, Py + PH }, { Px - PK + 4.f * U, Py + PH } }, C(Pink));
		}
		const float wS = Measure(TEXT("///"), Big).X, wT = Measure(TEXT("STRATA"), Big).X;
		const float X0 = Cx - (wS + 14.f * U + wT) * 0.5f + Slide;
		Text(G, Out, Layer + 3, TEXT("///"), Big, FVector2f(X0, Cy - 92.f * U), C(PinkT));
		Text(G, Out, Layer + 3, TEXT("STRATA"), Big, FVector2f(X0 + wS + 14.f * U, Cy - 92.f * U), C(InkT));
		const FString& L1 = Line1;
		Text(G, Out, Layer + 3, L1, Mid, FVector2f(Cx - Measure(L1, Mid).X * 0.5f + Slide, Cy + 4.f * U), C(InkT));
		const FString& L2 = Line2;
		Text(G, Out, Layer + 3, L2, Cn, FVector2f(Cx - Measure(L2, Cn).X * 0.5f + Slide, Cy + 40.f * U), C(MuteT));
		// loading bar: fills while the slats come in, so it is full on the frame that holds through the load
		const float BW = 360.f * U, BY = Cy + 82.f * U, Bx = Cx + Slide;
		const float Fill = Phase < 1.f ? FMath::Clamp((Phase - 0.6f) / 0.4f, 0.f, 1.f) : 1.f;
		Poly(G, Out, Layer + 3, { { Bx - BW / 2, BY }, { Bx + BW / 2, BY }, { Bx + BW / 2, BY + 3.f * U }, { Bx - BW / 2, BY + 3.f * U } }, C(FLinearColor(0.85f, 0.85f, 0.85f, 1.f)));
		Poly(G, Out, Layer + 4, { { Bx - BW / 2, BY }, { Bx - BW / 2 + BW * Fill, BY }, { Bx - BW / 2 + BW * Fill, BY + 3.f * U }, { Bx - BW / 2, BY + 3.f * U } }, C(Pink));
	}
	return Layer + 4;
}
