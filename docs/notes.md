# Notes

What the code cannot say by itself: reasons, measured numbers and traps. One heading per part of the game.

## Loop

The rules run 60 steps a second. A frame draws between the last two steps, so movement stays smooth on a 144 Hz screen. After a stall the loop catches up by at most a tenth of a second instead of running many steps at once.

## Rules

Chance comes from the seed handed to `createWorld`. The same seed and the same presses give the same run, which makes replays and the tests possible.

A ride has 18 stops and 12 residents. It starts on floor 19 and every stop is exactly one floor lower, down to floor 2. The last ride ends on the ground floor, shown as G. The first four stops are fixed so that a new player meets a resident, an obvious mimic, another resident and a subtler mimic. The rest are shuffled in two halves. Residents are drawn from a shuffled bag, so all eight appear before one repeats.

Each character walks at the speed its clip was captured at, times 1.05 on the first floor rising to 1.2 on the last. A mimic that switches to its creep slows to at most 1.35 times the creep's own speed. The starting point is chosen so the walk takes 5.6 s early on and 4.4 s later, but never farther than 11 m. A mimic gives itself away 2.8 s before the sill on the first floor and 1.5 s on the last, clamped to between 2 and 5.5 m. The doors take 0.32 s to shut, but the outcome is decided at the moment of the press: whoever has not crossed the sill, 0.3 m outside, stays outside.

When nobody is left to come, the doors shut by themselves after 1.1 s, or after 4 s on an empty floor. A monster shut out rushes the doors and pounds. A resident shut out close by walks up and knocks. Both stop in front of a door window. The elevator waits for that, at most 4 s.

| Tell | What the player sees |
| --- | --- |
| `twist` | the face and body turn, the arms lengthen and the walk becomes a creep |
| `neck` | the head leans in the dark, then snaps sideways |
| `stretch` | the spine, neck and arms grow long |
| `eyes` | red eyes in the silhouette, then brief flashes of the true face |
| `mirror` | the body looks human, the reflection in the water is the stalker in red |
| `hollow` | no reflection, and the feet drift off the floor |
| `stalker` | the stalker runs behind a fleeing resident, 1.8 s to 1.3 s behind |

The two water tells show from the start and trigger no sound, flicker or screen effect, so only the water gives them away.

On the ground floor up to seven saved residents walk out past the camera in single file, different people first and the quickest in front so that nobody catches up. The tally follows once the last of them is 4 m out, after 12 s, or on a press.

A retry replays the floor where the player died and takes back anyone who boarded on that attempt.

## Characters

`docs/people.md` describes where the bodies and the motion come from. `src/generated/people.json` holds each clip's length, ground speed and the phases where a foot lands. The simulation turns distance travelled into clip cycles, so feet stay planted at any speed, and emits a step at each landing.

Every locomotion clip starts on the left foot, so one phase drives all of them and a change of gait keeps the same foot down. `src/view/blend.ts` eases weights toward the wanted clip and keeps their sum at one, which survives a change in the middle of a blend.

The tells bend the skeleton after the mixer has posed it. The mixer skips writing a value that did not change, so `src/view/rig.ts` keeps the animated pose aside and restores it before each update. Without that, the bends would add up frame after frame.

A boarding resident walks past the camera to the side and fades only in the last half metre, behind the usual view. Characters stay dark silhouettes for about the first second and a half, until the corridor lamps come on.

`?sprites` swaps in the flat cast of the first version for comparison.

## Camera

The camera rests at (0.16, 1.32, 1.5) with a 55 degree view, a little closer than the bake preview so that faces read. From the third floor on, each floor shifts it a little sideways and in height, so the corridor shows parallax. It glides forward as the doors open and then holds still, because endless slow drift makes fine edges crawl. When a mimic shows itself it pushes in and widens slightly, which deepens the corridor behind the figure. The title and the tally use off-centre views from the doorway, and for the walk out it cuts to a view from inside the lobby. All movement is eased and comes to a full stop. Shakes use smooth noise and end completely.

## Rendering

`src/view/optics.ts` draws the scene twice into half-float targets at full drawing-buffer size with 4x MSAA when the device supports it for both formats: once mirrored in the floor and once directly. Otherwise it uses no MSAA and doubles both target dimensions. A five-level bloom, screen-space light shafts from the far end, the grade, SMAA and finally film grain follow. Layer 1 is seen only by the main camera, layer 2 only by the mirror, layer 3 by the shadow cameras and layer 4 holds the floor.

The scene shaders end in `safe()`. The post-processing passes in `src/view/post.ts` do not, so they rely on finite inputs from the targets. A single invalid pixel in the half-float target spreads through the bloom into a large black and white blot. Keep the inputs of `pow` positive and the edges of `smoothstep` in rising order.

The static scene adds the two baked light groups from `docs/bake.md`. The `hall` group is scaled per fixture by distance along the corridor, which approximates switching single lamps. Inside the cabin the `hall` light fades as the doors close. Characters read the six-sided light field at knee and head height each frame. Doors and the control panel read it too.

Live light sits on top. A warm lamp in the cabin throws a beam through the door gap, and a second light follows the nearest figure from above. Both cast shadows from 1024 pixel depth maps that hold only the characters. A soft contact shadow sits under each one.

The floor mixes a sharp planar reflection in the puddles with blurred, vertically stretched copies of it on damp tiles. Up to 16 ripples from steps and drips bend the reflection, and steps throw droplets. The water rises a little on every floor.

The lobby loads in the background after the game starts. The view dips briefly on the last ride down to hide the swap. If the lobby fails to load, the ending plays in the corridor.

## Shimmer

What caused crawling edges in the first version and what replaced it:

- A constant high-frequency camera hum and random shake. The camera now holds still and shakes smoothly.
- Lens distortion and colour fringing, which resampled every pixel. Fringing appears only in a jumpscare.
- Per-pixel noise in the blurred floor reflection. Blurred copies of the reflection replace it.
- Fine procedural patterns and sharp highlights. Patterns fade out when they get smaller than a pixel (`resolved`), and roughness rises where normals vary (`steady`).
- One-pixel dust motes, scanlines on the display and coplanar faces on the doors.

`tools/shimmer.ts` measures how often a pixel reverses brightness between frames.

## Sound

Sound starts on the first press. `?mute` or `localStorage.setItem('floodline.audio', '{"muted":true}')` keeps it off. Sounds from the corridor pass through a low-pass filter that closes with the doors. Each clip is scaled toward the same loudness when it loads, because the recordings differ by more than 40 dB. Some clips begin with silence, so playback starts later in them. A clip that fails to load is skipped. Footsteps follow the landings in each clip and knocks follow the hits in the knock clip.

## Hosting

Open Web Arcade serves the build from a subfolder inside a sandboxed frame. The top left corner stays clear for its menu chip. Scores go to the `rescue` board whenever the elevator leaves a floor with a better score, and at the end of a run. Runs with `?debug` or `?autoplay` send nothing.

## Measured

`?debug` exposes `window.floodline`, and `?autoplay` plays by itself for measurements. `?clean` hides the overlay.

At 1280 x 720 both targets ran at full size with 4x MSAA. The lobby at the end, the heaviest view, took about 100 draw calls and 440,000 triangles across all passes. The corridor with two figures took about 130 draw calls and 145,000 triangles. Frame rate on a real graphics card has not been measured.

Every character material has base colour, normal and roughness maps at 1024 pixels. In the running game, `tools/gait.ts` measured 0.2 to 1.2 cm of toe travel per walk cycle while a foot was down.

Share of pixels that flicker, measured by `tools/shimmer.ts` at 1280 x 720 without grain:

| Moment | First version | Now |
| --- | --- | --- |
| Title | 0.69% | 0.03% |
| Just after the first doors open | 0.88% | 0.39% |
| Empty corridor | 0.76% | 0.01% |
| Behind closed doors | 0.71% | 0.05% |

The build is about 83 MB: two baked sets of about 26 MB each, 13 MB of characters and 18 MB of the old sprites. The budget is 110 MB to hold them.
