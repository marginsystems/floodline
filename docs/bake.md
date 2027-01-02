# Baked environment

Two static sets share one elevator cabin: the corridor of the upper floors in `public/bake/` and the ground-floor lobby at dawn in `public/lobby/`. Each folder holds the geometry, its baked light and the light field for moving characters. The previews show each set from the gameplay camera with both light groups on.

![Corridor from the gameplay camera](bake-preview.jpg)

![Lobby from the gameplay camera](lobby-preview.jpg)

## Rebuild

Run on a Linux machine with 8 cores. The scripts need `curl`, `sudo apt-get` for a few system libraries, and network access to Poly Haven.

```sh
bash tools/bake/run.sh --preview                    # quick renders of both sets into work/
bash tools/bake/run.sh --set lobby --preview        # one set only: corridor or lobby
bash tools/bake/run.sh --samples 96 --budget 480    # full bake of both sets, then verification
```

Outputs land in `public/bake/`, `public/lobby/`, `docs/bake-preview.jpg` and `docs/lobby-preview.jpg`. `work/<set>/` receives `report.json`, a render with only `base` on and a render with stand-in characters lit from the light field.

| Script | Purpose |
| --- | --- |
| `tools/bake/setup.sh` | Installs uv and a Python 3.11 environment in `/tmp/bake` with `bpy==4.4.0`, numpy, scipy and Pillow |
| `tools/bake/run.sh` | Runs setup, the bake of each set and verification |
| `tools/bake/assets.py` | Downloads Poly Haven textures to `/tmp/floodline-cache` and derives the material textures |
| `tools/bake/models.py` | Downloads Poly Haven models, reads their glTF, prepares textures and lightmap UVs |
| `tools/bake/geo.py` | Mesh primitives, bevels, swept profiles, lightmap packing and the GLB writer |
| `tools/bake/kit.py` | Building helpers, the shared cabin and the gameplay camera |
| `tools/bake/scene.py` | Layout, dressing and lights of the corridor |
| `tools/bake/lobby.py` | Layout, dressing and lights of the lobby |
| `tools/bake/sky.py` | Downloads the sky, converts its rotation and writes the shipped file |
| `tools/bake/bake.py` | Cycles scene, calibration, baking, denoising, encoding and renders |
| `tools/bake/overlap.py` | Finds coplanar overlapping faces |
| `tools/bake/verify.py` | Checks files, materials, clearances, overlaps, the script hash and the light data |

`--samples` caps the lightmap samples. `--budget` is the number of seconds allowed for the two lightmap bakes of one set; the sample count is lowered to fit it, but never below 24. `--draft` bakes at 1024 with 16 samples into `work/<set>/draft/` and leaves the shipped files alone. Copy that folder over `public/bake/` or `public/lobby/` in a scratch checkout to look at it in the game. `BAKE_CACHE` moves the download cache. `BAKE_TUNE=key=0.7,win=1.0` overrides tuning values while previewing. Both sets record the same script hash, so after any change to `tools/bake/` both have to be baked again. The recorded hash was updated once without a rebake, for three guards that cannot alter a full bake of these sets: the draft output folder, asset-aware texture reuse (every material name here already carries its asset) and per-axis clipping of leaf masks (both masks are square).

## Shared geometry

Coordinates are Three.js metres with Y up. The preview camera is the gameplay camera at (0.1, 1.32, 1.6), looking at (0.1, 1.0, -6) with a 56 degree vertical field of view.

- Cabin interior x in [-1.1, 1.1], z in [0.06, 2.4], ceiling at y = 2.5. The front wall is flat at z = 0.06 in x [0.68, 1.08], y [0.8, 2.1] and in x [-0.4, 0.4], y [2.2, 2.45]. The place of the notice on the left is flat too.
- Door opening x in [-0.62, 0.62], y in [0, 2.15]. The slot z in [-0.06, 0.05], |x| < 1.4, y < 2.25 is empty. It is closed off at |x| = 1.45 and y = 2.3.
- The cabin walls are dark, low-contrast walnut with no vents or strips on the front. The door frame is one swept bronze profile, 4.8 cm wide and 3 cm deep, with rounded chamfers that catch the warm cabin light. The wall behind the frame is cut away.
- There is no floor mesh. A floor plane was present only during baking and rendering. For the previews only, its roughness is fixed and in the corridor it is darkened to 60% to resemble the damp floor of the game.
- The outer walls are single inward-facing surfaces inside a coarse outer shell.

## Corridor

- Interior x in [-1.39, 1.39], z in [-15, -0.15], ceiling at y = 2.9. Nothing enters |x| < 0.85 below y = 2.3.
- Six pairs of pilasters every 2.4 m from z = -1.5, 0.32 m wide and 0.15 m deep, each pair joined by a ceiling beam that drops to y = 2.64. Skirting, a wainscot rail at y = 1.0 and a cornice run the length of the walls. Nine recessed doors repeat along the bays.
- The end window is recessed 0.16 m behind z = -15 and spans x in [-0.95, 0.95], y in [0.1, 2.5]. It has one transom bar above y = 2.1 and no centre mullion, so figures stand against clear light. Its `lamp_base` surface lies at z = -15.16.
- Four ceiling domes at y = 2.74 and z = -2.7, -5.1, -9.9, -12.3.
- Dressing in four small groups: a side table with a vase under a tilted painting on the left at z = -2.9, a suitcase and a wet floor sign by the door on the right at z = -5.1, sandbags against a door on the left at z = -7.5, and one chair on the right at z = -9.7. One red emergency light sits on the right wall at z = -6.7.

## Lobby

- Interior x in [-3, 3], z in [-9.6, -0.15], ceiling at y = 3.6. `exit` in `bake.json` is -9.6, the inner face of the entrance wall.
- Nothing enters |x| < 1.0 below y = 2.3 from z = -0.4 to the end of the floor at z = -12.6. The floor continues 3 m outside onto a terrace between two low side walls.
- The entrance is an opening x in [-1.6, 1.6] up to y = 3.0 with a transom to y = 3.35 and side lights out to |x| = 2.75. Two door leaves stand open outward. Openings and leaves hold only frames and no glass, so the runtime background shows through.
- Two pairs of columns at x = ±2.2, z = -4.3 and -7.25 carry a grid of ceiling beams. A reception desk with a lamp stands on the left, a bank of mailboxes hangs on the left wall near the exit, an armchair and a painting are on the right, and four plants flank the path.
- Four pendant globes at y = 3.0: (-1.2, -3.0), (1.2, -5.2), (-1.2, -6.4), (1.2, -8.2) in x and z. They hang off the centre line to keep the view out clear. The desk lamp also belongs to `lamp_hall`. `lamp_base` is only the cabin lamp.

## Sky

`public/lobby/bake.json` adds `"sky": {"file", "yaw", "intensity"}` and `"exit"`.

- `file` is relative to `public/lobby/`. The source is the 4K Radiance file of [small_harbor_01](https://polyhaven.com/a/small_harbor_01), a sunrise over calm water. That file is 25.6 MB, above the 25 MB limit in `tools/bake/sky.py`, so the shipped sky is a graded 4096x2048 JPEG, `sky.jpg` (1.0 MB), made from the same source. A source under 25 MB would ship unchanged as `sky.hdr`.
- Load `sky.jpg` with `SRGBColorSpace` and `EquirectangularReflectionMapping`, set `scene.backgroundRotation.y = yaw` (2.2619) and `scene.backgroundIntensity = intensity` (1.5649). The JPEG stores linear radiance divided by `intensity`, with a soft shoulder above 75% of that range, so multiplying by `intensity` restores the radiance used in Blender. It is not tone mapped.
- `yaw` puts u = 0.61 of the panorama straight ahead along -Z. In Three.js terms the sampled u is `(atan2(z, x) + yaw) / (2 pi) + 0.5`. Blender uses the same image with a mapping rotation of `-yaw` about Z and the same strength. Before baking, four directions are rendered in Blender and compared with this formula; the largest difference was under 1%.
- The strength was chosen so that the median luminance seen through the entrance is 0.62.

## Files and encodings

Both folders use the same files and encodings.

`world.glb` has one mesh per material, with world-space positions and no node transforms. `TEXCOORD_0` holds material UVs. `TEXCOORD_1` holds UVs into one shared lightmap atlas. Materials carry JPEG base colour, glTF +Y normal and metallic-roughness maps (R ambient occlusion, G roughness, B metalness) at 1K or 2K. There is no Draco, meshopt or KTX2 compression. Every surface is opaque and single-sided. Leaves and thin open parts of models carry a second, reversed copy of their faces that shares the same lightmap texels. Materials of imported models are marked with `extras.model`.

`lamp_hall` covers the fixtures of the `hall` group. `lamp_base` covers the cabin lamp and, in the corridor, the end window and the emergency light. Both use an emissive factor of [1, 1, 1], an emissive texture and `KHR_materials_emissive_strength` (corridor 1.7 for `lamp_hall` and 1.9 for `lamp_base`, lobby 1.6 and 1.9). Dimmer fixtures use darker rows of the `lamp_hall` texture. A shader that replaces these materials should sample the emissive texture. Their `TEXCOORD_1` is zero.

Light values are Cycles diffuse bake units: the radiance of a white diffuse surface. Multiply them by linear albedo.

```
stored = clamp(v / range, 0, 1) ^ (1 / 2.5)
v = stored ^ 2.5 * range
```

One range per group is shared by its lightmap, floor map and field. It is the largest of the 99.8th percentiles of the two maps and the 99th percentile of the field, rounded up to 0.25. Load the WebP files without colour conversion.

- `light_base.webp`, `light_hall.webp`: 2048x2048, for `TEXCOORD_1` with `flipY = false`.
- `floor_base.webp`, `floor_hall.webp`: the left column is `floor.min[0]` and the right column `floor.max[0]`. The top row is `floor.min[1]` and the bottom row `floor.max[1]`. Texels outside the rooms take the nearest value inside.
- `field.bin`: groups in order base, hall. Probes run X fastest, then Y, then Z. Each probe has six directions (+X, -X, +Y, -Y, +Z, -Z) of three RGB bytes. Probes inside walls or props are filled from their neighbours.
- `env.hdr`: 1024x512 equirectangular panorama from (0, 1.4, 1.0) with both groups on and the doors open. The image centre looks toward +X.
- `floor_*.jpg`: 2K floor, one repeat every `floor.tile` metres. `metal_*.jpg`: 2K worn metal plate for the doors, one repeat every 2.0 m. In the `arm` maps R is ambient occlusion, G roughness and B metalness.
- `bake.json`: `exposure` is the fixed multiplier used for the preview before the ACES filmic curve of Three.js (which divides by 0.6). `hash` is the SHA-256 of the names and contents of the `.py` and `.sh` files in `tools/bake/`, in sorted order.

| | Corridor | Lobby |
| --- | --- | --- |
| Floor bounds x, z | [-1.4, 1.4], [-15.5, 2.5] | [-3.1, 3.1], [-12.6, 2.5] |
| Floor light maps | 256x2048 | 512x1536 |
| Floor repeat | 2.0 m | 2.4 m |
| Grid origin | (-1.0, 0.15, -14.5) | (-2.5, 0.15, -12.0) |
| Grid spacing | (0.5, 0.45, 0.5) | (0.5, 0.45, 0.5) |
| Grid counts | 5 x 6 x 34 | 11 x 6 x 29 |
| `field.bin` | 36720 bytes | 68904 bytes |
| Exposure | 1.6 | 1.3 |

## Lighting and settings

The targets below describe the baked files, and `tools/bake/verify.py` checks them. They are not the picture on the screen. The even lane and the lit window are the neutral starting point, and in the corridor `dusk` and `scallop` in `src/view/light.ts` reshape them into two pools of light and a black far end (see Rendering in `docs/notes.md`). Change the mood there and leave the bake alone.

- Cabin, in `base` of both sets: a wide warm area light under the ceiling lamp and a second soft one at the back wall. The walls stay dark through their low albedo, while the light field in the cabin remains bright enough for the doors and the notice.
- Corridor `base`: a cool area light in front of the end window with a 100 degree spread, two faint cool fill lights and one red emergency light.
- Corridor `hall`: warm light. Each of the first two fixtures has three broad spot lights, one down and one across to each wall; the first fixture runs at 75%. The two far fixtures have one weak spot each.
- Frontal light for characters: the broad spots count at 22% in the light field. Thirteen soft area lights every 0.5 m from z = -0.3, aimed down the corridor, make up the rest. Their powers are solved by non-negative least squares towards a target of 0.42 ± 0.09 for +Z at y = 1.5 between z = -6.5 and z = -1, falling off beyond. The baked result is wider than the target: 0.34 to 0.55 (see Measured results). They light surfaces at half power.
- Lobby `base`: the sky itself, a soft warm sun from the direction of the brightest part of the sky, raised to about 11 degrees, and a large cool area light outside the terrace.
- Lobby `hall`: one warm point light under each pendant and one at the desk lamp.
- Before baking, each rig is scaled to a target: cabin front wall 0.24; corridor walls beside the first two fixtures 0.6 (75th percentile); -Z at z = -12 from the window 1.1; lobby floor from the lamps 0.22; -Z between z = -5 and -8 from the added dawn lights 0.7.
- Each group is baked alone as DIFFUSE with DIRECT and INDIRECT and without COLOR. During baking metalness is 0, roughness is 1, and specular and normal maps are off. They are restored for the renders and the export. Emissive meshes do not light the bake.
- Cycles on CPU, 5 bounces in total, 4 diffuse, indirect clamp 4, no adaptive sampling.
- Lightmaps are cleaned per chart, denoised with OpenImageDenoise and extended 4 texels into the padding. Charts thinner than 12 texels get a box blur instead.
- Each placed model gets its own chart. Models with unique UVs reuse them; models with overlapping UVs would be split into flat projected islands. Foliage uses six shared projections, one per direction.

## Edge stability

- No two faces of the built geometry overlap in the same plane. `tools/bake/overlap.py` looks for faces that point the same way, lie within 1.5 mm of one plane and overlap by more than 2 cm². The previous corridor had 18 such pairs. Imported models are exempt.
- Hanging cables, pipes, hinges and fine trims are gone. Window and door bars are 6 to 11 cm wide. The window texture is a smooth glow without wire mesh.
- Edges near the camera are bevelled or swept with rounded profiles. In the corridor beyond z = -8.5 small door details are left out.
- Material textures are blurred slightly, their contrast and normal strength are reduced, and roughness stays above about 0.3.

## Measured results

| | Corridor | Lobby |
| --- | --- | --- |
| Triangles | 35066 | 130677 |
| Materials and meshes | 19 | 22 |
| `world.glb` | 7.8 MB | 13.5 MB |
| Whole folder | 27.2 MB | 25.7 MB |
| Lightmap charts | 765 | 895 |
| Texels per metre | 104 | 100 |
| Atlas coverage | 69% | 63% |
| Probes filled from neighbours | 25 of 1020 | 279 of 1914 |
| Calibration scales | cabin 1.53, window 0.30, lamps 0.65 | cabin 1.51, dawn 0.37, lamps 0.46 |
| Mean preview radiance, cabin / doorway | 0.022 / 0.125 | 0.022 / 0.346 |
| Time in the bake script | 513 s | 522 s |

Samples: 96 for lightmaps and floor maps, 512 per probe direction (128 on each of 4 texels), 64 for the 1280x720 previews, 32 for the panoramas. In the lobby about half of the filled probes lie beside the cabin.

Luminance of the baked light:

| Set | Group | Range | Lightmap median / 95% / 99% | Floor median / 95% | Field mean / max before clipping |
| --- | --- | --- | --- | --- | --- |
| corridor | base | 2.0 | 0.006 / 0.172 / 0.307 | 0.059 / 0.293 | 0.118 / 2.624 |
| corridor | hall | 1.25 | 0.003 / 0.61 / 0.802 | 0.149 / 0.838 | 0.059 / 5.373 |
| lobby | base | 2.0 | 0.03 / 0.363 / 1.029 | 0.141 / 0.843 | 0.199 / 2.596 |
| lobby | hall | 1.5 | 0.05 / 0.353 / 0.671 | 0.093 / 0.256 | 0.094 / 3.063 |

The lightmap medians are low because they include hidden faces, the ceiling and unlit stretches.

### Corridor

Mean light on the side walls between y = 1.2 and 2.4, both groups on:

| Stretch | z | Light |
| --- | --- | --- |
| Foreground | -0.15 to -1.5 | 0.03 |
| Stage | -2 to -6 | 0.34 |
| Middle distance | -7 to -12 | 0.04 |
| Near the window | -12.5 to -15 | 0.08 |

The cabin front wall receives 0.24. The +Z probe at (0, 1.3, 0.5), which lights the doors, reads 0.48.

Light along x = 0. The field columns are at y = 1.5 with both groups on.

| z | Floor base | Floor hall | Field +Z | Field -Z | Field +Y |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.29 | 0.003 | 0.53 | 0.09 | 1.11 |
| -1 | 0.089 | 0.167 | 0.50 | 0.08 | 0.48 |
| -1.5 | - | - | 0.39 | 0.09 | 0.30 |
| -2 | - | - | 0.34 | 0.20 | 0.56 |
| -2.7 | 0.035 | 0.599 | 0.43 | 0.15 | 1.00 |
| -3 | - | - | 0.51 | 0.11 | 0.91 |
| -3.5 | - | - | 0.47 | 0.11 | 0.57 |
| -3.9 | 0.028 | 0.686 | 0.41 | 0.13 | 0.44 |
| -4 | - | - | 0.39 | 0.14 | 0.40 |
| -4.5 | - | - | 0.34 | 0.31 | 0.80 |
| -5 | - | - | 0.40 | 0.20 | 1.24 |
| -5.1 | 0.031 | 0.825 | 0.43 | 0.19 | 1.18 |
| -5.5 | - | - | 0.55 | 0.16 | 0.93 |
| -6 | - | - | 0.44 | 0.17 | 0.57 |
| -6.3 | 0.04 | 0.516 | 0.38 | 0.17 | 0.42 |
| -6.5 | - | - | 0.34 | 0.17 | 0.32 |
| -7 | - | - | 0.20 | 0.18 | 0.13 |
| -7.5 | 0.048 | 0.179 | 0.12 | 0.21 | 0.07 |
| -8 | - | - | 0.08 | 0.24 | 0.04 |
| -9 | - | - | 0.04 | 0.35 | 0.10 |
| -9.9 | 0.089 | 0.166 | 0.07 | 0.44 | 0.51 |
| -11 | - | - | 0.03 | 0.62 | 0.06 |
| -12.3 | 0.25 | 0.158 | 0.08 | 1.18 | 0.58 |
| -13.5 | - | - | 0.03 | 1.90 | 0.29 |
| -14.5 | 0.294 | 0.012 | 0.04 | 1.97 | 0.41 |

Between z = -6.5 and z = -1 the +Z light at y = 1.5 stays within 0.34 to 0.55 on the centre line, 0.28 to 0.42 at x = ±0.45, and 0.31 to 0.46 at y = 1.3.

### Lobby

| z | Floor base | Floor hall | Field +Z | Field -Z | Field +Y |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.369 | 0.031 | 0.53 | 0.18 | 1.12 |
| -1 | 0.184 | 0.091 | 0.18 | 0.41 | 0.18 |
| -2 | - | - | 0.11 | 0.58 | 0.24 |
| -3 | 0.137 | 0.177 | 0.09 | 0.69 | 0.33 |
| -4 | - | - | 0.12 | 0.83 | 0.41 |
| -5 | 0.154 | 0.261 | 0.13 | 0.84 | 0.54 |
| -6 | - | - | 0.20 | 0.87 | 0.60 |
| -7 | 0.221 | 0.256 | 0.29 | 0.92 | 0.57 |
| -8 | - | - | 0.29 | 0.98 | 0.53 |
| -9 | 0.347 | 0.163 | 0.30 | 1.12 | 0.48 |
| -10 | - | - | 0.25 | 1.44 | 0.49 |
| -11 | 0.69 | 0.065 | 0.22 | 1.78 | 0.63 |
| -12 | - | - | 0.20 | 2.00 | 0.89 |

Characters in the lobby are mostly backlit. Frontal light between z = -2 and z = -5 is about 0.1.

### Checks

`tools/bake/verify.py` passed for both sets: no triangles in the door slot, the door opening, the walking lane or the reserved areas, no coplanar overlapping faces, a `lamp_hall` surface at each lamp, the window beyond z = -14 and matching script hashes. Every lit material has base colour, normal and roughness maps of at least 1024 pixels. The corridor was checked in the built game in motion. The lobby was checked by loading it in place of the corridor in a temporary build, with the sky set up as described above; the hills line up with the Blender preview.

## Credits

All textures, models and the sky are from [Poly Haven](https://polyhaven.com) under [CC0](https://polyhaven.com/license). The corridor floor and the door metal files are unmodified. The lobby floor was darkened and softened. The textures inside `world.glb` were recoloured, softened, had their roughness and metalness remapped, and some received procedural water stains, grime or brushing.

### Textures

| Asset | Author | Licence | Used for |
| --- | --- | --- | --- |
| [worn_tile_floor](https://polyhaven.com/a/worn_tile_floor) | Dimitrios Savva | CC0 | corridor `floor_*.jpg` |
| [metal_plate_02](https://polyhaven.com/a/metal_plate_02) | Rob Tuytel | CC0 | `metal_*.jpg`, `dark_steel` |
| [walnut_veneer](https://polyhaven.com/a/walnut_veneer) | Jenelle van Heerden | CC0 | `cabin`, lobby `panel` (2K) |
| [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) | Rob Tuytel | CC0 | `steel`, lobby `brass` |
| [worn_plaster_wall](https://polyhaven.com/a/worn_plaster_wall) | Dimitrios Savva | CC0 | `wall_upper`, 2K, stretched from 1.8 m to 2.8 m |
| [decrepit_wallpaper](https://polyhaven.com/a/decrepit_wallpaper) | Rob Tuytel | CC0 | `wall_lower`, 2K |
| [plastered_wall_03](https://polyhaven.com/a/plastered_wall_03) | Rob Tuytel | CC0 | corridor `ceiling` and `pilaster`, lobby `stone` (2K) and `soil` |
| [wood_table_001](https://polyhaven.com/a/wood_table_001) | Dimitrios Savva, Rico Cilliers | CC0 | `wood` |
| [painted_plaster_wall](https://polyhaven.com/a/painted_plaster_wall) | Amal Kumar | CC0 | `trim` |
| [hessian_230](https://polyhaven.com/a/hessian_230) | colormass, Rico Cilliers | CC0 | `burlap` |
| [marble_01](https://polyhaven.com/a/marble_01) | Rob Tuytel | CC0 | lobby `floor_*.jpg` and `marble`, stretched from 1.5 m to 2.4 m |
| [plastered_wall_04](https://polyhaven.com/a/plastered_wall_04) | Rob Tuytel | CC0 | lobby `plaster` (2K) and `ceiling` |
| [green_metal_rust](https://polyhaven.com/a/green_metal_rust) | Rob Tuytel | CC0 | lobby `iron` |
| [granite_tile](https://polyhaven.com/a/granite_tile) | Charlotte Baglioni | CC0 | lobby `slate` |

Textures without a stated size are 1K.

### Models

Poly Haven models with 1K textures. Colours were muted or scaled, roughness was raised to at least 0.3 and each copy received lightmap UVs.

| Asset | Author | Licence | Used in | Changes |
| --- | --- | --- | --- | --- |
| [small_wooden_table_01](https://polyhaven.com/a/small_wooden_table_01) | Ulan Cabanilla | CC0 | corridor | scale 1.05 |
| [ceramic_vase_01](https://polyhaven.com/a/ceramic_vase_01) | James Ray Cock | CC0 | corridor | scale 1.1, darkened |
| [fancy_picture_frame_01](https://polyhaven.com/a/fancy_picture_frame_01) | Rob Tuytel, Rico Cilliers | CC0 | both | scale 1.6 and 1.8 |
| [vintage_suitcase](https://polyhaven.com/a/vintage_suitcase) | Maximilian Schuster | CC0 | corridor | first of two cases, scale 0.9 |
| [WetFloorSign_01](https://polyhaven.com/a/WetFloorSign_01) | Fran Calvente | CC0 | corridor | muted and softened |
| [painted_wooden_chair_01](https://polyhaven.com/a/painted_wooden_chair_01) | Kuutti Siitonen | CC0 | corridor | darkened |
| [ceramic_vase_02](https://polyhaven.com/a/ceramic_vase_02) | James Ray Cock | CC0 | lobby | colour and roughness only |
| [GreenChair_01](https://polyhaven.com/a/GreenChair_01) | Kirill Sannikov | CC0 | lobby | colour and roughness only |
| [pachira_aquatica_01](https://polyhaven.com/a/pachira_aquatica_01) | Rob Tuytel, Rico Cilliers | CC0 | lobby | variant c in modelled planters, scale 1.25 and 1.3, leaves thinned to 80% and made two-sided |
| [potted_plant_02](https://polyhaven.com/a/potted_plant_02) | Rico Cilliers | CC0 | lobby | scale 1.3 and 1.2, soil replaced, leaves thinned to 80% and made two-sided |

### Sky

| Asset | Author | Licence | Used for |
| --- | --- | --- | --- |
| [small_harbor_01](https://polyhaven.com/a/small_harbor_01) | Greg Zaal | CC0 | `public/lobby/sky.jpg`, graded from the 4K HDR |

The emissive textures and the remaining geometry are generated in code. The probe receivers follow the technique in `blender/probes.py` of threejs-game-rendering (MIT).
