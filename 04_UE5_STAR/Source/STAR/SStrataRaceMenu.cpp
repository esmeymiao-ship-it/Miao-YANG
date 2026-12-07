#include "SStrataRaceMenu.h"
#include "SStrataBox.h"
#include "StrataSlateDraw.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SSpacer.h"
#include "Widgets/Text/STextBlock.h"
#include "InputCoreTypes.h"

namespace
{
	FLinearColor C(uint8 R, uint8 G, uint8 B, float A = 1.f) { FLinearColor L = FLinearColor::FromSRGBColor(FColor(R, G, B)); L.A = A; return L; }
	const FLinearColor Ink = C(0x14, 0x14, 0x16), Mute = C(0x74, 0x74, 0x7a), Accent = C(0xff, 0x2e, 0x63);
	const FLinearColor Panel = C(250, 250, 248, 0.94f), LineC = C(20, 20, 22, 0.16f), Cyan = C(0x12, 0xc2, 0xd6);

	TSharedRef<STextBlock> Txt(const FString& T, const TCHAR* W, float Px, const FLinearColor& Col)
	{
		return SNew(STextBlock).Text(FText::FromString(T)).Font(StrataDraw::Font(W, Px)).ColorAndOpacity(Col);
	}

	/** .cta (accent, skewed) or .outline (ink line) button: English over Chinese */
	TSharedRef<SWidget> Button(const FString& En, const FString& Cn, bool bCta, TFunction<void()> OnClick)
	{
		const FLinearColor T = bCta ? FLinearColor::White : Ink;
		return SNew(SBox).HeightOverride(58.f).MinDesiredWidth(bCta ? 210.f : 150.f)
			[
				SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(14.f).LineWidth(1.5f)
				.Fill(bCta ? Accent : FLinearColor::Transparent).Line(bCta ? FLinearColor::Transparent : Ink)
				.OnClicked_Lambda([OnClick]() { OnClick(); })
				.HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(FMargin(28.f, 0.f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[ Txt(En, TEXT("Black"), bCta ? 24.f : 19.f, T) ]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[ Txt(Cn, TEXT("Upright"), 12.f, bCta ? C(255, 255, 255, 0.85f) : Mute) ]
				]
			];
	}
}

FString SStrataRaceMenu::FormatTime(float T)
{
	T = FMath::Max(0.f, T);
	const int32 M = FMath::FloorToInt(T / 60.f);
	return FString::Printf(TEXT("%d:%05.2f"), M, T - M * 60.f);
}

void SStrataRaceMenu::Construct(const FArguments& InArgs)
{
	Mode = InArgs._Mode;
	OnPrimary = InArgs._OnPrimary; OnRestart = InArgs._OnRestart; OnGarage = InArgs._OnGarage;
	const FStrataRunStats& S = InArgs._Stats;
	const bool bResult = Mode == EStrataRaceMenu::Result;
	TAttribute<float> Hold = InArgs._HandHold;
	TWeakPtr<SStrataRaceMenu> Self = SharedThis(this);
	auto Do = [Self](int32 Which)
	{
		if (TSharedPtr<SStrataRaceMenu> M = Self.Pin())
			M->Choose(Which == 0 ? M->OnPrimary : Which == 1 ? M->OnRestart : M->OnGarage);
	};

	// header: accent bar + title
	TSharedRef<SVerticalBox> Body = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)
			[ SNew(SBox).WidthOverride(6.f).HeightOverride(38.f)[ SNew(SStrataBox).Fill(Accent) ] ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[ Txt(bResult ? TEXT("RUN CLEAR") : TEXT("PAUSED"), TEXT("Black"), 46.f, Ink) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom).Padding(14, 0, 0, 8)
			[ Txt(bResult ? TEXT("完成全程") : TEXT("已暂停"), TEXT("Upright"), 15.f, Mute) ]
		];

	if (bResult)
	{
		Body->AddSlot().AutoHeight().Padding(0, 6, 0, 0)[ Txt(TEXT("STRATA / 暗河 - 信标终点   ·   TOTAL 总用时（含罚时）"), TEXT("Bold"), 14.f, Mute) ];
		Body->AddSlot().AutoHeight().Padding(0, 2, 0, 12)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom)[ Txt(FormatTime(S.Time + S.Penalty), TEXT("Black"), 84.f, Ink) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(18, 0, 0, 0)
			[
				S.bNewBest
				? StaticCastSharedRef<SWidget>(SNew(SStrataBox).Shape(EStrataShape::TagR).Cut(10.f).Fill(Accent).Padding(FMargin(12, 4, 22, 4))
					[ Txt(TEXT("NEW BEST 新纪录"), TEXT("Black"), 18.f, FLinearColor::White) ])
				: StaticCastSharedRef<SWidget>(SNew(SSpacer))
			]
		];
		// stats: dt / dd rows (web #result dl)
		const TPair<FString, FString> Rows[] = {
			{ TEXT("RIDE 骑行用时"), FormatTime(S.Time) },
			{ TEXT("PENALTY 罚时"), FString::Printf(TEXT("+%.0fs"), S.Penalty) },
			{ TEXT("LEAPS 离车越障"), FString::Printf(TEXT("%d / %d"), S.Leaps, S.LeapTotal) },
			{ TEXT("HITS 撞梁"), FString::FromInt(S.Hits) },
			{ TEXT("FALLS 掉落"), FString::FromInt(S.Falls) },
			{ TEXT("KILLS 击毁"), FString::Printf(TEXT("%d   /   击落子弹 %d"), S.Kills, S.ShotDown) },
			{ TEXT("HULL 车体"), FString::Printf(TEXT("%.0f   /   受到伤害 %.0f   /   躲避 %d"), S.Hull, S.DmgTaken, S.Dodges) },
			{ TEXT("BEST 最佳"), S.Best > 0.f ? FormatTime(S.Best) : FString(TEXT("—")) },
		};
		Body->AddSlot().AutoHeight().Padding(0, 0, 0, 6)[ SNew(SBox).HeightOverride(1.f)[ SNew(SStrataBox).Fill(LineC) ] ];
		for (const auto& R : Rows)
		{
			const bool bBest = R.Key.StartsWith(TEXT("BEST"));
			Body->AddSlot().AutoHeight().Padding(0, 5)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f)[ Txt(R.Key, TEXT("Bold"), 17.f, Mute) ]
				+ SHorizontalBox::Slot().AutoWidth()[ Txt(R.Value, TEXT("Black"), bBest ? 22.f : 18.f, bBest && S.bNewBest ? Accent : Ink) ]
			];
		}
		Body->AddSlot().AutoHeight().Padding(0, 6, 0, 22)[ SNew(SBox).HeightOverride(1.f)[ SNew(SStrataBox).Fill(LineC) ] ];
		Body->AddSlot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 14, 0)[ Button(TEXT("RIDE AGAIN"), TEXT("再来一局"), true, [Do]() { Do(0); }) ]
			+ SHorizontalBox::Slot().AutoWidth()[ Button(TEXT("GARAGE"), TEXT("回车库"), false, [Do]() { Do(2); }) ]
		];
	}
	else
	{
		Body->AddSlot().AutoHeight().Padding(0, 22, 0, 22)[ SNew(SBox).HeightOverride(1.f)[ SNew(SStrataBox).Fill(LineC) ] ];
		Body->AddSlot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 14, 0)[ Button(TEXT("RESUME"), TEXT("继续"), true, [Do]() { Do(0); }) ]
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 14, 0)[ Button(TEXT("RESTART"), TEXT("重新开始"), false, [Do]() { Do(1); }) ]
			+ SHorizontalBox::Slot().AutoWidth()[ Button(TEXT("GARAGE"), TEXT("回车库"), false, [Do]() { Do(2); }) ]
		];
	}
	// key hints, and the hand hold meter under them (result only)
	Body->AddSlot().AutoHeight().Padding(0, 18, 0, 0)
	[
		Txt(bResult ? TEXT("ENTER / R  再来一局    ·    ESC / G  回车库    ·    双手举到镜头前 1 秒  再来一局")
			: TEXT("ENTER / ESC / P  继续    ·    R  重新开始    ·    G  回车库"), TEXT("Upright"), 13.f, Mute)
	];
	if (bResult)
		Body->AddSlot().AutoHeight().Padding(0, 8, 0, 0)
		[
			SNew(SBox).HeightOverride(4.f).WidthOverride(320.f).HAlign(HAlign_Left)
			.Visibility_Lambda([Hold]() { return Hold.Get(0.f) > 0.f ? EVisibility::HitTestInvisible : EVisibility::Hidden; })
			[ SNew(SStrataBox).Shape(EStrataShape::Stripes).Fill(Cyan).Fill2(LineC).Value_Lambda([Hold]() { return FMath::Clamp(Hold.Get(0.f), 0.f, 1.f); }) ]
		];

	ChildSlot
	[
		SNew(SOverlay)
		// the race stays visible behind a soft veil (web .overlay-soft)
		+ SOverlay::Slot()[ SNew(SStrataBox).Fill(C(16, 16, 20, 0.42f)) ]
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
		[
			SAssignNew(Card, SBox).MinDesiredWidth(bResult ? 620.f : 560.f)
			[
				SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(22.f).Fill(Panel).Line(LineC).Padding(FMargin(40.f, 34.f, 40.f, 30.f))
				[ Body ]
			]
		]
	];
	SetRenderOpacity(0.f);
}

void SStrataRaceMenu::Tick(const FGeometry& G, const double Now, const float Dt)
{
	SCompoundWidget::Tick(G, Now, Dt);
	// slide in: fade over 0.25 s, the card rising 28 px
	Age += FMath::Min(Dt, 0.05f);
	const float E = FMath::InterpEaseOut(0.f, 1.f, FMath::Clamp(Age / 0.3f, 0.f, 1.f), 3.f);
	SetRenderOpacity(E);
	if (Card.IsValid()) Card->SetRenderTransform(FSlateRenderTransform(FVector2f(0.f, (1.f - E) * 28.f)));
}

void SStrataRaceMenu::Choose(const FSimpleDelegate& D)
{
	if (bChosen || Age < 0.2f) return;          // one choice, and not the key press that opened it
	bChosen = true;
	D.ExecuteIfBound();
}

FReply SStrataRaceMenu::OnKeyDown(const FGeometry&, const FKeyEvent& Key)
{
	const FKey K = Key.GetKey();
	const bool bResult = Mode == EStrataRaceMenu::Result;
	if (K == EKeys::Enter || K == EKeys::SpaceBar || K == EKeys::Gamepad_FaceButton_Bottom) { Choose(OnPrimary); return FReply::Handled(); }
	if (K == EKeys::R) { Choose(bResult ? OnPrimary : OnRestart); return FReply::Handled(); }
	if (K == EKeys::G) { Choose(OnGarage); return FReply::Handled(); }
	if (K == EKeys::Escape || K == EKeys::Gamepad_Special_Right) { Choose(bResult ? OnGarage : OnPrimary); return FReply::Handled(); }
	if (K == EKeys::P && !bResult) { Choose(OnPrimary); return FReply::Handled(); }
	return FReply::Handled();
}
