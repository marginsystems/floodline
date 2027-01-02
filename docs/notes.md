# Notes

What the code cannot say by itself: reasons, measured numbers and traps. One heading per part of the game.

## Loop

The rules run 60 steps a second. A frame draws between the last two steps, so movement stays smooth on a 144 Hz screen. After a stall the loop catches up by at most a tenth of a second instead of running many steps at once.

The messages, the awards and the spoken lines of the overlay follow the same clock, `world.tick * STEP`. They wait while the game is paused and do not run out early on a slow device. `src/view/caption.ts` times the message in the middle of the screen: a new one waits until the old one has faded.

## Rules

Chance comes from the seed handed to `createWorld`. The same seed and the same presses give the same run, which makes replays and the tests possible.

A ride has 14 stops and 14 residents. It starts on floor 15 and every stop is exactly one floor lower, down to floor 2. The last ride ends on the ground floor, shown as G. The first three stops are fixed so that a new player meets a resident, a mimic with glowing eyes, and then two harmless residents on a floor with a puddle. The first mimic is an unhurried walker and a hint names its sign once it is 6.5 m away. The last stop is always a chase. The rest are shuffled in two halves. Residents are drawn from a shuffled bag, so all eight appear before one repeats.

Each floor sends one to three different visitors in a line, 2.6 to 3 s apart. The gap is the same whoever follows, so it gives nothing away. A mimic can stand anywhere in the line, so the place in line gives nothing away. Shutting the doors ends the floor for everyone still outside, and residents behind a mimic are stranded. Three groups on a ride hold a mimic. Their places are drawn together so that exactly two residents are stranded on every ride, which keeps 12 of the 14 in reach and scores comparable between rides.

Each character walks at the speed its clip was captured at on the first floor, rising to 1.1 times that on the last, but never faster than 1.45 m/s, so that the quickest walkers also show their sign for 4 s inside the light. Visitors from a side door walk up to 12 percent slower than that, and never slower than 78 percent of their clip, because their way is shorter. Whoever comes down the corridor starts at a point chosen so the walk takes 6.4 s early on, 5.6 s later and 7.5 s on the floor that teaches a sign, but never nearer than 8.6 m and never farther than 11 m. Nearer than 8.6 m the light reaches them, and until version 1.11 slow walkers stood there in plain view from the start. Only visitors from a side door start nearer, at 5.1 m or 7.5 m, hidden behind the door. People who follow someone start at least 0.9 m behind them, so the last of three can stand up to 13.5 m away. The doors take 0.32 s to shut, but the outcome is decided at the moment of the press: whoever has not crossed the sill, 0.3 m outside, stays outside.

A press on close while the doors are still opening shuts them at once from where they stand.

## The two buttons

`src/sim/panel.ts` holds the two door buttons. Close is on the right, open on the left, and every press names a side: `step(world, true, 'left')`. Without a side it presses close, which is what the automatic player and most tests want. Space, Enter, E, C, D and the right arrow press the right button, A, Q and the left arrow the left one. A click or tap counts for the door button under it, with 3.5 cm to spare around it, and anywhere else for the right one.

Open does nothing while only residents come. With a monster outside, walking or still waiting, it calls that monster in: it crosses whatever is left of the hallway in the three hops of `leap` and the jump scare starts 0.25 s after the press. Pressed while the doors still open, it waits until they are open, because the scare needs the doorway.

On two floors of a ride, one in each half, the mimic swaps the two buttons. `trickStops` picks them from the seed without drawing from the route's random numbers, only among floors with a mimic and no hint, and if it can not next to the stuck ride and not on a floor where the doors are forced. The swap comes at 36 to 48 percent of the mimic's walk. That is more than 1.2 s after it sets off and more than 1.8 s before it changes, so there is always time to look and press. The mimic keeps its ordinary sign.

Both lamps fade out in 0.1 s, the icons change places in the dark, and 0.15 s later they are back at full light, with a relay tick at 7 percent volume. Two harmless floors and one more mimic floor play the same blink and tick without a swap, so three of five blinks come from a mimic, fewer than the six of eight ordinary floors that hold one. A blink is never a reason to shut the doors.

Until 0.35 s after the blink began, either button shuts the doors. Nobody can react to a change that fast, and a finger that was already on its way should not lose the ride. The order changes back with the same blink and tick during the ride down, and a retry plays the trick once more. The death card names what killed the player: the mimic switched the buttons, or the player opened the doors for it. Whoever never pressed anything reads about the sign they missed, also on a swap floor.

The panel is built in `src/view/panel.ts`: a steel plate with the display, fifteen floor buttons and the two door buttons. The number of the floor the elevator stands on, or rides to, is lit and fades over about 0.4 s. Floors already passed are half as bright. All numbers are one mesh with a colour per button, all rings of light another, and all steel rims a third, so the whole panel takes 12 draw calls. The brushed finish of `surface.ts` replaces the tint of a surface with its own brown, so a part that should look like bare steel uses only a little of it.

The overlay has the same two buttons with the same arrows from `src/view/glyphs.ts` for phones, where the panel is out of view. They read `lampLevel` and `closeSide` like the panel does and can never show another order. With the pointer over a button of the panel both lamps get a little brighter and only that cap rises, so the two stay equally lit.

On some dry floors after the first three the first visitor comes out of a side door: on the left 5.1 m away or on the right 7.5 m away. `src/sim/sides.ts` decides it from random numbers of its own, so the rest of a route stays as it was. It looks only at the pace and never at the sign, so residents and mimics use the doors at the same rate. The left door is near, so only slow walkers use it, because everyone has to be in sight for more than 4 s. The body leaves the room straight, turns on a quarter circle with a radius of 1.05 m and joins its lane, and the walk clip follows the distance walked, so the feet stay planted. The door opens a crack one second earlier, waits a moment and then swings wide. A resident who is shut out inside the room stays there. A monster that is shut out or called in throws its door open in about a tenth of a second, with the same creak, and leaps from the doorway, never through the wall.

Two residents and one mimic on each ride hesitate: they slow down, stand for 0.9 to 1.3 s about halfway along, look back and walk on. Only the last visitor in a line does this, so nobody walks through them. Because both kinds do it, stopping proves nothing. Braking and starting again take 4 m/s², and `arrival` counts the time that costs.

On one late floor the power is out and a lone stalker charges after 1.8 s. The lamps stay nearly dark, the cabin beam is stronger and lightning comes every two to four seconds. Red alarm light is kept for chases, because red eyes and a red pin are hard to see in it.

When nobody is left to come, the doors shut by themselves after 1.1 s, or after 4 s on an empty floor. A monster on the floor comes the moment the doors are told to close, see At the glass. A resident shut out close by walks up and knocks. Both stop in front of a door window. The elevator waits for that, at most 4 s.

## Between floors

The ride down one floor takes 2.6 s. `src/sim/descent.ts` eases the speed up over the first third, holds it and eases it down again, which peaks near 1.8 m/s. The first ride of a run waits 0.8 s so that the camera is back inside the cabin and the doors are shut. A retry rides down into the same floor again. Whoever was shut out stays on the floor above and rides up with it, also those who had not set off yet.

Once per run the elevator gets stuck. `snagStop` in `src/sim/descent.ts` picks the ride to the fifth, sixth or seventh stop from the seed without drawing from the route's random numbers, so visitors and layouts stay the same. It leaves out a chase or a blackout and the stop right after one, because the stalker has just been at the doors there. At 72 percent of the ride the elevator halts dead, with the next floor 57 cm too low. Its doorway then ends 7 cm below the top of the windows, and whatever hangs behind the wall above it is out of sight. The cabin light dies, two steps come down on the roof, and after 2.5 s the stalker drops head first into the right window for one second. After 4 s the light comes back and the motor pulls away evenly over 0.9 s, which makes this ride 4.45 s longer. A retry of that floor rides through.

The halt is a scare and no sign. Nobody on the next floor moves, a press does nothing and no score changes. Position, speed, camera, motor hum and light all read `sinceSnag`, so they stop and start together. The light steps through six levels in that second, about three flashes, and the faster flicker that a pounded door causes stays off. The figure is the stalker from the title screen turned over. Its hands start behind the head, 40 cm from the glass, because an arm that swings down from the side passes through the door. Skipping to a floor with `?debug` leaves the halt out; set `world().snag` to the stop's index to get it.

The visitors of the next floor already stand there while it rises, as dark figures that breathe and look around. `world.coming` holds them during the ride, and on arrival the same objects become `world.visitors`. Nobody moves before the elevator stops, so the ride adds no time to an encounter. In a group each person stands at least 0.9 m behind the one in front and sets off at least 0.5 s later. Everyone speeds up evenly from a standstill over 0.7 s, starting in the middle of a step, and `exposure` in `src/sim/route.ts` counts the time that costs. No sign shows while its owner waits: the glow, the tilt, the pin and the wrong reflection grow over the first second of the walk, and until then a mimic with a reflection sign has the plain reflection of a resident. The stalker stands there too, at least 8.6 m away. The dark hides it, and before it runs only lightning or a glint of its eyes can show it, so a chase and a blackout keep their surprise.

`src/view/stage.ts` keeps two sets of characters, one for each floor in view, with their own light and height. On arrival the sets swap, so every figure keeps its skeleton and its pose. The shadow maps hold only the floor at the doors.

At load `src/view/surface.ts` sorts the triangles of each baked set by depth. What lies on the cabin side of the doors stays put, what lies outside moves, and the outer shell that spans both is dropped. The front plates and the lintel of the doorway are hidden only while the elevator moves. The door windows hide that switch. Two copies of the corridor share geometry and textures, and each has its own light, mood and puddle. The cabin and the characters copy the light of the floor they belong to.

Every shader works in the coordinates of its own floor. The uniform `rise` lifts the floor on screen and is taken off again before shading, so lamps, fog, wet streaks and shadows need no change. Use `eye` in place of `cameraPosition` in those shaders.

Floors are 3.2 m apart, and 3.9 m above the taller lobby. While moving, the opening reaches 2.5 m (3.15 m in the lobby), so the wall between two floors is about 0.7 m and both floors show at once halfway down. `src/view/shaft.ts` builds that wall from the plaster and metal of the corridor. It takes its bounce light from the probes of the floors above and below, and adds light from the cabin and a small work lamp. The number of the next floor is painted behind the left window and the lamp hangs behind the right one.

The door windows are 0.4 by 1.54 m, more than twice their first area, and their middles stay where people stop to knock. The single planar reflection follows the upper floor until it is 0.2 m below the eye and then the lower one. The other floor is left out of that pass.

The next floor arrives with its lamps at about half strength, so that its shape reads on the way up. They come fully on after the doors open, and characters start in the dark. A blackout floor stays dark. The floor numbers on the panel and in the corner roll upward with the building.

## Signs

The player has to judge a visitor before it transforms. A mimic looks, walks, speaks and glances around like the resident it copies, except for one small sign that shows for the whole approach, more than 4 s. No sound, flicker or screen effect comes with it. The one thing a mimic may do besides is swap the two door buttons midway, see The two buttons. Its sign has been showing since it set off and stays for the full 4 s, and the blink that hides the swap also happens beside residents.

There are four signs, listed in `src/view/signs.ts`. The notice on the left of the screen shows them throughout play. It replaces the small paper notice that hung on the cabin wall, and on a narrow screen it becomes a short strip. To add a sign, add a `Tell`, an entry in that list, a look in `src/view/actors.ts` and a lesson in `src/view/hud.ts`.

A ride has seven mimics. Two carry a reflection sign and five carry the other three, each at least once. Five of the 14 floors have a puddle. Only two of those hold a reflection sign, and the others hold residents or a mimic with another sign, so a puddle alone says nothing.

1.2 m before the sill the mimic transforms and lunges the rest of the way in 0.3 s. That is about as long as a person needs to react, so waiting for the transformation almost always loses. A mimic shut out in time transforms and is at the doors at once, which confirms the call. The death screen names the sign that was missed. The automatic player in `src/sim/pilot.ts` presses before the transformation.

| Tell | What the player sees |
| --- | --- |
| `eyes` | two small red points of light in an otherwise normal face |
| `pin` | a red pin with a gold rim on the right side of the chest |
| `neck` | the head is held tilted to one side |
| `hollow` | no reflection in the puddle and no shadow |
| `mirror` | the reflection in the puddle is the stalker in red |
| `stalker` | the stalker runs behind a fleeing resident, 1.8 s to 1.3 s behind, or charges alone in a blackout. In a chase it sets off with the resident from as far as 13.5 m, so it is in view early |

The glow and the tilt shrink from 1.2 times their base on the first floor to 0.9 on the last. The pin is 12 cm across so that it reads from several metres. `src/view/pin.ts` finds the front of each chest in the mesh and fixes the pin to the upper spine. The courier and the builder never wear it, because a parcel or a hand covers their chest. The stalker wears no disguise, so chases stay a test of timing. The `creep` clips in the character files are now used only by the stalker in the reflection.

On the ground floor up to seven saved residents walk out past the camera in single file, different people first and the quickest in front so that nobody catches up. The tally follows once the last of them is 4 m out, after 12 s, or on a press.

A retry replays the floor where the player died and takes back anyone who boarded on that attempt.

## Score

A resident is worth 100 points and a monster kept out 50. Each floor cleared without leaving behind anyone in reach lengthens a streak. From the second floor in a row it pays 10 points more per floor, up to 40, which adds 460 over a clean ride. Leaving behind someone in reach or a retry ends it, and points already earned stay. Stranded residents appear among those left behind but cost neither the streak nor the 500 points for a full rescue.

The rank on the end screen is the share saved of the residents in reach, less one resident for each retry: S for all of them without a retry, A from 85%, B from 65%, C from 40%, D for anyone at all and E for nobody.

## Lines

`src/view/lines.ts` holds what visitors say. Only the first visitor on a floor speaks on the way in. On the way in a mimic uses the same lines as the resident it copies, so the words give nothing away. It speaks as a monster only once it has been shut out. Lines sit beside the doorway so that they never cover a puddle. On a narrow screen they shrink to one row above the buttons. Lines and points fade on the simulation clock, which keeps them in step when the game is paused.

## Characters

`docs/people.md` describes where the bodies and the motion come from. `src/generated/people.json` holds each clip's length, ground speed and the phases where a foot lands. The simulation turns distance travelled into clip cycles, so feet stay planted at any speed, and emits a step at each landing.

Every locomotion clip starts on the left foot, so one phase drives all of them and a change of gait keeps the same foot down. `src/view/blend.ts` eases weights toward the wanted clip and keeps their sum at one, which survives a change in the middle of a blend.

The tells bend the skeleton after the mixer has posed it. The mixer skips writing a value that did not change, so `src/view/rig.ts` keeps the animated pose aside and restores it before each update. Without that, the bends would add up frame after frame.

A boarding resident walks past the camera to the side and fades only in the last half metre, behind the usual view. Characters stay dark silhouettes until the corridor lamps come on, about a second after the first one sets off.

Runners lean forward and glance back over the shoulder on the stalker's side. The turn is shared between the chest, neck and head, and is smaller for the old man so that his cane stays near the floor. The stalker leans further and reaches out while it runs.

On the title screen the stalker waits 8 m down the corridor against the window, with the far lamps dimmed. It rides up with that floor and fades out once the floor is above the eye.

`?sprites` swaps in the flat cast of the first version for comparison.

Each of the nine monsters has its own face, see Monster faces in `docs/people.md`. Until version 1.10.0 all of them shared one grey-green skin and two round glows, and seen for a second they were the same monster. Three faults hid the faces. The glow hung 3.5 cm in front of the eye along the head, so close to the lens it slid off the eye onto the brow. It now sits 1.6 cm in front, on the eyeball, and is dimmer once the spark of the first moment is over, so the iris shows. The teeth were painted 0.15 to 0.25 bright and sat behind the lips, so an open mouth was a black hole. The new ones are their own mesh of 9 to 17 teeth a row, which comes out from behind the lips with the scream. Behind the glass a tooth is one or two pixels wide, so needles thinner than 1.6 mm, or long enough for the two rows to cross, turn into scribble there. And close to the camera the lamp burns bright skin to white: a skin colour above about 0.6 loses its hue there, which is why the drowned boy is painted far bluer than he looks.

The teeth, the jaw, the shape of the head and the blood on the hands follow `look.z`. Nothing of it may show on a mimic before it changes.

## At the glass

The press on close decides. Whoever is not aboard by then never gets in, however close it looks. Everything below is for show. The open button only ever calls a monster in, and only while the doors stand open.

Until version 1.10 a monster shut out walked up at 5 m/s at most. Pressed early, that took a second and more, the doors had long been shut, and it was not frightening. A stalker still waiting in the dark never came at all. Now any monster on the floor is at the doors 0.17 s after the press, from any distance. `HOPS` in `src/sim/assail.ts` holds the way: three places with nothing in between, so the eye sees it nearer each time and never sees it walk. Nothing is smoothed between two hops. The hallway lamps go out for a moment, the view narrows by 7 degrees and comes back. The doors take 0.5 s for this instead of 0.32 s, so that head and arms are inside the cabin for about 0.2 s before the leaves push them out. Residents shut out still get the quick doors. Someone already standing at one window leaves the other one to the monster.

Once the doors are shut it slams its palms on the window at the hits of its knock clip, the same times the sound follows. `assault.ts` decides where the hands go and when they lift, and `reach.ts` bends the arm there with a two-bone solve after the clip has posed the body, so every body reaches the same window. The body is moved so that the face stands 0.19 m behind the glass.

About once in ten floors it does not stop there. `pryStops` picks one stop per ride, and a second one on four rides in ten, from random numbers of its own, so the route of a seed stays as it was. It never picks the first monster, a floor that explains a sign, or the ride that gets stuck. The fingers go round both edges and the doors open in four jerks to a gap of up to 0.5 m, each a little wider than the last. The face stays at the window for the first two, because between the windows there is only steel and the player would see nothing. At the third the head comes through the gap, and one arm reaches for the player. The elevator leaves meanwhile. The floor carries the monster up, and about half a second into the ride, 2.6 s after the prying began, the doors slam shut and the cabin calms down. The monster keeps its grip until it is out of sight, because letting go would be a jump in one frame behind the windows. `pryGap` holds the jerks. The doors never open wide enough to board and nobody can be caught. `test/assail.test.ts` checks all of this. `src/view/pry.ts` places the hands on the edges. The palms face the steel and the fingers bend about the line through the knuckles.

The three bodies behind this, `slam`, `pry` and `grab`, come from NVIDIA Kimodo, see `docs/people.md`.

Each slam leaves a print in a canvas per window. Red is blood, green is a crack. Three prints are drawn once while the game loads, because one takes several milliseconds. Drips are drawn 24 times a second. While the floor slides up the hands are still pressed on, so they smear. Older prints fade on purpose: a little with each new slam, and by more than half when the next visitor starts on the same window. Otherwise up to nine monsters in a run would cover the glass, and the player could no longer see who stands behind it. A faint stain stays until the next run.

The pane must not write depth. It did until version 1.8.1, and the eyes, which are sprites drawn later, never showed through a shut door.

Light from the cabin reaches a monster only after it was shut out. Nothing here may show on a mimic before that.

## Caught

The lights cut out for 0.1 s and the doorway is empty. When they come back the face is already there, upside down from above, sideways from the right, from below or straight ahead. `entranceOf` takes the next of the four with every retry, so two deaths in a row never look the same, on one floor or on two. It hangs there crooked until 0.46 s, then it snaps upright, comes closer and screams a second time. The head always faces the lens (`stare` in `rig.ts`), because the recorded bite bends it down and would show the crown. From 0.92 s the face closes in and darkens until the mouth fills the picture, at 1.18 s it goes black, and the card comes at 1.7 s. The face stops 0.215 m in front of the lens, because closer than 0.2 m the picture shows the inside of the head and the clothes. The overlay fades out at once. The lights change at most 9 times a second between half and full. Keep it from flashing harder or faster.

## Camera

The camera rests at (0.16, 1.32, 1.5) with a 55 degree view, a little closer than the bake preview so that faces read. From the third floor on, each floor shifts it a little sideways and in height, so the corridor shows parallax. It glides forward as the doors open and then holds still, because endless slow drift makes fine edges crawl. When a mimic shows itself it pushes in and widens slightly, which deepens the corridor behind the figure. The title and the tally use off-centre views from the doorway, and on the ground floor, 0.3 s after the doors are fully open, it cuts to a view from inside the lobby. Between floors it lifts and sinks by about 2 cm with the acceleration. All movement is eased and comes to a full stop. Shakes use smooth noise and end completely.

## Rendering

`src/view/optics.ts` draws the scene twice into half-float targets at full drawing-buffer size with 4x MSAA when the device supports it for both formats: once mirrored in the floor and once directly. Otherwise it uses no MSAA and doubles both target dimensions. Shade where surfaces meet comes from the depth of the picture at half size, 14 samples within 0.32 m (`CONTACT` in `post.ts`), and phones leave it out. A five-level bloom, screen-space light shafts from the far end, the grade, SMAA and finally film grain follow. Layer 1 is seen only by the main camera, layer 2 only by the mirror, layer 3 by the shadow cameras and layer 4 holds the floor.

The scene shaders end in `safe()`. The post-processing passes in `src/view/post.ts` do not, so they rely on finite inputs from the targets. A single invalid pixel in the half-float target spreads through the bloom into a large black and white blot. Keep the inputs of `pow` positive and the edges of `smoothstep` in rising order.

The static scene adds the two baked light groups from `docs/bake.md`. The `hall` group is scaled per fixture by distance along the corridor, which approximates switching single lamps. Inside the cabin the `hall` light fades as the doors close. Characters read the six-sided light field at knee and head height each frame. Doors and the control panel read it too.

The corridor ends in the dark. Until version 1.11 a bright window closed it, and everybody stood in front of a white rectangle with a blue haze around it. That, and the light that the bake spreads evenly along the walking lane (`stage_target` in `tools/bake/scene.py` keeps it between 0.33 and 0.51 up to 6.6 m), made the game look like one from the nineties. Two functions in `light.ts` reshape the baked light without a new bake. `dusk` is the edge of the light of the last working lamp, 5.1 m away. It is a cone, so the floor is lit farther than the walls and somebody who walks out of the dark shows legs first and the face last. `scallop` gathers the light under the two lamps, and the ceiling between them falls dark. Both read `gloom`, which is 0 in the lobby and 1 everywhere else. The window is still there and shows only in lightning, which puts whoever waits in the dark in front of it for a moment. Nobody fades in: a visitor is hidden by the dark or by a wall, and the stalker waits behind the light like everybody else.

The two side doors are cut out of the baked mesh while loading (`rooms.ts`) and hang on their own hinges. There is nothing behind them, which is black, and `dusk` also darkens whatever stands beyond the frame. The right leaf is mirrored, so that its handle is on the side that opens.

Live light sits on top. A warm lamp in the cabin throws a beam through the door gap, and a second light follows the nearest figure from above and from the side. Characters also read the two lamps themselves. The beam and the following light fall on characters with their own shadow, so an arm darkens the chest and a brow the eyes. Both cast shadows from 1024 pixel depth maps that hold only the characters. Each character has a wide, faint contact shadow under the body and a tighter one under each foot that widens and fades as the foot lifts.

The floor mixes a sharp planar reflection in the puddles with blurred, vertically stretched copies of it on damp tiles. Up to 16 ripples from steps and drips bend the reflection, and steps throw droplets. On a floor with a puddle, one pool about 4 m long lies across the path between 1 and 5.5 m out, where the reflection of an approaching visitor falls. Other floors are dry and nearly matte. Drops fall only into water.

The lobby loads in the background after the game starts and rises into view like any other floor. Before it is used, `src/view/warm.ts` decodes its pictures away from the main thread and hands them to the graphics card one per frame, then links its shaders, then draws each object once into a one-pixel target. Without that the last ride began with a stall of 1.6 s on a fast graphics card. Once the doors there are fully open, a short dip covers the cut to the camera inside the lobby. Nothing changes floors during that dip. If the lobby has not loaded when the last ride starts, the ending plays in the corridor.

The notice waits at 1 percent opacity behind the title card instead of at zero. Chrome draws nothing that is fully transparent, and drawing this tilted panel with its small gradients for the first time holds the graphics card for about half a second. That used to happen right after the start button.

## Phones

Safari on an iPhone closes a page that takes too much memory. Unpacked, with their smaller sizes, the pictures of the corridor take 566 MB, those of the lobby 715 MB and those of the characters 514 MB. The GLTF loader also keeps an unpacked copy of every picture it uploaded, which was about another 1 GB.

On a touch device (`src/phone.ts`) the game therefore loads `public/phone`, where every picture has half the width and height. Two things stay whole: the baked light, because its islands would bleed into each other, and the colour of the faces, because the player looks at those. Shapes and motion are the same to the byte, and `test/phone.test.ts` checks that. `node tools/phone.ts` (needs ffmpeg) writes the folder again. Run it after any change to a picture or model in `public/bake`, `public/lobby` or `public/people`.

Once everything has been uploaded, `forget` in `src/view/warm.ts` drops the unpacked copies there. Three.js can then no longer upload them a second time, so the page loads again after the browser took the graphics context away. Computers load the whole pictures and keep the copies.

## Floors

All 14 stops share one baked corridor. `decor.ts` gives each its own wallpaper, panel paint and door colour in the shader of the baked walls, chosen by the stop's index, so the bake, the textures and the number of shaders stay the same. The prints are drawn from the wall's own position and blurred to the size of a pixel, so they do not flicker far down the hall. Torn patches show the plaster texture underneath. The last stop, the title and the lobby stay bare.

Two stops carry a dried trail of blood, index 5 and 9. It is scenery and no sign: dark, matt and only on a wall. The colours are dull on purpose. Brighter ones drew the eye away from the people, and the red eyes and the pin have to win on every floor.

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

The browser's limiter has a soft knee and adds gain of its own, so loud moments used to go over full scale and clip. A curve behind it bends everything above 0.6 and ends at 0.84, or -1.5 dBFS. `tools/listen.ts` records eleven scenes and reads the loudest 0.4 s of each. The jump scare has to stay the loudest:

| Scene | Before the curve | Now |
| --- | --- | --- |
| Caught | -10.0 LUFS | -7.3 LUFS |
| The doors forced open | - | -8.0 LUFS |
| A mimic shut out, hammering | -4.3 LUFS | -8.7 LUFS |
| A monster snapping to the doors from 6 m | - | -8.9 LUFS |
| Chase, shut out | -4.2 LUFS | -10.0 LUFS |
| Blackout ambush, shut out | -5.8 LUFS | -10.3 LUFS |
| A resident left outside | -11.7 LUFS | -11.7 LUFS |
| Ground floor and street | -14.1 LUFS | -14.1 LUFS |

The first mix of the forced doors reached -6.7 LUFS and drowned the jump scare.

Thunder follows each lightning flash after 0.25 to 1.85 s, sooner and louder for a nearer strike. Dark floors, blackouts and the last stop call a strike about a second after arrival. The motor hum follows the speed of the elevator in loudness and pitch. A low drone of detuned oscillators grows and opens up as the ride goes down, and stops on the ground floor.

## Hosting

Open Web Arcade serves the build from a subfolder inside a sandboxed frame. The top left corner stays clear for its menu chip. Scores go to the `rescue` board whenever the elevator leaves a floor with a better score, and at the end of a run. Runs with `?debug` or `?autoplay` send nothing.

## Window sizes

On the arcade's page the game gets about 793 x 446 pixels in a browser 1,280 wide, 857 x 482 at 1,366, 966 x 543 at 1,536 and 1,083 x 609 at 1,720. Safari on an iPhone leaves about 390 x 620 upright. `src/style.css` has four layouts:

| Window | Layout |
| --- | --- |
| over 700 px wide, over 580 px high | the full notice |
| over 700 px wide, at most 580 px high | the same four signs in smaller type, without the introduction and the closing note. The full notice ends 430 px from the top and a spoken line needs another 122 px, so in a window lower than 552 px the line lay on the last sign |
| over 700 px wide, at most 420 px high | for a phone on its side: no floor ladder, no heading on the notice, all faces in one row at the end |
| at most 700 px wide, and touch screens over 580 px high | the signs in short words across the top, two large buttons at the bottom |

`node tools/fit.ts` opens the built game at eight sizes, shows every line a visitor can say and every message of the route, and fails when two parts of the overlay cover each other or leave the window. Run it after any change to the overlay. It draws the scene once for each picture, because a machine without a graphics card needs most of a second for every frame.

## Measured

`?debug` exposes `window.floodline`, and `?autoplay` plays by itself for measurements. `?clean` hides the overlay.

`tools/film.ts` films the trailer in `tools/script.ts`. It lays the page out 720 pixels high and scales up, so the text stays readable in a feed, and it steps the overlay's animations by hand so they match the film's clock. Shots last whole or half beats at 110.05 beats a minute, counted from the first frame, and their frame counts are rounded as a running sum, so every cut is within half a frame of the beat. Only the last three shots, after the music stops, have a free length. `stage` puts one chosen visitor on a floor, with `side: -1` or `side: 1` behind the left or right side door, and `skip` rides to a floor as the route planned it, which is how a whole group gets into the film. `listen` starts the sound recording in the run-up. The recorder's clock stands still until the first picture, so a slam or a scream from the run-up lands on the cut, and one shot can be filmed again by name and put back with `join`. The prying shot starts on the snap, because the doors then slam seven beats later to within a fiftieth of a second: half a second until they are shut, 0.85 s on the glass and 2.62 s of forcing. The music pauses for those seven beats and comes back with the slam. On a Mac the tools start the installed Chrome with Metal. Captions and the title card are laid over the page by the tool and are not part of the game. `joined.mkv` carries the game's sound only and is what the trailer's music gets mixed onto, outside this repository. `floodline.mp4` has a generated stand-in score.

At 1280 x 720 both targets ran at full size with 4x MSAA. The lobby at the end, the heaviest view, took about 100 draw calls and 440,000 triangles across all passes. The corridor with two figures took about 130 draw calls and 145,000 triangles.

On an NVIDIA A10G in Chrome under Windows, full rides held 60 frames a second with 99 of 100 frames at or below 17.1 ms. Time for one frame, processor and graphics card together:

| View | 1920 x 1080 | 2560 x 1440 | 780 x 1688 |
| --- | --- | --- | --- |
| One visitor and a puddle | 5.9 ms | 6.7 ms | 8.1 ms |
| Group of three | 7.0 ms | 7.1 ms | 7.3 ms |
| Between floors | 5.1 ms | 5.4 ms | 5.2 ms |
| Lobby | 8.5 ms | 8.0 ms | 6.5 ms |

Every character material has base colour, normal and roughness maps at 1024 pixels. In the running game, `tools/gait.ts` measured 0.5 to 1.5 cm of toe travel per walk cycle while a foot was down.

Share of pixels that flicker, measured by `tools/shimmer.ts` at 1280 x 720 without grain:

| Moment | First version | Now |
| --- | --- | --- |
| Title | 0.69% | 0.03% |
| Just after the first doors open | 0.88% | 0.39% |
| Empty corridor | 0.76% | 0.01% |
| Behind closed doors | 0.71% | 0.05% |

The build is about 83 MB: two baked sets of about 26 MB each, 13 MB of characters and 18 MB of the old sprites. The budget is 110 MB to hold them.
