# People

Nine rigged and animated characters: eight residents and the stalker. The models and images are in `public/people/`, their measurements in `src/generated/people.json`. `docs/people.jpg` shows the cast mid-walk.

![The cast mid-walk](people.jpg)

## Rebuild

Run on a Linux machine with 8 cores. The scripts need `curl`, `sudo apt-get` for a few system libraries, and network access to GitHub and Zenodo.

```sh
bash tools/people/run.sh                # the whole cast, portraits, contact sheet and verification
bash tools/people/run.sh clerk nurse    # only these characters
```

Outputs land in `public/people/`, `src/generated/people.json`, `docs/people.jpg` and `work/people/<id>.json`, which holds the source and measurements of every clip. A partial rebuild keeps the other entries of `people.json`. It redraws the contact sheet only when the renders of all nine characters are in `work/people/`.

`PEOPLE_CACHE` moves the download cache (default `/tmp/people-cache`). `PEOPLE_JOBS` sets how many characters build at once (default 5). `PEOPLE_OUT`, `PEOPLE_JSON`, `PEOPLE_SHEET` and `PEOPLE_WORK` redirect the outputs. Zenodo often answers with HTTP 429; the downloader waits and tries again.

| Script in `tools/people/` | Purpose |
| --- | --- |
| `run.sh` | Runs `tools/bake/setup.sh`, the build, the monster faces, the renders and verification |
| `fetch.py` | Downloads Rocketbox files at a pinned commit and single 100STYLE takes by HTTP range requests |
| `source.py` | Reads FBX avatars and animations through Blender and parses BVH takes |
| `kin.py`, `rig.py`, `body.py` | Rotation maths, the skeleton, two-bone IK and the skinned body |
| `motion.py`, `feet.py` | Retargeting, loop search, loop closing, foot planting and drift measurement |
| `pose.py`, `hands.py`, `clips.py` | Pose edits, finger poses and the shared makers of gaits, idles, knocks and lunges |
| `model.py`, `props.py`, `carry.py`, `tailor.py` | Prop modelling, grips and carrying poses, the hoodie pocket |
| `acts.py`, `acts_carry.py`, `acts_free.py` | The six clips of each resident |
| `stalker.py`, `stalker_body.py`, `stalker_look.py` | The stalker's clips, proportions, skin, hair and rags |
| `face.py`, `look.py`, `tex.py` | Morph targets and materials |
| `faces.py`, `shipped.py` | The monster faces, painted from the finished files, without Blender |
| `mesh.py`, `glb.py`, `export.py` | The GLB writer and the measurements |
| `cast.py`, `build.py` | The cast list and the build driver |
| `render.py` | Cycles portraits and the contact sheet, rendered from the exported files |
| `verify.py` | Reads the exported files and checks names, sizes, seams, speeds and foot contact |

## Cast

| Id | Rocketbox avatar | Height | Prop | GLB | Walk |
| --- | --- | --- | --- | --- | --- |
| `nurse` | `Professions/Medical_Female_01` | 1.74 m | clipboard | 1.29 MB | Brisk, purposeful, clipboard held against her chest with the left hand |
| `clerk` | `Professions/Business_Male_02` | 1.82 m | briefcase | 1.32 MB | Tired commuter, briefcase in the right hand, leaning away from the weight |
| `elder` | `Adults/Male_Adult_03` | 1.81 m | cane | 1.93 MB | Slow and stooped, cane in the right hand that plants with the left foot |
| `guard` | `Professions/Security_Male_01` | 1.83 m | none | 1.11 MB | Heavy, wide, authoritative stride |
| `hoodie` | `Adults/Male_Adult_18` | 1.81 m | none | 0.87 MB | Slouched, both hands in the front pocket |
| `courier` | `Professions/Delivery_Male_01` | 1.81 m | parcel | 1.32 MB | Hurried, parcel in both hands in front of the body |
| `lady` | `Adults/Female_Adult_14` | 1.74 m | handbag | 1.99 MB | Composed, slight hip sway, handbag in the left hand |
| `worker` | `Professions/Construction_Male_02` | 1.84 m | none | 0.91 MB | Limping on the right leg, right hand on the ribs |
| `stalker` | `Adults/Male_Adult_14` | 2.05 m | none | 1.64 MB | Gaunt creature with long limbs and neck, wet grey skin and rags |

## Files

- `<id>.glb`: one character with its meshes, skin and six clips. All files in `public/people/` take 13.1 MB.
- `<id>_dread.webp`: 1024x1024 monster version of the head's base colour for every character, with the same UVs, see Monster faces. Load it with `flipY = false` and `colorSpace = SRGBColorSpace` before assigning it to `<id>_head`. Alpha is the skin's own light: 1 is none, 0.5 is full.
- `<id>_face.webp`: 192x240 portrait for the end screen.
- `LICENSE-rocketbox.txt`: the MIT licence of Rocketbox.

## Models

Coordinates are Three.js metres with Y up. Characters face +Z, stand on y = 0 and are centred on x = 0, z = 0.

The root node `Armature` has no transform. Every bone has an identity rotation in the rest pose, so bone axes equal model axes: +X is the character's left, +Y is up and +Z is forward. A positive rotation about X tips the spine or head forward. The rest pose is an A-pose.

The 53 bones are `Hips`, `Spine`, `Spine1`, `Spine2`, `Neck`, `Head`, `Jaw`, then `Shoulder`, `Arm`, `ForeArm`, `Hand`, `UpLeg`, `Leg`, `Foot` and `ToeBase` with a `Left` or `Right` prefix, and three joints per finger named like `LeftHandIndex1`. Thighs hang from `Hips` and shoulders from `Spine2`. The weights of the other Rocketbox face bones went to `Head` and `Jaw`. `Jaw` is not animated; the mouth moves through morph targets.

Each material is its own skinned mesh with the same name: `<id>_body`, `<id>_head`, `<id>_hair` when there are hair cards, and `<id>_prop` when there is a prop. Materials have 1024x1024 WebP base colour, normal and metallic-roughness maps (`EXT_texture_webp`). Roughness comes from the Rocketbox specular maps, lowered toward the feet for a damp look. Hair uses alpha masking. The guard's equipment and the worker's helmet are packed into the body texture. The stalker's hair and rags share `stalker_hair`.

Props are modelled in code and skinned fully to one hand bone. They stay in the hand in every clip. During `knock` the courier carries the parcel under his right arm.

There is no Draco or meshopt compression. Rotations are stored as normalised 16-bit integers, UVs as normalised 16-bit integers, skin weights as bytes and morph targets as sparse accessors, all of which core glTF allows.

### Morph targets

The head has three morph targets: `fear`, `scream` and `blink`. `scream` opens the jaw 28 degrees (36 on the stalker), well past the stock range. `blink` picks the stock eyelid shape and strength that covers the eyeball with the least movement and spreads the stretch over the lid. On `nurse` and `lady` the eyelashes belong to the hair mesh, which carries the same three targets. Set the influence on every mesh that has the name.

## Clips

Clips are sampled at 30 frames a second and play in place. Horizontal travel is removed; vertical bob and sideways sway remain. Every clip except `lunge` loops, with the last key equal to the first. `lunge` ends in a held pose, so play it with `LoopOnce` and `clampWhenFinished`.

The `walk` and `run` in the model files are the older captures. The game replaces them while loading, see Walks and runs. `walk`, `run` and `creep` each hold one stride of two steps and start when the left foot lands. To blend between them, keep their normalised times equal.

`src/generated/people.json` holds for each character:

- `height`: top of the mesh in the rest pose, in metres.
- `sex`: `f` or `m`.
- `eyes`: left and right eye centres in the local space of the `Head` bone.
- `prop`: the name of the carried prop or `null`.
- `clips`: `duration` in seconds. For locomotion, `speed` is the ground speed in m/s at which planted feet stay still, so set `timeScale` to the wanted speed divided by it. `steps` are the phases (0 to 1) where the left and then the right foot land. For `knock`, `hits` are the phases where the hand strikes.

## How the motion is made

- 100STYLE takes are searched for the straightest stride whose end pose best matches its start. The difference is spread over the loop.
- To reach a target speed, part of the change goes into stride length and the rest into tempo. Several captured gaits are much slower than the game needs. Where stretching would look wrong, the upper body of the 100STYLE take is put on the legs of a Rocketbox walk.
- Contact spans are found from sole height and sole speed. Inside each span the lowest sole points are locked to the ground and the leg follows by IK.
- Idles are 3.5 to 5.5 seconds of a Rocketbox nervous idle whose ends match and whose torso stays mostly forward. Torso twist and arm travel are limited, and glances and breathing are added.
- The hips sink just enough to keep both legs short of straight. The drop follows a smooth curve that always covers what the legs need, so a knee never hits its limit in a single frame.
- On a nearly straight leg the direction of the knee is mostly noise. Every correction used to take that direction over and bend the leg into it, which swung the knee sideways for one frame. `knee_side()` averages the direction over neighbouring frames, and a well bent knee counts for more than a straight one.
- A foot counts as planted while its sole is at most 3 cm above the lowest point of the walk, 5 cm in a run. A larger value in walks held the nurse's toes down after they had left the floor and straightened the knee.
- Knocks repeat one burst from `knock_door` with a longer, harder stroke. The clip is mirrored when the right hand is occupied.
- Lunges and the stalker's idle are authored in code. The stalker's `walk` and `creep` are the same gait.

## Measured results

Speeds are in m/s. Captured speed is that of the source after scaling to the character's legs. Drift and slide are in millimetres and give the largest horizontal travel of the planted sole within one contact. Drift is measured by the build over its own contact spans. Slide is measured independently by `verify.py` on the skinned vertices of the exported file, whenever a sole vertex is within 2 mm of the floor. Frame numbers refer to the 60 fps BVH take.

| Id | Clip | Source | Length | Speed | Captured speed | Steps | Drift | Slide |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nurse` | `creep` | Rocketbox `f_walk_neutral` + upper body of 100STYLE `Zombie_FW` | 1.27 s | 1.21 | 1.29 | 0, 0.474 | 1.8 | 1.5 |
| `clerk` | `creep` | 100STYLE `Stiff_FW` (frames 793 to 859) | 0.93 s | 1.16 | 0.69 | 0, 0.5 | 0.5 | 1.5 |
| `elder` | `creep` | 100STYLE `Morris_FW` (frames 652 to 726) | 1.20 s | 1.31 | 1.25 | 0, 0.5 | 0.6 | 0.3 |
| `guard` | `creep` | Rocketbox `m_walk_fast_01` + upper body of 100STYLE `Robot_FW` | 1.17 s | 1.25 | 1.50 | 0, 0.486 | 2.1 | 3.4 |
| `hoodie` | `creep` | 100STYLE `BentForward_FW` (frames 599 to 663) | 1.00 s | 1.19 | 0.95 | 0, 0.5 | 0.4 | 0.7 |
| `courier` | `creep` | 100STYLE `DragRightLeg_FW` (frames 871 to 953) | 0.97 s | 1.09 | 0.52 | 0, 0.517 | 0.9 | 1.4 |
| `lady` | `creep` | Rocketbox `f_walk_neutral_01` + upper body of 100STYLE `LeanBack_FW` | 1.23 s | 1.15 | 1.21 | 0, 0.486 | 0.4 | 2.8 |
| `worker` | `creep` | Rocketbox `m_walk_drunk` | 1.03 s | 1.21 | 0.79 | 0, 0.484 | 1.3 | 1.9 |
| `stalker` | `creep` | 100STYLE `LimpLeft_FW` (frames 5368 to 5442) | 1.07 s | 1.25 | 0.68 | 0, 0.375 | 0.8 | 2.5 |

Of these clips the worst drift is 2.1 mm and the worst slide 3.4 mm. Feet in `idle` and `knock` are locked in place. No prop entered the legs in any measured clip.

`verify.py` also prints the jolt of every gait in the model files, which the game now uses only for `creep`, the largest change in turning speed of a limb between two frames, and fails a walk above 180 rad/s². Before the knees were steadied the worst walks reached 639 (courier), 456 (elder), 393 (nurse) and 389 (hoodie). After that the worst was 166, and runs reached 147 to 412, mostly as a foot lands. The walks and runs players see are checked by `test/walks.test.ts` instead.

| Id | `idle` | `knock` | `lunge` |
| --- | --- | --- | --- |
| `nurse` | Rocketbox `f_idle_nervous_02`, 3.5 s | Rocketbox `f_knock_door`, 1.9 s, 4 hits | 1.0 s |
| `clerk` | Rocketbox `m_idle_nervous_01`, 4.0 s | Rocketbox `m_knock_door` (mirrored), 2.0 s, 6 hits | 1.0 s |
| `elder` | Rocketbox `m_idle_nervous_01`, 4.5 s | Rocketbox `m_knock_door` (mirrored), 2.3 s, 6 hits | 1.1 s |
| `guard` | Rocketbox `m_idle_nervous_02`, 3.5 s | Rocketbox `m_knock_door`, 2.2 s, 6 hits | 1.0 s |
| `hoodie` | Rocketbox `m_idle_nervous_02`, 3.5 s | Rocketbox `m_knock_door`, 2.3 s, 6 hits | 0.9 s |
| `courier` | Rocketbox `m_idle_nervous_03`, 3.5 s | Rocketbox `m_knock_door` (mirrored), 2.0 s, 6 hits | 1.0 s |
| `lady` | Rocketbox `f_idle_nervous_01`, 3.5 s | Rocketbox `f_knock_door`, 1.9 s, 4 hits | 1.0 s |
| `worker` | Rocketbox `m_idle_nervous_03`, 3.5 s | Rocketbox `m_knock_door` (mirrored), 2.1 s, 6 hits | 1.0 s |
| `stalker` | authored, 5.0 s | Rocketbox `m_knock_door` with an authored arm, 2.1 s, 4 hits | 1.0 s |

Every `lunge` is authored. Characters with a prop keep hold of it and thrust it forward too.

## Monster faces

`tools/people/faces.py` reads `public/people/<id>.glb` and paints `<id>_dread.webp`. It needs numpy, scipy and Pillow, no Blender, and takes about 15 s for all nine: `python tools/people/faces.py [ids]`, then `node tools/phone.ts`. Every pixel of the texture knows its place on the head in metres, so a wound is drawn where it belongs on the face and runs over UV seams.

`build.py` writes no dread texture. `run.sh` paints the faces right after the build, out of the new files and for the same characters, the stalker included, so a rebuild keeps them. `verify.py` fails when one is missing, has the wrong size or looks like another one.

| Id | Story | Teeth |
| --- | --- | --- |
| `nurse` | mouth torn open to the ears, teeth showing in the cheeks, black tears | long uneven fangs |
| `clerk` | both eyes gouged out, blood down the cheeks, a long narrow head | crooked, human |
| `elder` | rotten green skin, the left half gone to the bone, one eye | few, long and broken |
| `guard` | burnt black, embers in the cracks, lips burnt away | two rows, the inner one pointed |
| `hoodie` | drowned, blue, blind white eyes, black veins and water | a comb of needles |
| `courier` | three claw marks through the left eye, one eye left | few large fangs |
| `lady` | white porcelain with cracks and holes, black tears, a smeared red mouth | small, even, human |
| `worker` | no skin below the nose, bare muscle and jaw, no eyelids | painted on the bare jaw |
| `stalker` | its own skin, empty sockets, blood on the chin | long needles |

`src/view/mask.ts` holds what a texture cannot do: the size and colour of the glow for each eye, the shape of the head, how far and how crooked the jaw hangs, and the teeth. `src/view/fangs.ts` grows the teeth in code out of the two rows of the Rocketbox mouth and moves them with the scream. All of it follows `look.z`, the change into a monster, so a resident and a mimic look alike until then.

Both Rocketbox eyes share one piece of the texture. A face with one eye is made in `skin.ts`, which darkens the left or the right eye by the two numbers in `eyes`.

## Walks and runs

Every `walk` and `run` was generated with [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo), 57 takes of 6 s in all. The older captures had been stretched to speeds they were not made for, and the courier's left knee folded inward in front of the other leg.

`node tools/walks.ts <folder>` reads the takes and writes `src/generated/walks.json`:

- It looks for the stride whose end matches its start best, in pose and in speed, and spreads the difference over the loop.
- The speed is the mean speed of the sole while it stands. Each planted foot then moves back at exactly that speed, and the leg follows. `tools/legs.ts` holds the leg solver.
- No knee may lie more than 1.2 cm inward of the line from hip to ankle. Past that the leg turns outward around this line, and the foot stays where it is.
- The head is turned level, otherwise half of the cast looks at the floor and hides its eyes.
- A tempo of up to 1.25 makes slow takes arrive when the route expects them.

| Id | Clip | Take | Tempo | Length | Speed | Steps |
| --- | --- | --- | --- | --- | --- | --- |
| `nurse` | `walk` | `nurse-walk-s4` | 1.1 | 1.03 s | 1.46 | 0, 0.5 |
| `nurse` | `run` | `panic-run-s1` | 1.15 | 0.58 s | 3.13 | 0, 0.55 |
| `clerk` | `walk` | `clerk-walk-s2` | 1.15 | 1.10 s | 1.14 | 0, 0.5 |
| `clerk` | `run` | `panic-run-s2` | 1.05 | 0.63 s | 3.11 | 0, 0.5 |
| `elder` | `walk` | `elder-walk-s3` | 1.25 | 1.04 s | 0.80 | 0, 0.513 |
| `elder` | `run` | `elder-run-s2` | 1.2 | 0.75 s | 1.87 | 0, 0.556 |
| `guard` | `walk` | `guard-walk-s2` | 1 | 1.10 s | 1.25 | 0, 0.515 |
| `guard` | `run` | `panic-run-s2` | 1.1 | 0.61 s | 3.26 | 0, 0.5 |
| `hoodie` | `walk` | `hoodie-walk-s2` | 1.1 | 1.18 s | 1.09 | 0, 0.487 |
| `hoodie` | `run` | `panic-run-s1` | 1.2 | 0.56 s | 3.19 | 0, 0.55 |
| `courier` | `walk` | `courier-walk-s3` | 1.25 | 1.07 s | 1.14 | 0, 0.525 |
| `courier` | `run` | `courier-run-s3` | 1.25 | 0.61 s | 1.99 | 0, 0.522 |
| `lady` | `walk` | `lady-walk-s4` | 1 | 1.03 s | 1.44 | 0, 0.484 |
| `lady` | `run` | `panic-run-s1` | 1.1 | 0.61 s | 3.00 | 0, 0.55 |
| `worker` | `walk` | `worker-walk-s2` | 1.25 | 1.09 s | 0.88 | 0, 0.512 |
| `worker` | `run` | `panic-run-s2` | 1 | 0.67 s | 2.96 | 0, 0.5 |
| `stalker` | `walk` | `stalker-walk-s1` | 1 | 1.23 s | 1.34 | 0, 0.703 |
| `stalker` | `run` | `stalker-run-s3` | 1.25 | 0.61 s | 2.80 | 0, 0.565 |

The prompts:

- `courier-walk`: "A person walks forward at a steady pace, carrying a box with both hands in front of the chest."
- `worker-walk`: "A tired man walks forward slowly with one hand resting on his stomach."
- `nurse-walk`: "A woman walks forward briskly, holding a folder against her chest with her left arm."
- `clerk-walk`: "A man walks forward at a calm pace, carrying a briefcase in his right hand."
- `elder-walk`: "An old man walks forward slowly, slightly hunched, with a walking cane in his right hand."
- `guard-walk`: "A strong, confident man walks forward with calm, steady steps."
- `hoodie-walk`: "A young man walks forward relaxed with both hands in the front pocket of his hoodie."
- `lady-walk`: "A woman walks forward elegantly at a relaxed pace, carrying a handbag in her left hand."
- `stalker-walk`: "A zombie staggers forward slowly with a hunched back and hanging arms."
- `panic-run`: "A frightened person runs forward as fast as they can."
- `stalker-run`: "A zombie sprints forward, hunched over, with both arms reaching out."
- `courier-run`: "A person runs forward carrying a box with both hands in front of the chest."
- `elder-run`: "An old man hurries forward with a walking cane in his right hand."

Kimodo does not know how large a prop is and gives no fingers. `src/view/walks.ts` therefore keeps the fingers of the older clips, and the whole arm where it carries something: the nurse's clipboard, the briefcase, the cane and the handbag. Briefcase and cane keep their direction to the floor, not to the chest.

The courier's box is no longer fixed to one hand. `src/view/parcel.ts` carries it in front of the belly, and both hands reach for it: palms on its sides, fingers under the lower edge, thumbs on the cardboard. The hoodie's hands reach into the front pocket the same way. `src/view/wrap.ts` holds both grips.

`test/walks.test.ts` checks knees, planted feet and the seam of every loop. `node tools/look.ts shots/look all front,side,hands walk` photographs a whole stride of each character up close.

## Motion at the doors

`slam`, `pry` and `grab` were generated with [NVIDIA Kimodo](https://github.com/nv-tlabs/kimodo), through its public demo, with the SOMA skeleton. Each take is 6 s at 30 frames a second. Of 29 takes three are used:

| Clip | Take | Part | Where it plays |
| --- | --- | --- | --- |
| `slam` | `claw-glass-s1` | 1.9 to 4.5 s, loops with a 0.3 s blend | a monster hammering on the shut doors |
| `pry` | `pry-pull-s4` | 0.95 to 4.6 s, once | forcing the doors open |
| `grab` | `grab-bite-s1` | 2.5 to 4.5 s, once | the jump scare |

The prompts:

- `claw-glass`: "A zombie stands at a glass door and claws at it wildly with both hands, throwing its whole body against it."
- `pry-pull`: "A person holds both hands together in front of the chest and forces them apart to the sides with all their strength, leaning forward and shaking."
- `grab-bite`: "A zombie lunges forward with both arms reaching out, grabs someone by the shoulders and bites."

`node tools/moves.ts <folder>` reads the takes (`.npz`) and writes `src/generated/moves.json`. All nine skeletons share bone names and have no rest rotations, so one set of rotations fits everyone and only the height of the hips is scaled. Take the world rotation of each joint from the file: it is the turn away from a T-pose, and our bones rest in an A-pose, so the arms need the difference between the two. A hand needs the difference of its forearm as well: its own rest pose hangs down with the arm, and without it the wrist is bent by 43 degrees in every frame. `src/view/moves.ts` builds the clips while the models load. The takes themselves stay out of the repository.

Hands are placed afterwards on the glass, on the door edges or in front of the lens. The clip gives the shoulders, the back and the weight.

## Credits

Bodies, faces, textures and the Rocketbox clips come from the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) at commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`, Copyright (c) 2020 Microsoft, under the MIT licence in `public/people/LICENSE-rocketbox.txt`.

Motion capture from the [100STYLE dataset](https://doi.org/10.5281/zenodo.8127870) by Ian Mason, Sebastian Starke and Taku Komura, "Real-Time Style Modelling of Human Locomotion via Feature-Wise Transformations and Local Motion Phases" (2022), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Takes used: BentForward, Depressed, DragRightLeg, HandsInPockets, Heavyset, LeanBack, LimpLeft, LimpRight, Morris, Old, Robot, Rushed, Stiff, WalkingStickRight, Zombie. They were cut to single strides, retargeted, retimed and edited.

Props, their textures, the hoodie pocket, the stalker's hair and rags, the dread textures and the authored clips were made for this game by `tools/people/`.
