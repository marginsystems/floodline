# Assets

The code is under the MIT license in `LICENSE`. The assets below keep their own terms.

The files in `public/phone/` are the same models and pictures at half the width and height, under the same terms.

## Characters

Bodies, faces, textures and the Rocketbox clips come from the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) at commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`, Copyright (c) 2020 Microsoft, under the MIT licence in `public/people/LICENSE-rocketbox.txt`.

Motion capture from the [100STYLE dataset](https://doi.org/10.5281/zenodo.8127870) by Ian Mason, Sebastian Starke and Taku Komura, "Real-Time Style Modelling of Human Locomotion via Feature-Wise Transformations and Local Motion Phases" (2022), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Takes used: BentForward, Depressed, DragRightLeg, HandsInPockets, Heavyset, LeanBack, LimpLeft, LimpRight, Morris, Old, Robot, Rushed, Stiff, WalkingStickRight, Zombie. They were cut to single strides, retargeted, retimed and edited.

All walks and runs (`src/generated/walks.json`), the motion at the elevator doors and the jump scare (`src/generated/moves.json`) were generated with [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo). Its SOMA models are published under the [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/).

Props, their textures, the hoodie pocket, the stalker's hair and rags, the dread textures and the authored clips were made for this game by `tools/people/`. Bodies and textures were converted, recoloured and given new roughness and face shapes. See `docs/people.md`.

`art/cast_*.jpg` and the sprites cut from them in `public/cast/` are the flat cast of the first version, kept for comparison. They were made for this game with AI image generation and ship under the same MIT terms as the code.

## Environment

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

The lightmaps, light probes and reflection panoramas in `public/bake/` and `public/lobby/` were made for this game by `tools/bake/`.

## Sound

The effects in `public/audio/` were generated with ElevenLabs for [Booth 9](https://github.com/marginsystems/booth-9) by Margin Systems and are reused here. `door_pry`, `face_scream`, `jaw_bite`, `monster_snap` and `monster_strain` were generated with ElevenLabs for this game. The chimes and the motor hum are synthesized in `src/audio.ts`.

## Code

The offscreen targets, the mirrored water view and the probe capture follow the [Three.js rendering kit](https://github.com/marginsystems/threejs-game-rendering), MIT, Copyright (c) 2026 Margin Systems. The project setup comes from its strict TypeScript starter. [Three.js](https://threejs.org) is MIT licensed.
