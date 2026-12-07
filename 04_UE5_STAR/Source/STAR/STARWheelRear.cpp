// Copyright Epic Games, Inc. All Rights Reserved.

#include "STARWheelRear.h"
#include "UObject/ConstructorHelpers.h"

USTARWheelRear::USTARWheelRear()
{
	AxleType = EAxleType::Rear;
	bAffectedByHandbrake = true;
	bAffectedByEngine = true;
}