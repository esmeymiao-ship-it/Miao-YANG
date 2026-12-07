#include "SStrataHandOverlay.h"
#include "StrataSlateDraw.h"
#include "Rendering/DrawElements.h"

void SStrataHandOverlay::Construct(const FArguments& InArgs)
{
	Data = InArgs._Data;
	SetVisibility(EVisibility::HitTestInvisible);
}

int32 SStrataHandOverlay::OnPaint(const FPaintArgs&, const FGeometry& G, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle&, bool) const
{
	using namespace StrataDraw;
	if (!Data.IsValid()) return Layer;
	const FStrataHandOverlay& S = *Data;
	const FVector2f Sz = G.GetLocalSize();
	const float U = Sz.Y / 1080.f;
	auto Px = [&Sz](const FVector2D& N) { return FVector2f(N.X * Sz.X, N.Y * Sz.Y); };
	// display colours for the polygons
	const FLinearColor Cyan(0.07f, 0.76f, 0.84f, 1.f), Pink(1.f, 0.18f, 0.39f, 1.f), Lime(0.72f, 0.94f, 0.f, 1.f);
	const FLinearColor Paper(0.98f, 0.98f, 0.973f, 0.95f), InkP(0.078f, 0.078f, 0.086f, 1.f);

	// ---- radial menu
	if (S.bRadial && S.Items.Num())
	{
		const float E = FMath::Clamp(S.OpenT / 0.22f, 0.f, 1.f);
		const float Ease = 1.f - FMath::Pow(1.f - E, 3.f);
		const FVector2f C = Px(S.Centre);
		const float r0 = R0(Sz.Y) * (0.6f + 0.4f * Ease), r1 = R1(Sz.Y) * Ease;
		const int32 N = S.Items.Num();
		const float Step = 2.f * PI / N, Gap = 0.025f;
		// soft shadow disc
		Arc(G, Out, Layer, C, 0.f, r1 + 10.f * U, 0.f, 2.f * PI, FLinearColor(0.f, 0.f, 0.f, 0.12f * Ease));
		for (int32 i = 0; i < N; ++i)
		{
			const FStrataRadialItem& It = S.Items[i];
			const float A0 = i * Step - Step * 0.5f + Gap, A1 = i * Step + Step * 0.5f - Gap;
			const bool bHov = S.Hover == i;
			FLinearColor F = bHov ? Pink : Paper; F.A *= Ease;
			Arc(G, Out, Layer + 1, C, r0 + 4.f * U, r1 * (bHov ? 1.06f : 1.f), A0, A1, F);
			if (It.bOn && !bHov) Arc(G, Out, Layer + 2, C, r1 - 5.f * U, r1, A0, A1, FLinearColor(Pink.R, Pink.G, Pink.B, Ease));
			const float Am = i * Step, Rm = (r0 + r1) * 0.5f + 6.f * U;
			const FVector2f P(C.X + FMath::Sin(Am) * Rm, C.Y - FMath::Cos(Am) * Rm);
			float Ty = 0.f;
			if (It.bSwatch)
			{
				FLinearColor Sw = It.Swatch; Sw.A = Ease;
				Arc(G, Out, Layer + 2, P - FVector2f(0.f, 20.f * U), 0.f, 15.f * U, 0.f, 2.f * PI, FLinearColor(0.f, 0.f, 0.f, 0.25f * Ease));
				Arc(G, Out, Layer + 3, P - FVector2f(0.f, 20.f * U), 0.f, 13.f * U, 0.f, 2.f * PI, Sw);
				Ty = 12.f * U;
			}
			const FLinearColor TxtC = bHov ? FLinearColor(1.f, 1.f, 1.f, Ease) : StrataDraw::Lin(20, 20, 22, Ease);
			const FLinearColor SubC = bHov ? FLinearColor(1.f, 1.f, 1.f, 0.85f * Ease) : StrataDraw::Lin(116, 116, 122, Ease);
			TextC(G, Out, Layer + 4, It.En, Font(TEXT("Black"), 17.f * U), P + FVector2f(0.f, Ty - 6.f * U), TxtC);
			if (!It.Cn.IsEmpty()) TextC(G, Out, Layer + 4, It.Cn, Font(TEXT("Upright"), 13.f * U), P + FVector2f(0.f, Ty + 13.f * U), SubC);
		}
		// centre
		const bool bCH = S.Hover == -1;
		Arc(G, Out, Layer + 1, C, 0.f, r0, 0.f, 2.f * PI, FLinearColor(bCH ? Pink.R : InkP.R, bCH ? Pink.G : InkP.G, bCH ? Pink.B : InkP.B, 0.95f * Ease));
		TextC(G, Out, Layer + 4, S.CentreEn, Font(TEXT("Black"), 15.f * U), C - FVector2f(0.f, 7.f * U), FLinearColor(1.f, 1.f, 1.f, Ease));
		TextC(G, Out, Layer + 4, S.CentreCn, Font(TEXT("Upright"), 12.f * U), C + FVector2f(0.f, 12.f * U), FLinearColor(1.f, 1.f, 1.f, 0.8f * Ease));
		// title tag above and hint below, on dark skewed tags so they read over any backdrop
		auto Pill = [&](const FString& T, const FSlateFontInfo& F, FVector2f At, const FLinearColor& Fill, const FLinearColor& Txt)
		{
			const FVector2f Ts = Measure(T, F);
			const float W = Ts.X * 0.5f + 14.f * U, H = Ts.Y * 0.5f + 5.f * U, K = 8.f * U;
			Poly(G, Out, Layer + 3, { { At.X - W + K, At.Y - H }, { At.X + W + K, At.Y - H }, { At.X + W - K, At.Y + H }, { At.X - W - K, At.Y + H } }, Fill);
			TextC(G, Out, Layer + 4, T, F, At, Txt);
		};
		Pill(S.Title + TEXT("   ") + S.TitleCn, Font(TEXT("Black"), 16.f * U), C - FVector2f(0.f, r1 + 26.f * U), FLinearColor(InkP.R, InkP.G, InkP.B, 0.92f * Ease), FLinearColor(1.f, 1.f, 1.f, Ease));
		Pill(TEXT("捏合选中 · 握拳关闭"), Font(TEXT("Upright"), 13.f * U), C + FVector2f(0.f, r1 + 24.f * U), FLinearColor(Paper.R, Paper.G, Paper.B, 0.92f * Ease), StrataDraw::Lin(60, 60, 66, Ease));
	}

	// ---- hand cursor
	if (S.bCursor)
	{
		const FVector2f P = Px(S.bGrab ? S.Palm : S.Cursor);
		if (S.bGrab)
		{
			Ring(G, Out, Layer + 6, P, 26.f * U, 3.f * U, Lime, 1.f, S.bTwo);
			Arc(G, Out, Layer + 5, P, 0.f, 25.f * U, 0.f, 2.f * PI, FLinearColor(Lime.R, Lime.G, Lime.B, 0.18f));
		}
		else if (S.bPinch)
		{
			Arc(G, Out, Layer + 5, P, 0.f, 12.f * U, 0.f, 2.f * PI, FLinearColor(Pink.R, Pink.G, Pink.B, 0.35f));
			Ring(G, Out, Layer + 6, P, 12.f * U, 2.f * U, Pink, 1.f, S.bTwo);
			Arc(G, Out, Layer + 7, P, 0.f, 3.f * U, 0.f, 2.f * PI, Pink);
		}
		else
		{
			const float R = (S.bOverUI ? 24.f : 18.f) * U;
			Ring(G, Out, Layer + 5, P, R + 1.5f * U, 1.f * U, FLinearColor(1.f, 1.f, 1.f, 0.8f));
			Ring(G, Out, Layer + 6, P, R, 2.f * U, Cyan, 1.f, S.bTwo);
			Arc(G, Out, Layer + 7, P, 0.f, 3.f * U, 0.f, 2.f * PI, Cyan);
		}
		// open palm holding still: the ring fills, the radial opens when it is full
		if (S.Charge > 0.02f && !S.bRadial)
		{
			const FVector2f Q = Px(S.Palm);
			Ring(G, Out, Layer + 6, Q, 34.f * U, 4.f * U, FLinearColor(1.f, 1.f, 1.f, 0.35f));
			Ring(G, Out, Layer + 7, Q, 34.f * U, 4.f * U, Pink, S.Charge);
		}
	}
	return Layer + 8;
}
