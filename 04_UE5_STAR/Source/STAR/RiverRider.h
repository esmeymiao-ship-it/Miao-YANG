// STRATA | river ride — the bike follows the route spline in route space (s, lateral), like the web build.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "RiverRider.generated.h"

class USplineComponent;
class USpringArmComponent;
class UCameraComponent;
class UStrataLiveryComponent;
class UStaticMeshComponent;
class UMaterialInstanceDynamic;
class UStrataCombat;
class UStrataSynth;
class UStrataHandsSubsystem;
class SStrataRaceMenu;
struct FStrataIntroState;

UCLASS()
class STAR_API ARiverRider : public APawn
{
	GENERATED_BODY()
	friend class UStrataCombat;
	friend class AStrataHUD;

public:
	ARiverRider();

	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

	/** Tags placed on level actors by ue_build.py */
	UPROPERTY(EditAnywhere, Category = "Strata") FName RouteTag = TEXT("STRATA_ROUTE");
	UPROPERTY(EditAnywhere, Category = "Strata") FName BikeTag = TEXT("STRATA_BIKE");
	UPROPERTY(EditAnywhere, Category = "Strata") FName FrontWheelTag = TEXT("STRATA_WHEEL_F");
	UPROPERTY(EditAnywhere, Category = "Strata") FName RearWheelTag = TEXT("STRATA_WHEEL_R");

	/** cm/s */
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float MaxSpeed = 4200.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float CruiseSpeed = 1600.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float Accel = 1500.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float Brake = 3200.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float BoostSpeed = 5600.f;
	/** lateral half width of the ride corridor (cm) */
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float HalfWidth = 650.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float SteerSpeed = 1100.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float MaxLean = 28.f;
	/** height of the water surface (cm); the bike never goes below it */
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float WaterZ = -315.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float StartS = 2600.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float WheelRadius = 33.f;
	UPROPERTY(EditAnywhere, Category = "Strata|Drive") float WheelSpinSign = -1.f;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") USceneComponent* Root;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") USceneComponent* BikeMount;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") USpringArmComponent* Arm;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UCameraComponent* Camera;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UStrataLiveryComponent* LiveryComp;
	/** flyers, player gun, hull and pick-ups on the full route */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UStrataCombat* Combat;
	/** synthesised engine, wind, surface and one-shots (web race/audio.js) */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UStrataSynth* Synth;
	/** hand control through the browser tracker page (H); the game-wide switch, kept from the garage */
	UPROPERTY(Transient) UStrataHandsSubsystem* Hands = nullptr;
	/** GARAGE (result / pause menu) returns here */
	UPROPERTY(EditAnywhere, Category = "Strata") FName GarageLevel = TEXT("L_Garage");

	UFUNCTION(BlueprintCallable, Category = "Strata") void ResetRide();
	UFUNCTION(BlueprintPure, Category = "Strata") float GetSpeedKmh() const { return Speed * 0.036f; }
	UFUNCTION(BlueprintPure, Category = "Strata") float GetProgress() const;
	/** route progress, cm */
	float GetS() const { return S; }
	/** true on the full four-realm route (L_Strata): zones, sections, jump, finish like the web race */
	bool IsFullRoute() const { return bFull; }
	/** route space (metres along the route, lateral metres, height metres) -> world (cm) */
	FVector WorldAt(float Sm, float LatM, float HM) const;
	/** hull at zero: back to the last checkpoint, +5 s, repaired to 70 */
	void Wreck();

	/** the race intro (studio on the start line, hologram warp, count) for the HUD: Phase 0 studio / 1 warp / 2 count,
	 *  Ui = the intro overlay's opacity, Count = seconds left to GO, GripT = both hands held up (seconds); false once riding */
	bool GetIntroInfo(int32& Phase, float& Ui, float& Count, float& GripT) const;
	/** a menu (result / pause) is up */
	bool IsMenuOpen() const { return Menu.IsValid(); }
	/** the intro's state while it runs (RiverRider.cpp, StrataIntro) */
	TSharedPtr<FStrataIntroState> Intro;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	UPROPERTY() USplineComponent* Route = nullptr;
	UPROPERTY() AActor* Bike = nullptr;
	UPROPERTY() TArray<AActor*> FrontWheels;
	UPROPERTY() TArray<AActor*> RearWheels;
	TArray<FQuat> WheelBase; // initial relative rotation of FrontWheels then RearWheels

	float S = 0.f, Lat = 0.f, Speed = 0.f, LatVel = 0.f, Lean = 0.f, WheelAngle = 0.f, Bob = 0.f;
	bool bUp = false, bDown = false, bLeft = false, bRight = false, bBoost = false;
	float SteerAxis = 0.f;            // -1..1 from keys, stick or the left hand
	bool bLeapWinBeeped = false;
	int32 Laps = 0;
	double LapStart = 0.0, LastLap = 0.0;

	// ---- rider figure: the race-driver model (or, without it, the web actors.js figure with its scarf); Space leaps off the bike
	UPROPERTY() USceneComponent* RiderBody = nullptr;
	/** the race-driver model, posed every frame (RacerPose) */
	UPROPERTY() class UPoseableMeshComponent* RacerMesh = nullptr;
	UPROPERTY() TArray<UStaticMeshComponent*> RiderParts;
	UPROPERTY() TArray<UStaticMeshComponent*> ScarfParts;
	UPROPERTY() UMaterialInstanceDynamic* SuitMat = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* DarkMat = nullptr;
	UPROPERTY() UMaterialInstanceDynamic* ScarfMat = nullptr;
	TArray<FVector> ScarfP, ScarfPrev;
	FVector PrevPos = FVector::ZeroVector;
	bool bScarfInit = false, bLeapPressed = false;
	float LeapT = -1.f, CrashT = 0.f, Duck = 0.f, CamBump = 0.f, RiderClock = 0.f;
	static constexpr float LeapDur = 0.86f;
	static constexpr float LeapPeak = 2.1f;     // metres; real-size rider, beams at 1.15–1.85 m
	float LeapHeight() const { if (LeapT < 0.f) return 0.f; const float p = LeapT / LeapDur; return 4.f * p * (1.f - p) * LeapPeak; }
	void BuildRider();
	void UpdateRider(float Dt);

	// ---- low beams (web leap_beam / practice_beam events)
	struct FBeam { float S; bool bPractice; bool bDone; };
	TArray<FBeam> Beams;
	bool bCrash = false; float CrashTime = 0.f, CrashBeam = 0.f, LastLeap = -99.f;
	int32 Hits = 0, Leaps = 0, LeapTotal = 0;

	// ---- full route (web race/main.js step())
	bool bFull = false, bGrounded = true, bJumping = false, bAssistUsed = false, bFinished = false, bStopped = false;
	float Alt = 0.f, Vy = 0.f, AssistT = 0.f, CheckS = 0.f, Penalty = 0.f, RaceTime = 0.f, Scrape = 0.f, Drift = 0.f;
	int32 Check = -1, Section = -1, Falls = 0;
	FString Banner; float BannerT = 0.f; FColor BannerColor = FColor::White;
	FString Prompt; bool bPromptWin = false;

	void FindLevelActors();
	void ReadInput();
	void Place(float DeltaSeconds);
	void StepFull(float Dt);
	void Respawn(bool bWreck = false);
	void Feedback(const FString& Text, FColor Color = FColor::White) { Banner = Text; BannerT = 2.2f; BannerColor = Color; }
	float CurvatureAt(float Sm) const;

	// ---- after the finish (web race.html #result / #pause): result and pause menus, ride again with a count, the wipe
	// out to the garage
	TSharedPtr<SStrataRaceMenu> Menu;
	/** RIDE AGAIN / R: seconds of the restart count left (the bike waits on the start line) */
	float CountT = 0.f, LastBeat = 9.f;
	/** seconds since the stop (the result opens a moment after), both hands held up on the result, the leave wipe */
	float StopT = 0.f, MenuGripT = 0.f, LeaveT = -1.f;
	bool bResultShown = false, bLeaving = false;
	void OpenMenu(bool bPause);
	void CloseMenu();
	void RideAgain();
	void LeaveToGarage();
	/** the count and the leave wipe; true while the count holds the bike */
	bool TickFlow(float Dt);
};
