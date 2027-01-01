# Baked environment

The static cabin and corridor, their baked light and the light field for moving characters. All output is in `public/bake/`. `docs/bake-preview.jpg` shows the scene from the gameplay camera with both light groups on.

![Gameplay camera preview](bake-preview.jpg)

## Rebuild

Run on a Linux machine with 8 cores. The scripts need `curl`, `sudo apt-get` for a few system libraries, and network access to Poly Haven.

```sh
bash tools/bake/run.sh --preview                    # quick 800x450 renders into work/
bash tools/bake/run.sh --samples 64 --budget 150    # full bake, then verification
```

Outputs land in `public/bake/`, `docs/bake-preview.jpg`, `work/report.json` and `work/preview_base.jpg`.

| Script | Purpose |
| --- | --- |
| `tools/bake/setup.sh` | Installs uv and a Python 3.11 environment in `/tmp/bake` with `bpy==4.4.0`, numpy, scipy and Pillow |
| `tools/bake/run.sh` | Runs setup, the bake and verification |
| `tools/bake/assets.py` | Downloads Poly Haven textures to `/tmp/floodline-cache` and derives the material textures |
| `tools/bake/geo.py` | Mesh primitives, lightmap packing and the GLB writer |
| `tools/bake/scene.py` | Layout of the cabin, corridor, props and lights |
| `tools/bake/bake.py` | Cycles scene, calibration, baking, denoising, encoding and renders |
| `tools/bake/verify.py` | Checks file sizes, materials, clearances and that the light data is not black |

`--samples` caps the lightmap samples. `--budget` is the number of seconds allowed for the two lightmap bakes; the sample count is lowered to fit it, but never below 24. `BAKE_CACHE` moves the download cache.

## Geometry

Coordinates are Three.js metres with Y up. The preview camera is at (0, 1.45, 1.8), looks at (0, 1.25, -6) and has a 62 degree vertical field of view. The game frames a little tighter.

- Cabin interior x in [-1.1, 1.1], z in [0.06, 2.4], ceiling at y = 2.5. The front wall is flat at z = 0.06 in x [0.68, 1.08], y [0.8, 2.1] and in x [-0.4, 0.4], y [2.2, 2.45].
- Door opening x in [-0.62, 0.62], y in [0, 2.15]. The slot z in [-0.06, 0.05], |x| < 1.4, y < 2.25 is empty. It is closed off at |x| = 1.45 and y = 2.3.
- Corridor interior x in [-1.3, 1.3], z in [-15, -0.15], ceiling at y = 2.8. Nothing enters |x| < 0.85 below y = 2.3. The end window is recessed behind z = -15, spans x in [-0.8, 0.8] and y in [0.12, 2.32].
- There is no floor mesh. A floor plane was present only during baking and rendering.
- The door reveals have real depth. The outer walls are single inward-facing surfaces, enclosed by a coarse outer shell at x = ±1.6, y = 2.95, z = -15.3 and z = 2.5.
- All props are modelled in code and use Poly Haven textures.

## Files and encodings

`world.glb` has one mesh per material, with world-space positions and no node transforms. `TEXCOORD_0` holds tiling material UVs. `TEXCOORD_1` holds UVs into one shared, non-overlapping lightmap atlas. Materials carry JPEG base colour, glTF +Y normal and metallic-roughness maps (roughness in G, metalness in B). There is no Draco, meshopt or KTX2 compression.

`lamp_hall` covers the four fluorescent fixtures. `lamp_base` covers the end window, the cabin lamp and three red emergency lights. Both use an emissive factor of [1, 1, 1], an emissive texture and `KHR_materials_emissive_strength` (6.0 for `lamp_hall`, 1.8 for `lamp_base`). The colours of `lamp_base` live in its emissive texture, so a shader that replaces the material should sample that texture. Their `TEXCOORD_1` is zero.

Light values are Cycles diffuse bake units: the radiance of a white diffuse surface. Multiply them by linear albedo.

```
stored = clamp(v / range, 0, 1) ^ (1 / 2.5)
v = stored ^ 2.5 * range
```

One range per group is shared by its lightmap, floor map and field. It is the largest of the 99.8th percentiles of the two maps and the 99th percentile of the field, rounded up to 0.25. The few probes directly under a fixture are clipped to it. Load the WebP files without colour conversion.

- `light_base.webp`, `light_hall.webp`: 2048x2048, for `TEXCOORD_1` with `flipY = false`.
- `floor_base.webp`, `floor_hall.webp`: 256x2048. The left column is x = -1.4 and the right column x = 1.4. The top row is z = -15.5 and the bottom row z = 2.5. Texels outside the rooms take the nearest value inside.
- `field.bin`: 36720 bytes. Groups in order base, hall. Probes run X fastest, then Y, then Z. Each probe has six directions (+X, -X, +Y, -Y, +Z, -Z) of three RGB bytes. The grid starts at (-1.0, 0.15, -14.5) with spacing (0.5, 0.45, 0.5) and 5 x 6 x 34 probes. Probes in the door wall or inside props are filled from their neighbours.
- `env.hdr`: 1024x512 equirectangular panorama from (0, 1.4, 1.0) with both groups on and the doors open. The image centre looks toward +X.
- `floor_*.jpg`: 2K worn tile, one repeat every 2.0 m. `metal_*.jpg`: 2K worn metal plate, one repeat every 2.0 m at its captured scale. In the `arm` maps R is ambient occlusion, G roughness and B metalness.
- `bake.json`: `exposure` is the multiplier used for the preview before the ACES filmic curve of Three.js (which divides by 0.6). `hash` is the SHA-256 of the names and contents of the `.py` and `.sh` files in `tools/bake/`, in sorted order.

## Lighting and settings

- `base`: a warm area light and a soft point light in the cabin, a cool area light in front of the end window, three dim red emergency lights on the walls and two faint cool fill lights in the corridor.
- `hall`: three soft green-white spot lights under each fixture, one pointing down (80 degrees) and one toward each wall (85 degrees), so that each fixture makes its own pool of light. The two far fixtures are at 85% and 70% power.
- Before baking, light power is scaled so that the 75th percentile of wall samples beside the first two fixtures is 0.8 for `hall`, and the mean on the cabin front wall is 0.2 for `base`.
- Each group is baked alone as DIFFUSE with DIRECT and INDIRECT and without COLOR. During baking metalness is 0, roughness is 1, and specular and normal maps are off. They are restored for the renders and the export. Emissive meshes do not light the bake; the lights stand in for them.
- Cycles on CPU, 5 bounces in total, 4 diffuse, indirect clamp 4, no adaptive sampling.
- Lightmaps are cleaned per chart, denoised with OpenImageDenoise and extended 4 texels into the padding. Charts thinner than 12 texels get a box blur instead.

## Measured results

- 22416 triangles in 15 materials and meshes. `world.glb` is 19.3 MB.
- Lightmap atlas: 1909 charts, 101 texels per metre at normal density, 59% of texels covered.
- Samples: 64 for lightmaps, 64 for floor maps, 512 per probe direction (128 on each of 4 texels), 48 for the 1280x720 preview, 32 for the panorama.
- Light power scale from calibration: base 1.18, hall 0.72.
- Suggested exposure: 1.57.
- 29 of 1020 probes were filled from neighbours.
- Total time: 342 s in the bake script, 363 s for the whole remote run.

Luminance of the baked light:

| Group | Range | Lightmap median / 95% / 99% | Floor median / 95% | Field mean / max before clipping |
| --- | --- | --- | --- | --- |
| base | 4.0 | 0.036 / 0.636 / 1.377 | 0.076 / 1.199 | 0.199 / 7.604 |
| hall | 1.75 | 0.015 / 0.416 / 0.774 | 0.216 / 0.472 | 0.132 / 39.048 |

The lightmap median is low because it includes hidden faces, the ceiling and, for `hall`, the cabin.

Floor light along x = 0:

| z | base | hall |
| --- | --- | --- |
| 1.0 | 0.26 | 0.004 |
| -2.2 | 0.053 | 0.334 |
| -3.9 | 0.044 | 0.165 |
| -5.6 | 0.041 | 0.336 |
| -7.3 | 0.053 | 0.154 |
| -9.0 | 0.089 | 0.282 |
| -14.5 | 2.732 | 0.007 |

With both groups on, the corridor wall beside the first two fixtures measures 0.8 to 1.05 between y = 1.8 and y = 2.2, about 0.45 at y = 1.3 and 0.3 at y = 0.8. Halfway between those fixtures it measures about 0.06.

In the light field, `hall` reaches a character mainly within about 0.7 m of a fixture. At y = 1.5 and 0.3 to 0.4 m before a fixture, the +Z direction (facing the camera) measures 0.4 to 0.5 and +Y about 1.4. Between fixtures both are near 0.03. Raise the runtime gain of `hall` on characters if they need to read more clearly.

`tools/bake/verify.py` passed: no triangles in the door slot, the door opening, the walking lane or the two reserved areas on the cabin front wall. The lightmap alignment was checked by projecting the decoded atlas through the gameplay camera, and the panorama shows the corridor a quarter of the width from the left, which is -Z in Three.js.


## Credits

All textures are from [Poly Haven](https://polyhaven.com) under [CC0](https://polyhaven.com/license). The floor and door metal files are unmodified. The textures inside `world.glb` were recoloured, had their roughness and metalness remapped, and received procedural water stains, grime or brushing.

| Asset | Author | Licence | Used for |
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

Textures without a stated size are 1K. The emissive textures are generated in code. The probe receivers follow the technique in `blender/probes.py` of threejs-game-rendering (MIT).
