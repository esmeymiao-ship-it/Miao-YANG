// STRATA | full-route tables shared by the rider and the combat layer (assets/strata_route.json v3; metres)
#pragma once

#include "CoreMinimal.h"

namespace StrataRoute
{
	struct FZone { float S, E, W; uint8 Edge; };     // edge: 0 soft, 1 fall, 2 air, 3 wall
	inline const FZone Zones[] = {
		{ 0, 288, 14, 0 }, { 288, 1174, 13, 0 }, { 636, 901, 3.8f, 1 },
		{ 1174, 1812, 6, 1 }, { 1812, 1836, 12, 2 }, { 1836, 99999, 12, 3 },
	};
	struct FSection { float S, E, Target; const TCHAR* Name; };
	inline const FSection Sections[] = {
		{ 0, 288, 20, TEXT("01 暗河 RIVER") }, { 288, 1174, 27, TEXT("02 沙漠 DESERT") }, { 1174, 1812, 26, TEXT("03 管道 PIPE") },
		{ 1760, 1836, 34, TEXT("04 破口 BREACH") }, { 1836, 3175, 31, TEXT("05 城市 CITY") }, { 3175, 3235, 10, TEXT("06 信标 BEACON") },
	};
	inline const float Checkpoints[] = { 288, 588, 1180, 1500, 1850, 2250, 2700 };
	inline constexpr float AssistS = 636, AssistE = 901, BoostS = 1760, BoostE = 1812, JumpS = 1812, JumpE = 1836, Finish = 3175, Stop = 3235, Start = 22;
	inline constexpr float BeamFace = 0.5f, BeamTop = 1.85f;    // the beam's front face before its centre line; its top above the road (beam 1.15–1.85 m since the real-size rider)
	struct FBeamDef { float S; bool bPractice; };
	inline const FBeamDef BeamDefs[] = { { 410, true }, { 928, false }, { 2330, false }, { 3000, false } };
	/** cave bats up to here (river, desert, the pipe until it breaks out of the cave roof), city drones after */
	inline constexpr float BatsUntil = 1500;

	inline const FZone& ZoneAt(float s) { const FZone* z = &Zones[0]; for (const FZone& q : Zones) if (s >= q.S && s < q.E) z = &q; return *z; }
	inline float WidthAt(float s)
	{
		const FZone& z = ZoneAt(s);
		if (z.S <= 0.f) return z.W;
		const FZone& prev = ZoneAt(z.S - 0.01f);
		const float k = FMath::SmoothStep(z.S, z.S + 10.f, s);
		return FMath::Lerp(prev.W, z.W, k);
	}
	inline int32 SectionAt(float s) { int32 o = 0; for (int32 i = 0; i < UE_ARRAY_COUNT(Sections); ++i) if (s >= Sections[i].S && s < Sections[i].E) o = i; return o; }
}
