# Blood Types

Use it for look, sound or feel unless fixing a bug or given an exact value.
The player is new. Make each step easy to see or hear at once. They can turn
it down in **Adjust parts**.

Run `node tools/bones types play GAME`. Read `games/GAME/.takes/live.json` for dials,
originals and limits. No dials? In a kit game [add a session](../../../engine/kit_types/README.md)
and read its dials after `session.begin`. [Other games](../../../docs/BLOOD_TYPES.md#connecting-a-running-game).

One part is one technique, even with several dials. Give it a familiar `name`
and a `notice` about what to watch. For `term`, use what game makers call the
effect, like “golden hour”, instead of a measurement like “solar elevation”.
Put the term in a version's `name` or `say` too. Use `say` to point out the change.

Start plain. If Original is plain with no `base`, start with the first change.
Change one part from Original, **What you had** (`base`), the plain start or
a version within reach. Try one part in A, another in B, both in C, a third in D.

Save this as `build/light.json` for Sword Hit. Each version starts from `base`.
A dial left out of both `set` and `base` plays its original value.

```json
{
  "version":1, "id":"light", "ask":"What makes a sunbeam? Compare B and C with A, then try D.",
  "parts":[
    {"id":"fog","name":"Fog in the air","term":"volumetric fog","notice":"Look between the trees.","dials":["mist"]},
    {"id":"sun","name":"Sun behind the trees","term":"backlight","notice":"Follow the shadows.","dials":["sun_height","sun_side"]}
  ],
  "base":{"mist":0,"sun_height":42,"sun_side":120},
  "takes":[
    {"id":"plain","name":"Plain light","say":"Side light. The air is clear.","set":{"mist":0}},
    {"id":"fog","name":"Volumetric fog","say":"Far trees turn pale. Near ones stay dark.","set":{"mist":0.045}},
    {"id":"back","name":"Backlight","say":"Clear air again. Now shadows reach towards you.","set":{"sun_height":14,"sun_side":22}},
    {"id":"both","name":"God rays","say":"Fog catches the backlight. Look for beams through the branches.","set":{"mist":0.045,"sun_height":14,"sun_side":22}}
  ]
}
```

```sh
tools/bones types check build/light.json --game games/sword_hit
tools/bones types look sword_hit --file build/light.json
tools/bones types push build/light.json --game games/sword_hit
tools/bones types wait --game games/sword_hit
```

Look at the sheet before pushing. On Windows, close the game first if you changed
its code. Try `--play "press Space" --frame 15` for a hit.
Push gives a fresh id. Tell the player the names, `[` and `]` to switch and `\` to
open. Away? The round waits in `.takes`. Leave `node tools/bones types play GAME`
with their game name. Read all answers before acting.

- **use** — build the exact values, including any mix, into the game and test it.
- **more** — follow the note with their values as `base`. With no round yet,
  the note asks for a first round. Push and wait again.
- **none** — keep the original.

Save moods for later. Only if the player knows the parts or asks for finished
looks, give a reason with `--choose "They asked for whole looks"`.
