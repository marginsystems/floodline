# Floodline, for agents

A one-button horror game. The player stands in an elevator with a fixed camera and rides down a storm-hit tower. Residents and things that imitate them walk out of the dark. Doing nothing lets them in; one press shuts the doors. Three.js, Vite, strict TypeScript, no framework. Read this file first, then the notes in `docs` on the part you change.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | the game on a local address |
| `npm run check` | types, lint, file rules, unused code, copied code, format, tests, build and its size. It passes before every pull request, and CI runs the same command |
| `npm run format` | puts every file in shape |
| `node --test test/world.test.ts` | one test file |
| `npm run build && node tools/capture.ts shots [flow\|live\|cast\|layers\|end\|phone\|quick]` | muted screenshots of the built game. `bash tools/browser-setup.sh` installs the browser on Linux |
| `npm run build && npm run play` | plays the built game with real input inside a sandboxed frame. `npm run play -- <address>` does the same on a hosted copy |
| `node tools/cut-cast.ts` | cuts the sheets in `art/` into sprites in `public/cast/` (needs ffmpeg) |
| `bash tools/bake/run.sh` | rebuilds and rebakes the scene in Blender Cycles, see `docs/bake.md` |

## Where things are

| Folder | What lives there |
| --- | --- |
| `src/sim` | the rules in fixed steps, 60 a second. `route.ts` plans the floors, `world.ts` runs them. No Three.js, no DOM, no clock, no `Math.random` |
| `src/view` | scene, light, water, characters and the overlay. It reads the simulation and never changes it |
| `src/input.ts`, `src/loop.ts`, `src/audio.ts`, `src/main.ts` | the one button, the clock, sound, and what ties the parts together |
| `src/arcade.ts` | sends scores to the Open Web Arcade leaderboard |
| `src/debug.ts` | staging helpers behind `?debug`, used by `tools/capture.ts` |
| `src/generated` | written by `tools/cut-cast.ts` |
| `art` | the generated source sheets of the cast |
| `public` | baked scene, sprites and sound |
| `test` | one test file per part, named after it |
| `tools` | the checks, asset makers and the capture tool. `tools/bake` is Blender Python |

## Code

- Strict TypeScript only, for the game, its tests and its tools. The only exception is Python that has to run inside Blender.
- No `any`, no `@ts-` comment, no `eslint-disable`. Use `unknown` and narrow it when you cannot know.
- A shape used in two files, or with more than three fields, is one named type in one place. Import it with `import type`.
- No comments in the code. A reason, a measured number or a trap goes into `docs`.
- A file has at most 1,000 lines, tests and tools included. Split it by what its parts do. Only what a tool writes, in a `generated/` folder, may be longer.
- Never weaken a check or add an exception to get a change through.
- Look for an existing helper before you write one.
- A bug fix brings a test that fails without it.

## What must not change by accident

- One button. The camera stays fixed apart from small shakes.
- The same seed and the same presses give the same run. Every route can be won with everyone aboard, and every mimic shows itself more than a second before the doors. `test/world.test.ts` checks it.
- Water covers the walking lane, because two tells live in the reflection. `test/field.test.ts` checks it.
- The light in `public/bake` matches `tools/bake`. After changing geometry or lights there, rebake.
- The game runs from a subfolder in a sandboxed frame without its own origin. Keep every path relative and load nothing from other hosts.
- The budget in `tools/build-budget.json`. Raise it only with a reason in the pull request.

## Playtests

Start muted: open `?mute` or set `localStorage['floodline.audio']` to `{"muted":true}` before load. Check the built game in motion at its real size.

## Pull requests

Every change goes on a branch and through a small pull request. Say in plain words what changed for the player and how it was checked.
