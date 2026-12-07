// Copyright Epic Games, Inc. All Rights Reserved.

#include "STARWheelFront.h"
#include "UObject/ConstructorHelpers.h"

USTARWheelFront::USTARWheelFront()
{
	AxleType = EAxleType::Front;
	bAffectedBySteering = true;
	MaxSteerAngle = 40.f;
}