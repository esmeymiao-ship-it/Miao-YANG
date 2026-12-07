#include "SStrataGarageUI.h"
#include "SStrataBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SUniformGridPanel.h"
#include "Widgets/Layout/SWidgetSwitcher.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Input/SSlider.h"
#include "Widgets/Images/SImage.h"
#include "Brushes/SlateRoundedBoxBrush.h"
#include "MediaTexture.h"
#include "Widgets/Text/STextBlock.h"
#include "Brushes/SlateImageBrush.h"
#include "Brushes/SlateColorBrush.h"
#include "Fonts/CompositeFont.h"
#include "Fonts/SlateFontInfo.h"
#include "Misc/Paths.h"
#include "HAL/FileManager.h"
#include "StrataHands.h"
#include "Engine/Texture2D.h"

// ---- hand control state for the widgets (the switch and the tracker data live in UStrataHandsSubsystem)
namespace
{
	UStrataHandsSubsystem* HandsOf(const TWeakObjectPtr<AStrataGaragePawn>& O) { return O.IsValid() ? O->Hands() : nullptr; }
	const FStrataGarageHands& HandData(const TWeakObjectPtr<AStrataGaragePawn>& O)
	{
		static const FStrataGarageHands None;
		const UStrataHandsSubsystem* H = HandsOf(O);
		return H ? H->Garage() : None;
	}
	bool HandsOn(const TWeakObjectPtr<AStrataGaragePawn>& O) { const UStrataHandsSubsystem* H = HandsOf(O); return H && H->IsOn(); }
	bool HandsLive(const TWeakObjectPtr<AStrataGaragePawn>& O) { const UStrataHandsSubsystem* H = HandsOf(O); return H && H->IsLive(); }
	UTexture2D* VideoOf(const TWeakObjectPtr<AStrataGaragePawn>& O) { UStrataHandsSubsystem* H = HandsOf(O); return H ? H->Video() : nullptr; }
	bool CamWinOpen(const TWeakObjectPtr<AStrataGaragePawn>& O) { return O.IsValid() && O->IsCamWinOpen(); }
	int32 SceneOf(const TWeakObjectPtr<AStrataGaragePawn>& O) { return O.IsValid() ? O->GetScene() : 0; }
}

// ====================================================================== style (style.css)
namespace
{
	FLinearColor Lin(uint8 R, uint8 G, uint8 B, float A = 1.f)
	{
		auto f = [](uint8 c) { const float s = c / 255.f; return s <= 0.04045f ? s / 12.92f : FMath::Pow((s + 0.055f) / 1.055f, 2.4f); };
		return FLinearColor(f(R), f(G), f(B), A);
	}
	const FLinearColor Ink = Lin(0x14, 0x14, 0x16);
	const FLinearColor Mute = Lin(0x74, 0x74, 0x7a);
	const FLinearColor Accent = Lin(0xff, 0x2e, 0x63);
	const FLinearColor Cyan = Lin(0x12, 0xc2, 0xd6);
	const FLinearColor Panel = Lin(250, 250, 248, 0.86f);
	const FLinearColor LineC = Lin(20, 20, 22, 0.16f);
	const FLinearColor CardFill = Lin(255, 255, 255, 0.62f);
	const FLinearColor White = FLinearColor::White;
	const FLinearColor Clear = FLinearColor::Transparent;

	TSharedPtr<const FCompositeFont> GStrataFont;
	TSharedPtr<const FCompositeFont> StrataFont()
	{
		if (GStrataFont.IsValid()) return GStrataFont;
		TSharedRef<FStandaloneCompositeFont> F = MakeShared<FStandaloneCompositeFont>();
		const FString D = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Fonts/"));
		F->DefaultTypeface.AppendFont(TEXT("Semi"), D + TEXT("BarlowCondensed-SemiBoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		F->DefaultTypeface.AppendFont(TEXT("Bold"), D + TEXT("BarlowCondensed-BoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		F->DefaultTypeface.AppendFont(TEXT("Black"), D + TEXT("BarlowCondensed-ExtraBoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		F->DefaultTypeface.AppendFont(TEXT("Upright"), D + TEXT("BarlowCondensed-SemiBold.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		// Chinese: Microsoft YaHei (as in the web build's --cjk stack), else the engine's fallback font
		FString Cjk = TEXT("C:/Windows/Fonts/msyh.ttc"), CjkB = TEXT("C:/Windows/Fonts/msyhbd.ttc");
		if (!FPaths::FileExists(Cjk)) Cjk = FPaths::ConvertRelativePathToFull(FPaths::EngineContentDir() / TEXT("Slate/Fonts/DroidSansFallback.ttf"));
		if (!FPaths::FileExists(CjkB)) CjkB = Cjk;
		FCompositeSubFont& Sub = F->SubTypefaces.AddDefaulted_GetRef();
		const int32 Ranges[][2] = { { 0x2000, 0x206F }, { 0x2190, 0x27BF }, { 0x2E80, 0x303F }, { 0x3040, 0x30FF }, { 0x3400, 0x4DBF }, { 0x4E00, 0x9FFF }, { 0xF900, 0xFAFF }, { 0xFE30, 0xFE4F }, { 0xFF00, 0xFFEF } };
		for (const auto& R : Ranges) Sub.CharacterRanges.Add(FInt32Range(FInt32Range::BoundsType::Inclusive(R[0]), FInt32Range::BoundsType::Inclusive(R[1])));
		Sub.Typeface.AppendFont(TEXT("Semi"), Cjk, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		Sub.Typeface.AppendFont(TEXT("Bold"), CjkB, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		Sub.Typeface.AppendFont(TEXT("Black"), CjkB, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		Sub.Typeface.AppendFont(TEXT("Upright"), Cjk, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
		GStrataFont = F;
		return GStrataFont;
	}
	/** web px -> slate font size (pt @ 96dpi), letter spacing in em */
	FSlateFontInfo Fnt(const TCHAR* Weight, float Px, float SpacingEm = 0.f)
	{
		FSlateFontInfo I(StrataFont(), Px * 0.75f, FName(Weight));
		I.LetterSpacing = FMath::RoundToInt(SpacingEm * 1000.f);
		return I;
	}
	TSharedRef<STextBlock> Txt(const FText& T, const TCHAR* W, float Px, FLinearColor C, float Sp = 0.f)
	{
		return SNew(STextBlock).Text(T).Font(Fnt(W, Px, Sp)).ColorAndOpacity(C);
	}
	TSharedRef<STextBlock> Txt(const TCHAR* T, const TCHAR* W, float Px, FLinearColor C, float Sp = 0.f)
	{
		return Txt(FText::FromString(T), W, Px, C, Sp);
	}
	TSharedRef<SWidget> HLine(float Thick = 1.f)
	{
		return SNew(SBox).HeightOverride(Thick)[ SNew(SStrataBox).Fill(LineC) ];
	}

	const TCHAR* ZoneName[5] = { TEXT("SIDE FAIRING"), TEXT("SIDE FAIRING"), TEXT("TANK SPINE"), TEXT("RIM RINGS"), TEXT("TRIM") };
	const TCHAR* ZoneSub[5] = { TEXT("LEFT"), TEXT("RIGHT"), TEXT("TOP"), TEXT("WHEELS"), TEXT("ORANGE PARTS") };
	const TCHAR* ZoneCn[5] = { TEXT("左侧整流罩"), TEXT("右侧整流罩"), TEXT("油箱脊板"), TEXT("轮圈"), TEXT("橙色辅件") };
	FLinearColor FactoryA() { return Lin(0x6d, 0x91, 0x90); }
	FLinearColor FactoryB() { return Lin(0xc1, 0x56, 0x0e); }
	FLinearColor ZoneColor(const FStrataZone& Z, int32 i) { return Z.bHasColor ? FLinearColor(Z.Color) : (i == 4 ? FactoryB() : FactoryA()); }
}

// ====================================================================== lifecycle
SStrataGarageUI::SStrataGarageUI()
{
	SliderStyle = FSliderStyle()
		.SetNormalBarImage(FSlateColorBrush(Ink)).SetHoveredBarImage(FSlateColorBrush(Ink))
		.SetDisabledBarImage(FSlateColorBrush(LineC))
		.SetNormalThumbImage(FSlateColorBrush(Accent)).SetHoveredThumbImage(FSlateColorBrush(Lin(0xff, 0x4f, 0x7c)))
		.SetDisabledThumbImage(FSlateColorBrush(Mute))
		.SetBarThickness(4.f);
	FSlateBrush Thumb = FSlateColorBrush(Accent); Thumb.ImageSize = FVector2D(12, 22);
	SliderStyle.SetNormalThumbImage(Thumb);
	Thumb.TintColor = FSlateColor(Lin(0xff, 0x4f, 0x7c)); SliderStyle.SetHoveredThumbImage(Thumb);
}

SStrataGarageUI::~SStrataGarageUI() {}

UStrataLiverySubsystem* SStrataGarageUI::L() const { return Owner.IsValid() ? Owner->Livery() : nullptr; }
int32 SStrataGarageUI::Sel() const { return Owner.IsValid() ? Owner->GetSelectedZone() : 0; }
const FStrataZone* SStrataGarageUI::CurZone() const
{
	UStrataLiverySubsystem* S = L();
	return S ? &S->Get().Zones[Sel()] : nullptr;
}

const FSlateBrush* SStrataGarageUI::Icon(const FString& Name)
{
	const FString P = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Icons") / (Name + TEXT(".svg")));
	TSharedPtr<FSlateBrush> B = MakeShared<FSlateVectorImageBrush>(P, FVector2f(32.f, 32.f));
	IconBrushes.Add(B);
	return B.Get();
}

// ====================================================================== small parts
TSharedRef<SWidget> SStrataGarageUI::Tag(const FString& Text)
{
	// .tag: black, italic, right edge slanted
	return SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth()
		[
			SNew(SStrataBox).Shape(EStrataShape::TagR).Cut(10).Fill(Ink).Padding(FMargin(12, 4, 22, 4))
			[ Txt(*Text, TEXT("Black"), 16, White, 0.14f) ]
		];
}

TSharedRef<SWidget> SStrataGarageUI::SegButton(const FString& En, const FString& Cn, TFunction<void()> OnClick, TFunction<bool()> IsOn, float Height)
{
	TSharedRef<SVerticalBox> Lbl = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
		[ SNew(STextBlock).Text(FText::FromString(En)).Font(Fnt(TEXT("Bold"), Cn.IsEmpty() ? 16.f : 13.f, 0.12f))
			.ColorAndOpacity_Lambda([IsOn]() { return FSlateColor(IsOn && IsOn() ? Accent : Ink); }) ];
	if (!Cn.IsEmpty())
		Lbl->AddSlot().AutoHeight().HAlign(HAlign_Center)
		[ SNew(STextBlock).Text(FText::FromString(Cn)).Font(Fnt(TEXT("Upright"), 11.f))
			.ColorAndOpacity_Lambda([IsOn]() { return FSlateColor(IsOn && IsOn() ? Accent : Mute); }) ];
	return SNew(SBox).HeightOverride(Height)
		[
			SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(Height * 0.25f).LineWidth(1.5f)
			.Fill_Lambda([IsOn]() { return IsOn && IsOn() ? Lin(0xff, 0x2e, 0x63, 0.07f) : Clear; })
			.Line_Lambda([IsOn]() { return IsOn && IsOn() ? Accent : LineC; })
			.OnClicked_Lambda([OnClick]() { if (OnClick) OnClick(); })
			.HAlign(HAlign_Center).VAlign(VAlign_Center)
			[ Lbl ]
		];
}

TSharedRef<SWidget> SStrataGarageUI::Chips(const TArray<FStrataZone>& Zones, float Size)
{
	TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
	for (int32 i = 0; i < Zones.Num(); ++i)
	{
		const FStrataZone Z = Zones[i];
		Row->AddSlot().AutoWidth().Padding(0, 0, 3, 0)
		[
			SNew(SBox).WidthOverride(Size).HeightOverride(Size)
			[
				Z.bHasColor
				? StaticCastSharedRef<SWidget>(SNew(SStrataBox).Fill(FLinearColor(Z.Color)).Line(Lin(0, 0, 0, 0.15f)))
				: StaticCastSharedRef<SWidget>(SNew(SStrataBox).Shape(EStrataShape::Diag).Fill(FactoryA()).Fill2(FactoryB()))
			]
		];
	}
	return Row;
}

TSharedRef<SWidget> SStrataGarageUI::Card(TSharedRef<SWidget> Content, TFunction<void()> OnClick, TFunction<bool()> IsOn, float Width, FLinearColor Fill, FLinearColor Fill2)
{
	const bool bCustom = Fill.A > 0.f;
	return SNew(SBox).WidthOverride(Width).HeightOverride(88)
		[
			SNew(SOverlay)
			+ SOverlay::Slot()
			[
				SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(10).LineWidth(2.f)
				.Fill(bCustom ? Fill : CardFill).Fill2(bCustom ? Fill2 : CardFill)
				.Line_Lambda([IsOn]() { return IsOn && IsOn() ? Ink : LineC; })
				.OnClicked_Lambda([OnClick]() { if (OnClick) OnClick(); })
				.Padding(FMargin(12, 6, 10, 8))
				[ Content ]
			]
			+ SOverlay::Slot().VAlign(VAlign_Bottom).Padding(10, 0, 0, 0)
			[
				SNew(SBox).HeightOverride(5).Visibility_Lambda([IsOn]() { return IsOn && IsOn() ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })
				[ SNew(SStrataBox).Fill(Accent) ]
			]
		];
}

void SStrataGarageUI::ApplyZones(const TArray<FStrataZone>& Zones, const FString& Name)
{
	if (UStrataLiverySubsystem* S = L())
	{
		S->Change([&](FStrataLivery& Lv) { for (int32 i = 0; i < 5 && i < Zones.Num(); ++i) Lv.Zones[i] = Zones[i]; });
		if (Owner.IsValid()) Owner->Toast(FString::Printf(TEXT("%s  已应用"), *Name));
	}
}

// ====================================================================== top bar
TSharedRef<SWidget> SStrataGarageUI::TopBar()
{
	auto TabBtn = [this](const TCHAR* Label, TFunction<void()> OnClick, TFunction<bool()> IsOn) -> TSharedRef<SWidget>
	{
		return SNew(SStrataBox).OnClicked_Lambda([OnClick]() { OnClick(); }).Padding(FMargin(22, 8, 22, 0))
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[ SNew(STextBlock).Text(FText::FromString(Label)).Font(Fnt(TEXT("Bold"), 20, 0.12f))
					.ColorAndOpacity_Lambda([IsOn]() { return FSlateColor(IsOn() ? Ink : Mute); }) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(-8, 6, -8, 0)
				[
					SNew(SBox).HeightOverride(4)
					[ SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(2).Fill_Lambda([IsOn]() { return IsOn() ? Accent : Clear; }) ]
				]
			];
	};
	return SNew(SBox).HeightOverride(58)
		[
			SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(14).Fill(Panel).Line(LineC).Padding(FMargin(22, 0, 18, 0))
			[
				SNew(SOverlay)
				+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Center)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)[ Txt(TEXT("///"), TEXT("Black"), 30, Accent, -0.12f) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Txt(TEXT("STRATA"), TEXT("Black"), 34, Ink, 0.01f) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(14, 6, 0, 0)[ Txt(TEXT("/ GARAGE / 01"), TEXT("Semi"), 14, Mute, 0.14f) ]
				]
				+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth()[ TabBtn(TEXT("LOADOUT"), [this]() { Tab = ETab::Loadout; }, [this]() { return Tab == ETab::Loadout; }) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Txt(TEXT("/"), TEXT("Semi"), 18, Mute) ]
					+ SHorizontalBox::Slot().AutoWidth()[ TabBtn(TEXT("PAINT"), [this]() { Tab = ETab::Paint; }, [this]() { return Tab == ETab::Paint; }) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Txt(TEXT("/"), TEXT("Semi"), 18, Mute) ]
					+ SHorizontalBox::Slot().AutoWidth()[ TabBtn(TEXT("RIDE 出发"), [this]() { if (Owner.IsValid()) Owner->Ride(); }, [this]() { return false; }) ]
				]
				+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Center)
				[
					// HAND INPUT: opens the camera window (web #hand-btn); the dot and word show the tracker state
					SNew(SStrataBox).Padding(FMargin(10, 6))
					.Line_Lambda([this]() { return CamWinOpen(Owner) ? Ink : FLinearColor::Transparent; })
					.OnClicked_Lambda([this]() { if (Owner.IsValid()) Owner->ToggleCamWin(); })
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)
						[
							SNew(SBox).WidthOverride(9).HeightOverride(9)
							[
								SNew(SStrataBox).Fill_Lambda([this]()
								{
									const FStrataGarageHands& H = HandData(Owner);
									if (!HandsLive(Owner) || !HandsOn(Owner)) return Lin(0xc6, 0xc6, 0xca);
									return H.P.bOn ? Lin(0x3d, 0xd6, 0x7a) : Lin(0xff, 0xb1, 0x5a);
								})
							]
						]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Txt(TEXT("HAND INPUT"), TEXT("Bold"), 14, Ink, 0.12f) ]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(8, 0, 0, 0)
						[
							SNew(STextBlock).Font(Fnt(TEXT("Upright"), 13, 0.1f)).ColorAndOpacity(Mute).Text_Lambda([this]()
							{
								const FStrataGarageHands& H = HandData(Owner);
								if (!HandsOn(Owner) || !HandsLive(Owner)) return FText::FromString(TEXT("OFF"));
								return FText::FromString(H.P.bOn ? TEXT("ON") : TEXT("NO HAND"));
							})
						]
					]
				]
			]
		];
}

// ====================================================================== tool rail
TSharedRef<SWidget> SStrataGarageUI::ToolRail()
{
	struct FT { ETool T; const TCHAR* Icon; const TCHAR* En; const TCHAR* Cn; };
	const FT Tools[] = {
		{ ETool::Select, TEXT("select"), TEXT("SELECT"), TEXT("选择部件") }, { ETool::Paint, TEXT("paint"), TEXT("PAINT"), TEXT("喷涂") },
		{ ETool::Decal, TEXT("decal"), TEXT("DECAL"), TEXT("贴花") }, { ETool::Finish, TEXT("finish"), TEXT("FINISH"), TEXT("整车方案") },
		{ ETool::Lab, TEXT("lab"), TEXT("COLOR LAB"), TEXT("智能配色") } };
	TSharedRef<SVerticalBox> Col = SNew(SVerticalBox);
	for (const FT& T : Tools)
	{
		const ETool Me = T.T;
		auto On = [this, Me]() { return Tool == Me; };
		Col->AddSlot().AutoHeight().Padding(0, 0, 0, 8)
		[
			SNew(SBox).WidthOverride(96).HeightOverride(92)
			[
				SNew(SOverlay)
				+ SOverlay::Slot()
				[
					SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(12)
					.Fill_Lambda([On]() { return On() ? Ink : Lin(255, 255, 255, 0.55f); })
					.Line_Lambda([On]() { return On() ? Ink : LineC; })
					.OnClicked_Lambda([this, Me]() { Tool = Me; Tab = ETab::Paint; if (Owner.IsValid()) Owner->SetTool((int32)Me); })
					.HAlign(HAlign_Center).VAlign(VAlign_Center)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 0, 0, 4)
						[ SNew(SBox).WidthOverride(32).HeightOverride(32)[ SNew(SImage).Image(Icon(T.Icon)).ColorAndOpacity_Lambda([On]() { return FSlateColor(On() ? Accent : Ink); }) ] ]
						+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
						[ SNew(STextBlock).Text(FText::FromString(T.En)).Font(Fnt(TEXT("Bold"), 15, 0.14f)).ColorAndOpacity_Lambda([On]() { return FSlateColor(On() ? White : Ink); }) ]
						+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
						[ SNew(STextBlock).Text(FText::FromString(T.Cn)).Font(Fnt(TEXT("Upright"), 11)).ColorAndOpacity_Lambda([On]() { return FSlateColor(On() ? Lin(255, 255, 255, 0.65f) : Mute); }) ]
					]
				]
				+ SOverlay::Slot().VAlign(VAlign_Bottom)
				[ SNew(SBox).HeightOverride(4).Visibility_Lambda([On]() { return On() ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })[ SNew(SStrataBox).Fill(Accent) ] ]
			]
		];
	}
	return SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(14).Fill(Panel).Line(LineC).Padding(10)[ Col ];
}

// ====================================================================== side panels
TSharedRef<SWidget> SStrataGarageUI::SidePaint()
{
	TSharedRef<SVerticalBox> V = SNew(SVerticalBox);
	// title
	V->AddSlot().AutoHeight()
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)
		[ SNew(SBox).WidthOverride(7).HeightOverride(40)[ SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(5).Fill(Accent) ] ]
		+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
		[ SNew(STextBlock).Font(Fnt(TEXT("Black"), 40, 0.01f)).ColorAndOpacity(Ink).Text_Lambda([this]() { return FText::FromString(ZoneName[Sel()]); }) ]
	];
	V->AddSlot().AutoHeight().Padding(0, 6, 0, 14)
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
		[ SNew(STextBlock).Font(Fnt(TEXT("Semi"), 14, 0.16f)).ColorAndOpacity(Mute)
			.Text_Lambda([this]() { return FText::FromString(FString::Printf(TEXT("/ %s / EDITING"), ZoneSub[Sel()])); }) ]
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(10, 0, 0, 0)
		[ SNew(STextBlock).Font(Fnt(TEXT("Upright"), 12, 0.1f)).ColorAndOpacity(Mute).Text_Lambda([this]() { return FText::FromString(ZoneCn[Sel()]); }) ]
	];
	V->AddSlot().AutoHeight().Padding(0, 0, 0, 14)[ HLine() ];
	V->AddSlot().AutoHeight()
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth()
		[
			SNew(SStrataBox).Shape(EStrataShape::TagR).Cut(10).Fill(Ink).Padding(FMargin(12, 4, 22, 4))
			[ SNew(STextBlock).Font(Fnt(TEXT("Black"), 16, 0.14f)).ColorAndOpacity(White)
				.Text_Lambda([this]() { return FText::FromString(FString::Printf(TEXT("SURFACE / 0%d"), Sel() + 1)); }) ]
		]
	];
	V->AddSlot().AutoHeight().Padding(0, 10, 0, 10)
	[
		SNew(STextBlock).Font(Fnt(TEXT("Bold"), 17, 0.14f)).ColorAndOpacity(Ink).Text_Lambda([this]()
		{
			const FStrataZone* Z = CurZone();
			if (!Z || !Z->bHasColor) return FText::FromString(TEXT("FACTORY"));
			for (const TPair<FStrataZone, FString>& S : StrataPalette::Swatches()) if (S.Key.bHasColor && S.Key.Color == Z->Color) return FText::FromString(S.Value);
			return FText::FromString(StrataPalette::ColorName(Z->Color));
		})
	];
	// 3 x 3 swatches
	TSharedRef<SUniformGridPanel> Grid = SNew(SUniformGridPanel).SlotPadding(FMargin(4)).MinDesiredSlotHeight(44);
	int32 n = 0;
	for (const TPair<FStrataZone, FString>& S : StrataPalette::Swatches())
	{
		const FStrataZone Z = S.Key;
		auto On = [this, Z]() { const FStrataZone* C = CurZone(); return C && C->bHasColor == Z.bHasColor && (!Z.bHasColor || C->Color == Z.Color); };
		auto Click = [this, Z]()
		{
			if (UStrataLiverySubsystem* Ls = L()) { const int32 s = Sel(); Ls->Change([&](FStrataLivery& Lv) { Lv.Zones[s].bHasColor = Z.bHasColor; Lv.Zones[s].Color = Z.Color; }); }
		};
		TSharedRef<SWidget> Body = Z.bHasColor
			? StaticCastSharedRef<SWidget>(SNew(SStrataBox).Fill(FLinearColor(Z.Color)).Line(Lin(0, 0, 0, 0.12f)).OnClicked_Lambda(Click))
			: StaticCastSharedRef<SWidget>(SNew(SStrataBox).Shape(EStrataShape::Diag).Fill(FactoryA()).Fill2(FactoryB()).OnClicked_Lambda(Click)
				.HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(FMargin(0, 0, 0, 3))[ Txt(TEXT("FACTORY"), TEXT("Bold"), 11, White, 0.1f) ]);
		Grid->AddSlot(n % 3, n / 3)
		[
			SNew(SBox).HeightOverride(44)
			[
				SNew(SOverlay)
				+ SOverlay::Slot()[ Body ]
				+ SOverlay::Slot().Padding(-4)
				[ SNew(SStrataBox).Visibility(EVisibility::HitTestInvisible).LineWidth(2.5f).Line_Lambda([On]() { return On() ? Accent : Clear; }) ]
			]
		];
		++n;
	}
	V->AddSlot().AutoHeight().Padding(-4, 0, -4, 10)[ Grid ];
	V->AddSlot().AutoHeight().Padding(0, 4, 0, 6)[ Txt(TEXT("FINISH"), TEXT("Upright"), 13, Mute, 0.14f) ];
	{
		TSharedRef<SHorizontalBox> Seg = SNew(SHorizontalBox);
		const TCHAR* Fin[3] = { TEXT("MATTE"), TEXT("SATIN"), TEXT("METAL") };
		for (int32 f = 0; f < 3; ++f)
			Seg->AddSlot().FillWidth(1).Padding(f ? 6 : 0, 0, 0, 0)
			[
				SegButton(Fin[f], FString(),
					[this, f]() { if (UStrataLiverySubsystem* S = L()) { const int32 s = Sel(); S->Change([&](FStrataLivery& Lv) { Lv.Zones[s].Finish = (EStrataFinish)f; }); } },
					[this, f]() { const FStrataZone* Z = CurZone(); return Z && (int32)Z->Finish == f; })
			];
		V->AddSlot().AutoHeight()[ Seg ];
	}
	V->AddSlot().AutoHeight().Padding(0, 12, 0, 0)
	[
		SNew(SBox).HeightOverride(40)
		[
			SNew(SStrataBox).bDashed(true).Line(Lin(20, 20, 22, 0.32f)).HAlign(HAlign_Center).VAlign(VAlign_Center)
			.OnClicked_Lambda([this]()
			{
				UStrataLiverySubsystem* S = L(); if (!S) return;
				const FStrataZone Z = S->Get().Zones[Sel()];
				S->Change([&](FStrataLivery& Lv) { for (int32 i = 0; i < 4; ++i) Lv.Zones[i] = Z; });
				if (Owner.IsValid()) Owner->Toast(TEXT("APPLIED TO WHOLE BIKE  已应用到整车"));
			})
			[ Txt(TEXT("APPLY TO WHOLE BIKE"), TEXT("Semi"), 15, Ink, 0.12f) ]
		]
	];
	V->AddSlot().AutoHeight().Padding(0, 16, 0, 14)[ HLine() ];
	V->AddSlot().AutoHeight().Padding(0, 0, 0, 10)[ Tag(TEXT("WEATHERING / 锈迹")) ];
	{
		TSharedRef<SHorizontalBox> Seg = SNew(SHorizontalBox);
		const float Vals[3] = { 0.f, 0.35f, 0.8f };
		const TCHAR* En[3] = { TEXT("REMOVE"), TEXT("FACTORY"), TEXT("ADD") };
		const TCHAR* Cn[3] = { TEXT("去除"), TEXT("原厂"), TEXT("添加") };
		for (int32 r = 0; r < 3; ++r)
		{
			const float Vv = Vals[r];
			Seg->AddSlot().FillWidth(1).Padding(r ? 6 : 0, 0, 0, 0)
			[
				SegButton(En[r], Cn[r],
					[this, Vv]() { if (UStrataLiverySubsystem* S = L()) S->Change([Vv](FStrataLivery& Lv) { Lv.Rust = Vv; }); },
					[this, Vv]() { UStrataLiverySubsystem* S = L(); return S && FMath::IsNearlyEqual(S->Get().Rust, Vv, 0.02f); })
			];
		}
		V->AddSlot().AutoHeight()[ Seg ];
	}
	V->AddSlot().AutoHeight().Padding(0, 10, 0, 0)
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)[ Txt(TEXT("CLEAN"), TEXT("Upright"), 12, Mute, 0.12f) ]
		+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
		[
			SNew(SSlider).Style(&SliderStyle)
			.Value_Lambda([this]() { UStrataLiverySubsystem* S = L(); return S ? S->Get().Rust : 0.35f; })
			.OnMouseCaptureBegin_Lambda([this]() { if (UStrataLiverySubsystem* S = L()) S->Checkpoint(); })
			.OnValueChanged_Lambda([this](float Vv) { if (UStrataLiverySubsystem* S = L()) S->Change([Vv](FStrataLivery& Lv) { Lv.Rust = Vv; }, false); })
		]
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(10, 0, 0, 0)[ Txt(TEXT("HEAVY"), TEXT("Upright"), 12, Mute, 0.12f) ]
	];
	return SNew(SBox).WidthOverride(330)
		[ SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(14).Fill(Panel).Line(LineC).Padding(FMargin(20, 18, 20, 20))[ V ] ];
}

TSharedRef<SWidget> SStrataGarageUI::SideLoadout()
{
	TSharedRef<SVerticalBox> V = SNew(SVerticalBox);
	V->AddSlot().AutoHeight()
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)
		[ SNew(SBox).WidthOverride(7).HeightOverride(40)[ SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(5).Fill(Accent) ] ]
		+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)[ Txt(TEXT("V01 RUNNER"), TEXT("Black"), 40, Ink, 0.01f) ]
	];
	V->AddSlot().AutoHeight().Padding(0, 6, 0, 14)
	[ SNew(STextBlock).AutoWrapText(true).Font(Fnt(TEXT("Semi"), 13, 0.14f)).ColorAndOpacity(Mute).Text(FText::FromString(TEXT("/ STRATA SERIES / ONE BIKE, WHOLE ROUTE   全程驾驶同一辆车"))) ];
	const TCHAR* StatN[3] = { TEXT("SPEED"), TEXT("GRIP"), TEXT("AIR") };
	const float StatV[3] = { 0.74f, 0.62f, 0.55f };
	for (int32 i = 0; i < 3; ++i)
		V->AddSlot().AutoHeight().Padding(0, 4)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(70)[ Txt(StatN[i], TEXT("Bold"), 15, Ink, 0.12f) ] ]
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
			[ SNew(SBox).HeightOverride(14)[ SNew(SStrataBox).Shape(EStrataShape::Stripes).Value(StatV[i]).Fill(Lin(0xf2, 0xa5, 0x1a)).Fill2(Lin(0x3a, 0x3a, 0x40)) ] ]
		];
	V->AddSlot().AutoHeight().Padding(0, 14, 0, 6)[ Txt(TEXT("CONTROLS / 驾驶操作"), TEXT("Upright"), 13, Mute, 0.14f) ];
	struct FC { const TCHAR* Dt; const TCHAR* Dd; TArray<const TCHAR*> Keys; };
	const FC Rows[] = {
		{ TEXT("STEER 转向"), TEXT("左手握把左右倾斜"), { TEXT("A"), TEXT("D") } },
		{ TEXT("BRAKE 减速"), TEXT("左手向身体收回"), { TEXT("S") } },
		{ TEXT("BOOST 冲刺"), TEXT("油门拧到底"), { TEXT("W"), TEXT("SHIFT") } },
		{ TEXT("RESET 重置"), TEXT("回到路线起点"), { TEXT("R") } },
	};
	for (const FC& R : Rows)
	{
		TSharedRef<SHorizontalBox> Dd = SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 4, 0)[ Txt(R.Dd, TEXT("Upright"), 13, Lin(0x3a, 0x3a, 0x40)) ];
		for (const TCHAR* K : R.Keys)
			Dd->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(2, 0)
			[ SNew(SStrataBox).Fill(White).Line(LineC).Padding(FMargin(6, 0))[ Txt(K, TEXT("Upright"), 12, Ink) ] ];
		V->AddSlot().AutoHeight().Padding(0, 3)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(92)[ Txt(R.Dt, TEXT("Bold"), 14, Ink, 0.08f) ] ]
			+ SHorizontalBox::Slot().FillWidth(1)[ Dd ]
		];
	}
	V->AddSlot().AutoHeight().Padding(0, 14, 0, 4)[ Txt(TEXT("STAGE / 当前场景"), TEXT("Upright"), 13, Mute, 0.14f) ];
	V->AddSlot().AutoHeight()
	[
		SNew(STextBlock).Font(Fnt(TEXT("Bold"), 17, 0.14f)).ColorAndOpacity(Ink).Text_Lambda([this]()
		{
			static const TCHAR* Names[7] = { TEXT("STUDIO"), TEXT("DARK RIVER  暗河洞穴"), TEXT("UNDER DESERT  地下沙漠"), TEXT("GIANT PIPE  巨型管道"), TEXT("THE BREACH  建筑破口"), TEXT("DEAD CITY  废弃城市"), TEXT("BEACON  信标终点") };
			return FText::FromString(Names[FMath::Clamp(SceneOf(Owner), 0, 6)]);
		})
	];
	return SNew(SBox).WidthOverride(330)
		[ SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(14).Fill(Panel).Line(LineC).Padding(FMargin(20, 18, 20, 20))[ V ] ];
}

// ====================================================================== kits
TSharedPtr<FSlateBrush> SStrataGarageUI::RoundBrush(FLinearColor Fill, float Radius, FLinearColor Outline, float Width, FVector2D Size)
{
	TSharedPtr<FSlateBrush> B = MakeShared<FSlateRoundedBoxBrush>(Fill, Radius, Outline, Width, Size);
	IconBrushes.Add(B);
	return B;
}

TSharedRef<SWidget> SStrataGarageUI::Chip(const FString& Text, TFunction<void()> OnClick, TFunction<bool()> IsOn, TFunction<bool()> IsEnabled)
{
	// .chip: small skewed outline button; pressed = ink fill
	return SNew(SBox).HeightOverride(32)
		[
			SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(8).LineWidth(1.5f).Padding(FMargin(14, 0)).VAlign(VAlign_Center)
			.Fill_Lambda([IsOn]() { return IsOn && IsOn() ? Ink : Clear; })
			.Line_Lambda([IsEnabled]() { return !IsEnabled || IsEnabled() ? Ink : LineC; })
			.OnClicked_Lambda([OnClick, IsEnabled]() { if ((!IsEnabled || IsEnabled()) && OnClick) OnClick(); })
			[
				SNew(STextBlock).Text(FText::FromString(Text)).Font(Fnt(TEXT("Bold"), 13, 0.1f))
				.ColorAndOpacity_Lambda([IsOn, IsEnabled]()
				{
					if (IsEnabled && !IsEnabled()) return FSlateColor(Lin(20, 20, 22, 0.3f));
					return FSlateColor(IsOn && IsOn() ? White : Ink);
				})
			]
		];
}

TSharedRef<SWidget> SStrataGarageUI::SliderRow(const TCHAR* Label, float Min, float Max, float Step, TFunction<float()> Get, TFunction<void(float)> Set, TFunction<FString()> Out)
{
	return SNew(SBox).WidthOverride(200)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1)[ Txt(Label, TEXT("Bold"), 13, Ink, 0.1f) ]
				+ SHorizontalBox::Slot().AutoWidth()
				[ SNew(STextBlock).Font(Fnt(TEXT("Bold"), 13, 0.1f)).ColorAndOpacity(Mute).Text_Lambda([Out]() { return FText::FromString(Out()); }) ]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 2, 0, 0)
			[
				SNew(SBox).HeightOverride(22)
				[
					SNew(SSlider).Style(&SliderStyle).MinValue(Min).MaxValue(Max).StepSize(Step)
					.Value_Lambda([Get]() { return Get(); })
					.OnMouseCaptureBegin_Lambda([this]() { if (Owner.IsValid()) Owner->BeginDecalEdit(); })
					.OnMouseCaptureEnd_Lambda([this]() { if (Owner.IsValid()) Owner->EndDecalEdit(); })
					.OnValueChanged_Lambda([Set](float V) { Set(V); })
				]
			]
		];
}

TSharedRef<SWidget> SStrataGarageUI::Kit(ETool Which)
{
	TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
	auto Gap = [&Row](TSharedRef<SWidget> W) { Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)[ W ]; };
	switch (Which)
	{
	case ETool::Select:
		for (int32 i = 0; i < 5; ++i)
		{
			Gap(Card(
				SNew(SOverlay)
				+ SOverlay::Slot().VAlign(VAlign_Top)[ Txt(*FString::Printf(TEXT("0%d"), i + 1), TEXT("Bold"), 13, Mute) ]
				+ SOverlay::Slot().VAlign(VAlign_Bottom)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[ Txt(ZoneName[i], TEXT("Black"), 18, Ink, 0.04f) ]
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*FString::Printf(TEXT("%s / %s"), ZoneSub[i], ZoneCn[i]), TEXT("Upright"), 11, Mute) ]
				],
				[this, i]() { if (Owner.IsValid()) Owner->SelectZone(i); }, [this, i]() { return Sel() == i; }, 132));
		}
		Gap(Card(
			SNew(SOverlay)
			+ SOverlay::Slot().VAlign(VAlign_Top).HAlign(HAlign_Left)[ SNew(SBox).WidthOverride(18).HeightOverride(18)[ SNew(SImage).Image(Icon(TEXT("view"))).ColorAndOpacity(FSlateColor(Mute)) ] ]
			+ SOverlay::Slot().VAlign(VAlign_Bottom)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("FULL VIEW"), TEXT("Black"), 18, Ink, 0.04f) ]
				+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("整车视角"), TEXT("Upright"), 11, Mute) ]
			],
			[this]() { if (Owner.IsValid()) Owner->ResetView(); }, nullptr, 112));
		break;

	case ETool::Paint:
	{
		const auto& Inks = StrataPalette::Inks();
		for (int32 i = 0; i < Inks.Num(); ++i)
		{
			const bool bSolv = i == Inks.Num() - 1;
			const FLinearColor Col = bSolv ? Lin(0xd9, 0xd9, 0xd6) : FLinearColor(Inks[i].Key);
			const FString Name = Inks[i].Value;
			auto IsOn = [this, i, bSolv]() { return Owner.IsValid() && (bSolv ? Owner->IsErase() : (!Owner->IsErase() && Owner->Ink == i)); };
			TSharedRef<SWidget> Body = bSolv
				? StaticCastSharedRef<SWidget>(SNew(SBox).WidthOverride(52).HeightOverride(20)
					[ SNew(SStrataBox).Fill(Col).Line(Lin(0x44, 0x44, 0x44)).HAlign(HAlign_Center).VAlign(VAlign_Center)[ Txt(TEXT("CLEAR"), TEXT("Bold"), 10, Lin(0x44, 0x44, 0x44)) ] ])
				: StaticCastSharedRef<SWidget>(SNew(SBox).WidthOverride(52).HeightOverride(20)
					[ SNew(SStrataBox).Fill(Col).Fill2(Col * 0.62f).Line(Lin(0, 0, 0, 0.25f)) ]);
			Gap(SNew(SBox).WidthOverride(88).HeightOverride(84)
				[
					SNew(SOverlay)
					+ SOverlay::Slot()
					[
						SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(14).Fill(White).Fill2(Lin(0xec, 0xec, 0xea)).LineWidth(1.5f)
						.Line_Lambda([IsOn]() { return IsOn() ? Ink : LineC; })
						.OnClicked_Lambda([this, i]() { if (Owner.IsValid()) Owner->SetInk(i); })
						.Padding(FMargin(16, 10, 12, 4))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().FillHeight(1).VAlign(VAlign_Center).HAlign(HAlign_Center)
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(5).HeightOverride(16)[ SNew(SStrataBox).Fill(Lin(0xbb, 0xbb, 0xbb)).Line(Lin(0x66, 0x66, 0x66)) ] ]
								+ SHorizontalBox::Slot().AutoWidth()[ Body ]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(7).HeightOverride(16)[ SNew(SStrataBox).Fill(Lin(0xc8, 0xc8, 0xc8)).Line(Lin(0x66, 0x66, 0x66)) ] ]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(6).HeightOverride(9)[ SNew(SStrataBox).Fill(Lin(0x55, 0x55, 0x55)) ] ]
							]
							+ SVerticalBox::Slot().AutoHeight()[ Txt(*Name, TEXT("Bold"), 11, Mute, 0.1f) ]
						]
					]
					+ SOverlay::Slot().VAlign(VAlign_Bottom).Padding(6, 0, 6, 0)
					[
						SNew(SBox).HeightOverride(4).Visibility_Lambda([IsOn]() { return IsOn() ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })
						[ SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(1).Fill(Accent) ]
					]
				]);
		}
		// brush size dots, nozzle, lock, clear
		TSharedRef<SHorizontalBox> Dots = SNew(SHorizontalBox);
		const float Sizes[3] = { 4.f, 9.f, 16.f }; const float Dia[3] = { 8.f, 15.f, 22.f };
		for (int32 k = 0; k < 3; ++k)
		{
			const float Sz = Sizes[k];
			TSharedPtr<FSlateBrush> Off = RoundBrush(Clear, Dia[k] * 0.5f, Ink, 2.f, FVector2D(Dia[k], Dia[k]));
			TSharedPtr<FSlateBrush> On = RoundBrush(Ink, Dia[k] * 0.5f, Ink, 2.f, FVector2D(Dia[k], Dia[k]));
			Dots->AddSlot().AutoWidth().Padding(0, 0, 4, 0)
			[
				SNew(SBox).WidthOverride(34).HeightOverride(30)
				[
					SNew(SStrataBox).OnClicked_Lambda([this, Sz]() { if (Owner.IsValid()) Owner->BrushSize = Sz; }).HAlign(HAlign_Center).VAlign(VAlign_Center)
					[
						SNew(SBox).WidthOverride(Dia[k]).HeightOverride(Dia[k])
						[ SNew(SImage).Image_Lambda([this, Sz, Off, On]() -> const FSlateBrush* { return Owner.IsValid() && FMath::IsNearlyEqual(Owner->BrushSize, Sz) ? On.Get() : Off.Get(); }) ]
					]
				]
			];
		}
		Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(10, 0, 8, 0)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 8)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)[ Dots ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[ SNew(SBox).WidthOverride(92)[ SegButton(TEXT("SPRAY"), TEXT(""), [this]() { if (Owner.IsValid()) Owner->bMarker = false; }, [this]() { return Owner.IsValid() && !Owner->bMarker; }, 32) ] ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(4, 0, 0, 0)
				[ SNew(SBox).WidthOverride(100)[ SegButton(TEXT("MARKER"), TEXT(""), [this]() { if (Owner.IsValid()) Owner->bMarker = true; }, [this]() { return Owner.IsValid() && Owner->bMarker; }, 32) ] ]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)
				[ Chip(TEXT("LOCK TO SURFACE"), [this]() { if (Owner.IsValid()) Owner->ToggleLock(); }, [this]() { return Owner.IsValid() && Owner->bLock; }) ]
				+ SHorizontalBox::Slot().AutoWidth()
				[ Chip(TEXT("CLEAR SPRAY 清空"), [this]() { if (Owner.IsValid()) Owner->ClearSpray(); }, nullptr, [this]() { return Owner.IsValid() && Owner->HasStrokes(); }) ]
			]
		];
		break;
	}
	case ETool::Decal:
	{
		// the decal atlas the paint system uses (white shapes on transparent, uncompressed); the loose PNG next to the
		// content is only a fallback (it is not cooked, and Slate drew it as solid squares)
		UTexture2D* AtlasTex = LoadObject<UTexture2D>(nullptr, TEXT("/Game/Garage/Paint/T_DecalAtlas.T_DecalAtlas"));
		if (AtlasTex) AtlasTex->AddToRoot();                  // Slate brushes do not keep their texture alive
		const FString AtlasFile = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Paint/DecalAtlas.png"));
		const auto& Names = StrataPalette::DecalNames();
		for (int32 k = 0; k < 8; ++k)
		{
			TSharedPtr<FSlateBrush> B = AtlasTex ? MakeShared<FSlateImageBrush>(AtlasTex, FVector2D(46, 46)) : MakeShared<FSlateImageBrush>(AtlasFile, FVector2D(46, 46));
			B->SetUVRegion(FBox2f(FVector2f((k % 4) * 0.25f, (k / 4) * 0.5f), FVector2f((k % 4) * 0.25f + 0.25f, (k / 4) * 0.5f + 0.5f)));
			IconBrushes.Add(B);
			auto IsOn = [this, k]() { return Owner.IsValid() && Owner->DecalKind == k; };
			Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 6, 0)
			[
				SNew(SBox).WidthOverride(76).HeightOverride(84)
				[
					SNew(SOverlay)
					+ SOverlay::Slot()
					[
						SNew(SStrataBox).Fill(CardFill).LineWidth(2.f)
						.Line_Lambda([IsOn]() { return IsOn() ? Ink : Clear; })
						.OnClicked_Lambda([this, k]() { if (Owner.IsValid()) Owner->SetDecalKind(k); })
						.Padding(FMargin(4))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().FillHeight(1).HAlign(HAlign_Center).VAlign(VAlign_Center)
							[ SNew(SBox).WidthOverride(46).HeightOverride(46)[ SNew(SImage).Image(B.Get()).ColorAndOpacity(FSlateColor(Ink)) ] ]
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)[ Txt(*Names[k], TEXT("Bold"), 11, Mute, 0.06f) ]
						]
					]
					+ SOverlay::Slot().VAlign(VAlign_Bottom)
					[
						SNew(SBox).HeightOverride(4).Visibility_Lambda([IsOn]() { return IsOn() ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })
						[ SNew(SStrataBox).Fill(Accent) ]
					]
				]
			];
		}
		Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(10, 0, 12, 0)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 6)
			[
				SliderRow(TEXT("SIZE"), 6.f, 45.f, 1.f,
					[this]() { return Owner.IsValid() ? Owner->DecalSize : 22.f; },
					[this](float V) { if (Owner.IsValid()) Owner->SetDecalSize(V); },
					[this]() { return FString::Printf(TEXT("%d cm"), Owner.IsValid() ? FMath::RoundToInt(Owner->DecalSize) : 22); })
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SliderRow(TEXT("ROTATE"), -180.f, 180.f, 5.f,
					[this]() { return Owner.IsValid() ? Owner->DecalAngle : 0.f; },
					[this](float V) { if (Owner.IsValid()) Owner->SetDecalAngle(V); },
					[this]() { return FString::Printf(TEXT("%d°"), Owner.IsValid() ? FMath::RoundToInt(Owner->DecalAngle) : 0); })
			]
		];
		Row->AddSlot().AutoWidth().VAlign(VAlign_Center)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 8)
			[ Chip(TEXT("DELETE 删除选中"), [this]() { if (Owner.IsValid()) Owner->DeleteDecal(); }, nullptr, [this]() { return Owner.IsValid() && Owner->GetSelectedDecal() >= 0; }) ]
			+ SVerticalBox::Slot().AutoHeight()
			[ Chip(TEXT("CLEAR ALL 清空贴花"), [this]() { if (Owner.IsValid()) Owner->ClearDecals(); }, nullptr, [this]() { return Owner.IsValid() && Owner->HasDecals(); }) ]
		];
		break;
	}

	case ETool::Finish:
		for (const FStrataPreset& P : StrataPalette::Presets())
		{
			const TArray<FStrataZone> Z = P.Zones; const FString Name = P.Name; const bool bReset = P.Name == TEXT("FACTORY");
			Gap(Card(
				SNew(SOverlay)
				+ SOverlay::Slot().VAlign(VAlign_Top)[ Chips(P.Zones, 15) ]
				+ SOverlay::Slot().VAlign(VAlign_Bottom)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[ Txt(bReset ? TEXT("FACTORY RESET") : *P.Name, TEXT("Black"), 17, Ink, 0.04f) ]
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*P.Cn, TEXT("Upright"), 11, Mute) ]
				],
				[this, Z, Name, bReset]()
				{
					if (bReset) { if (UStrataLiverySubsystem* S = L()) S->Change([](FStrataLivery& Lv) { const float R = Lv.Rust; Lv = FStrataLivery(); Lv.Rust = R; }); if (Owner.IsValid()) Owner->Toast(TEXT("FACTORY RESET 已恢复原厂")); }
					else ApplyZones(Z, Name);
				},
				[this, Z]() { UStrataLiverySubsystem* S = L(); return S && S->Get().Zones == Z; }, 136));
		}
		break;

	case ETool::Lab:
		Gap(Card(
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()[ SNew(SBox).WidthOverride(26).HeightOverride(26).HAlign(HAlign_Left)[ SNew(SImage).Image(Icon(TEXT("image"))).ColorAndOpacity(FSlateColor(Ink)) ] ]
			+ SVerticalBox::Slot().FillHeight(1)
			+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("IMAGE"), TEXT("Black"), 17, Ink, 0.04f) ]
			+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("图片取色 / 选择文件"), TEXT("Upright"), 11, Mute) ],
			[this]() { if (Owner.IsValid()) Owner->PickImage(); }, nullptr, 118));
		Gap(Card(
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()[ SNew(SBox).WidthOverride(26).HeightOverride(26).HAlign(HAlign_Left)[ SNew(SImage).Image(Icon(TEXT("camera"))).ColorAndOpacity(FSlateColor(Ink)) ] ]
			+ SVerticalBox::Slot().FillHeight(1)
			+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("CAMERA"), TEXT("Black"), 17, Ink, 0.04f) ]
			+ SVerticalBox::Slot().AutoHeight()[ Txt(TEXT("举起物品取色"), TEXT("Upright"), 11, Mute) ],
			[this]() { if (Owner.IsValid()) Owner->TogglePick(); }, [this]() { return Owner.IsValid() && Owner->IsPicking(); }, 118));
		Row->AddSlot().AutoWidth().VAlign(VAlign_Center)[ SAssignNew(LabRow, SHorizontalBox) ];
		break;
	}
	return SNew(SScrollBox).Orientation(Orient_Horizontal).ScrollBarVisibility(EVisibility::Collapsed)
		+ SScrollBox::Slot()[ Row ];
}

TSharedRef<SWidget> SStrataGarageUI::RouteKit()
{
	struct FR { const TCHAR* No; const TCHAR* Name; const TCHAR* Cn; FColor A; FColor B; bool bReady; };
	const FR Routes[] = {
		{ TEXT("00"), TEXT("STUDIO"), TEXT("白色影棚"), FColor(255, 255, 255), FColor(0xe6, 0xe6, 0xe2), true },
		{ TEXT("01"), TEXT("DARK RIVER"), TEXT("暗河洞穴"), FColor(0x2b, 0x28, 0x50), FColor(0x0b, 0x0d, 0x14), true },
		{ TEXT("02"), TEXT("UNDER DESERT"), TEXT("地下沙漠"), FColor(0x9a, 0x8a, 0xa8), FColor(0xc9, 0xa0, 0x72), false },
		{ TEXT("03"), TEXT("GIANT PIPE"), TEXT("巨型管道"), FColor(0x2b, 0x23, 0x38), FColor(0x9a, 0x44, 0x26), false },
		{ TEXT("04"), TEXT("THE BREACH"), TEXT("建筑破口"), FColor(0xdf, 0xe9, 0xff), FColor(0x5d, 0x5f, 0x66), false },
		{ TEXT("05"), TEXT("DEAD CITY"), TEXT("废弃城市"), FColor(0x2c, 0x36, 0x56), FColor(0xe3, 0xa7, 0x7f), false },
		{ TEXT("06"), TEXT("BEACON"), TEXT("信标终点"), FColor(0x0c, 0x10, 0x22), FColor(0x12, 0xc2, 0xd6), false },
	};
	TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
	for (int32 i = 0; i < 7; ++i)
	{
		const FR& R = Routes[i];
		const bool bLight = i == 0;
		const FLinearColor T = bLight ? Ink : White, Ts = bLight ? Mute : Lin(255, 255, 255, 0.85f);
		const int32 Idx = i;
		Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)
		[
			SNew(SBox)
			[
				Card(
					SNew(SOverlay)
					+ SOverlay::Slot().VAlign(VAlign_Top)[ Txt(R.No, TEXT("Bold"), 13, Ts) ]
					+ SOverlay::Slot().VAlign(VAlign_Bottom)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()[ Txt(R.Name, TEXT("Black"), 17, T, 0.04f) ]
						+ SVerticalBox::Slot().AutoHeight()[ Txt(R.Cn, TEXT("Upright"), 11, Ts) ]
					],
					// web stage.setScene: the garage dressed as that realm, a preview before the ride
					[this, Idx]()
					{
						if (!Owner.IsValid() || SceneOf(Owner) == Idx) return;
						Owner->SetScene(Idx);
						Owner->Toast(FString::Printf(TEXT("场景预览  %s"), Idx == 0 ? TEXT("白色影棚") : TEXT("骑行时全程地图依次经过各境区")));
					},
					[this, Idx]() { return SceneOf(Owner) == Idx; }, 112, FLinearColor(R.A), FLinearColor(R.B))
			]
		];
	}
	return Row;
}

TSharedRef<SWidget> SStrataGarageUI::KitBar()
{
	auto Label = [this]()
	{
		if (Tab == ETab::Loadout) return FText::FromString(TEXT("ROUTE"));
		switch (Tool)
		{
		case ETool::Select: return FText::FromString(TEXT("SURFACES"));
		case ETool::Paint: return FText::FromString(TEXT("PAINT KIT"));
		case ETool::Decal: return FText::FromString(TEXT("DECALS"));
		case ETool::Finish: return FText::FromString(TEXT("PRESETS"));
		default: return FText::FromString(TEXT("COLOR LAB"));
		}
	};
	return SNew(SBox).HeightOverride(118)
		[
			SNew(SStrataBox).Shape(EStrataShape::Chamfer).Cut(14).Fill(Panel).Line(LineC).Padding(FMargin(18, 0))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(SBox).MinDesiredWidth(150)
					[
						SNew(SHorizontalBox) + SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(10).Fill(Ink).Padding(FMargin(18, 6, 22, 6))
							[ SNew(STextBlock).Font(Fnt(TEXT("Black"), 26, 0.06f)).ColorAndOpacity(White).Text_Lambda(Label) ]
						]
					]
				]
				+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center).Padding(18, 0)
				[
					SNew(SWidgetSwitcher)
					.WidgetIndex_Lambda([this]() { return Tab == ETab::Loadout ? 5 : (int32)Tool; })
					+ SWidgetSwitcher::Slot()[ Kit(ETool::Select) ]
					+ SWidgetSwitcher::Slot()[ Kit(ETool::Paint) ]
					+ SWidgetSwitcher::Slot()[ Kit(ETool::Decal) ]
					+ SWidgetSwitcher::Slot()[ Kit(ETool::Finish) ]
					+ SWidgetSwitcher::Slot()[ Kit(ETool::Lab) ]
					+ SWidgetSwitcher::Slot()[ RouteKit() ]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[ SNew(SBox).WidthOverride(1).HeightOverride(74)[ SNew(SStrataBox).Fill(LineC) ] ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(18, 0, 0, 0)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)
					[
						SNew(SBox).HeightOverride(48)
						[
							SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(12).Line(Ink).LineWidth(1.5f).Padding(FMargin(28, 0)).VAlign(VAlign_Center)
							.OnClicked_Lambda([this]() { if (UStrataLiverySubsystem* S = L()) S->Undo(); })
							[ SNew(STextBlock).Text(FText::FromString(TEXT("UNDO"))).Font(Fnt(TEXT("Bold"), 20, 0.14f))
								.ColorAndOpacity_Lambda([this]() { UStrataLiverySubsystem* S = L(); return FSlateColor(S && S->CanUndo() ? Ink : Lin(20, 20, 22, 0.3f)); }) ]
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 10, 0)
					[
						SNew(SBox).HeightOverride(40)
						[
							SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(10).Line(Ink).LineWidth(1.5f).Padding(FMargin(16, 0)).VAlign(VAlign_Center)
							.OnClicked_Lambda([this]() { if (UStrataLiverySubsystem* S = L()) S->Redo(); })
							[ SNew(STextBlock).Text(FText::FromString(TEXT("REDO"))).Font(Fnt(TEXT("Bold"), 15, 0.14f))
								.ColorAndOpacity_Lambda([this]() { UStrataLiverySubsystem* S = L(); return FSlateColor(S && S->CanRedo() ? Ink : Lin(20, 20, 22, 0.3f)); }) ]
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SBox).HeightOverride(60)
						[
							SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(15).Fill(Accent).Padding(FMargin(34, 0)).VAlign(VAlign_Center)
							.OnClicked_Lambda([this]() { if (Owner.IsValid()) Owner->Toast(TEXT("FINISH SAVED  涂装已保存")); })
							[ Txt(TEXT("APPLY FINISH"), TEXT("Black"), 26, White, 0.06f) ]
						]
					]
				]
			]
		];
}

// ====================================================================== hint line
FText SStrataGarageUI::HintEn() const
{
	if (Tab == ETab::Loadout) return FText::FromString(TEXT("Pick a route to ride"));
	switch (Tool)
	{
	case ETool::Select: return FText::FromString(TEXT("Click a surface to select / Drag to rotate"));
	case ETool::Paint: return FText::FromString(TEXT("Drag on the bike to spray / Right-drag to rotate"));
	case ETool::Decal: return FText::FromString(TEXT("Click to place / Drag a decal to move"));
	case ETool::Finish: return FText::FromString(TEXT("Click a preset to repaint the whole bike"));
	default: return FText::FromString(TEXT("Load an image or hold up an object to build liveries"));
	}
}
FText SStrataGarageUI::HintCn() const
{
	if (Tab == ETab::Loadout) return FText::FromString(TEXT("选择路线出发；暗河已可骑行"));
	switch (Tool)
	{
	case ETool::Select: return FText::FromString(TEXT("单击车身选择部件，拖动旋转，滚轮缩放"));
	case ETool::Finish: return FText::FromString(TEXT("点方案卡片，一键换整车配色"));
	case ETool::Lab: return FText::FromString(TEXT("选择图片或举起物品，自动生成配色方案"));
	case ETool::Paint: return FText::FromString(TEXT("左键在车身上拖动喷涂，右键拖动旋转视角"));
	default: return FText::FromString(TEXT("单击车身放置贴花，拖动贴花移动，Delete 删除"));
	}
}

TSharedRef<SWidget> SStrataGarageUI::HintLine()
{
	return SNew(SBox).HeightOverride(22)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center).Padding(0, 0, 14, 0)[ HLine() ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)
			[ SNew(SBox).WidthOverride(22).HeightOverride(22)[ SNew(SImage).Image(Icon(TEXT("hand"))).ColorAndOpacity(FSlateColor(Ink)) ] ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)
			[ SNew(STextBlock).Font(Fnt(TEXT("Semi"), 15, 0.12f)).ColorAndOpacity(Ink).Text_Lambda([this]() { return HintEn(); }) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[ SNew(STextBlock).Font(Fnt(TEXT("Upright"), 13, 0.04f)).ColorAndOpacity(Mute).Text_Lambda([this]() { return HintCn(); }) ]
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center).Padding(14, 0, 0, 0)[ HLine() ]
		];
}

// ====================================================================== assemble
// ====================================================================== HAND INPUT camera window (web #camwin)
// The tracker runs in the browser page; it posts small frames (video + skeletons) that show here, plus its state.
static TSharedRef<SWidget> CamWindow(TWeakObjectPtr<AStrataGaragePawn> Owner)
{
	static FSlateBrush VideoBrush;
	VideoBrush.DrawAs = ESlateBrushDrawType::Image;
	VideoBrush.ImageSize = FVector2D(424, 318);
	auto Row = [](const TCHAR* K, TFunction<FText()> V) -> TSharedRef<SWidget>
	{
		return SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(84)[ Txt(K, TEXT("Bold"), 13, Mute, 0.12f) ] ]
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)[ SNew(STextBlock).Font(Fnt(TEXT("Upright"), 14)).ColorAndOpacity(Ink).Text_Lambda(MoveTemp(V)) ];
	};
	auto Legend = [](FLinearColor C, const TCHAR* T) -> TSharedRef<SWidget>
	{
		return SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)[ SNew(SBox).WidthOverride(10).HeightOverride(10)[ SNew(SStrataBox).Fill(C) ] ]
			+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)[ Txt(T, TEXT("Upright"), 13, Ink) ];
	};
	static const TMap<FString, FString> GestureCn = {
		{ TEXT("None"), TEXT("无") }, { TEXT("Closed_Fist"), TEXT("握拳") }, { TEXT("Open_Palm"), TEXT("张开手掌") }, { TEXT("Pointing_Up"), TEXT("食指向上") },
		{ TEXT("Thumb_Down"), TEXT("拇指向下") }, { TEXT("Thumb_Up"), TEXT("拇指向上") }, { TEXT("Victory"), TEXT("剪刀手") }, { TEXT("ILoveYou"), TEXT("我爱你") } };
	return SNew(SBox).WidthOverride(460).Visibility_Lambda([Owner]() { return CamWinOpen(Owner) ? EVisibility::Visible : EVisibility::Collapsed; })
	[
		SNew(SStrataBox).Fill(Lin(250, 250, 248, 0.95f)).Line(LineC).Padding(FMargin(18, 14, 18, 18))
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 10)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom)[ Txt(TEXT("HAND INPUT"), TEXT("Black"), 24, Ink, 0.06f) ]
				+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Bottom).Padding(8, 0, 0, 3)[ Txt(TEXT("/ 手势识别"), TEXT("Upright"), 13, Mute) ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(SBox).WidthOverride(36).HeightOverride(32)
					[
						SNew(SStrataBox).Line(Ink).LineWidth(1.5f).HAlign(HAlign_Center).VAlign(VAlign_Center)
						.OnClicked_Lambda([Owner]() { if (Owner.IsValid()) Owner->SetCamWinOpen(false); })
						[ Txt(TEXT("×"), TEXT("Bold"), 22, Ink) ]
					]
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).WidthOverride(424).HeightOverride(318)
				[
					SNew(SOverlay)
					+ SOverlay::Slot()[ SNew(SStrataBox).Fill(Lin(0x11, 0x11, 0x11)) ]
					+ SOverlay::Slot()
					[
						SNew(SImage).Image_Lambda([Owner]() -> const FSlateBrush*
						{
							UTexture2D* T = VideoOf(Owner);
							if (VideoBrush.GetResourceObject() != T) VideoBrush.SetResourceObject(T);
							return T ? &VideoBrush : nullptr;
						})
					]
					+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)
					[
						SNew(STextBlock).Font(Fnt(TEXT("Upright"), 14)).ColorAndOpacity(Lin(200, 200, 205)).Justification(ETextJustify::Center)
						.Visibility_Lambda([Owner]() { return VideoOf(Owner) && HandsLive(Owner) ? EVisibility::Collapsed : EVisibility::HitTestInvisible; })
						.Text_Lambda([Owner]()
						{
							return FText::FromString(HandsOn(Owner) ? TEXT("等待浏览器里的摄像头页面…\n页面里点「打开摄像头」，窗口不要最小化")
								: TEXT("点下方 START 打开手势页面（浏览器）\n摄像头画面会显示在这里"));
						})
					]
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 12, 0, 6)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 12, 0)
				[
					SNew(SBox).WidthOverride(112).HeightOverride(38)
					[
						SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(10).HAlign(HAlign_Center).VAlign(VAlign_Center)
						.Fill_Lambda([Owner]() { return HandsOn(Owner) ? Ink : Accent; })
						.OnClicked_Lambda([Owner]() { if (UStrataHandsSubsystem* H = HandsOf(Owner)) H->Toggle(); })
						[ SNew(STextBlock).Font(Fnt(TEXT("Black"), 18, 0.08f)).ColorAndOpacity(White).Text_Lambda([Owner]() { return FText::FromString(HandsOn(Owner) ? TEXT("STOP") : TEXT("START")); }) ]
					]
				]
				+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
				[
					SNew(STextBlock).AutoWrapText(true).Font(Fnt(TEXT("Upright"), 13)).ColorAndOpacity(Mute).Text_Lambda([Owner]()
					{
						const FStrataGarageHands& H = HandData(Owner);
						if (!HandsOn(Owner)) return FText::FromString(TEXT("手势未开启。点 START 在浏览器打开手势页面。"));
						if (!HandsLive(Owner)) return FText::FromString(TEXT("还没收到手势页面的数据。"));
						return FText::FromString(H.Detail.IsEmpty() ? FString(TEXT("识别中")) : H.Detail);
					})
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)[ Row(TEXT("GESTURE"), [Owner]()
			{
				const FStrataHandPt& P = HandData(Owner).P;
				if (!P.bOn || !HandsLive(Owner)) return FText::FromString(TEXT("—"));
				const FString* Cn = GestureCn.Find(P.Gesture);
				return FText::FromString(FString::Printf(TEXT("%s %d%%"), Cn ? **Cn : *P.Gesture, FMath::RoundToInt(P.Score * 100.f)));
			}) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)[ Row(TEXT("STATE"), [Owner]()
			{
				const FStrataHandPt& P = HandData(Owner).P;
				if (!P.bOn || !HandsLive(Owner)) return FText::FromString(TEXT("—"));
				if ((Owner.IsValid() && Owner->IsRadialOpen())) return FText::FromString(TEXT("RADIAL 圆盘选区"));
				return FText::FromString(P.bFist ? TEXT("GRAB 旋转") : P.bPinch ? TEXT("PINCH 捏合") : TEXT("POINT 指向"));
			}) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(84)[ Txt(TEXT("PINCH"), TEXT("Bold"), 13, Mute, 0.12f) ] ]
				+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center)
				[
					SNew(SBox).HeightOverride(10)
					[
						SNew(SStrataBox).Shape(EStrataShape::Stripes).Fill_Lambda([Owner]() { return HandData(Owner).P.bPinch ? Accent : Cyan; }).Fill2(Lin(0xe4, 0xe4, 0xe0))
						.Value_Lambda([Owner]() { const FStrataHandPt& P = HandData(Owner).P; return P.bOn && HandsLive(Owner) ? FMath::Clamp(P.Ratio / 0.8f, 0.f, 1.f) : 0.f; })
					]
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4)[ Row(TEXT("RATE"), [Owner]()
			{
				const FStrataGarageHands& H = HandData(Owner);
				return FText::FromString(HandsLive(Owner) ? FString::Printf(TEXT("%.0f FPS / %.0f ms"), H.Fps, H.InferMs) : FString(TEXT("—")));
			}) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 10, 0, 0)[ Legend(Cyan, TEXT("POINT 指向：移动光标")) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)[ Legend(Accent, TEXT("PINCH 捏合：点选、喷涂、拖动")) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)[ Legend(Lin(0xb8, 0xf0, 0x00), TEXT("FIST 握拳拖动：旋转车辆")) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)[ Legend(Lin(0xc6, 0xc6, 0xca), TEXT("两手同时捏合：缩放视角")) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)[ Legend(Ink, TEXT("张开手掌停住：展开圆盘选区，捏合选中，握拳关闭")) ]
		]
	];
}

void SStrataGarageUI::Construct(const FArguments& InArgs)
{
	Owner = InArgs._Owner;
	SetVisibility(EVisibility::SelfHitTestInvisible);
	ChildSlot
	[
		SNew(SOverlay)
		+ SOverlay::Slot().HAlign(HAlign_Fill).VAlign(VAlign_Top).Padding(20, 20, 20, 0)[ TopBar() ]
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Top).Padding(20, 94, 0, 0)
		[ SNew(SBox).Visibility_Lambda([this]() { return Tab == ETab::Paint ? EVisibility::SelfHitTestInvisible : EVisibility::Collapsed; })[ ToolRail() ] ]
		+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Top).Padding(0, 94, 20, 0)
		[
			SNew(SWidgetSwitcher).WidgetIndex_Lambda([this]() { return Tab == ETab::Loadout ? 1 : 0; })
			+ SWidgetSwitcher::Slot()[ SidePaint() ]
			+ SWidgetSwitcher::Slot()[ SideLoadout() ]
		]
		+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Top).Padding(0, 94, 20, 0)[ PickWindow() ]
		+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Top).Padding(0, 94, 20, 0)[ CamWindow(Owner) ]
		+ SOverlay::Slot().HAlign(HAlign_Fill).VAlign(VAlign_Bottom).Padding(20, 0, 20, 50)[ KitBar() ]
		+ SOverlay::Slot().HAlign(HAlign_Fill).VAlign(VAlign_Bottom).Padding(20, 0, 20, 16)[ HintLine() ]
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 92, 0, 0)
		[
			SNew(SBox).Visibility_Lambda([this]() { return Owner.IsValid() && !Owner->GetStatus().IsEmpty() ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })
			[
				SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(8).Fill(Ink).Padding(FMargin(22, 6))
				[ SNew(STextBlock).Font(Fnt(TEXT("Bold"), 15, 0.1f)).ColorAndOpacity(White).Text_Lambda([this]() { return FText::FromString(Owner.IsValid() ? Owner->GetStatus() : FString()); }) ]
			]
		]
	];
	RebuildLab();
}

// ====================================================================== COLOR PICK window (web #pickwin)
TSharedRef<SWidget> SStrataGarageUI::PickWindow()
{
	TSharedPtr<FSlateBrush> Ret = RoundBrush(Clear, 64.f, White, 2.f, FVector2D(128, 128));
	CamBrush.DrawAs = ESlateBrushDrawType::Image;
	CamBrush.ImageSize = FVector2D(424, 318);
	return SNew(SBox).WidthOverride(460).Visibility_Lambda([this]() { return Owner.IsValid() && Owner->IsPicking() ? EVisibility::Visible : EVisibility::Collapsed; })
		[
			SNew(SStrataBox).Fill(Lin(250, 250, 248, 0.95f)).Line(LineC).Padding(FMargin(18, 14, 18, 18))
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 10)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom)[ Txt(TEXT("COLOR PICK"), TEXT("Black"), 24, Ink, 0.06f) ]
					+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Bottom).Padding(8, 0, 0, 3)[ Txt(TEXT("/ 物品取色：把物品举到圆圈里"), TEXT("Upright"), 13, Mute) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SBox).WidthOverride(36).HeightOverride(32)
						[
							SNew(SStrataBox).Line(Ink).LineWidth(1.5f).HAlign(HAlign_Center).VAlign(VAlign_Center)
							.OnClicked_Lambda([this]() { if (Owner.IsValid()) Owner->StopPick(); })
							[ Txt(TEXT("×"), TEXT("Bold"), 22, Ink) ]
						]
					]
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(SBox).WidthOverride(424).HeightOverride(318)
					[
						SNew(SOverlay)
						+ SOverlay::Slot()[ SNew(SStrataBox).Fill(Lin(0x11, 0x11, 0x11)) ]
						+ SOverlay::Slot()
						[
							SNew(SImage)
							.RenderTransform(FSlateRenderTransform(FScale2f(-1.f, 1.f))).RenderTransformPivot(FVector2D(0.5f, 0.5f))
							.Image_Lambda([this]() -> const FSlateBrush*
							{
								UMediaTexture* T = Owner.IsValid() ? Owner->GetPickTexture() : nullptr;
								if (CamBrush.GetResourceObject() != T) CamBrush.SetResourceObject(T);
								return T ? &CamBrush : nullptr;
							})
						]
						+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center)[ SNew(SBox).WidthOverride(128).HeightOverride(128)[ SNew(SImage).Image(Ret.Get()) ] ]
						+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(0, 0, 0, 150)[ SNew(SBox).WidthOverride(2).HeightOverride(10)[ SNew(SStrataBox).Fill(White) ] ]
						+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(0, 150, 0, 0)[ SNew(SBox).WidthOverride(2).HeightOverride(10)[ SNew(SStrataBox).Fill(White) ] ]
					]
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 12)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SBox).WidthOverride(52).HeightOverride(52)
						[
							SNew(SStrataBox).Line(Lin(0, 0, 0, 0.2f))
							.Fill_Lambda([this]() { return Owner.IsValid() && Owner->HasPickColor() ? FLinearColor(Owner->GetPickColor()) : Lin(0xdd, 0xdd, 0xda); })
						]
					]
					+ SHorizontalBox::Slot().FillWidth(1).VAlign(VAlign_Center).Padding(12, 0)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[ SNew(STextBlock).Font(Fnt(TEXT("Black"), 20, 0.04f)).ColorAndOpacity(Ink)
							.Text_Lambda([this]() { return FText::FromString(Owner.IsValid() && Owner->HasPickColor() ? StrataPalette::ColorName(Owner->GetPickColor()) : TEXT("—")); }) ]
						+ SVerticalBox::Slot().AutoHeight()
						[ SNew(STextBlock).Font(Fnt(TEXT("Upright"), 13)).ColorAndOpacity(Mute)
							.Text_Lambda([this]() { return FText::FromString(Owner.IsValid() && Owner->HasPickColor() ? StrataPalette::Hex(Owner->GetPickColor()).ToUpper() : TEXT("等待摄像头")); }) ]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SBox).HeightOverride(36)
						[
							SNew(SStrataBox).Shape(EStrataShape::Skew).Cut(9).Line(Ink).LineWidth(1.5f).Padding(FMargin(16, 0)).VAlign(VAlign_Center)
							.Fill_Lambda([this]() { return Owner.IsValid() && Owner->IsPickLocked() ? Ink : Clear; })
							.OnClicked_Lambda([this]() { if (Owner.IsValid()) Owner->TogglePickLock(); })
							[
								SNew(STextBlock).Font(Fnt(TEXT("Bold"), 15, 0.1f))
								.ColorAndOpacity_Lambda([this]() { return FSlateColor(Owner.IsValid() && Owner->IsPickLocked() ? White : Ink); })
								.Text_Lambda([this]() { return FText::FromString(Owner.IsValid() && Owner->IsPickLocked() ? TEXT("UNLOCK 解锁") : TEXT("LOCK 锁定")); })
							]
						]
					]
				]
				+ SVerticalBox::Slot().AutoHeight()[ SAssignNew(PickRow, SHorizontalBox) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 8, 0, 0)
				[ SNew(STextBlock).AutoWrapText(true).Font(Fnt(TEXT("Upright"), 13)).ColorAndOpacity(Mute)
					.Text_Lambda([this]() { return FText::FromString(Owner.IsValid() ? Owner->GetPickStatus() : FString()); }) ]
			]
		];
}

void SStrataGarageUI::RebuildPick()
{
	if (!PickRow.IsValid() || !Owner.IsValid()) return;
	PickSerialSeen = Owner->PickSerial;
	PickRow->ClearChildren();
	for (const FStrataScheme& Sc : Owner->PickSchemes)
	{
		const FStrataScheme Copy = Sc;
		PickRow->AddSlot().FillWidth(1).Padding(0, 0, 6, 0)
		[
			Card(
				SNew(SOverlay)
				+ SOverlay::Slot().VAlign(VAlign_Top)[ Chips(Sc.Zones, 13) ]
				+ SOverlay::Slot().VAlign(VAlign_Bottom)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*Sc.Name, TEXT("Black"), 15, Ink, 0.04f) ]
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*FString::Printf(TEXT("%s / 物品"), *Sc.Cn), TEXT("Upright"), 11, Mute) ]
				],
				[this, Copy]() { if (Owner.IsValid()) Owner->ApplyScheme(Copy, TEXT("物品")); },
				[this, Copy]() { UStrataLiverySubsystem* S = L(); return S && S->Get().Zones == Copy.Zones; }, 136)
		];
	}
}

void SStrataGarageUI::Tick(const FGeometry& G, const double T, const float Dt)
{
	SCompoundWidget::Tick(G, T, Dt);
	if (Owner.IsValid() && Owner->PickSerial != PickSerialSeen) RebuildPick();
}

void SStrataGarageUI::RebuildLab()
{
	if (!LabRow.IsValid()) return;
	LabRow->ClearChildren();
	AStrataGaragePawn* O = Owner.Get();
	if (!O || !O->LabPalette.Num())
	{
		LabRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(8, 0)
		[
			SNew(SBox).WidthOverride(300)
			[ SNew(STextBlock).AutoWrapText(true).Font(Fnt(TEXT("Upright"), 13)).ColorAndOpacity(Mute)
				.Text(FText::FromString(TEXT("选一张图片（海报、照片、头像都行），自动提取主色并生成三套涂装。"))) ]
		];
		return;
	}
	// palette strip, sized by weight (stands in for the web thumbnail)
	TSharedRef<SVerticalBox> Src = SNew(SVerticalBox);
	TSharedRef<SHorizontalBox> Strip = SNew(SHorizontalBox);
	for (const FStrataSwatch& S : O->LabPalette)
		Strip->AddSlot().FillWidth(FMath::Max(0.08f, S.Weight))[ SNew(SStrataBox).Fill(FLinearColor(S.Color)) ];
	Src->AddSlot().AutoHeight()[ SNew(SBox).WidthOverride(120).HeightOverride(56)[ Strip ] ];
	Src->AddSlot().AutoHeight().Padding(0, 4, 0, 0)[ SNew(SBox).WidthOverride(120)[ Txt(*O->LabSource, TEXT("Upright"), 11, Mute) ] ];
	LabRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(8, 0, 12, 0)[ Src ];
	for (const FStrataScheme& Sc : O->LabSchemes)
	{
		const TArray<FStrataZone> Z = Sc.Zones; const FString Name = Sc.Name;
		LabRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 8, 0)
		[
			Card(
				SNew(SOverlay)
				+ SOverlay::Slot().VAlign(VAlign_Top)[ Chips(Sc.Zones, 15) ]
				+ SOverlay::Slot().VAlign(VAlign_Bottom)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*Sc.Name, TEXT("Black"), 17, Ink, 0.04f) ]
					+ SVerticalBox::Slot().AutoHeight()[ Txt(*Sc.Cn, TEXT("Upright"), 11, Mute) ]
				],
				[this, Z, Name]() { ApplyZones(Z, Name); },
				[this, Z]() { UStrataLiverySubsystem* S = L(); return S && S->Get().Zones == Z; }, 136)
		];
	}
}
