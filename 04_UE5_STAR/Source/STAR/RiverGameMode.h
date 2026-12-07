#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "RiverGameMode.generated.h"

/** Game mode for /Game/River/L_River: spawns the route rider. */
UCLASS()
class STAR_API ARiverGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	ARiverGameMode();
};
