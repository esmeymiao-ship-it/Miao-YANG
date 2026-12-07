#include "StrataLivery.h"
#include "Kismet/GameplayStatics.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "ImageUtils.h"
#include "ImageCore.h"
#include "Misc/Paths.h"

#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#include "Windows/AllowWindowsPlatformTypes.h"
#include <commdlg.h>
#include "Windows/HideWindowsPlatformTypes.h"
// windows.h turns LoadImage into LoadImageW, which breaks FImageUtils::LoadImage
#ifdef LoadImage
#undef LoadImage
#endif
#endif

static const TCHAR* GStrataSlot = TEXT("StrataLivery");
static constexpr int32 GStrataMaxHistory = 40;

// ============================================================== subsystem
void UStrataLiverySubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	if (UGameplayStatics::DoesSaveGameExist(GStrataSlot, 0))
	{
		if (UStrataLiverySave* S = Cast<UStrataLiverySave>(UGameplayStatics::LoadGameFromSlot(GStrataSlot, 0)))
		{
			Current = S->Livery;
			Current.Sanitize();
		}
	}
}

void UStrataLiverySubsystem::Checkpoint()
{
	UndoStack.Add(Current);
	if (UndoStack.Num() > GStrataMaxHistory) UndoStack.RemoveAt(0);
	RedoStack.Reset();
}

void UStrataLiverySubsystem::CheckpointFrom(const FStrataLivery& Before)
{
	if (Before == Current) return;
	UndoStack.Add(Before);
	if (UndoStack.Num() > GStrataMaxHistory) UndoStack.RemoveAt(0);
	RedoStack.Reset();
}

void UStrataLiverySubsystem::Change(TFunctionRef<void(FStrataLivery&)> Mutate, bool bRecord, bool bSave)
{
	FStrataLivery Before = Current;
	Mutate(Current);
	Current.Sanitize();
	if (Current == Before) return;
	if (bRecord)
	{
		UndoStack.Add(Before);
		if (UndoStack.Num() > GStrataMaxHistory) UndoStack.RemoveAt(0);
		RedoStack.Reset();
	}
	if (bSave) Save();
	OnChanged.Broadcast();
}

bool UStrataLiverySubsystem::Undo()
{
	if (!UndoStack.Num()) return false;
	RedoStack.Add(Current);
	Current = UndoStack.Pop();
	Save(); OnChanged.Broadcast();
	return true;
}

bool UStrataLiverySubsystem::Redo()
{
	if (!RedoStack.Num()) return false;
	UndoStack.Add(Current);
	Current = RedoStack.Pop();
	Save(); OnChanged.Broadcast();
	return true;
}

void UStrataLiverySubsystem::Save()
{
	UStrataLiverySave* S = Cast<UStrataLiverySave>(UGameplayStatics::CreateSaveGameObject(UStrataLiverySave::StaticClass()));
	if (!S) return;
	S->Livery = Current;
	UGameplayStatics::SaveGameToSlot(S, GStrataSlot, 0);
}

UMaterialParameterCollection* UStrataLiverySubsystem::Collection()
{
	static TWeakObjectPtr<UMaterialParameterCollection> Cached;
	if (!Cached.IsValid())
		Cached = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/Game/Garage/MPC_Strata.MPC_Strata"));
	return Cached.Get();
}

void UStrataLiverySubsystem::PushToCollection(UObject* WorldContext) const
{
	UMaterialParameterCollection* C = Collection();
	if (!C || !WorldContext) return;
	// roughness multiplier, metalness offset (same table as the web shader)
	static const FVector2f Fin[3] = { { 1.3f, -0.3f }, { 1.0f, 0.0f }, { 0.42f, 0.55f } };
	for (int32 i = 0; i < 5; ++i)
	{
		const FStrataZone& Z = Current.Zones[i];
		FLinearColor L = Z.bHasColor ? FLinearColor::FromSRGBColor(Z.Color) : FLinearColor::Black;
		L.A = Z.bHasColor ? 1.f : 0.f;
		if (i < 4)
		{
			UKismetMaterialLibrary::SetVectorParameterValue(WorldContext, C, *FString::Printf(TEXT("Zone%d"), i), L);
			const FVector2f F = Fin[(int32)Z.Finish];
			UKismetMaterialLibrary::SetVectorParameterValue(WorldContext, C, *FString::Printf(TEXT("Fin%d"), i), FLinearColor(F.X, F.Y, 0.f, 0.f));
		}
		else
		{
			UKismetMaterialLibrary::SetVectorParameterValue(WorldContext, C, TEXT("Trim"), L);
		}
	}
	UKismetMaterialLibrary::SetScalarParameterValue(WorldContext, C, TEXT("Rust"), Current.Rust);
}

// ============================================================== colour maths
namespace
{
	double ToLin(double c) { return c <= 0.04045 ? c / 12.92 : FMath::Pow((c + 0.055) / 1.055, 2.4); }
	double ToSrgb(double c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * FMath::Pow(c, 1.0 / 2.4) - 0.055; }
	double C01(double v) { return FMath::Clamp(v, 0.0, 1.0); }

	FVector3d RgbToLab(FColor C)
	{
		const double R = ToLin(C.R / 255.0), G = ToLin(C.G / 255.0), B = ToLin(C.B / 255.0);
		double x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
		auto f = [](double t) { return t > 0.008856 ? FMath::Pow(t, 1.0 / 3.0) : 7.787 * t + 16.0 / 116.0; };
		x = f(x); y = f(y); z = f(z);
		return FVector3d(116 * y - 16, 500 * (x - y), 200 * (y - z));
	}
	FColor LabToRgb(const FVector3d& Lab)
	{
		double y = (Lab.X + 16) / 116, x = Lab.Y / 500 + y, z = y - Lab.Z / 200;
		auto f = [](double t) { const double t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16.0 / 116.0) / 7.787; };
		x = f(x) * 0.95047; y = f(y); z = f(z) * 1.08883;
		const double R = x * 3.2406 + y * -1.5372 + z * -0.4986, G = x * -0.9689 + y * 1.8758 + z * 0.0415, B = x * 0.0557 + y * -0.204 + z * 1.057;
		auto o = [](double c) { return (uint8)FMath::RoundToInt(C01(ToSrgb(C01(c))) * 255.0); };
		return FColor(o(R), o(G), o(B), 255);
	}
	FVector3d RgbToHsl(FColor C)
	{
		const double r = C.R / 255.0, g = C.G / 255.0, b = C.B / 255.0;
		const double mx = FMath::Max3(r, g, b), mn = FMath::Min3(r, g, b), l = (mx + mn) / 2, d = mx - mn;
		if (d <= 0) return FVector3d(0, 0, l);
		const double s = d / (1 - FMath::Abs(2 * l - 1));
		double h = mx == r ? FMath::Fmod((g - b) / d + 6, 6.0) : mx == g ? (b - r) / d + 2 : (r - g) / d + 4;
		return FVector3d(h / 6, s, l);
	}
	FColor HslToRgb(double h, double s, double l)
	{
		h = FMath::Fmod(FMath::Fmod(h, 1.0) + 1.0, 1.0); s = C01(s); l = C01(l);
		const double a = s * FMath::Min(l, 1 - l);
		auto f = [&](double n) { const double k = FMath::Fmod(n + h * 12, 12.0); return l - a * FMath::Max(-1.0, FMath::Min3(k - 3, 9 - k, 1.0)); };
		return FColor((uint8)FMath::RoundToInt(f(0) * 255), (uint8)FMath::RoundToInt(f(8) * 255), (uint8)FMath::RoundToInt(f(4) * 255), 255);
	}
	double Dist(const FVector3d& A, const FVector3d& B) { return (A - B).Length(); }
	double Chroma(const FVector3d& L) { return FMath::Sqrt(L.Y * L.Y + L.Z * L.Z); }

	EStrataFinish FinishFor(FColor C, EStrataFinish Pref)
	{
		const FVector3d H = RgbToHsl(C);
		if (H.Y < 0.14 && H.Z > 0.5 && H.Z < 0.86) return EStrataFinish::Metal;
		if (H.Z < 0.13) return Pref == EStrataFinish::Metal ? EStrataFinish::Satin : EStrataFinish::Matte;
		return Pref;
	}
	FColor Tame(FColor C, double MinL = 0.1, double MaxL = 0.88) { const FVector3d H = RgbToHsl(C); return HslToRgb(H.X, H.Y, FMath::Clamp(H.Z, MinL, MaxL)); }
	FColor Shade(FColor C, double K) { const FVector3d H = RgbToHsl(C); return HslToRgb(H.X, C01(H.Y * (K < 1 ? 0.9 : 0.8)), FMath::Clamp(H.Z * K, 0.06, 0.92)); }
	FColor Rotate(FColor C, double Deg, double S = -1, double L = -1)
	{
		const FVector3d H = RgbToHsl(C);
		return HslToRgb(H.X + Deg / 360.0, S >= 0 ? S : FMath::Max(H.Y, 0.55), L >= 0 ? L : FMath::Clamp(H.Z, 0.42, 0.6));
	}
	double Vivid(const FStrataSwatch& S) { const FVector3d H = RgbToHsl(S.Color); return H.Y * (1 - FMath::Abs(H.Z - 0.55) * 1.4); }

	TArray<FStrataZone> MakeZones(FColor Fair, FColor Spine, FColor Rims, FColor Trim, EStrataFinish F0, EStrataFinish F1, EStrataFinish F2)
	{
		return {
			FStrataZone(Tame(Fair), FinishFor(Fair, F0)), FStrataZone(Tame(Fair), FinishFor(Fair, F0)),
			FStrataZone(Tame(Spine, 0.06), FinishFor(Spine, F1)), FStrataZone(Tame(Rims, 0.2), FinishFor(Rims, F2)),
			FStrataZone(Tame(Trim, 0.15, 0.92), EStrataFinish::Satin) };
	}
	FColor FromHex(const TCHAR* H) { return FColor::FromHex(H); }
}

namespace StrataPalette
{
FString Hex(FColor C) { return FString::Printf(TEXT("#%02x%02x%02x"), C.R, C.G, C.B); }

TArray<FStrataSwatch> Extract(TConstArrayView<FColor> Px, int32 W, int32 H, int32 K)
{
	const int32 Stride = FMath::Max(1, (int32)FMath::Sqrt((double)W * H / 5000.0));
	return ExtractWeighted(Px, W, H, K, [](int32, int32) { return 1.f; }, Stride);
}

TArray<FStrataSwatch> ExtractWeighted(TConstArrayView<FColor> Px, int32 W, int32 H, int32 K, TFunctionRef<float(int32, int32)> WeightAt, int32 Stride)
{
	TArray<FVector3d> Pts; TArray<double> Wts;
	Stride = FMath::Max(1, Stride);
	for (int32 y = 0; y < H; y += Stride)
		for (int32 x = 0; x < W; x += Stride)
		{
			const FColor& C = Px[y * W + x];
			if (C.A < 128) continue;
			const float Wt = WeightAt(x, y);
			if (Wt <= 0.f) continue;
			const FVector3d L = RgbToLab(C);
			Pts.Add(L); Wts.Add((1.0 + Chroma(L) / 60.0) * Wt);
		}
	TArray<FStrataSwatch> Out;
	if (!Pts.Num()) return Out;
	K = FMath::Min(K, Pts.Num());
	// deterministic k-means++ seeding (largest weighted distance)
	TArray<FVector3d> Cent = { Pts[0] };
	while (Cent.Num() < K)
	{
		int32 Best = -1; double Bd = -1;
		for (int32 i = 0; i < Pts.Num(); i += 3)
		{
			double D = TNumericLimits<double>::Max();
			for (const FVector3d& Cc : Cent) D = FMath::Min(D, Dist(Pts[i], Cc));
			D *= Wts[i];
			if (D > Bd) { Bd = D; Best = i; }
		}
		if (Best < 0) break;
		Cent.Add(Pts[Best]);
	}
	TArray<int32> Asg; Asg.SetNumZeroed(Pts.Num());
	for (int32 It = 0; It < 12; ++It)
	{
		TArray<FVector4d> Sum; Sum.SetNumZeroed(Cent.Num());
		for (int32 i = 0; i < Pts.Num(); ++i)
		{
			int32 Bi = 0; double Bd = TNumericLimits<double>::Max();
			for (int32 c = 0; c < Cent.Num(); ++c) { const double D = Dist(Pts[i], Cent[c]); if (D < Bd) { Bd = D; Bi = c; } }
			Asg[i] = Bi;
			Sum[Bi] += FVector4d(Pts[i].X * Wts[i], Pts[i].Y * Wts[i], Pts[i].Z * Wts[i], Wts[i]);
		}
		for (int32 c = 0; c < Cent.Num(); ++c) if (Sum[c].W > 0) Cent[c] = FVector3d(Sum[c].X / Sum[c].W, Sum[c].Y / Sum[c].W, Sum[c].Z / Sum[c].W);
	}
	TArray<double> Weight; Weight.SetNumZeroed(Cent.Num());
	double Tot = 0;
	for (int32 i = 0; i < Pts.Num(); ++i) { Weight[Asg[i]] += Wts[i]; Tot += Wts[i]; }
	if (Tot <= 0) Tot = 1;
	TArray<FStrataSwatch> Cl;
	for (int32 c = 0; c < Cent.Num(); ++c) { FStrataSwatch S; S.Lab = Cent[c]; S.Weight = (float)(Weight[c] / Tot); Cl.Add(S); }
	Cl.Sort([](const FStrataSwatch& A, const FStrataSwatch& B) { return A.Weight > B.Weight; });
	for (const FStrataSwatch& C : Cl)
	{
		FStrataSwatch* M = Out.FindByPredicate([&](const FStrataSwatch& O) { return Dist(O.Lab, C.Lab) < 9; });
		if (M) M->Weight += C.Weight; else Out.Add(C);
	}
	Out.RemoveAll([](const FStrataSwatch& S) { return S.Weight <= 0.015f; });
	for (FStrataSwatch& S : Out) S.Color = LabToRgb(S.Lab);
	return Out;
}

TArray<FStrataScheme> SchemesFromPalette(const TArray<FStrataSwatch>& Pal)
{
	TArray<FStrataScheme> R;
	if (!Pal.Num()) return R;
	TArray<const FStrataSwatch*> ByW, ByV;
	for (const FStrataSwatch& S : Pal) { ByW.Add(&S); ByV.Add(&S); }
	ByW.Sort([](const FStrataSwatch& A, const FStrataSwatch& B) { return A.Weight > B.Weight; });
	ByV.Sort([](const FStrataSwatch& A, const FStrataSwatch& B) { return Vivid(A) > Vivid(B); });
	const FStrataSwatch* Dom = ByW[0];
	const FStrataSwatch* V1 = ByV[0];
	const FStrataSwatch* V2 = nullptr;
	for (const FStrataSwatch* C : ByV) if (C != V1 && Dist(C->Lab, V1->Lab) > 18) { V2 = C; break; }
	if (!V2) V2 = ByV.Num() > 1 ? ByV[1] : V1;
	const FStrataSwatch* Neutral = ByW[0];
	for (const FStrataSwatch* C : ByW) if (Chroma(C->Lab) < Chroma(Neutral->Lab)) Neutral = C;
	auto Other = [&](const FStrataSwatch* C, double D) -> const FStrataSwatch*
	{
		for (const FStrataSwatch* X : ByW) if (X != C && Dist(X->Lab, C->Lab) > D) return X;
		return ByW.Num() > 1 ? ByW[1] : C;
	};
	auto Comp = [](FColor C) { return Rotate(C, 180); };
	using F = EStrataFinish;
	const FStrataSwatch* LeadBody = (Chroma(Dom->Lab) < 12 && Vivid(*V1) > 0.3 && V1->Weight > 0.06f) ? V1 : Dom;
	R.Add({ TEXT("LEAD"), TEXT("主色"), MakeZones(LeadBody->Color, Other(LeadBody, 20)->Color, (LeadBody == V1 ? V2 : V1)->Color,
		(LeadBody == V1 ? Other(V1, 30) : V2)->Color, F::Satin, F::Matte, F::Metal) });
	R.Add({ TEXT("ACCENT"), TEXT("撞色"), MakeZones(V1->Color, Neutral->Color, V2 == V1 ? Comp(V1->Color) : V2->Color, Comp(V1->Color), F::Satin, F::Satin, F::Metal) });
	R.Add({ TEXT("TONAL"), TEXT("同色系"), MakeZones(Dom->Color, Shade(Dom->Color, 0.4), Shade(Dom->Color, 1.45), (V1 == Dom ? V2 : V1)->Color, F::Matte, F::Satin, F::Metal) });
	return R;
}

TArray<FStrataScheme> SchemesFromColor(FColor C)
{
	using F = EStrataFinish;
	const FVector3d H = RgbToHsl(C);
	const bool Grey = H.Y < 0.12;
	const FColor Accent = Grey ? FColor(255, 46, 99) : Rotate(C, 180, 0.85, 0.55);
	return {
		{ TEXT("MATCH"), TEXT("同色"), MakeZones(C, Shade(C, 0.42), Accent, Rotate(C, 30, -1, FMath::Clamp(H.Z, 0.45, 0.65)), F::Satin, F::Matte, F::Metal) },
		{ TEXT("CONTRAST"), TEXT("撞色"), MakeZones(Grey ? FColor(28, 28, 32) : Rotate(C, 180, FMath::Clamp(H.Y, 0.4, 0.8), FMath::Clamp(H.Z, 0.3, 0.6)), FColor(24, 24, 28), C, Shade(C, 1.3), F::Satin, F::Matte, F::Metal) },
		{ TEXT("TRIAD"), TEXT("三色"), MakeZones(C, Rotate(C, 120, 0.5, 0.22), Rotate(C, 240, 0.8, 0.55), FColor(236, 230, 218), F::Metal, F::Satin, F::Satin) },
	};
}

FString ColorName(FColor C)
{
	const FVector3d H = RgbToHsl(C);
	if (H.Z < 0.12) return TEXT("BLACK");
	if (H.Z > 0.9 && H.Y < 0.3) return TEXT("WHITE");
	if (H.Y < 0.12) return H.Z > 0.6 ? TEXT("SILVER") : TEXT("GREY");
	static const TCHAR* Names[] = { TEXT("RED"), TEXT("ORANGE"), TEXT("YELLOW"), TEXT("LIME"), TEXT("GREEN"), TEXT("TEAL"), TEXT("CYAN"), TEXT("BLUE"), TEXT("VIOLET"), TEXT("MAGENTA"), TEXT("PINK"), TEXT("RED") };
	static const double Cut[] = { 0.03, 0.09, 0.16, 0.22, 0.38, 0.46, 0.53, 0.68, 0.78, 0.87, 0.95, 1.01 };
	int32 i = 0; while (i < 11 && H.X >= Cut[i]) ++i;
	return FString(H.Z < 0.3 ? TEXT("DEEP ") : H.Z > 0.72 ? TEXT("PALE ") : TEXT("")) + Names[i];
}

bool LoadImagePixels(const FString& Path, TArray<FColor>& Out, int32& W, int32& H)
{
	FImage Img;
	if (!FImageUtils::LoadImage(*Path, Img)) return false;
	FImage Bgra;
	Img.CopyTo(Bgra, ERawImageFormat::BGRA8, EGammaSpace::sRGB);
	W = Bgra.SizeX; H = Bgra.SizeY;
	const TArrayView64<FColor> V = Bgra.AsBGRA8();
	Out.SetNumUninitialized((int32)V.Num());
	FMemory::Memcpy(Out.GetData(), V.GetData(), V.Num() * sizeof(FColor));
	return W > 0 && H > 0;
}

bool PickImageFile(FString& OutPath)
{
#if PLATFORM_WINDOWS
	WCHAR Buf[2048] = { 0 };
	OPENFILENAMEW Ofn;
	FMemory::Memzero(Ofn);
	Ofn.lStructSize = sizeof(Ofn);
	Ofn.lpstrFilter = L"Images (*.png;*.jpg;*.jpeg;*.bmp)\0*.png;*.jpg;*.jpeg;*.bmp\0\0";
	Ofn.lpstrFile = Buf;
	Ofn.nMaxFile = UE_ARRAY_COUNT(Buf);
	Ofn.lpstrTitle = L"STRATA - pick an image for colours";
	Ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR;
	if (::GetOpenFileNameW(&Ofn)) { OutPath = FString(Buf); return true; }
#endif
	return false;
}

const TArray<FStrataPreset>& Presets()
{
	using F = EStrataFinish;
	auto Z = [](const TCHAR* H, F Fi) { return FStrataZone(FromHex(H), Fi); };
	static const TArray<FStrataPreset> P = {
		{ TEXT("FACTORY"), TEXT("恢复原厂"), { FStrataZone(), FStrataZone(), FStrataZone(), FStrataZone(), FStrataZone() } },
		{ TEXT("IVORY / MAGENTA"), TEXT("象牙洋红"), { Z(TEXT("ece6da"), F::Satin), Z(TEXT("ece6da"), F::Satin), Z(TEXT("1c1c20"), F::Metal), Z(TEXT("ff2e63"), F::Satin), Z(TEXT("ff2e63"), F::Satin) } },
		{ TEXT("STEALTH"), TEXT("暗夜"), { Z(TEXT("2b2b30"), F::Matte), Z(TEXT("2b2b30"), F::Matte), Z(TEXT("1c1c20"), F::Matte), Z(TEXT("3a3a40"), F::Metal), Z(TEXT("12c2d6"), F::Satin) } },
		{ TEXT("DUNE"), TEXT("沙丘"), { Z(TEXT("c9a072"), F::Matte), Z(TEXT("c9a072"), F::Matte), Z(TEXT("6b4a2e"), F::Satin), Z(TEXT("2b2b30"), F::Satin), Z(TEXT("2b2b30"), F::Satin) } },
		{ TEXT("DARK RIVER"), TEXT("暗河"), { Z(TEXT("1f4a52"), F::Satin), Z(TEXT("1f4a52"), F::Satin), Z(TEXT("12c2d6"), F::Metal), Z(TEXT("12c2d6"), F::Metal), Z(TEXT("f2c14e"), F::Satin) } },
		{ TEXT("BEACON"), TEXT("信标"), { Z(TEXT("f2c14e"), F::Metal), Z(TEXT("f2c14e"), F::Metal), Z(TEXT("1c1c20"), F::Satin), Z(TEXT("ece6da"), F::Satin), Z(TEXT("1c1c20"), F::Satin) } },
	};
	return P;
}

const TArray<TPair<FColor, FString>>& Inks()
{
	static const TArray<TPair<FColor, FString>> I = {
		{ FColor::FromHex(TEXT("ff2e63")), TEXT("MAGENTA") }, { FColor::FromHex(TEXT("12c2d6")), TEXT("CYAN") }, { FColor::FromHex(TEXT("b8f000")), TEXT("LIME") },
		{ FColor::FromHex(TEXT("ece6da")), TEXT("IVORY") }, { FColor::FromHex(TEXT("1c1c20")), TEXT("NIGHT") }, { FColor::FromHex(TEXT("ff6a2b")), TEXT("SCARF") },
		{ FColor(0, 0, 0, 0), TEXT("SOLVENT") },
	};
	return I;
}

const TArray<FString>& DecalNames()
{
	static const TArray<FString> D = { TEXT("同心圆"), TEXT("奔羚"), TEXT("岩画人"), TEXT("速度线"), TEXT("箭羽"), TEXT("01"), TEXT("/// STRATA"), TEXT("层界") };
	return D;
}

const TArray<TPair<FStrataZone, FString>>& Swatches()
{
	auto S = [](const TCHAR* H, const TCHAR* N) { return TPair<FStrataZone, FString>(FStrataZone(FromHex(H), EStrataFinish::Satin), N); };
	static const TArray<TPair<FStrataZone, FString>> Sw = {
		TPair<FStrataZone, FString>(FStrataZone(), TEXT("FACTORY")),
		S(TEXT("ece6da"), TEXT("IVORY")), S(TEXT("ff2e63"), TEXT("MAGENTA")), S(TEXT("12c2d6"), TEXT("CYAN")), S(TEXT("b8f000"), TEXT("LIME")),
		S(TEXT("b9bcc2"), TEXT("SILVER")), S(TEXT("2b2b30"), TEXT("GRAPHITE")), S(TEXT("c9a072"), TEXT("DUNE")), S(TEXT("ff6a2b"), TEXT("SCARF")),
	};
	return Sw;
}
} // namespace StrataPalette
