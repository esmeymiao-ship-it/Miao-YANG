// STRATA | hand control. The game runs a tiny local web server (127.0.0.1:30777) that serves the web build's MediaPipe
// hand tracker as a page (Content/Strata/Hands/src/bridge.html). The page runs in the player's browser and posts
// to /strata/cmd about 30 times a second:
//   race:   left hand tilt = steer, closer / further = throttle / brake, quick lift = leap; right palm = aim, pinch = fire
//   garage: the cursor hand and the second hand (web PointerHub), tracker state
// and, while a camera window is open, small JPEG frames to /strata/frame.
// One game-instance subsystem owns all of it, so the on / off switch (garage START / STOP, H in the race), the tracker
// connection and the camera picture carry across the garage -> race -> garage level changes.
#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "HttpRouteHandle.h"
#include "StrataHands.generated.h"

class UTexture2D;
class IHttpRouter;
class SStrataWipe;

struct FStrataHandPt
{
	bool bOn = false, bPinch = false, bFist = false;
	/** cursor = thumb-index midpoint, G = palm centre; 0..1 over the game screen */
	float X = 0.5f, Y = 0.5f, GX = 0.5f, GY = 0.5f;
	/** thumb-index distance / palm length (pinch meter) */
	float Ratio = 1.f;
	/** MediaPipe gesture class (Open_Palm, Closed_Fist, ...) and its score */
	FString Gesture;
	float Score = 0.f;
};

/** what the tracker page sends for the garage (web PointerHub input) */
struct FStrataGarageHands
{
	FStrataHandPt P, S;
	/** tracker state on the page: off / loading / searching / tracking / denied / error, and its message */
	FString Status = TEXT("off"), Detail;
	float Fps = 0.f, InferMs = 0.f, PinchOn = 0.3f, PinchOff = 0.42f;
};

UCLASS()
class STAR_API UStrataHandsSubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()
public:
	static constexpr uint32 Port = 30777;
	static UStrataHandsSubsystem* Get(const UObject* WorldContext);

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	// ---- the one switch, kept across level changes
	bool IsOn() const { return bOn; }
	/** on: opens the tracker page in the browser unless it is already sending */
	void SetOn(bool bNewOn);
	void Toggle() { SetOn(!bOn); }
	/** the tracker page sent something in the last half second (on or off) */
	bool IsPageLive() const;
	/** hand control on and the page sending */
	bool IsLive() const { return bOn && IsPageLive(); }
	FString PageUrl() const;

	// ---- race input (latest command from the page)
	bool bLeft = false, bRight = false, bBrake = false, bThrottle = false, bFire = false;
	float Steer = 0.f, X = 0.5f, Y = 0.5f, Lost = 9.f;
	/** a leap gesture since the last call (only while live) */
	bool TakeLeap();
	/** forget leaps made before now (a new level starting) */
	void ClearLeaps() { LeapsSeen = Leaps; }

	// ---- garage pointer input
	const FStrataGarageHands& Garage() const { return GarageData; }

	// ---- camera picture for the camera windows (garage panel, race HUD)
	/** set every frame by whoever shows the picture; the page posts frames while it is set */
	bool bWantVideo = false;
	/** the latest frame, decoded when a new one has arrived; null before the first */
	UTexture2D* Video();

	// ---- the garage -> race wipe: the garage puts it up, the race level takes it over and sweeps it out
	TSharedPtr<SStrataWipe> HandOffWipe;

private:
	/** switched on; bChosen once the player used START / STOP / H (until then the page sending switches it on) */
	bool bOn = false, bChosen = false;
	double LastT = -100.0;
	int32 Leaps = 0, LeapsSeen = 0;
	FStrataGarageHands GarageData;

	UPROPERTY(Transient) TObjectPtr<UTexture2D> VideoTex = nullptr;
	TArray<uint8> Jpeg;
	int32 JpegSerial = 0, VideoSerial = -1;

	TSharedPtr<IHttpRouter> Router;
	TArray<FHttpRouteHandle> Routes;
	void StartServer();
	void StopServer();
	FString OnCommand(const TArray<uint8>& Body);
};
