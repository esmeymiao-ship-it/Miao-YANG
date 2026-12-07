// Copyright Epic Games, Inc. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "STARPawn.h"
#include "STARSportsCar.generated.h"

/**
 *  Sports car wheeled vehicle implementation
 */
UCLASS(abstract)
class ASTARSportsCar : public ASTARPawn
{
	GENERATED_BODY()
	
public:

	ASTARSportsCar();
};
