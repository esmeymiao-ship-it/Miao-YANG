// STRATA | race HUD drawn on the canvas: status line, feedback banner, leap prompt, hull / buffs / kills,
// reticle, target brackets with hit pips around the flyers, incoming-shot markers, result.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "StrataHUD.generated.h"

class UFont;

UCLASS()
class STAR_API AStrataHUD : public AHUD
{
	GENERATED_BODY()
public:
	virtual void DrawHUD() override;
private:
	UPROPERTY() UFont* Small = nullptr;
	UPROPERTY() UFont* Big = nullptr;
	UFont* MakeFont(int32 Size, const TCHAR* Weight);
	void Text(const FString& S, float X, float Y, const FLinearColor& C, UFont* F, float Align = 0.f, float Scale = 1.f);
	void Bracket(float X, float Y, float Size, const FLinearColor& C, float Thick = 2.f);
};
