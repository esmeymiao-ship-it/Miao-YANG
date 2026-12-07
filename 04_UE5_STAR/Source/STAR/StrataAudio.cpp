#include "StrataAudio.h"

UStrataSynth::UStrataSynth(const FObjectInitializer& ObjectInitializer) : Super(ObjectInitializer)
{
	NumChannels = 1;
	bAutoActivate = true;
	bAllowSpatialization = false;
	Rng.Initialize(1234);
}

bool UStrataSynth::Init(int32& SampleRate)
{
	Fs = (float)SampleRate;
	EngF.V = EngF.Target = 60.f; EngF.Rate = 50.f;
	EngLP.V = EngLP.Target = 600.f; EngLP.Rate = 25.f;
	EngGain.Rate = 16.f; WindGain.Rate = 10.f; WindF.V = WindF.Target = 700.f; WindF.Rate = 10.f;
	SurfF.V = SurfF.Target = 500.f; SurfF.Rate = 12.f; SurfGain.Rate = 12.f; ScrapeGain.Rate = 33.f;
	EngBq.Set(0, 600.f, 2.5f, Fs); WindBq.Set(1, 700.f, 0.6f, Fs); SurfBq.Set(0, 500.f, 0.8f, Fs); ScrapeBq.Set(1, 2600.f, 3.f, Fs);
	return true;
}

void UStrataSynth::FBiquad::Set(int32 Type, float F, float Q, float SR)
{
	F = FMath::Clamp(F, 20.f, SR * 0.45f);
	const float W0 = 2.f * PI * F / SR, C = FMath::Cos(W0), Al = FMath::Sin(W0) / (2.f * FMath::Max(Q, 0.05f)), A0 = 1.f + Al;
	if (Type == 0) { b0 = (1.f - C) * 0.5f / A0; b1 = (1.f - C) / A0; b2 = b0; }     // lowpass
	else { b0 = Al / A0; b1 = 0.f; b2 = -Al / A0; }                                // bandpass, 0 dB peak
	a1 = -2.f * C / A0; a2 = (1.f - Al) / A0;
}

void UStrataSynth::UpdateBike(float Dt, float SpeedMs, float Throttle, EStrataSurface Surface, bool bScrape, bool bRunning)
{
	// gears: each covers a speed band, rpm 0.3..1 inside it (web BikeAudio.update)
	static const float Bands[] = { 0, 9, 16, 23, 30, 38 };
	int32 G = 1; while (G < 5 && SpeedMs > Bands[G]) ++G;
	if (G != Gear) { ShiftT = 0.12f; Gear = G; }
	const float Lo = Bands[G - 1], Hi = G < 5 ? Bands[G] : 45.f;
	float R = 0.3f + 0.7f * FMath::Clamp((SpeedMs - Lo) / FMath::Max(1.f, Hi - Lo), 0.f, 1.f);
	if (SpeedMs < 0.5f) R = 0.18f;
	if (ShiftT > 0.f) { ShiftT -= Dt; R *= 0.78f; }
	Rpm += (R - Rpm) * FMath::Min(1.f, Dt * 10.f);
	const float F = 34.f + Rpm * 120.f + G * 6.f;
	const float LP = 350.f + Rpm * 1700.f + Throttle * 600.f;
	const float EG = bRunning ? 0.2f + Throttle * 0.14f + Rpm * 0.08f : 0.08f;
	const float W = FMath::Min(1.f, SpeedMs / 36.f);
	float SF = 300.f, SG = 0.f;
	switch (Surface)
	{
	case EStrataSurface::Water: SF = 1800.f; SG = 0.22f; break;
	case EStrataSurface::Sand: SF = 420.f; SG = 0.3f; break;
	case EStrataSurface::Bone: SF = 900.f; SG = 0.12f; break;
	case EStrataSurface::Pipe: SF = 1300.f; SG = 0.14f; break;
	case EStrataSurface::Road: SF = 2600.f; SG = 0.07f; break;
	default: break;
	}
	SG *= FMath::Min(1.f, SpeedMs / 20.f);
	const float WG = W * W * 0.32f, WF = 500.f + SpeedMs * 40.f, ScG = bScrape ? 0.25f : 0.f;
	SynthCommand([this, F, LP, EG, WG, WF, SF, SG, ScG]()
	{
		EngF.Target = F; EngLP.Target = LP; EngGain.Target = EG; WindGain.Target = WG; WindF.Target = WF;
		SurfF.Target = SF; SurfGain.Target = SG; ScrapeGain.Target = ScG;
	});
}

void UStrataSynth::Tone(float F0, float F1, float Dur, float Peak, EWave Wave, float Delay)
{
	SynthCommand([this, F0, F1, Dur, Peak, Wave, Delay]()
	{
		for (FVoice& V : Voices) if (!V.bLive)
		{
			V = FVoice(); V.bLive = true; V.bNoise = false; V.Wave = Wave; V.F0 = F0; V.F1 = F1; V.Dur = FMath::Max(Dur, 0.02f); V.Peak = Peak; V.Delay = Delay;
			return;
		}
	});
}

void UStrataSynth::Noise(EFilt Type, float F0, float F1, float Dur, float Peak, float Delay)
{
	SynthCommand([this, Type, F0, F1, Dur, Peak, Delay]()
	{
		for (FVoice& V : Voices) if (!V.bLive)
		{
			V = FVoice(); V.bLive = true; V.bNoise = true; V.Filt = Type; V.F0 = F0; V.F1 = F1; V.Dur = FMath::Max(Dur, 0.02f); V.Peak = Peak; V.Delay = Delay;
			V.Bq.Set(Type == EFilt::Lowpass ? 0 : 1, F0, 1.f, Fs);
			return;
		}
	});
}

int32 UStrataSynth::OnGenerateAudio(float* Out, int32 NumSamples)
{
	const float Dt = 1.f / Fs;
	constexpr int32 Block = 64;
	for (int32 Start = 0; Start < NumSamples; Start += Block)
	{
		const int32 N = FMath::Min(Block, NumSamples - Start);
		const float Bdt = N * Dt;
		const float F = EngF.Tick(Bdt), LP = EngLP.Tick(Bdt), EG = EngGain.Tick(Bdt), WG = WindGain.Tick(Bdt), WF = WindF.Tick(Bdt);
		const float SF = SurfF.Tick(Bdt), SG = SurfGain.Tick(Bdt), ScG = ScrapeGain.Tick(Bdt);
		EngBq.Set(0, LP, 2.5f, Fs); WindBq.Set(1, WF, 0.6f, Fs); SurfBq.Set(0, SF, 0.8f, Fs);
		// sweeping one-shot filters
		for (FVoice& V : Voices)
			if (V.bLive && V.bNoise && V.T >= V.Delay)
			{
				const float u = FMath::Min(1.f, (V.T - V.Delay) / V.Dur);
				V.Bq.Set(V.Filt == 0 ? 0 : 1, V.F0 * FMath::Pow(V.F1 / V.F0, u), 1.f, Fs);
			}
		for (int32 i = 0; i < N; ++i)
		{
			// engine
			Ph1 += F * Dt; Ph1 -= FMath::FloorToFloat(Ph1);
			Ph2 += F * 0.5f * Dt; Ph2 -= FMath::FloorToFloat(Ph2);
			PhL += F * 0.25f * Dt; PhL -= FMath::FloorToFloat(PhL);
			const float Saw = 2.f * Ph1 - 1.f, Sq = Ph2 < 0.5f ? 1.f : -1.f;
			const float Shaped = FMath::Tanh(2.2f * (Saw + Sq * 0.55f) * 0.5f);
			const float Pulse = 0.6f + 0.35f * (PhL < 0.5f ? 1.f : -1.f);
			float S = EngBq.Run(Shaped) * Pulse * EG;
			// noise beds
			S += WindBq.Run(NoiseSample()) * WG + SurfBq.Run(NoiseSample()) * SG + ScrapeBq.Run(NoiseSample()) * ScG;
			// one-shots
			for (FVoice& V : Voices)
			{
				if (!V.bLive) continue;
				V.T += Dt;
				if (V.T < V.Delay) continue;
				const float t = V.T - V.Delay;
				float Env;
				if (V.bNoise) Env = t < 0.01f ? V.Peak * t / 0.01f : V.Peak * FMath::Pow(0.001f / FMath::Max(V.Peak, 0.0011f), FMath::Min(1.f, (t - 0.01f) / V.Dur));
				else Env = t < 0.01f ? V.Peak * t / 0.01f : V.Peak * FMath::Pow(0.001f / FMath::Max(V.Peak, 0.0011f), FMath::Min(1.f, (t - 0.01f) / FMath::Max(0.01f, V.Dur - 0.01f)));
				float X;
				if (V.bNoise) X = V.Bq.Run(NoiseSample());
				else
				{
					const float Fq = V.F0 * FMath::Pow(V.F1 / V.F0, FMath::Min(1.f, t / V.Dur));
					V.Phase += Fq * Dt; V.Phase -= FMath::FloorToFloat(V.Phase);
					// wave: 0 sine, 1 square, 2 saw, 3 triangle (EWave)
					if (V.Wave == 1) X = V.Phase < 0.5f ? 1.f : -1.f;
					else if (V.Wave == 2) X = 2.f * V.Phase - 1.f;
					else if (V.Wave == 3) X = 1.f - 4.f * FMath::Abs(V.Phase - 0.5f);
					else X = FMath::Sin(2.f * PI * V.Phase);
				}
				S += X * Env;
				if (t > V.Dur + (V.bNoise ? 0.11f : 0.05f)) V.bLive = false;
			}
			// master 0.7, soft limiter in place of the web compressor
			Out[Start + i] = FMath::Tanh(S * 0.7f * 1.3f) / 1.3f;
		}
	}
	return NumSamples;
}
