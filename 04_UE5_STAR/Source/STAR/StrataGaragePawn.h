// STRATA | garage: studio orbit camera, surface picking, paint UI, and the
// studio -> hologram transition that leaves for the race (port of the web garage).
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/GameModeBase.h"
#include "StrataLivery.h"
#include "StrataGaragePawn.generated.h"

class UCameraComponent;
class UStrataLiveryComponent;
class SStrataGarageUI;
class SWidget;
class UMediaPlayer;
class UMediaTexture;
class UTextureRenderTarget2D;
class UStrataHandsSubsystem;
struct FStrataGarageHandState;
struct FStrataGarageStageState;

UCLASS()
class STAR_API AStrataGaragePawn : public APawn
{
	GENERATED_BODY()
public:
	AStrataGaragePawn();
	virtual void Tick(float DeltaSeconds) override;
	virtual void PossessedBy(AController* NewController) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UCameraComponent* Camera;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Strata") UStrataLiveryComponent* LiveryComp;

	/** level opened by RIDE */
	UPROPERTY(EditAnywhere, Category = "Strata") FName RaceLevel = TEXT("L_Strata");
	UPROPERTY(EditAnywhere, Category = "Strata") float TransitionSeconds = 3.4f;

	// ---- used by the UI
	UStrataLiverySubsystem* Livery() const;
	int32 GetSelectedZone() const { return SelectedZone; }
	/** bFocus: swing the camera to that surface (web: orbit.setView) */
	void SelectZone(int32 Z, bool bFocus = true, bool bFlash = true);
	/** FULL VIEW: back to the default three-quarter shot */
	void ResetView();
	/** hover highlight only for the SELECT / FINISH / COLOR LAB tools, like the web garage */
	bool bHoverPick = true;
	void PickImage();
	void Ride();
	bool IsRiding() const { return RideT >= 0.f; }
	void Toast(const FString& Msg) { StatusText = Msg; StatusTime = 3.5f; }
	FString GetStatus() const { return StatusTime > 0.f ? StatusText : FString(); }

	TArray<FStrataSwatch> LabPalette;
	TArray<FStrataScheme> LabSchemes;
	FString LabSource;

	// ---- tools (web main.js ui.tool): 0 select, 1 paint, 2 decal, 3 finish, 4 colour lab
	int32 GetTool() const { return Tool; }
	void SetTool(int32 T);

	// PAINT kit
	int32 Ink = 0;                  // colour can, index into StrataPalette::Inks()
	bool bSolvent = false;          // SOLVENT can (eraser) picked
	float BrushSize = 9.f;          // cm (web 0.04 / 0.09 / 0.16 m)
	bool bMarker = false;           // nozzle: spray / marker
	bool bLock = true;              // LOCK TO SURFACE
	bool IsErase() const { return bSolvent; }
	FColor InkColor() const;
	void SetInk(int32 I);
	void ToggleLock();
	void ClearSpray();

	// DECAL kit
	int32 DecalKind = 6;
	float DecalSize = 22.f;         // cm
	float DecalAngle = 0.f;         // degrees
	int32 GetSelectedDecal() const { return SelectedDecal; }
	bool HasDecals() const;
	bool HasStrokes() const;
	void SetDecalKind(int32 K);
	/** slider drags: Begin once, Set many times (live), End once (one undo step) */
	void BeginDecalEdit();
	void SetDecalSize(float Cm);
	void SetDecalAngle(float Deg);
	void EndDecalEdit();
	void DeleteDecal();
	void ClearDecals();

	// COLOR LAB camera pick (web tickPick): webcam frame, centre circle -> colour -> 3 schemes
	bool IsPicking() const { return bPickOn; }
	void TogglePick();
	void StopPick();
	void TogglePickLock();
	bool IsPickLocked() const { return bPickLocked; }
	bool HasPickColor() const { return bPickHas; }
	FColor GetPickColor() const { return PickRGB; }
	const FString& GetPickStatus() const { return PickStatus; }
	UMediaTexture* GetPickTexture() const { return CamTex; }
	TArray<FStrataScheme> PickSchemes;
	/** bumps when PickSchemes changed (UI rebuilds the cards) */
	int32 PickSerial = 0;
	void ApplyScheme(const FStrataScheme& S, const FString& Source);

	// LOADOUT scene previews (web stage.setScene): 0 studio, 1..6 the realms
	void SetScene(int32 Id);
	int32 GetScene() const;
	// hand control (the switch itself lives in UStrataHandsSubsystem and carries into the race)
	UStrataHandsSubsystem* Hands() const;
	bool IsCamWinOpen() const { return bCamWin; }
	void SetCamWinOpen(bool bOpen) { bCamWin = bOpen; }
	void ToggleCamWin() { bCamWin = !bCamWin; }
	bool IsRadialOpen() const;
	void DropArriveWipe();

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	TSharedPtr<SStrataGarageUI> UI;
	TSharedPtr<SWidget> UIHost;
	/** hand pointer input and its overlay; scene preview rigs (StrataGaragePawn.cpp) */
	TSharedPtr<FStrataGarageHandState> HandState;
	TSharedPtr<FStrataGarageStageState> StageState;
	bool bCamWin = false;

	int32 SelectedZone = 0;
	FString StatusText; float StatusTime = 0.f;

	// orbit
	float Yaw = 41.8f, Pitch = -9.2f, Dist = 760.f;
	float CurYaw = 41.8f, CurPitch = -9.2f, CurDist = 760.f;
	FVector Target = FVector(0, 0, 48), CurTarget = FVector(0, 0, 48);
	float FlashT = -1.f;
	void SetView(int32 View);
	FVector2D LastMouse = FVector2D::ZeroVector, DownMouse = FVector2D::ZeroVector;
	bool bDragging = false, bMouseValid = false;
	float IdleTime = 0.f;

	// tools / drags (web stageCtl)
	int32 Tool = 0;
	enum class EDrag : uint8 { None, Orbit, Stroke, Decal };
	EDrag Drag = EDrag::None;
	int32 SelectedDecal = -1;
	bool bDecalMoved = false;
	FStrataLivery DragBefore;
	bool bEditOpen = false;
	FStrataLivery EditBefore;
	/** line trace from the cursor against the bike; Zone as ZoneFromHit, P/N in bike space (cm) */
	bool PickBike(class APlayerController* PC, int32& OutZone, FVector& OutP, FVector& OutN);
	int32 DecalAt(const FVector& P) const;
	void PointerDown(class APlayerController* PC);
	void PointerMove(class APlayerController* PC);
	void PointerUp();
	void CancelDrag();
	void UpdateRing(class APlayerController* PC);

	// camera pick
	UPROPERTY() UMediaPlayer* CamPlayer = nullptr;
	UPROPERTY() UMediaTexture* CamTex = nullptr;
	UPROPERTY() UTextureRenderTarget2D* CamRT = nullptr;
	bool bPickOn = false, bPickLocked = false, bPickHas = false;
	FColor PickRGB = FColor::Black;
	FVector3f PickAcc = FVector3f::ZeroVector;
	float PickT = 0.f;
	FString PickStatus;
	void StartPick();
	void TickPick(float Dt);

	// transition
	float RideT = -1.f;
	/** back from the race: seconds since arriving, while the race's wipe sweeps out (-1 none) */
	float ArriveT = -1.f;
	bool bFaded = false, bLeaving = false;
	FVector RideFromLoc; FRotator RideFromRot;

	void SetupController();
	void UpdateOrbit(float Dt, class APlayerController* PC);
	void UpdateRide(float Dt, class APlayerController* PC);
	int32 ZoneFromHit(const struct FHitResult& Hit);
	void SetCove(float Gloss, float Grid, float Open, float Cut);
	FVector OrbitTarget();
};

UCLASS()
class STAR_API AStrataGarageGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	AStrataGarageGameMode();
};
