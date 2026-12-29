# Blood Types

Use it for any change to how a game looks, sounds or feels, unless fixing a bug
or given an exact value. Let the player switch while playing and learn the name
of what they like. Leave the game as it is until they choose.

Start the native game with `BONES_BLOOD_TYPES=.takes` from the checkout.
Read `.takes/live.json` for its dials, originals and limits. No dials yet?
[Wire the panel into the game](../../../docs/BLOOD_TYPES.md#connecting-a-running-game).

Start plain. Give each technique a part, a familiar `name`, its real `term` and
a `notice` about what to watch or listen for. Change one part per version
from Original, the plain start or a version the player can already compare.
Use `say` to point out the difference. The last version can join two effects.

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
tools/bones types check build/light.json --game .
tools/bones types push build/light.json --game .
tools/bones types wait --game .
```

Push gives the round a new id. Tell the player to switch with `[` and `]`,
open `\` and try **Adjust parts**. Wait again after a timeout.
Read their note and use the exact values, including any mix.

- **use** — build those values into the game and test it.
- **more** — put their values in the next `base`, follow the note, push and wait again.
- **none** — keep the original. With no round yet, a note asks for a first round.

Save whole moods for later. Only if the player knows the parts or asks for
finished looks, give the reason with `--choose "They asked for whole looks"`.
Still name the techniques and tell the player what to notice.
