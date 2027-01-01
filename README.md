# Floodline

[Play on Open Web Arcade](https://openwebarcade.com/games/floodline)

[![Listed on Open Web Arcade](https://openwebarcade.com/badge.svg)](https://openwebarcade.com/games/floodline)

A one-button horror game in the browser. A storm has flooded Marrow House and you work the last elevator, riding down from floor 31. On each floor the doors open and someone walks out of the dark. Wait, and they step inside. Press, and the doors shut in their face.

![A resident walking toward the elevator](docs/cover.jpg)

## Play

| Input | Action |
| --- | --- |
| Space, Enter, click or tap | Close the doors |
| Gamepad A | Close the doors |
| P or Esc | Pause |
| M | Sound on or off |

Twelve residents are waiting. The others only look like people. Watch for a body that changes shape, a neck that bends too far, limbs that stretch, eyes that burn in the dark, and reflections in the water that do not match. When a resident comes running, something is behind them.

Each resident saved is worth 100 points and each thing kept out 50. Reaching the ground floor adds 500, and saving everyone adds 500 more. Every retry costs 300. Contains a jumpscare and flashing lights.

## Run

```sh
npm ci
npm run dev
```

`npm run check` runs the type checks, lint, tests and the build. `npm run build` writes a static site to `dist/`. `npm run play` then plays that build inside a sandboxed frame, the way Open Web Arcade serves it.

## Inside

The cabin and corridor are modelled in code and lit in Blender Cycles. Two light groups are baked separately so the corridor lamps can flicker, and a grid of 1,020 six-sided light probes lights the characters as they walk. Puddles carry a live planar reflection with ripples. See [docs/notes.md](docs/notes.md), [docs/bake.md](docs/bake.md) and [ASSETS.md](ASSETS.md).

The code is under the [MIT license](LICENSE). Assets keep the terms in [ASSETS.md](ASSETS.md).
