// STRATA | synthesised bike audio (web race/audio.js BikeAudio, no sample files):
//   engine: saw + square an octave down -> tanh waveshaper -> resonant lowpass, pulsed by a square LFO, with gears
//   noise beds: wind (bandpass), surface (lowpass, per surface), wall scrape (bandpass)
//   one-shots: tones with exponential pitch sweeps and filtered-noise bursts (leap, land, hit, blast, shots ...)
// Rendered on the audio thread by a USynthComponent; game-thread calls are queued with SynthCommand.
#pragma once

#include "CoreMinimal.h"
#include "Components/SynthComponent.h"
#include "StrataAudio.generated.h"

UENUM()
enum class EStrataSurface : uint8 { Air, Water, Sand, Bone, Pipe, Road };

UCLASS(ClassGroup = Synth, meta = (BlueprintSpawnableComponent))
class STAR_API UStrataSynth : public USynthComponent
{
	GENERATED_BODY()
public:
	UStrataSynth(const FObjectInitializer& ObjectInitializer);

	/** per frame: speed m/s, throttle 0..1 */
	void UpdateBike(float Dt, float SpeedMs, float Throttle, EStrataSurface Surface, bool bScrape, bool bRunning);

	enum EWave : uint8 { Sine, Square, Saw, Triangle };
	enum EFilt : uint8 { Lowpass, Bandpass };
	void Tone(float F0, float F1, float Dur, float Peak, EWave Wave = Sine, float Delay = 0.f);
	void Noise(EFilt Type, float F0, float F1, float Dur, float Peak, float Delay = 0.f);

	// the web build's named one-shots
	void Leap() { Noise(Bandpass, 500, 2400, 0.45f, 0.5f); }
	void Land(float P = 1.f) { Tone(120, 40, 0.35f, 0.6f * P); Noise(Lowpass, 1200, 200, 0.3f, 0.4f * P); }
	void Hit() { Tone(90, 30, 0.5f, 0.8f, Square); Noise(Lowpass, 3000, 300, 0.6f, 0.7f); }
	void Checkpoint() { Tone(880, 880, 0.18f, 0.18f, Triangle); Tone(1320, 1320, 0.3f, 0.16f, Triangle, 0.1f); }
	void Beep(bool bHi) { Tone(bHi ? 1180 : 660, bHi ? 1180 : 660, bHi ? 0.45f : 0.16f, 0.2f, Square); }
	void Fall() { Noise(Bandpass, 1500, 200, 1.0f, 0.35f); }
	void Blast(bool bHeavy) { Tone(bHeavy ? 70 : 110, 28, bHeavy ? 0.9f : 0.6f, 0.7f, Saw); Noise(Lowpass, 4000, 120, bHeavy ? 1.1f : 0.7f, 0.8f); }
	void Whoosh() { Noise(Bandpass, 300, 3000, 0.7f, 0.45f); }

protected:
	virtual bool Init(int32& SampleRate) override;
	virtual int32 OnGenerateAudio(float* OutAudio, int32 NumSamples) override;

private:
	// ---- game thread
	int32 Gear = 1; float Rpm = 0.2f, ShiftT = 0.f;

	// ---- audio thread
	struct FBiquad
	{
		float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
		void Set(int32 Type, float F, float Q, float Fs);
		float Run(float x) { const float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
	};
	struct FVoice
	{
		bool bNoise = false; uint8 Wave = 0, Filt = 0;
		float F0 = 0, F1 = 0, Dur = 0, Peak = 0, T = 0, Delay = 0, Phase = 0;
		FBiquad Bq; bool bLive = false;
	};
	struct FSmooth { float V = 0, Target = 0, Rate = 20; float Tick(float Dt) { V += (Target - V) * FMath::Min(1.f, Dt * Rate); return V; } };
	float Fs = 48000.f;
	FSmooth EngF, EngLP, EngGain, WindGain, WindF, SurfF, SurfGain, ScrapeGain;
	float Ph1 = 0, Ph2 = 0, PhL = 0;
	FBiquad EngBq, WindBq, SurfBq, ScrapeBq;
	FVoice Voices[24];
	FRandomStream Rng;
	float NoiseSample() { return Rng.FRand() * 2.f - 1.f; }
};
