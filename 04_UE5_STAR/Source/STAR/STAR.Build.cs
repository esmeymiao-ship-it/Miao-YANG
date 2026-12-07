// Copyright Epic Games, Inc. All Rights Reserved.

using UnrealBuildTool;

public class STAR : ModuleRules
{
	public STAR(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		PublicDependencyModuleNames.AddRange(new string[] {
			"Core",
			"CoreUObject",
			"Engine",
			"InputCore",
			"EnhancedInput",
			"ChaosVehicles",
			"PhysicsCore",
			"UMG",
			"Slate",
			"SlateCore",
			"ImageCore",
			"MediaAssets",
			"MediaUtils",
			"RenderCore",
			"AudioMixer",
			"HTTPServer",
			"Json"
		});

		PublicIncludePaths.AddRange(new string[] {
			"STAR",
			"STAR/SportsCar",
			"STAR/OffroadCar",
			"STAR/Variant_OffRoad",
			"STAR/Variant_TimeTrial",
			"STAR/Variant_TimeTrial/UI"
		});

		PrivateDependencyModuleNames.AddRange(new string[] { });

		// STRATA garage: native "open image" dialog for the colour lab
		if (Target.Platform == UnrealTargetPlatform.Win64)
		{
			PublicSystemLibraries.Add("comdlg32.lib");
		}
	}
}
