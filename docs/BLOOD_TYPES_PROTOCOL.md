# Blood Types files and relay

Use the [first round](BLOOD_TYPES.md#a-first-round) to try this by hand.
The native game reads and writes the folder named by `BONES_BLOOD_TYPES`.
Use a separate folder for each game. The examples use `.takes` under the repository root.
Leave the setting unset to play without the panel.

| File | Who writes it | What to do with it |
| --- | --- | --- |
| `live.json` | Game | Look up available dials and check whether a round was accepted. |
| `round.json` | Person or agent | Replace the whole file to offer versions. Use a new id for each round. |
| `replies.jsonl` | Game, or the web relay | Read one answer per line in sequence. Leave older lines in place. |
| `cursor.json` | Reader of the answers | After reading through answer 3, write `{"seq":3}` to acknowledge it. |

Use UTF-8. To publish a file while the game is running, write a temporary file in
the same folder and rename it over the old one. The game polls about every 350 ms.
An unfinished JSON document leaves the last good round in play. A complete but
invalid one gives a reason in `live.json`. A file over 64 KiB gives a warning in the game.

## Offer a round

[Sword Hit with three versions](../engine/blood_types/README.md#try-a-sword-hit)
shows a complete file. The round must fit in 65,536 bytes and 12 levels of arrays
and objects. Leave out optional fields you do not use. Unknown or repeated fields
are refused.

| Field | Meaning |
| --- | --- |
| `version` | The number 1. |
| `id` | Round id. An accepted id already in play keeps its old values. |
| `parts` | 1–6 objects, in row order. Each groups dials you can keep together. |
| `takes` | 1–4 versions, in letter order. |
| `ask` | Optional question, up to 160 characters. |
| `from` | Optional earlier round id, different from this one. It does not copy any values. |
| `base` | Optional object of starting dial values. It can include dials outside the parts. An empty object or `null` gives the original game. |
| `start` | Optional version id for the first switch. Defaults to the first version. |
| `restart` | Optional boolean, normally false. Set true when a new dial needs a new build. |

Each part needs `id`, `name` and a nonempty `dials` array of dial names. A dial
belongs to at most one part. Optional `term` (32 characters) names the part in
the answer summary. Optional `notice` (120) tells the player what to watch for.

Each version needs `id`, `name` and a nonempty `set` object mapping dial names
from the parts to values. Optional `say` (120 characters) describes the version.
Each dial left out of `set` uses its value in `base`, falling back to the original.
A part comes from the version if it sets even one of that part's dials.
Otherwise the whole part comes from the base or the original.

* Ids use 1–40 lowercase ASCII letters, digits, underscores or hyphens, starting
  with a letter or digit. `original` and `yours` are reserved.
* Names take 1–24 characters. Ids and names must be unique within each list.
  Name comparisons ignore surrounding space and case. Version names cannot be
  Original or Yours. Use one nonblank line of plain text for each label,
  description and question. Text limits count UTF-16 code units.
* Dial names use 1–64 ASCII letters, digits, dots or underscores. Start with a
  letter or underscore. Use the spelling, type and limits in `live.json`.

## Read the game

The game writes `live.json` when the state changes and about every 1.5 seconds.
`version` is 1, `engine` is `"bones"`, `game` names the game and `at` is Unix
time in milliseconds, or zero on a clean exit. `moment` says a replay is available.

`dials` maps names to definitions. Each has `original` and `type`.
For `number`, use a finite f32 within the inclusive `min` and `max` if given.
The game rounds counts (`"whole":true`) to whole numbers. For `boolean` use true or false,
for `choice` a string from `choices`, and for `color` a string like `"#edb241"`.

`round` is the accepted id or `null`. `take` is a version id, `original` or
`yours` (the supplied base). `fresh` means the next switch goes to the suggested
version. `mix` maps part ids to source ids. `kept` lists the parts that survive
a switch. `amount` maps adjusted part ids to 0.4, 0.7, 1.4 or 1.8. The default
is 1. A number moves from the original toward the source by that factor,
then stays within its limits. Playing Original sets keeps aside.

`held`, when present, keeps dial values from before the new round arrived.
`resume` can hold a saved place until its round loads. A restart restores a
place only for the same game and round.

`error` is `null` or an object with `round` (possibly `null`) and `reason`.
Missing dials can still register later. The game waits at least three seconds
and one second since the last registration before reporting one. If new code
is needed, `needs_restart` gives the pending round id until the dial appears
or a new offer replaces it. Otherwise it is `null`.

## Read an answer

Each line has `version` 1, a positive increasing `seq`, a `session` id, Unix
milliseconds in `at`, the `round` id and an `action`. A session id uses 1–64
ASCII letters, digits, underscores or hyphens. The game trims `note` and keeps
up to 500 UTF-16 code units. `blind` says the player chose in a blind test.

* `more` asks for another round. Before the first round, `round` is `null` and
  a note is required. This is the only answer possible then.
* `use` asks for the chosen values. Choosing the untouched original sends `none`.
* `none` asks to leave the game alone. The answer gives original values and
  no keeps.

Read `values` for the actual requested dial values, including adjustments, and
`originals` for their starting values. Both include dials named only by the base.
`mix`, `kept` and `amount` describe the parts as in the live file.
`seconds` maps version and starting point ids to rounded seconds of play.
The game stops counting after 20 seconds without input.

## Local web relay

The browser needs an HTTP relay to read and write the files. Bones does not
include one: write it from the table below, or play the native game, which
needs none. `tools/relay` is another thing, for players in one room. On a local
development page add `?BONES_BLOOD_TYPES=4747` or substitute another port.
The value `1` selects 4747. The page must be on localhost, a subdomain of
localhost, 127.0.0.1 or [::1]. Requests go to `http://127.0.0.1:4747`
at the selected port, without credentials or redirects.

| Request | Relay response |
| --- | --- |
| `GET /takes/round` | 200 with the round and an `ETag`, 204 if absent, 304 if `If-None-Match` matches. Include `Takes-Read` with the cursor sequence or 0. |
| `POST /takes/live` | Store the JSON as `live.json`. Return 204 on success. |
| `POST /takes/reply` | Assign the next sequence number in place of 0, append one line, return JSON such as `{"seq":3}`. A retry for the same session, time and round should get the same sequence number. |

Every response needs a stable nonempty `Takes-Relay` header identifying the game.
For a different local origin, allow the page's origin, answer OPTIONS for GET
and POST with `Content-Type` and `If-None-Match`, and expose `ETag`, `Takes-Relay`
and `Takes-Read`. Posts use `application/json`. A 4xx reply with `{"error":"…"}`
returns the note and reason to the panel. Connection failures retry with
increasing delays up to 30 seconds. A reload can recover pending answers from
this tab's session storage. Closing the tab can lose them.
