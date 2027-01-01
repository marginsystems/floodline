# Assets

The code is under the MIT license in `LICENSE`. The assets below keep their own terms.

## Characters

`art/cast_*.jpg` and the sprites cut from them in `public/cast/` were made for this game with AI image generation. They ship with the game under the same MIT terms as the code.

## Surfaces

All from [Poly Haven](https://polyhaven.com), [CC0 1.0](https://polyhaven.com/license). `tools/bake/assets.py` fetches them. The floor and door metal files are unmodified. The textures inside `world.glb` were recolored, had roughness and metalness remapped, and received procedural stains, grime or brushing.

| Asset | Author | License | Used for |
| --- | --- | --- | --- |
| [worn_tile_floor](https://polyhaven.com/a/worn_tile_floor) | Dimitrios Savva | CC0 | `floor_*.jpg` |
| [metal_plate_02](https://polyhaven.com/a/metal_plate_02) | Rob Tuytel | CC0 | `metal_*.jpg`, `dark_steel` |
| [worn_plaster_wall](https://polyhaven.com/a/worn_plaster_wall) | Dimitrios Savva | CC0 | `wall_upper`, 2K, stretched from 1.8 m to 2.8 m |
| [decrepit_wallpaper](https://polyhaven.com/a/decrepit_wallpaper) | Rob Tuytel | CC0 | `wall_lower`, 2K |
| [ceiling_interior](https://polyhaven.com/a/ceiling_interior) | Dimitrios Savva | CC0 | `ceiling` |
| [wood_table_001](https://polyhaven.com/a/wood_table_001) | Dimitrios Savva, Rico Cilliers | CC0 | `wood` |
| [painted_plaster_wall](https://polyhaven.com/a/painted_plaster_wall) | Amal Kumar | CC0 | `trim`, `cardboard` |
| [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) | Rob Tuytel | CC0 | `cabin`, `steel` |
| [green_metal_rust](https://polyhaven.com/a/green_metal_rust) | Rob Tuytel | CC0 | `enamel`, `red_paint` |
| [rusty_metal_02](https://polyhaven.com/a/rusty_metal_02) | Rob Tuytel | CC0 | `pipe` |
| [hessian_230](https://polyhaven.com/a/hessian_230) | colormass, Rico Cilliers | CC0 | `burlap` |

The geometry, lightmaps, light probes and reflection panorama in `public/bake/` were made for this game by `tools/bake/`.

## Sound

The effects in `public/audio/` were generated with ElevenLabs for [Booth 9](https://github.com/marginsystems/booth-9) by Margin Systems and are reused here. The chimes and the motor hum are synthesized in `src/audio.ts`.

## Code

The offscreen targets, the mirrored water view and the probe capture follow the [Three.js rendering kit](https://github.com/marginsystems/threejs-game-rendering), MIT, Copyright (c) 2026 Margin Systems. The project setup comes from its strict TypeScript starter. [Three.js](https://threejs.org) is MIT licensed.
