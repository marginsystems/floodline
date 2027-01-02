# Floodline, for agents

A horror game with two buttons, open and close. The player stands in an elevator and rides down a storm-hit tower one floor at a time. Residents and things that imitate them walk out of the dark. Doing nothing lets them in; the close button shuts the doors, the open button calls a monster in. Three.js, Vite, strict TypeScript, no framework. Read this file first, then the notes in `docs` on the part you change.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | the game on a local address |
| `npm run check` | types, lint, file rules, unused code, copied code, format, tests, build and its size. It passes before every pull request, and CI runs the same command |
| `npm run format` | puts every file in shape |
| `node --test test/world.test.ts` | one test file |
| `npm run build && node tools/capture.ts shots [flow,snag,panel,descent,cast,faces,moods,tells,layers,polish,end,phone,quick] [1280x720]` | muted screenshots of the built game. `bash tools/browser-setup.sh` installs the browser on Linux |
| `node tools/ride.ts` | plays a whole ride of the built game and captures every floor |
| `node tools/gait.ts shots/gait [all\|clerk,nurse] [walk\|run]` | frame strips of each walk and the drift of planted feet |
| `npm run build && node tools/assail.ts shots/assail [snap,pry,scare] [793x446] [nurse,guard]` | frame by frame: a monster snapping to the doors, prying them open, and the jump scare from all four sides |
| `npm run build && node tools/look.ts shots/look [all\|courier,nurse] [front,side,hands,low,legs] [walk\|run]` | eight pictures of one stride for each character, from close up |
| `node tools/walks.ts <folder>` | turns Kimodo takes into the walks and runs of `src/generated/walks.json`, see `docs/people.md` |
| `node tools/moves.ts <folder>` | turns Kimodo takes into the clips of `src/generated/moves.json`, see `docs/people.md` |
| `node tools/listen.ts shots/listen [caught,pry]` | records all eleven scenes with sound, or only the named ones, prints how loud each gets and fails when one clips or drowns the jump scare (needs ffmpeg) |
| `node tools/fit.ts` | opens the built game at the window sizes it is played at and fails when parts of the overlay cover each other or leave the window |
| `node tools/shimmer.ts` | measures flicker between frames and writes a heat map |
| `node tools/film.ts` | films the trailer in `tools/script.ts`, with its captions and the game's sound (needs ffmpeg) |
| `npm run build && npm run play` | plays the built game with real input inside a sandboxed frame. `npm run play -- <address>` does the same on a hosted copy |
| `bash tools/people/run.sh` | rebuilds the characters and their motion, see `docs/people.md` |
| `python tools/people/faces.py` | repaints the monster faces from the finished characters, without Blender. Run `tools/phone.ts` after it |
| `node tools/cut-cast.ts` | cuts the old sprite sheets in `art/` into `public/cast/` (needs ffmpeg) |
| `node tools/phone.ts` | writes the lighter pictures for phones into `public/phone` (needs ffmpeg). Run it after a change to `public/bake`, `public/lobby` or `public/people` |
| `bash tools/bake/run.sh` | rebuilds and rebakes the scene in Blender Cycles, see `docs/bake.md` |

## Where things are

| Folder | What lives there |
| --- | --- |
| `src/sim` | the rules in fixed steps, 60 a second. `route.ts` plans the floors, `world.ts` runs them, `descent.ts` times the ride between them, `sides.ts` sends some visitors through a side door, `assail.ts` times a monster at the doors, `panel.ts` holds the two door buttons and the monster that swaps them, `pilot.ts` plays by itself, `score.ts` counts points and ranks. No Three.js, no DOM, no clock, no `Math.random` |
| `src/view` | scene, light, water, characters and the overlay. It reads the simulation and never changes it |
| `src/view/stage.ts`, `camera.ts`, `moods.ts` | what happens on screen for each event, the camera and the look of each floor |
| `src/view/decor.ts` | wallpaper, paint, door colours and the two blood trails, chosen by the stop's index |
| `src/view/rooms.ts` | the two side doors of the corridor, cut out of the baked mesh and hung on hinges |
| `src/view/cabin.ts`, `panel.ts` | the doors and the elevator panel: display, floor buttons, door buttons |
| `src/view/doors.ts`, `glyphs.ts` | the two door buttons of the overlay and the arrows they share with the panel |
| `src/view/storey.ts`, `levels.ts`, `shaft.ts` | the floors that slide past during the ride and the wall between them |
| `src/view/actors.ts`, `rig.ts`, `skin.ts`, `blend.ts` | the characters: tells, skeleton, shading and clip blending |
| `src/view/mask.ts`, `fangs.ts` | what makes each monster's face its own: eye glow, head shape, jaw and teeth |
| `src/view/assault.ts`, `pry.ts`, `reach.ts`, `glass.ts`, `handprint.ts` | monsters at the doors: where the hands land, how the arms get there, forcing the doors open, blood and cracks on the windows |
| `src/view/walks.ts` | the walks and runs made with Kimodo, put on every skeleton while loading |
| `src/view/parcel.ts`, `wrap.ts` | the courier's box and how hands hold it, the hoodie's pocket |
| `src/view/moves.ts`, `bones.ts` | the three motions made with Kimodo, put on every skeleton while loading |
| `src/view/snag.ts` | the one ride that gets stuck: cabin light, the figure in the window, where the camera looks |
| `src/view/optics.ts`, `post.ts`, `shadows.ts` | render targets, anti-aliasing, grade and live shadows |
| `src/view/warm.ts` | hands pictures, shaders and geometry to the graphics card before they are first seen |
| `src/view/hud.ts`, `caption.ts`, `lines.ts`, `signs.ts` | the overlay, its messages, what visitors say and the signs on the notice |
| `src/input.ts`, `src/loop.ts`, `src/audio.ts`, `src/main.ts` | the two buttons, the clock, sound, and what ties the parts together |
| `src/arcade.ts` | sends scores to the Open Web Arcade leaderboard |
| `src/phone.ts` | which device is a phone and which files it loads, see Phones in `docs/notes.md` |
| `src/debug.ts` | staging helpers behind `?debug`, used by `tools/capture.ts` |
| `src/generated` | written by `tools/people`, `tools/cut-cast.ts`, `tools/moves.ts` and `tools/walks.ts` |
| `art`, `public/cast`, `src/view/sprite.ts` | the first, flat cast, kept for comparison behind `?sprites` |
| `public` | the corridor (`bake`), the lobby (`lobby`), characters (`people`), their lighter copies (`phone`) and sound |
| `test` | one test file per part, named after it |
| `tools` | the checks, asset makers and the capture tool. `tools/bake` and `tools/people` are Python |

## Code

- Strict TypeScript only, for the game, its tests and its tools. The only exception is the Python that bakes light and prepares characters in `tools/bake` and `tools/people`.
- No `any`, no `@ts-` comment, no `eslint-disable`. Use `unknown` and narrow it when you cannot know.
- A shape used in two files, or with more than three fields, is one named type in one place. Import it with `import type`.
- No comments in the code. A reason, a measured number or a trap goes into `docs`.
- A file has at most 1,000 lines, tests and tools included. Split it by what its parts do. Only what a tool writes, in a `generated/` folder, may be longer.
- Never weaken a check or add an exception to get a change through.
- Look for an existing helper before you write one.
- A bug fix brings a test that fails without it.

## What must not change by accident

- Two buttons, left and right, and nothing else to press. Close is on the right and open on the left, except while a mimic has swapped them. Both icons always have the same colour and brightness, on the panel and in the overlay, apart from the short flash of the one just pressed. The camera stays in the cabin and moves only slowly, apart from short shakes.
- Each stop is exactly one floor below the last, and the ride ends on the ground floor.
- The ride between two floors is always seen happening: through the door windows the floor just left slides up and the next one rises from below. The lobby does the same when it has loaded in time. The elevator never changes floors behind a cut or a fade. `test/descent.test.ts` checks the motion and the size of the windows.
- The same seed and the same presses give the same run. A mimic can stand anywhere in a group, and residents behind it cannot be saved. Every route can be won with everyone aboard who walks ahead of any mimic, and every mimic shows its one small sign for more than 4 s and transforms less than 0.4 s before it gets in. Nothing else may give a mimic away early. `test/world.test.ts` checks the timing.
- Nobody appears out of nothing. A visitor is hidden by the dark at the far end or by a wall, and never fades in. The far end stays black outside of lightning, and residents and mimics use the side doors at the same rate. `test/sides.test.ts` checks it.
- Two floors a ride swap the buttons, midway through the mimic's walk and more than 1.8 s before it changes. The lamps blink the same way on harmless floors, so a blink proves nothing. The mimic's own sign shows for the same 4 s and more as on any other floor. `test/panel.test.ts` checks it.
- The press on close decides. Whoever is outside then stays outside, also when the doors are forced open for a moment. `test/assail.test.ts` checks it.
- Only some floors have a puddle, and it lies across the walking lane. Reflection signs appear only there and at most twice a ride. `test/field.test.ts` and `test/world.test.ts` check it.
- Characters move at the speed their clips were captured at, within about 25 percent. Playback follows distance travelled.
- The light in `public/bake` and `public/lobby` matches `tools/bake`. After changing geometry or lights there, rebake.
- The game runs from a subfolder in a sandboxed frame without its own origin. Keep every path relative and load nothing from other hosts.
- The budget in `tools/build-budget.json`. Raise it only with a reason in the pull request.

## Playtests

Start muted: open `?mute` or set `localStorage['floodline.audio']` to `{"muted":true}` before load. Check the built game in motion at its real size.

## Pull requests

Every change goes on a branch and through a small pull request. Say in plain words what changed for the player and how it was checked.
