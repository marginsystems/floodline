# Floodline

[Play on Open Web Arcade](https://openwebarcade.com/games/floodline)

[![Listed on Open Web Arcade](https://openwebarcade.com/badge.svg)](https://openwebarcade.com/games/floodline)

A one-button horror game in the browser. A storm has flooded Marrow House and you work the last elevator, riding down from floor 15, one floor at a time. On each floor the doors open and one to three visitors walk out of the dark. Wait, and they step inside. Press, and the doors shut in their face.

![A resident walking toward the elevator](docs/cover.jpg)

## Play

| Input | Action |
| --- | --- |
| Space, Enter, click or tap | Close the doors |
| Gamepad A | Close the doors |
| P or Esc | Pause |
| M | Sound on or off |

Fourteen residents are waiting, and each one walks in their own way. The others only look like people, and you have to spot them before they change. A notice on screen lists the four signs: glowing eyes, a red pin on the chest, a tilted head, and a wrong or missing reflection. Only some floors have a puddle, and most puddles show nothing unusual. Once one of them transforms, it is too late. An impostor can walk anywhere in a group, and whoever walks behind it cannot be saved. Some visitors stop halfway and look back, and not all of them are people. When a resident comes running, something is behind them, and when the power fails it may come alone. On the ground floor everyone you saved walks out into the morning.

Each resident saved is worth 100 points and each thing kept out 50. Right calls on floors in a row add a streak bonus of up to 40 a floor. Reaching the ground floor adds 500, and saving everyone you could reach adds 500 more. Every retry costs 300. The end screen gives your shift a rank from E to S. Contains a jumpscare and flashing lights.

## Run

```sh
npm ci
npm run dev
```

`npm run check` runs the type checks, lint, tests and the build. `npm run build` writes a static site to `dist/`. `npm run play` then plays that build inside a sandboxed frame, the way Open Web Arcade serves it.

## Inside

The cabin, corridor and lobby are modelled in code and lit in Blender Cycles. Two light groups are baked separately so the corridor lamps can flicker, and a grid of six-sided light probes lights the characters as they walk. The characters come from Microsoft Rocketbox and move with motion capture from Rocketbox and 100STYLE. Puddles on some floors carry a live planar reflection with ripples, and characters cast live shadows. See [docs/notes.md](docs/notes.md), [docs/people.md](docs/people.md), [docs/bake.md](docs/bake.md) and [ASSETS.md](ASSETS.md).

The code is under the [MIT license](LICENSE). Assets keep the terms in [ASSETS.md](ASSETS.md).
