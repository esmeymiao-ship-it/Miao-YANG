# STRATA 层界 — Coding project

Gesture-controlled racing game, developed from a screenshot database to a web prototype and then an Unreal Engine 5.8 build.

Scripts only. Datasets, models and textures are on OneDrive: **[OneDrive link:https://liveuclac-my.sharepoint.com/personal/ucbxanh_ucl_ac_uk/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fucbxanh%5Fucl%5Fac%5Fuk%2FDocuments%2FMiao%20YANG%2DData&ga=1]**

| Folder | What it is | Language |
| --- | --- | --- |
| `01_Database_AssetGarage` | Screenshot database: `Steam_500_Collector.ipynb` scrapes 500 public Steam store screenshots (250 racing, 250 shooter) into `G:\Data` with a SQLite index and a CSV manifest; then a local server, tagging/review data (SQLite + JSON), web interface, Blender asset generation | Python, JavaScript |
| `02_Web_threejs` | Browser prototype (garage + four-realm race), MediaPipe hand control; `build_tools` = map / prop / paint-bake converters | JavaScript (three.js), Node |
| `03_Blender_Pipeline` | Dark River and Under-Desert scene build, light-map bake and export | Python (bpy) |
| `04_UE5_STAR` | Unreal Engine 5.8 project: C++ game code (`Source`), editor build scripts (`EditorScripts`), hand-tracking bridge page | C++, Python |

## Running

- **Scraper**: run all cells of `01_Database_AssetGarage/Steam_500_Collector.ipynb` (Windows, Python standard library only).
- **Database**: `01_Database_AssetGarage/Start_Garage.cmd` (or `Start_Garage.ipynb`). Expects the screenshots at `G:\Data`, or set `STRATA_DATA`.
- **Web**: `02_Web_threejs/start.bat`, then open the address it prints. Needs the `assets` folder from OneDrive copied into `02_Web_threejs/assets`.
- **UE5**: open `04_UE5_STAR/STAR.uproject` with UE 5.8 and Visual Studio 2022. The `Content` folder (levels, meshes, materials) is on OneDrive. `Content/Strata/Hands/vendor` is the same MediaPipe folder as `02_Web_threejs/vendor/mediapipe`.

Some scripts contain the absolute paths of the original machine (`K:\`, `G:\`); change them to run elsewhere.

Third-party code in `vendor/`: three.js (MIT), MediaPipe Tasks (Apache-2.0), Barlow Condensed font (OFL).
