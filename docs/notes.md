# Notes

What the code cannot say by itself: reasons, measured numbers and traps. One heading per part of the game.

## Loop

The rules run 60 steps a second. A frame draws between the last two steps, so movement stays smooth on a 144 Hz screen. After a stall the loop catches up by at most a tenth of a second instead of running many steps at once.

## Rules

Chance comes from the seed handed to `createWorld`. The same seed and the same presses give the same run, which makes replays and the tests possible.

A ride has 18 stops and 12 residents. It starts on floor 19 and every stop is exactly one floor lower, down to floor 2. The last ride ends on the ground floor, shown as G. The first four stops are fixed so that a new player meets a resident, a mimic with glowing eyes, another resident and a mimic without a reflection. On both of those floors an unhurried walker comes and a hint names the sign once it is 6.5 m away. The last stop is always a chase. The rest are shuffled in two halves. Residents are drawn from a shuffled bag, so all eight appear before one repeats.

Each character walks at the speed its clip was captured at on the first floor, rising to 1.1 times that on the last. The starting point is chosen so the walk takes 6.6 s early on, 5.6 s later and 7.5 s on the two floors that teach a sign, but never farther than 11 m. The doors take 0.32 s to shut, but the outcome is decided at the moment of the press: whoever has not crossed the sill, 0.3 m outside, stays outside.

A press while the doors are still opening shuts them at once from where they stand.

Three residents and one mimic on each ride hesitate: they slow down, stand for 0.9 to 1.3 s about halfway along, look back and walk on. The mimic is drawn from the `neck`, `stretch` and `mirror` tells. Because both kinds do it, stopping proves nothing. Braking and starting again take 4 m/s², and `arrival` counts the time that costs.

On two late floors the power is out. The lamps stay nearly dark, the cabin beam is stronger and lightning comes every two to four seconds. One of these floors holds a lone stalker that charges after 1.8 s, the other a hesitating resident, so a blackout alone does not say what to do.

When nobody is left to come, the doors shut by themselves after 1.1 s, or after 4 s on an empty floor. A monster shut out rushes the doors and pounds. A resident shut out close by walks up and knocks. Both stop in front of a door window. The elevator waits for that, at most 4 s.

## Signs

The player has to judge a visitor before it transforms. A mimic looks, walks, speaks and glances around like the resident it copies, except for one small sign that shows for the whole approach, more than 4 s. No sound, flicker or screen effect comes with it. Every ride holds all six signs, and the seventh mimic, which follows a resident in, repeats one of the first four. It arrives 3.2 s behind that resident so there is time to look again.

1.2 m before the sill the mimic transforms and lunges the rest of the way in 0.3 s. That is about as long as a person needs to react, so waiting for the transformation almost always loses. A mimic shut out in time transforms outside and rushes the doors, which confirms the call. The death screen names the sign that was missed. The automatic player in `src/sim/pilot.ts` presses before the transformation.

| Tell | What the player sees |
| --- | --- |
| `eyes` | two small red points of light in an otherwise normal face |
| `hollow` | no reflection in the water and no shadow |
| `mirror` | the reflection in the water is the stalker in red |
| `neck` | the head is held tilted to one side |
| `stretch` | the arms hang too long and the body is a little drawn out |
| `drift` | the body glides forward just above the floor without a step or a footstep |
| `stalker` | the stalker runs behind a fleeing resident, 1.8 s to 1.3 s behind, or charges alone in a blackout. In a chase it sets off with the resident from as far as 13.5 m, so it is in view early |

The glow, the tilt, the stretch and the height of the glide shrink from 1.2 times their base on the first floor to 0.9 on the last. The `stretch` sign goes only to residents whose arms hang free, because it cannot be read on someone holding a parcel or keeping both hands in a pocket. The stalker wears no disguise, so chases stay a test of timing. The `creep` clips in the character files are now used only by the stalker in the reflection.

On the ground floor up to seven saved residents walk out past the camera in single file, different people first and the quickest in front so that nobody catches up. The tally follows once the last of them is 4 m out, after 12 s, or on a press.

A retry replays the floor where the player died and takes back anyone who boarded on that attempt.

## Score

A resident is worth 100 points and a monster kept out 50. Each floor cleared without leaving anyone behind lengthens a streak. From the second floor in a row it pays 10 points more per floor, up to 40, which adds 580 over a clean ride. The empty floor neither adds to the streak nor breaks it. Leaving someone behind or a retry ends it, and points already earned stay.

The rank on the end screen is the share of residents saved, less one resident for each retry: S for all twelve without a retry, A from 85%, B from 65%, C from 40%, D for anyone at all and E for nobody.

## Lines

`src/view/lines.ts` holds what visitors say. Only the first visitor on a floor speaks on the way in. On the way in a mimic uses the same lines as the resident it copies, so the words give nothing away. It speaks as a monster only once it has been shut out. Lines sit beside the doorway, or above it on a narrow screen, so that they never cover the water. Lines and points fade on the simulation clock, which keeps them in step when the game is paused.

## Characters

`docs/people.md` describes where the bodies and the motion come from. `src/generated/people.json` holds each clip's length, ground speed and the phases where a foot lands. The simulation turns distance travelled into clip cycles, so feet stay planted at any speed, and emits a step at each landing.

Every locomotion clip starts on the left foot, so one phase drives all of them and a change of gait keeps the same foot down. `src/view/blend.ts` eases weights toward the wanted clip and keeps their sum at one, which survives a change in the middle of a blend.

The tells bend the skeleton after the mixer has posed it. The mixer skips writing a value that did not change, so `src/view/rig.ts` keeps the animated pose aside and restores it before each update. Without that, the bends would add up frame after frame.

A boarding resident walks past the camera to the side and fades only in the last half metre, behind the usual view. Characters stay dark silhouettes for about the first second, until the corridor lamps come on.

Runners lean forward and glance back over the shoulder on the stalker's side. The turn is shared between the chest, neck and head, and is smaller for the old man so that his cane stays near the floor. The stalker leans further and reaches out while it runs.

On the title screen the stalker waits 8 m down the corridor against the window, with the far lamps dimmed. It fades when the ride starts.

`?sprites` swaps in the flat cast of the first version for comparison.

## Camera

The camera rests at (0.16, 1.32, 1.5) with a 55 degree view, a little closer than the bake preview so that faces read. From the third floor on, each floor shifts it a little sideways and in height, so the corridor shows parallax. It glides forward as the doors open and then holds still, because endless slow drift makes fine edges crawl. When a mimic shows itself it pushes in and widens slightly, which deepens the corridor behind the figure. The title and the tally use off-centre views from the doorway, and for the walk out it cuts to a view from inside the lobby. All movement is eased and comes to a full stop. Shakes use smooth noise and end completely.

## Rendering

`src/view/optics.ts` draws the scene twice into half-float targets at full drawing-buffer size with 4x MSAA when the device supports it for both formats: once mirrored in the floor and once directly. Otherwise it uses no MSAA and doubles both target dimensions. A five-level bloom, screen-space light shafts from the far end, the grade, SMAA and finally film grain follow. Layer 1 is seen only by the main camera, layer 2 only by the mirror, layer 3 by the shadow cameras and layer 4 holds the floor.

The scene shaders end in `safe()`. The post-processing passes in `src/view/post.ts` do not, so they rely on finite inputs from the targets. A single invalid pixel in the half-float target spreads through the bloom into a large black and white blot. Keep the inputs of `pow` positive and the edges of `smoothstep` in rising order.

The static scene adds the two baked light groups from `docs/bake.md`. The `hall` group is scaled per fixture by distance along the corridor, which approximates switching single lamps. Inside the cabin the `hall` light fades as the doors close. Characters read the six-sided light field at knee and head height each frame. Doors and the control panel read it too.

Live light sits on top. A warm lamp in the cabin throws a beam through the door gap, and a second light follows the nearest figure from above. Both cast shadows from 1024 pixel depth maps that hold only the characters. Each character has a wide, faint contact shadow under the body and a tighter one under each foot that widens and fades as the foot lifts.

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

Thunder follows each lightning flash after 0.25 to 1.85 s, sooner and louder for a nearer strike. Dark floors, blackouts and the last stop call a strike about a second after arrival. A low drone of detuned oscillators grows and opens up as the ride goes down, and stops on the ground floor.

## Hosting

Open Web Arcade serves the build from a subfolder inside a sandboxed frame. The top left corner stays clear for its menu chip. Scores go to the `rescue` board whenever the elevator leaves a floor with a better score, and at the end of a run. Runs with `?debug` or `?autoplay` send nothing.

## Measured

`?debug` exposes `window.floodline`, and `?autoplay` plays by itself for measurements. `?clean` hides the overlay.

`tools/film.ts` films from the gameplay camera with the overlay on. It lays the page out 720 pixels high and scales up, so the text stays readable in a feed, and it steps the overlay's animations by hand so they match the film's clock.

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
