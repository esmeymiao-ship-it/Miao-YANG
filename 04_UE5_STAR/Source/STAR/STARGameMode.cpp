// Copyright Epic Games, Inc. All Rights Reserved.

#include "STARGameMode.h"
#include "STARPlayerController.h"

ASTARGameMode::ASTARGameMode()
{
	PlayerControllerClass = ASTARPlayerController::StaticClass();
}
