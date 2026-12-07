#include "RiverGameMode.h"
#include "RiverRider.h"
#include "StrataHUD.h"
#include "GameFramework/PlayerController.h"

ARiverGameMode::ARiverGameMode()
{
	DefaultPawnClass = ARiverRider::StaticClass();
	PlayerControllerClass = APlayerController::StaticClass();
	HUDClass = AStrataHUD::StaticClass();
}
