#include "StrataHands.h"
#include "StrataWipe.h"
#include "HttpServerModule.h"
#include "IHttpRouter.h"
#include "HttpServerRequest.h"
#include "HttpServerResponse.h"
#include "HttpPath.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "ImageUtils.h"
#include "Engine/Texture2D.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "TextureResource.h"

namespace
{
	void ReadPt(const TSharedPtr<FJsonObject>& O, FStrataHandPt& P)
	{
		if (!O.IsValid()) { P.bOn = false; return; }
		bool b = false; double d = 0.0; FString s;
		P.bOn = O->TryGetBoolField(TEXT("on"), b) && b;
		P.bPinch = O->TryGetBoolField(TEXT("pinch"), b) && b;
		P.bFist = O->TryGetBoolField(TEXT("fist"), b) && b;
		if (O->TryGetNumberField(TEXT("x"), d)) P.X = (float)d;
		if (O->TryGetNumberField(TEXT("y"), d)) P.Y = (float)d;
		if (O->TryGetNumberField(TEXT("gx"), d)) P.GX = (float)d;
		if (O->TryGetNumberField(TEXT("gy"), d)) P.GY = (float)d;
		if (O->TryGetNumberField(TEXT("r"), d)) P.Ratio = (float)d;
		if (O->TryGetNumberField(TEXT("sc"), d)) P.Score = (float)d;
		if (O->TryGetStringField(TEXT("ges"), s)) P.Gesture = s;
	}
}

UStrataHandsSubsystem* UStrataHandsSubsystem::Get(const UObject* WorldContext)
{
	const UWorld* W = WorldContext ? WorldContext->GetWorld() : nullptr;
	const UGameInstance* GI = W ? W->GetGameInstance() : nullptr;
	return GI ? GI->GetSubsystem<UStrataHandsSubsystem>() : nullptr;
}

void UStrataHandsSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	StartServer();
}

void UStrataHandsSubsystem::Deinitialize()
{
	StopServer();
	HandOffWipe.Reset();
	VideoTex = nullptr;
	Super::Deinitialize();
}

FString UStrataHandsSubsystem::PageUrl() const { return FString::Printf(TEXT("http://127.0.0.1:%u/strata/src/bridge.html"), Port); }

bool UStrataHandsSubsystem::IsPageLive() const { return FPlatformTime::Seconds() - LastT < 0.5; }

void UStrataHandsSubsystem::SetOn(bool bNewOn)
{
	bChosen = true;
	bOn = bNewOn;
	if (bOn) { ClearLeaps(); if (FPlatformTime::Seconds() - LastT > 1.0) FPlatformProcess::LaunchURL(*PageUrl(), nullptr, nullptr); }
	UE_LOG(LogTemp, Display, TEXT("[STRATA] hands: %s"), bOn ? TEXT("on") : TEXT("off"));
}

bool UStrataHandsSubsystem::TakeLeap()
{
	const bool b = Leaps > LeapsSeen;
	LeapsSeen = Leaps;
	return b && IsLive();
}

UTexture2D* UStrataHandsSubsystem::Video()
{
	if (JpegSerial == VideoSerial || Jpeg.Num() == 0) return VideoTex;
	VideoSerial = JpegSerial;
	FImage Img;
	if (!FImageUtils::DecompressImage(Jpeg.GetData(), Jpeg.Num(), Img)) return VideoTex;
	Img.ChangeFormat(ERawImageFormat::BGRA8, EGammaSpace::sRGB);
	if (!VideoTex || VideoTex->GetSizeX() != Img.SizeX || VideoTex->GetSizeY() != Img.SizeY)
	{
		VideoTex = UTexture2D::CreateTransient(Img.SizeX, Img.SizeY, PF_B8G8R8A8);
		VideoTex->SRGB = true;
		VideoTex->UpdateResource();
	}
	const int32 Bytes = Img.SizeX * Img.SizeY * 4;
	uint8* Copy = (uint8*)FMemory::Malloc(Bytes);
	FMemory::Memcpy(Copy, Img.RawData.GetData(), Bytes);
	FUpdateTextureRegion2D* Region = new FUpdateTextureRegion2D(0, 0, 0, 0, Img.SizeX, Img.SizeY);
	VideoTex->UpdateTextureRegions(0, 1, Region, Img.SizeX * 4, 4, Copy, [](uint8* Data, const FUpdateTextureRegion2D* R) { FMemory::Free(Data); delete R; });
	return VideoTex;
}

FString UStrataHandsSubsystem::OnCommand(const TArray<uint8>& Body)
{
	FString Text; FFileHelper::BufferToString(Text, Body.GetData(), Body.Num());
	TSharedPtr<FJsonObject> J;
	if (FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), J) && J.IsValid())
	{
		bool b = false; double d = 0.0;
		bLeft = J->TryGetBoolField(TEXT("left"), b) && b; bRight = J->TryGetBoolField(TEXT("right"), b) && b;
		bBrake = J->TryGetBoolField(TEXT("brake"), b) && b; bThrottle = J->TryGetBoolField(TEXT("throttle"), b) && b; bFire = J->TryGetBoolField(TEXT("fire"), b) && b;
		if (J->TryGetNumberField(TEXT("steer"), d)) Steer = (float)d;
		if (J->TryGetNumberField(TEXT("x"), d)) X = (float)d;
		if (J->TryGetNumberField(TEXT("y"), d)) Y = (float)d;
		if (J->TryGetNumberField(TEXT("lost"), d)) Lost = (float)d;
		if (J->TryGetNumberField(TEXT("leaps"), d))
		{
			const int32 L = (int32)d;
			if (L < Leaps) LeapsSeen = L;          // the page was reloaded
			Leaps = L;
		}
		LastT = FPlatformTime::Seconds();
		// garage pointer data (web PointerHub): cursor hand, second hand, tracker state
		const TSharedPtr<FJsonObject>* G = nullptr;
		if (J->TryGetObjectField(TEXT("g"), G) && G && G->IsValid())
		{
			const TSharedPtr<FJsonObject>* PO = nullptr; const TSharedPtr<FJsonObject>* SO = nullptr;
			ReadPt((*G)->TryGetObjectField(TEXT("p"), PO) && PO ? *PO : nullptr, GarageData.P);
			ReadPt((*G)->TryGetObjectField(TEXT("s"), SO) && SO ? *SO : nullptr, GarageData.S);
			FString St;
			if ((*G)->TryGetStringField(TEXT("st"), St)) GarageData.Status = St;
			if ((*G)->TryGetStringField(TEXT("msg"), St)) GarageData.Detail = St;
			if ((*G)->TryGetNumberField(TEXT("fps"), d)) GarageData.Fps = (float)d;
			if ((*G)->TryGetNumberField(TEXT("ms"), d)) GarageData.InferMs = (float)d;
			if ((*G)->TryGetNumberField(TEXT("on"), d)) GarageData.PinchOn = (float)d;
			if ((*G)->TryGetNumberField(TEXT("off"), d)) GarageData.PinchOff = (float)d;
		}
		// the tracker page was opened by hand: hand control comes on, unless the player switched it off
		if (!bChosen) bOn = true;
	}
	// "[v]" asks the page for camera frames (a camera window is showing)
	return FString(bWantVideo && bOn ? TEXT("[v]") : TEXT("")) + (bOn ? TEXT("· 手势控制中") : TEXT("· 手势已关闭（车库 START / 比赛里按 H 开启）"));
}

void UStrataHandsSubsystem::StartServer()
{
	if (Router) return;
	Router = FHttpServerModule::Get().GetHttpRouter(Port);
	if (!Router) { UE_LOG(LogTemp, Warning, TEXT("[STRATA] hands: no http router on port %u"), Port); return; }
	TWeakObjectPtr<UStrataHandsSubsystem> Weak(this);
	const FString Root = FPaths::ConvertRelativePathToFull(FPaths::ProjectContentDir() / TEXT("Strata/Hands"));

	FHttpRouteHandle Cmd = Router->BindRoute(FHttpPath(TEXT("/strata/cmd")), EHttpServerRequestVerbs::VERB_POST,
		FHttpRequestHandler::CreateLambda([Weak](const FHttpServerRequest& Req, const FHttpResultCallback& OnComplete)
		{
			UStrataHandsSubsystem* H = Weak.Get();
			OnComplete(FHttpServerResponse::Create(H ? H->OnCommand(Req.Body) : FString(), TEXT("text/plain; charset=utf-8")));
			return true;
		}));
	FHttpRouteHandle Frame = Router->BindRoute(FHttpPath(TEXT("/strata/frame")), EHttpServerRequestVerbs::VERB_POST,
		FHttpRequestHandler::CreateLambda([Weak](const FHttpServerRequest& Req, const FHttpResultCallback& OnComplete)
		{
			if (UStrataHandsSubsystem* H = Weak.Get())
				if (Req.Body.Num() > 16 && Req.Body.Num() < 2 * 1024 * 1024) { H->Jpeg = Req.Body; ++H->JpegSerial; }
			OnComplete(FHttpServerResponse::Create(TEXT("ok"), TEXT("text/plain")));
			return true;
		}));
	// the tracker page and MediaPipe files
	FHttpRouteHandle Files = Router->BindRoute(FHttpPath(TEXT("/strata")), EHttpServerRequestVerbs::VERB_GET,
		FHttpRequestHandler::CreateLambda([Root](const FHttpServerRequest& Req, const FHttpResultCallback& OnComplete)
		{
			FString Rel = Req.RelativePath.GetPath();
			while (Rel.StartsWith(TEXT("/"))) Rel.RightChopInline(1);
			TArray<uint8> Data;
			if (Rel.IsEmpty() || Rel.Contains(TEXT("..")) || !FFileHelper::LoadFileToArray(Data, *(Root / Rel)))
			{
				OnComplete(FHttpServerResponse::Error(EHttpServerResponseCodes::NotFound, TEXT("not found"), Rel));
				return true;
			}
			const FString Ext = FPaths::GetExtension(Rel).ToLower();
			const FString Type = Ext == TEXT("html") ? TEXT("text/html; charset=utf-8") : (Ext == TEXT("js") || Ext == TEXT("mjs")) ? TEXT("text/javascript; charset=utf-8")
				: Ext == TEXT("wasm") ? TEXT("application/wasm") : Ext == TEXT("css") ? TEXT("text/css") : TEXT("application/octet-stream");
			OnComplete(FHttpServerResponse::Create(MoveTemp(Data), Type));
			return true;
		}));
	for (const FHttpRouteHandle& R : { Cmd, Frame, Files }) if (R) Routes.Add(R);
	FHttpServerModule::Get().StartAllListeners();
	UE_LOG(LogTemp, Display, TEXT("[STRATA] hands: serving %s on %s (routes %d)"), *Root, *PageUrl(), Routes.Num());
}

void UStrataHandsSubsystem::StopServer()
{
	if (Router) for (const FHttpRouteHandle& H : Routes) Router->UnbindRoute(H);
	Routes.Reset(); Router.Reset();
}
