# Notes

What the code cannot say by itself: reasons, measured numbers and traps. One heading per part of the game.

## Loop

The rules run 60 steps a second. A frame draws between the last two steps, so movement stays smooth on a 144 Hz screen. After a stall the loop catches up by at most a tenth of a second instead of running many steps at once.

## Rules

Chance comes from the seed handed to `createWorld`. The same seed and the same presses give the same run, which makes replays and the tests possible.

A ride has 18 stops from floor 31 down to the ground floor and 12 residents. The first four stops are fixed so that a new player meets a resident, an obvious mimic, another resident and a subtler mimic. The rest are shuffled in two halves.

Visitors start 9 m down the corridor and cross the sill at 0.3 m. The base speed in `createRoute` rises from 1.45 to 2.2 m/s over the ride. Walkers multiply it by their cast factor (0.78 to 1.12) and a random 0.94 to 1.06, the decoy pair uses the base speed as it is, and chase runners and their hunter move at 2.9 to 3.4 m/s. The point where a mimic gives itself away moves from 5 m to 3.9 m. With the cast factor and the random 0.94 to 1.06 applied, that leaves about 1.4 seconds (the fastest coat on a late stop, 2.6 m/s over 3.6 m) to about 4.4 seconds (the slowest granny on an early stop, 1.06 m/s over 4.7 m) to react. These ignore the ±0.2 m jitter in the reveal point. The doors take 0.32 s to shut, but the outcome is decided at the moment of the press: whoever has not crossed the sill stays outside.

When nobody is left to come, the doors shut by themselves after 0.9 s, or after 4.2 s on an empty floor. This keeps the game to "press or don't press".

| Tell | What the player sees |
| --- | --- |
| `twist` | the body dissolves into its monstrous form |
| `neck` | the head leans in the dark, then snaps sideways |
| `stretch` | the torso and arms grow long and thin |
| `eyes` | red eyes in the silhouette, then brief flashes of the true form |
| `mirror` | the body looks human, the reflection in the water is a red wraith |
| `hollow` | no reflection, and the feet drift off the floor |
| `stalker` | a wraith runs behind a fleeing resident, 1.75 s to 1.25 s behind |

The two water tells show from the start and trigger no sound, flicker or screen effect, so only the water gives them away.

A retry replays the floor where the player died and takes back anyone who boarded on that attempt.

## Cast

Each character is one generated sheet in `art/` with three poses on green: two steps and the monster. `tools/cut-cast.ts` keys out the green, aligns the feet and packs three 448 x 832 cells. The `_shape` sheet holds a normal in red and green, derived from the blurred outline and the brightness of the picture, and an edge mask in blue for rim light. `scale` is the height of the cell relative to the first pose, `head` is the centre of the head in cell coordinates.

The two generated steps are close to each other, so the sprite shader adds the gait: it lifts each leg in turn, swings the arms and sways the torso. The quad is 1.6 times wider and 1.4 times taller than the cell to leave room for the neck and stretch warps.

## Rendering

`src/view/optics.ts` draws the scene twice into half-float targets at full drawing-buffer size with 4x MSAA when the device supports it for both formats: once mirrored in the floor and once directly. Otherwise it uses no MSAA and doubles both target dimensions. A two-level bloom and the grade follow. Layer 1 is seen only by the main camera and layer 2 only by the mirror, which is how a reflection can differ from its owner.

The scene shaders end in `safe()`. The post-processing passes in `src/view/optics.ts` (`BRIGHT`, `BLUR`, `GRADE`) do not, so they rely on finite inputs from the targets. A single invalid pixel in the half-float target spreads through the bloom into a large black and white blot. Keep the inputs of `pow` positive and the edges of `smoothstep` in rising order.

The static scene adds the two baked light groups from `docs/bake.md`. The `hall` group is scaled per fixture by distance along the corridor, which approximates switching single lamps. Inside the cabin the `hall` light fades as the doors close. Characters, doors and the control panel read the six-sided light field on the processor each frame.

Live light sits on top: a warm lamp in the cabin throws a beam through the door gap, and the characters cast its shadow, and the shadow of the nearest fixture, by projecting their outline. Highlights from the fixtures and the cabin lamp are computed live. Lightning adds a short cool flash from the end window.

The floor mixes a sharp planar reflection in the puddles with a vertically stretched, blurred one on damp tiles. Up to 16 ripples from steps and drips bend the reflection. The water rises a little on every floor.

## Sound

Sound starts on the first press. `?mute` or `localStorage.setItem('floodline.audio', '{"muted":true}')` keeps it off. Sounds from the corridor pass through a low-pass filter that closes with the doors. Each clip is scaled toward the same loudness when it loads, because the recordings differ by more than 40 dB. Some clips begin with silence, so playback starts later in them.

## Hosting

Open Web Arcade serves the build from a subfolder inside a sandboxed frame. The top left corner stays clear for its menu chip. Scores go to the `rescue` board whenever the elevator leaves a floor with a better score, and at the end of a run. Runs with `?debug` or `?autoplay` send nothing.

## Measured

At 1280 x 720 both targets ran at full size with 4x MSAA, about 100 draw calls and 47,000 triangles across the two passes. The build is 57 MB, most of it 2K textures and lossless sprites, which is why the budget is 80 MB. The thirteen lit materials in `world.glb` have base colour, normal and roughness maps at 1K or 2K. The two emissive lamp materials have colour only. `?debug` exposes `window.floodline`, and `?autoplay` plays by itself for measurements.
