// Garage UI, a Slate port of the web garage (index.html + style.css):
// top bar with LOADOUT / PAINT / RIDE tabs, tool rail, side panel, kit bar, hint line.
#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/DeclarativeSyntaxSupport.h"
#include "Styling/SlateTypes.h"
#include "Brushes/SlateColorBrush.h"
#include "StrataLivery.h"
#include "StrataGaragePawn.h"

class SVerticalBox;
class SHorizontalBox;
struct FSlateBrush;

class STAR_API SStrataGarageUI : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SStrataGarageUI) {}
		SLATE_ARGUMENT(TWeakObjectPtr<AStrataGaragePawn>, Owner)
	SLATE_END_ARGS()

	SStrataGarageUI();
	virtual ~SStrataGarageUI();
	void Construct(const FArguments& InArgs);
	/** refresh the COLOR LAB kit after an image was analysed */
	void RebuildLab();
	virtual void Tick(const FGeometry& AllottedGeometry, const double InCurrentTime, const float InDeltaTime) override;

	enum class ETab : uint8 { Loadout, Paint };
	enum class ETool : uint8 { Select, Paint, Decal, Finish, Lab };

private:
	TWeakObjectPtr<AStrataGaragePawn> Owner;
	ETab Tab = ETab::Paint;
	ETool Tool = ETool::Select;
	TSharedPtr<SHorizontalBox> LabRow;
	TSharedPtr<SHorizontalBox> PickRow;
	int32 PickSerialSeen = -1;
	FSlateBrush CamBrush;
	TSharedPtr<FSlateBrush> RoundBrush(FLinearColor Fill, float Radius, FLinearColor Outline, float Width, FVector2D Size);
	TSharedRef<SWidget> PickWindow();
	void RebuildPick();
	TSharedRef<SWidget> Chip(const FString& Text, TFunction<void()> OnClick, TFunction<bool()> IsOn, TFunction<bool()> IsEnabled = nullptr);
	TSharedRef<SWidget> SliderRow(const TCHAR* Label, float Min, float Max, float Step, TFunction<float()> Get, TFunction<void(float)> Set, TFunction<FString()> Out);

	FSliderStyle SliderStyle;
	TArray<TSharedPtr<FSlateBrush>> IconBrushes;

	UStrataLiverySubsystem* L() const;
	int32 Sel() const;
	const FStrataZone* CurZone() const;
	const FSlateBrush* Icon(const FString& Name);

	// building blocks
	TSharedRef<SWidget> TopBar();
	TSharedRef<SWidget> ToolRail();
	TSharedRef<SWidget> SidePaint();
	TSharedRef<SWidget> SideLoadout();
	TSharedRef<SWidget> KitBar();
	TSharedRef<SWidget> HintLine();
	TSharedRef<SWidget> Kit(ETool Which);
	TSharedRef<SWidget> RouteKit();
	TSharedRef<SWidget> Tag(const FString& Text);
	TSharedRef<SWidget> SegButton(const FString& En, const FString& Cn, TFunction<void()> OnClick, TFunction<bool()> IsOn, float Height = 38.f);
	TSharedRef<SWidget> Chips(const TArray<FStrataZone>& Zones, float Size);
	TSharedRef<SWidget> Card(TSharedRef<SWidget> Content, TFunction<void()> OnClick, TFunction<bool()> IsOn, float Width, FLinearColor Fill = FLinearColor::Transparent, FLinearColor Fill2 = FLinearColor::Transparent);
	void ApplyZones(const TArray<FStrataZone>& Zones, const FString& Name);
	FText HintEn() const;
	FText HintCn() const;
};
