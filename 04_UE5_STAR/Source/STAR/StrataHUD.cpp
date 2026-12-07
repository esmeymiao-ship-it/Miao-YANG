#include "StrataHUD.h"
#include "RiverRider.h"
#include "Engine/Texture2D.h"
#include "StrataCombat.h"
#include "StrataRoute.h"
#include "StrataHands.h"
#include "Engine/Canvas.h"
#include "Engine/Font.h"
#include "Fonts/CompositeFont.h"
#include "Camera/CameraComponent.h"
#include "GameFramework/PlayerController.h"
#include "Misc/Paths.h"

UFont* AStrataHUD::MakeFont(int32 Size, const TCHAR* Weight)
{
	// runtime font: Barlow Condensed (as in the garage UI) with Microsoft YaHei for Chinese
	UFont* F = NewObject<UFont>(this);
	F->FontCacheType = EFontCacheType::Runtime;
	F->LegacyFontSize = Size;
	F->LegacyFontName = FName(Weight);
	FCompositeFont& C = F->GetMutableInternalCompositeFont();
	const FString D = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Fonts/"));
	C.DefaultTypeface.AppendFont(TEXT("Bold"), D + TEXT("BarlowCondensed-BoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	C.DefaultTypeface.AppendFont(TEXT("Black"), D + TEXT("BarlowCondensed-ExtraBoldItalic.ttf"), EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	FString Cjk = TEXT("C:/Windows/Fonts/msyhbd.ttc");
	if (!FPaths::FileExists(Cjk)) Cjk = FPaths::ConvertRelativePathToFull(FPaths::EngineContentDir() / TEXT("Slate/Fonts/DroidSansFallback.ttf"));
	FCompositeSubFont& Sub = C.SubTypefaces.AddDefaulted_GetRef();
	const int32 Ranges[][2] = { { 0x2000, 0x206F }, { 0x2190, 0x27BF }, { 0x2E80, 0x303F }, { 0x3040, 0x30FF }, { 0x3400, 0x4DBF }, { 0x4E00, 0x9FFF }, { 0xF900, 0xFAFF }, { 0xFE30, 0xFE4F }, { 0xFF00, 0xFFEF } };
	for (const auto& R : Ranges) Sub.CharacterRanges.Add(FInt32Range(FInt32Range::BoundsType::Inclusive(R[0]), FInt32Range::BoundsType::Inclusive(R[1])));
	Sub.Typeface.AppendFont(TEXT("Bold"), Cjk, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	Sub.Typeface.AppendFont(TEXT("Black"), Cjk, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	return F;
}

void AStrataHUD::Text(const FString& S, float X, float Y, const FLinearColor& C, UFont* F, float Align, float Scale)
{
	float W = 0.f, H = 0.f;
	if (Align != 0.f) GetTextSize(S, W, H, F, Scale);
	const float Sh = FMath::Max(1.f, 2.f * Scale * 0.6f);
	DrawText(S, FLinearColor(0.f, 0.f, 0.f, 0.6f * C.A), X - W * Align + Sh, Y + Sh, F, Scale);
	DrawText(S, C, X - W * Align, Y, F, Scale);
}

void AStrataHUD::Bracket(float X, float Y, float Size, const FLinearColor& C, float Thick)
{
	const float k = Size * 0.28f;
	for (const float sx : { -1.f, 1.f })
		for (const float sy : { -1.f, 1.f })
		{
			const float cx = X + sx * Size, cy = Y + sy * Size;
			DrawLine(cx, cy, cx - sx * k, cy, C, Thick);
			DrawLine(cx, cy, cx, cy - sy * k, C, Thick);
		}
}

void AStrataHUD::DrawHUD()
{
	Super::DrawHUD();
	ARiverRider* R = Cast<ARiverRider>(GetOwningPawn());
	if (!R || !R->IsFullRoute() || !Canvas) return;
	if (!Small) { Small = MakeFont(20, TEXT("Bold")); Big = MakeFont(34, TEXT("Black")); }
	const float W = Canvas->ClipX, H = Canvas->ClipY, U = H / 1080.f;
	const FLinearColor Cyan(0.59f, 0.92f, 1.f), Red(1.f, 0.18f, 0.39f), Lime(0.72f, 0.94f, 0.f);

	// ---- race intro: the studio overlay (web race.html #intro), then the count
	int32 IPhase = -1; float IUi = 0.f, ICount = 0.f, IGrip = 0.f;
	if (R->GetIntroInfo(IPhase, IUi, ICount, IGrip) && IPhase <= 1)
	{
		if (IUi <= 0.01f) return;
		const FLinearColor Ink(0.1f, 0.1f, 0.12f, IUi), Mute(0.36f, 0.36f, 0.4f, IUi), Orange(1.f, 0.35f, 0.12f, IUi);
		auto Plain = [&](const FString& Str, float X, float Y, const FLinearColor& Col, UFont* F, float Align, float Scale)
		{
			float TW, TH; GetTextSize(Str, TW, TH, F, Scale);
			DrawText(Str, Col, X - TW * Align, Y, F, Scale);
		};
		// top left: /// STRATA, STUDIO / V01 RUNNER 出发准备
		const float L0 = 40.f * U, T0 = 34.f * U;
		DrawRect(FLinearColor(1.f, 1.f, 1.f, 0.55f * IUi), L0 - 14.f * U, T0 - 10.f * U, 380.f * U, 104.f * U);
		Plain(TEXT("///"), L0, T0, Orange, Big, 0.f, U * 1.05f);
		Plain(TEXT("STRATA"), L0 + 52.f * U, T0, Ink, Big, 0.f, U * 1.05f);
		Plain(TEXT("STUDIO / V01 RUNNER   出发准备"), L0, T0 + 50.f * U, Ink, Small, 0.f, U * 0.9f);
		// bottom centre: READY bar, note, START button, hint
		const float CX = W / 2.f, By = H - 0.07f * H;
		const float BarW = 420.f * U;
		Plain(TEXT("READY"), CX - BarW / 2.f - 16.f * U, By - 228.f * U, Ink, Small, 1.f, U * 0.8f);
		DrawRect(FLinearColor(0.f, 0.f, 0.f, 0.12f * IUi), CX - BarW / 2.f, By - 218.f * U, BarW, 4.f * U);
		DrawRect(Ink, CX - BarW / 2.f, By - 218.f * U, BarW, 4.f * U);
		Plain(TEXT("100%"), CX + BarW / 2.f + 16.f * U, By - 228.f * U, Ink, Small, 0.f, U * 0.8f);
		Plain(TEXT("全程地图已就绪"), CX, By - 196.f * U, Mute, Small, 0.5f, U * 0.75f);
		const float BtnW = 300.f * U, BtnH = 66.f * U, BtnY = By - 150.f * U;
		const float Pulse = 0.85f + 0.15f * FMath::Sin(GetWorld()->GetTimeSeconds() * 3.f);
		DrawRect(FLinearColor(0.08f, 0.08f, 0.1f, 0.92f * IUi), CX - BtnW / 2.f, BtnY, BtnW, BtnH);
		DrawRect(FLinearColor(1.f, 0.35f, 0.12f, IUi * Pulse), CX - BtnW / 2.f, BtnY + BtnH - 4.f * U, BtnW, 4.f * U);
		Plain(TEXT("START  开始"), CX, BtnY + 10.f * U, FLinearColor(1.f, 1.f, 1.f, IUi), Big, 0.5f, U * 1.05f);
		// the hand hint follows the game-wide switch (set in the garage or with H here)
		const UStrataHandsSubsystem* HI = R->Hands;
		const TCHAR* HandHint = !HI || !HI->IsOn() ? TEXT("手势已关闭：按 H 开启")
			: !HI->IsPageLive() ? TEXT("手势：等浏览器里的摄像头页面…")
			: TEXT("手势：左右手同时举到镜头前保持 1 秒");
		Plain(FString(TEXT("ENTER / SPACE 或点击开始   ·   ")) + HandHint, CX, By - 64.f * U, FLinearColor(0.23f, 0.23f, 0.25f, IUi), Small, 0.5f, U * 0.75f);
		if (IGrip > 0.f)
			DrawRect(FLinearColor(0.07f, 0.85f, 1.f, IUi), CX - BtnW / 2.f, BtnY - 8.f * U, BtnW * FMath::Clamp(IGrip, 0.f, 1.f), 3.f * U);
		return;
	}
	UStrataCombat* C = R->Combat;
	using namespace StrataRoute;
	const float Sm = R->S / 100.f;

	// ---- status (top left)
	Text(Sections[FMath::Max(R->Section, 0)].Name, 36.f * U, 28.f * U, Cyan, Small, 0.f, U);
	Text(FString::Printf(TEXT("%3.0f"), R->GetSpeedKmh()), 36.f * U, 56.f * U, FLinearColor::White, Big, 0.f, U * 1.5f);
	Text(TEXT("km/h"), 140.f * U, 86.f * U, Cyan, Small, 0.f, U);
	Text(FString::Printf(TEXT("%4.0f / %4.0f m    %5.1f s"), FMath::Min(Sm, Finish) - Start, Finish - Start, R->RaceTime), 36.f * U, 118.f * U, FLinearColor(1.f, 1.f, 1.f, 0.85f), Small, 0.f, U);
	// progress bar
	DrawRect(FLinearColor(0.f, 0.f, 0.f, 0.45f), 36.f * U, 148.f * U, 280.f * U, 4.f * U);
	DrawRect(Cyan, 36.f * U, 148.f * U, 280.f * U * FMath::Clamp((Sm - Start) / (Finish - Start), 0.f, 1.f), 4.f * U);

	// ---- combat
	if (C && C->IsActive())
	{
		APlayerController* PC = GetOwningPlayerController();
		const float Fov = R->Camera->FieldOfView;
		const float Focal = W / (2.f * FMath::Tan(FMath::DegreesToRadians(Fov) / 2.f));
		const FVector Cam = R->Camera->GetComponentLocation();
		for (const FStrataEnemy& E : C->Enemies)
		{
			if (E.bDead || E.T < 0.3f || !PC) continue;
			FVector2D P;
			if (!PC->ProjectWorldLocationToScreen(E.Pos, P)) continue;
			if (P.X < -50.f || P.X > W + 50.f || P.Y < -50.f || P.Y > H + 50.f) continue;
			const float D = FVector::Dist(E.Pos, Cam) / 100.f;
			const float Rad = E.IsBat() ? (E.Kind == EStrataFoe::Brood ? 1.9f : 1.15f) : 1.9f * (E.Kind == EStrataFoe::Heavy ? 1.45f : 1.f);
			const float Size = FMath::Max(16.f * U, Rad * Focal / FMath::Max(D, 1.f) * 0.55f);
			const bool bLock = E.Charge >= 0.f || E.Mode == 1;
			const FLinearColor Col = bLock ? Red : FLinearColor(0.5f, 0.96f, 1.f, 0.9f);
			Bracket(P.X, P.Y, Size, Col, bLock ? 2.5f : 1.8f);
			const TCHAR* Name = E.Kind == EStrataFoe::Bat ? TEXT("BAT") : E.Kind == EStrataFoe::Brood ? TEXT("BROOD") : E.Kind == EStrataFoe::Heavy ? TEXT("HEAVY") : TEXT("DRONE");
			Text(bLock ? (E.Mode == 1 ? TEXT("! SWOOP") : TEXT("! LOCK")) : Name, P.X + Size + 4.f * U, P.Y - Size - 4.f * U, Col, Small, 0.f, U * 0.7f);
			if (E.MaxHp > 1.f)
				for (int32 i = 0; i < (int32)E.MaxHp; ++i)
					DrawRect(i < E.Hp ? Col : FLinearColor(1.f, 1.f, 1.f, 0.2f), P.X - Size + i * 9.f * U, P.Y + Size + 5.f * U, 7.f * U, 3.f * U);
		}
		for (const FStrataShot& Sh : C->Shots)
		{
			FVector2D P;
			if (Sh.bDone || !PC || !PC->ProjectWorldLocationToScreen(Sh.Pos, P)) continue;
			Bracket(P.X, P.Y, 11.f * U, Sh.bAcid ? FLinearColor(0.55f, 1.f, 0.2f) : FLinearColor(1.f, 0.55f, 0.25f), 2.f);
		}
		// reticle
		if (C->bAimValid && !R->bStopped)
		{
			const FLinearColor RC = C->HitT > 0.f ? FLinearColor::White : C->bHandLock ? Red : (C->OverT > 0.f ? FLinearColor(1.f, 0.42f, 0.96f) : C->bHandAim ? FLinearColor(1.f, 0.62f, 0.25f) : Cyan);
			const float Rr = (C->bHandAim ? 22.f : 15.f) * U, X = C->Aim.X, Y = C->Aim.Y;
			for (int32 i = 0; i < 4; ++i)
			{
				const float a0 = (i * 90.f + 15.f) * PI / 180.f, a1 = (i * 90.f + 75.f) * PI / 180.f;
				DrawLine(X + FMath::Cos(a0) * Rr, Y + FMath::Sin(a0) * Rr, X + FMath::Cos(a1) * Rr, Y + FMath::Sin(a1) * Rr, RC, 2.f);
			}
			DrawRect(RC, X - 1.5f * U, Y - 1.5f * U, 3.f * U, 3.f * U);
		}
		// hull, kills, buffs (bottom left)
		const float X0 = 36.f * U, Y0 = H - 96.f * U, BW = 320.f * U;
		Text(TEXT("HULL  车体"), X0, Y0 - 30.f * U, Cyan, Small, 0.f, U * 0.9f);
		Text(FString::Printf(TEXT("%.0f"), C->Hp), X0 + BW + 12.f * U, Y0 - 10.f * U, C->Hp <= 30.f ? Red : FLinearColor::White, Big, 0.f, U * 0.9f);
		DrawRect(FLinearColor(0.f, 0.f, 0.f, 0.5f), X0, Y0, BW, 12.f * U);
		DrawRect(FLinearColor(1.f, 1.f, 1.f, 0.35f), X0, Y0, BW * C->GhostHp / 100.f, 12.f * U);
		DrawRect(C->Hp <= 30.f ? Red : FLinearColor(0.24f, 1.f, 0.6f), X0, Y0, BW * C->Hp / 100.f, 12.f * U);
		Text(FString::Printf(TEXT("KILLS  %d"), C->Kills), X0, Y0 + 22.f * U, FLinearColor::White, Small, 0.f, U * 0.9f);
		float BX = X0 + 130.f * U;
		if (C->ShieldT > 0.f) { Text(FString::Printf(TEXT("SHIELD %.1fs"), C->ShieldT), BX, Y0 + 22.f * U, FLinearColor(0.25f, 0.82f, 1.f), Small, 0.f, U * 0.9f); BX += 150.f * U; }
		if (C->OverT > 0.f) Text(FString::Printf(TEXT("OVERCHARGE %.1fs"), C->OverT), BX, Y0 + 22.f * U, FLinearColor(1.f, 0.24f, 0.94f), Small, 0.f, U * 0.9f);
		// wave / pick-up toast (top centre)
		if (C->ToastT > 0.f)
		{
			FLinearColor TC = C->ToastColor; TC.A = FMath::Clamp(C->ToastT / 0.4f, 0.f, 1.f);
			Text(C->Toast, W / 2.f, 120.f * U, TC, Small, 0.5f, U);
		}
	}

	// ---- feedback banner, leap prompt, result
	if (R->BannerT > 0.f)
	{
		FLinearColor BC(R->BannerColor); BC.A = FMath::Clamp(R->BannerT / 0.4f, 0.f, 1.f);
		Text(R->Banner, W / 2.f, H * 0.26f, BC, Big, 0.5f, U);
	}
	if (!R->Prompt.IsEmpty())
		Text(R->Prompt, W / 2.f, H * 0.7f, R->bPromptWin ? FLinearColor(0.24f, 1.f, 0.63f) : FLinearColor(1.f, 0.78f, 0.47f), Big, 0.5f, U * (R->bPromptWin ? 1.15f : 0.9f));
	// the result is a menu now (SStrataRaceMenu, opened by the rider)
	// hand control status (top right), and the camera window under it while hand control is on
	if (UStrataHandsSubsystem* HN = R->Hands)
	{
		HN->bWantVideo = HN->IsOn();                         // the tracker page posts camera frames while this is set
		if (HN->IsOn())
		{
			const float VW = 256.f * U, VH = 192.f * U, VX = W - 30.f * U - VW, VY = 58.f * U;
			DrawRect(FLinearColor(0.f, 0.f, 0.f, 0.55f), VX - 4.f * U, VY - 4.f * U, VW + 8.f * U, VH + 8.f * U);
			UTexture2D* Vid = HN->IsLive() ? HN->Video() : nullptr;
			if (Vid) DrawTexture(Vid, VX, VY, VW, VH, 0.f, 0.f, 1.f, 1.f);
			else Text(HN->IsLive() ? TEXT("等待摄像头画面…") : TEXT("等浏览器里的手势页面…"), VX + VW / 2.f, VY + VH / 2.f - 10.f * U, FLinearColor(1.f, 1.f, 1.f, 0.7f), Small, 0.5f, U * 0.75f);
			DrawRect(Cyan, VX - 4.f * U, VY + VH + 4.f * U, VW + 8.f * U, 2.f * U);
		}
		FString HS; FLinearColor HC(1.f, 1.f, 1.f, 0.6f);
		if (!HN->IsOn()) HS = TEXT("H  手势控制（已关闭）");
		else if (!HN->IsLive()) { HS = TEXT("手势：等浏览器里的摄像头页面…   H 关闭"); HC = FLinearColor(1.f, 0.7f, 0.35f); }
		else { HS = FString::Printf(TEXT("手势   左手转向 %s   右手射击 %s"), HN->bLeft ? TEXT("●") : TEXT("○"), HN->bRight ? TEXT("●") : TEXT("○")); HC = Cyan; }
		Text(HS, W - 30.f * U, 28.f * U, HC, Small, 1.f, U * 0.85f);
	}
	// the count before the ride (web S.count)
	if (IPhase == 2)
	{
		const int32 N = FMath::CeilToInt(ICount - 0.2f);
		const float Fr = FMath::Frac(ICount - 0.2f);
		FLinearColor CC = N > 0 ? FLinearColor::White : FLinearColor(0.24f, 1.f, 0.63f); CC.A = N > 0 ? FMath::Clamp(Fr * 2.5f, 0.f, 1.f) : 1.f;
		Text(N > 0 ? FString::FromInt(N) : FString(TEXT("GO")), W / 2.f, H * 0.32f, CC, Big, 0.5f, U * (2.6f + (1.f - Fr) * 0.6f));
	}
	Text(TEXT("W/S 速度   A/D 转向   Space 离车   Shift 加速   左键 射击   F 自动瞄准   H 手势   R 重来   Esc / P 暂停"), W - 30.f * U, H - 40.f * U, FLinearColor(1.f, 1.f, 1.f, 0.55f), Small, 1.f, U * 0.75f);
}
