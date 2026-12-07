// STRATA | race menus in the garage's look (web race.html #result / #pause):
//   RUN CLEAR  - total time, new best, the run's stats; RIDE AGAIN / GARAGE
//   PAUSED     - RESUME / RESTART / GARAGE
// Keys while it is up: Enter / Space = the first button, R = ride again / restart, Esc = resume (pause) or garage
// (result), G = garage. The rider owns it and gets the choices through the delegates.
#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"

enum class EStrataRaceMenu : uint8 { Result, Pause };

struct FStrataRunStats
{
	float Time = 0.f, Penalty = 0.f, Best = 0.f;
	bool bNewBest = false;
	int32 Leaps = 0, LeapTotal = 0, Hits = 0, Falls = 0, Kills = 0, ShotDown = 0, Dodges = 0;
	float Hull = 100.f, DmgTaken = 0.f;
};

class STAR_API SStrataRaceMenu : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SStrataRaceMenu) : _Mode(EStrataRaceMenu::Result) {}
		SLATE_ARGUMENT(EStrataRaceMenu, Mode)
		SLATE_ARGUMENT(FStrataRunStats, Stats)
		/** both hands held up, 0..1 (ride again by hand); hidden at 0 */
		SLATE_ATTRIBUTE(float, HandHold)
		/** RIDE AGAIN (result) / RESUME (pause) */
		SLATE_EVENT(FSimpleDelegate, OnPrimary)
		SLATE_EVENT(FSimpleDelegate, OnRestart)
		SLATE_EVENT(FSimpleDelegate, OnGarage)
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);
	virtual bool SupportsKeyboardFocus() const override { return true; }
	virtual FReply OnKeyDown(const FGeometry& G, const FKeyEvent& Key) override;
	virtual void Tick(const FGeometry& G, const double Now, const float Dt) override;

	EStrataRaceMenu GetMode() const { return Mode; }
	/** "1:23.45" */
	static FString FormatTime(float Seconds);

private:
	EStrataRaceMenu Mode = EStrataRaceMenu::Result;
	FSimpleDelegate OnPrimary, OnRestart, OnGarage;
	TSharedPtr<SWidget> Card;
	float Age = 0.f;
	bool bChosen = false;
	void Choose(const FSimpleDelegate& D);
};
