Updating the race map after editing STRATA_Decorated_Track.blend

1. In Blender: File > Export > glTF 2.0 (.glb), save as STRATA_Map.glb.
2. In this folder (needs Node.js 18+), once:
     npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
3. Then:
     node optimize_map.mjs path\to\STRATA_Map.glb ..\..\assets\strata_map.glb
   This keeps only the main scene, drops the sky dome / haze volumes / route
   polyline (the game draws those itself), joins meshes per 300 m tile and
   material, and compresses geometry (meshopt) and textures (webp).
4. If the route changed, copy the new strata_route.json to assets\.
   Heights in the shipped file were snapped to the pipe crown mesh (v3);
   a fresh export from Blender will need the same check.
