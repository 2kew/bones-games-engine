# Blood Types

Use it for any change to how a game looks, sounds or feels, unless fixing a bug
or given an exact value. Let the player switch while playing and learn the name
of what they like. Leave the game as it is until they choose.

Run `tools/bones types play GAME`. Read `games/GAME/.takes/live.json` for dials,
originals and limits. No dials? In a kit game [add a session](../../../engine/kit_types/README.md)
and read its dials after `session.begin`. [Other games](../../../docs/BLOOD_TYPES.md#connecting-a-running-game).

Start plain. If Original is already plain and there is no `base`, begin with
the first change. One part is one technique, even if it takes several dials.
Do not merge parts to pass. Give each a familiar `name`, its real `term` and
a `notice` about what to watch or hear. Change one part from Original, **What
you had** (`base`), the plain start or a version already within reach. Use
`say` to point out the difference. Put the `term` in the version's `name` or
`say` unless another version already does. The last version can join effects.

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
tools/bones types push build/light.json --game games/sword_hit
tools/bones types wait --game games/sword_hit
```

Push gives the round a new id. Use the real names in your message to the player.
Switch with `[` and `]`, open `\` and try **Adjust parts**. Away? The round waits
in `.takes`. Leave `tools/bones types play GAME` with their game name in the message.
Read all waiting answers before acting.

- **use** — build the exact values, including any mix, into the game and test it.
- **more** — follow the note with their values as `base`. With no round yet,
  the note asks for a first round. Push and wait again.
- **none** — keep the original.

Save whole moods for later. Only if the player knows the parts or asks for
finished looks, give the reason with `--choose "They asked for whole looks"`.
Still name the techniques and tell the player what to notice.
