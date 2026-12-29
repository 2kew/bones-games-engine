# Blood Types

Blood Types is a panel for comparing versions of a game while you play.
An agent or a person writes the versions in a small JSON file.
The player tries them, mixes parts and sends back an answer.

## Try a sword hit

Save this as `games/sword_hit/.takes/round.json`. Make the folder first.

```json
{
  "version": 1, "id": "hit1",
  "parts": [
    {"id": "pause", "name": "Pause", "term": "hitstop", "notice": "Watch the blade at contact.", "dials": ["hitstop_ms"]},
    {"id": "light", "name": "Sparks", "term": "particle burst", "notice": "Watch how many sparks fly.", "dials": ["sparks"]}
  ],
  "takes": [
    {"id": "plain", "name": "Plain", "say": "No pause and just a few sparks.", "set": {"hitstop_ms": 0, "sparks": 4}},
    {"id": "heavy", "name": "Heavy", "say": "Hitstop pauses the blade. Count the same four sparks.", "set": {"hitstop_ms": 100, "sparks": 4}},
    {"id": "bright", "name": "Bright", "say": "Compare with Plain. A larger particle burst, still without a pause.", "set": {"hitstop_ms": 0, "sparks": 18}}
  ]
}
```

```sh
node tools/bones types play sword_hit
```

Press Space to swing, then `]` to try A. Switch to B and back to A.
Open the panel with `\` and play C. Press 1 to open **Pause** in **Adjust parts**.
Under **Take it from**, choose B. **BC** means the pause from Heavy and the sparks from Bright. **Try it**
replays the swing. Open the panel again and go **Back** to **Choose your mix**.
The game appends one line to `games/sword_hit/.takes/replies.jsonl` with
`"action":"use"`, `"round":"hit1"`, your note and the values
`{"hitstop_ms":100,"sparks":18}` in `values`. Give the next round a new id.

A separate tool named Takes uses the same files. See the [file and relay protocol](../../docs/BLOOD_TYPES_PROTOCOL.md).

## In your game

Using `kit`? [Add a session](../kit_types/README.md) for the controls, panel and files.
Otherwise add `Dep { name: "blood_types" }` to the game's dependencies.

A dial is a value the game reads.
Keep one `blood_types.BloodTypes` in the game. In development builds, register each dial with its original value.

```blood
fn hit_dials() -> blood_types.BloodTypes {
    let t = blood_types.BloodTypes {}
    assert t.number("hitstop_ms", 0.0, .Some(0.0), .Some(300.0))
    assert t.whole("sparks", 0.0, .Some(0.0), .Some(36.0))
    t
}

fn hit_pause(mut t: blood_types.BloodTypes, round_text: str, now_ms: u64, first_poll: bool, next: bool) -> f32 {
    if !round_text.is_empty() { let _ = t.offer(round_text, now_ms, first_poll) }
    t.poll(now_ms)
    if next { t.step(1) }
    t.num("hitstop_ms")
}
```

Use `whole` for counts such as sparks. It rounds what the game plays and reports. Read `boolean`
with `flag`, and `choice` and `color` with `text`.
`panel()` gives slots and parts in button order, starting at zero. `Panel.badge` names
the sources in play. It stays blank in a blind test and while holding an earlier round's mix. `go(slot)` plays a version.
`take(part, slot)` keeps its part. A version with nothing of its own there gives you the base
("What you had", id `yours`) or Original. Taking the same source again leaves the amount alone.
`keep(part)` toggles the keep. On Original, you can take or undo parts. Switch to a version to turn them up or down.

A web build that uses this package includes a 4,967-byte script that talks to a relay.
It loads only on request on a local page. A release leaves it out.

Version 1 accepts 1–4 versions, 1–6 parts, up to 64 KiB per round and finite f32 numbers.
Read dials directly. There is no binding to object properties or shared assets. The tests read all 16
worked cases and 11 refusals from [the protocol fixture](tests/cases.json).

Set `BONES_BLOOD_TYPES` to the game's `.takes` folder. On a local web page,
use `?BONES_BLOOD_TYPES=1` or give the port of a
[relay](../../docs/BLOOD_TYPES_PROTOCOL.md#local-web-relay), which Bones does not include. Leave it unset to keep the panel off.
See [the guide](../../docs/BLOOD_TYPES.md) for the panel, the files and the controls,
or [Sword Hit](../../games/sword_hit/README.md) for a working game.
