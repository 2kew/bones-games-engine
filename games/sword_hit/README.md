# Sword Hit

Face a knight in plate armour. He holds his sword in guard and takes the
blows without blocking or striking back. Land four blows and he drops it
as he falls. He disappears while lying on the ground. The next knight
starts farther away and walks into reach with his sword held low.

The morning sun shines through the pines. Try moonlight with
`BONES_LIGHT="sun_height=-14 sun_side=-158 mist=0.03 lamp=0.2"`.
Blood Types takes that light as Original. Switch the sun, mist, colours
and lamp while you fight. The names and limits are in `light.blood`.
For a lasting change, set the defaults there.
Keep the sun's height and azimuth in `assets/world.scene` in step with
`sun_height` and `sun_side`.

Space, left click or pad A swings. Tap twice to queue a second blow. Move with WASD
or the left stick. R or pad Y puts both fighters back at the start.

To try [Blood Types](../../engine/blood_types/README.md#try-a-sword-hit), copy the example
into `games/sword_hit/.takes/round.json` and run `node tools/bones types play sword_hit`. With an empty folder
you can already ask for changes. An agent or a person can write the file while you play.
For a local browser build, add `?BONES_BLOOD_TYPES=4747` to the address if a
[relay](../../docs/BLOOD_TYPES_PROTOCOL.md#local-web-relay) is listening on that port.

* [ and ] switch. The first press tries the suggested version. New versions
  leave the blow you are playing alone until you switch.
* Backslash opens the panel. Press a letter to play a version, O for Original.
  Press 1 to 6 to open a part. While a part is open, a letter takes that part
  from the version. AB means parts from A and B. Backspace replays the moment.
* Escape goes back. Press **Choose your mix** to keep it, or move to the note
  field with Tab, press Enter, type a note and press Enter again for new versions.

Without Blood Types you can still try `BONES_FEEL="hitstop_ms=90 sound=metal"`.
With both settings these are the originals. Wind-up moves the tick that
tests reach. Knockback can put the knight out of range of the next cut.
The step into the cut, the compressed armour and the blade stopping on its
surface are drawn separately from that test. Set `BONES_SIDE=1` for a fixed
side view without the camera effects.

The first blow lands after 11 ticks. It pauses for four ticks with a thud
and 13 sparks. By default the fighter aims around the armour and fits the
cut to the target. Try `BONES_FEEL="places=high_low react=0.85"` to aim
high and low and see different reactions.

* `places=chest` aims only at the chest. `around` visits chest, near shoulder,
  ribs, helmet and hip. `high_low` goes helmet, hip, shoulder, thigh.
  `any` draws from all six, skipping the last place. A miss leaves the
  order alone. It continues with the next knight. Replay starts it over.
* `swings=same` keeps the quick second sweep. `fit` picks a cut from above
  for high blows and a sweep for ribs and legs. Both reach the mark on
  the same tick. The right hand holds the sword. The left lets go for a sweep.
* `react` runs from 0 to 1. After the pause, the knight bends at the
  struck part and straightens over 20 ticks. At 0 the same recoil plays for each hit.

When you swing while circling or walking, a blade can briefly pass
through the other blade or a gauntlet.

The sound choice is for the hit. Even on `none` the blade moves through
the air and the knight can fall. Set `volume=0` to silence all three.
Replay starts the same sequence of sound variations for each comparison.

The knight waits 48 ticks after each hit before walking back into reach,
even with the pause and stagger turned down. Keep advancing to follow a
large push. The attacker's step starts during the swing. Both fighters ease
out of a pause, and the camera, poses and sparks move between ticks.
A contact shows at once and the motion after it is drawn between ticks, so
on a screen faster than 60 Hz every pause, even one of 0, looks up to one
tick (17 ms) longer. It is the same for all versions.

After `sh tools/build-web.sh sword_hit`, run `node games/sword_hit/test/session.mjs`
to try switching versions, hitting once and sending a note to a local test relay.

Both fighters share `assets/sword.glb`, loaded once before play. Its origin is the right fist
and its point is 0.960 m along local Y. To rebuild it from the repository root,
run `python -I games/sword_hit/source/sword.py` to write the recipe `build/sword.txt`,
then `tools/bones model export build/sword.txt --light --save games/sword_hit/assets/sword.glb`.
Without the file the attacker uses his shorter sword, the knight is unarmed
and the log says that `sword.glb` is missing.

The knight has 23,436 triangles. The meshes and texture pixels take
1,592,252 bytes. In a Windows release at 1280 × 720, four blows took
0.76 ms per frame to record on the CPU and 0.95 ms on the GPU. The game
ran headless eight times, with 30 warm-up frames and 300 measured frames
per run. The CPU figure is the mean and the GPU figure is the median of
the eight medians.
