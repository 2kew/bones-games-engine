# Blood Types

For a change in look, sound or feel, [teach one technique at a time](../skills/bones/references/blood-types.md)
with `tools/bones types`.

Try a change while you play. Keep the parts you like, switch to hear or feel the
rest and send back your choice. The game reads a small file of versions. You or
an agent can write it in a text editor.

## A first round

Make a folder called `games/sword_hit/.takes` and save this as
`games/sword_hit/.takes/round.json`. Sword Hit already pauses for 70 ms on contact.
Compare it with a longer pause of 200 ms.

```json
{"version":1,"id":"first",
 "parts":[{"id":"pause","name":"Pause","term":"hitstop","notice":"Watch the blade when it lands.","dials":["hitstop_ms"]}],
 "takes":[{"id":"heavy","name":"Heavy","say":"Longer hitstop. Watch the blade stop on contact for a fifth of a second.","set":{"hitstop_ms":200}}]}
```

```sh
node tools/bones types play sword_hit
```

Press Space to strike. Press `]` for Heavy, then Backspace to replay the moment.
Switch again for Original and listen for the hit as you watch the pause. Switch back to Heavy.
Open the panel with `\` and press **Choose A**. Read the last line of
`games/sword_hit/.takes/replies.jsonl`. Its `values` give `hitstop_ms` as 200. To try another
pause, change the number and give the round a new id. Without a round you can
still open the panel and send a note.

A through D are the offered versions. O plays the original. Y is **What you had**,
the starting values supplied in `base`. A mix shows up to three letters in type order,
including the current version. When a new round arrives, the game can hold your
previous mix until you switch. The old letters no longer apply.
Try [three versions with parts to keep](../engine/blood_types/README.md#try-a-sword-hit)
or see the [file and relay protocol](BLOOD_TYPES_PROTOCOL.md).

For the next round, use `tools/bones types push build/round.json --game games/sword_hit`.
It checks the lesson and gives it a fresh id. Name each technique in a version's
`name` or `say` as well as in `term`. Name it in your message too. If the player
is away the round waits in the folder. Leave them the play command above.
Read their answer with `tools/bones types wait --game games/sword_hit`.

## In a game on kit

[Add a session](../engine/kit_types/README.md). It handles the files, controls,
panel and replies. Only the game knows what to replay. Set `moment: true` on
`blood_types.BloodTypes` if you can replay it, then act on `session.replay` after
`session.begin`. See [Sword Hit](../games/sword_hit/sword_hit.blood).

The rest of this guide explains what the session does for you.

Register the dials once with [the package](../engine/blood_types/README.md#in-your-game).
Keep its `blood_types.BloodTypes` with the game. Here it is called `t`.

## Adjusting a part

`turn(part, -1)` goes left and `turn(part, 1)` right, skipping marks that give the same numbers.
It keeps the part. Read `Row.low` and `high` for the button words, `can_low`
and `can_high` for which work, `at` for the mark from the left (0–4). Right raises the numbers.
When some rise and others fall, `split` is true and right gives more of the change.
After `number` or `whole`, try `t.words("windup_ms", "quicker", "slower")` (1–10 ASCII letters each).
These words apply when every changing number agrees on the pair and direction.
`nudge(part, by)` still moves one amount step (−1 or +1), even if the values stay the same.
If no version touches a part, only `nudge` can start adjusting a number from the base.
When writing a round, start `notice` with what you see or hear. Leave out button names.

`blind(seed)` hides the names until `pick()` or `cancel_blind()`. Count seconds
with `play(dt, blood_types.Activity { visible, typing, input })`. Call `reset()` when disabling Blood Types.

Before the first round, `restore(live_text, game)` remembers a place. Use monotonic milliseconds for
`offer` and `poll`, Unix milliseconds for `live(game, at)` and `reply(action, note, session, at, seq)`.
Use 1–64 ASCII letters, digits, underscores or hyphens for the session. An empty reply means the action
was unavailable. The caller handles delivery, the clock, keys and replay.

Use `Files.due` to publish live.json. The `fresh` flag in that file remembers whether
the next switch goes to `start`, even after returning to Original and restarting. A refusal sets `reason`.
`needs_restart` names a pending round that needs new code. The current round keeps playing.

## Connecting a running game

Off by default. Set `BONES_BLOOD_TYPES=.takes` natively, or give the path of the game's
`.takes` folder. A number alone is refused. On localhost use `?BONES_BLOOD_TYPES=1` for
the relay at `127.0.0.1:4747`, or give its port. Bones does not include
[that relay](BLOOD_TYPES_PROTOCOL.md#local-web-relay); the native game needs none. Only localhost, its subdomains,
127.0.0.1 and [::1] can turn it on. The relay module loads only then.

Keep one `let f = blood_types.Files.open()` outside the simulation. These calls need
`plat.Plat`. In each frame, when `f.on` is true, use the monotonic clock for polling
and `f.time()` for Unix timestamps only.

```blood
fn poll_versions(mut f: blood_types.Files, mut t: blood_types.BloodTypes, game: str) needs { plat.Plat } {
    let now = plat.Plat.now_ms().to_u64()
    f.poll(now)
    if f.resume != "" { let _ = t.restore(f.resume, game) }
    if f.round != "" { let _ = t.offer(f.round, now, f.startup) }
    t.poll(now)
    if f.seq != 0 { t.delivered(f.at, f.seq) }
    t.cursor(f.read)
    if f.due(now, t.revision) {
        let at = f.time()
        f.live(t.live(game, at), now, t.revision)
    }
}
```

On an answer, `let at = f.time()` then `f.send(t.reply(action, note, f.session, at, 0), at)`.
Show `f.round_error` if a round exceeds 64 KiB. If `f.refused` is nonempty,
keep that text and `f.reason` this frame so the developer can copy their answer.
`Overlay.delivery` calls `restore_note` for you. An empty field gets the note
back with the caret at its end. A new draft stays untouched.
A refusal does not hold up later answers. `f.pending()` counts this run's queued answers.

Native disk work runs on a worker. The game checks for a round every 350 ms
and sends live changes and a heartbeat every 1.5 s. After the last frame call
`f.close(t.live(game, 0))`. It allows 250 ms for queued answers, logs any still
unconfirmed in full and waits up to two seconds for the worker. Browser requests
are asynchronous. The tab retries after a disconnect, up to 30 s between attempts.
If session storage is available, reloading in the same tab keeps the mix and
unsent answers for that relay. Closing the tab can lose them.

Run `sh tools/test.sh blood-types-files` for a headless game and a local test relay.

## The panel

Keep `let o = blood_types.Overlay.new()` with the session. In a development game, run this
only when `f.on`, after the poll above and before controls, even during hitstop.
`a` is the app, `u` the game UI and `pad` the raw gamepad. The panel calls `play`.

```blood
fn compare(mut o: blood_types.Overlay, mut f: blood_types.Files, mut t: blood_types.BloodTypes,
    mut a: app.App, mut u: ui.Ui, pad: ui.Pad, mouse_look_active: bool, game: str) needs { plat.Plat } {
    o.delivery(f.pending(), f.seq, f.refused, f.reason)
    o.visible = !a.cost.away
    o.caught = mouse_look_active
    o.game_typing = u.wants_keyboard()
    o.input(mut t, a.input, pad, a.dt)
    if !o.action.is_empty() {
        let at = f.time()
        let line = t.reply(o.action, o.note, f.session, at, 0)
        f.send(line, at)
        o.answered(!line.is_empty())
    }
    a.keyboard(o.typing() || o.game_typing)
    if o.restart && o.note.is_empty() {
        let at = f.time()
        f.reload(t.live(game, at))
    }
    // Pause and release the mouse while o.captured. Handle o.replay this frame.
    u.begin(o.game, o.pad, a.w, a.h, a.dt)
    // Read o.game and o.pad for game controls too, including the closing press.
    u.finish()
    o.draw(mut u.canvas, t)  // before paint
}
```

A caught mouse cannot click the strip. A game text field keeps its shortcuts
until the panel takes the keyboard. Set `o.touch` for a touch screen before the
first tap. `o.replay` asks the game to replay its moment. Always call `answered`
for a nonempty action, even on failure. The panel waits for that call before
accepting another action. A refused note returns to the field or, if you have
started a new note, appears above it.

In the browser `o.restart` lasts one frame. With a draft, show `o.draft_hint()`.
Send or clear the note, leave the field and press `]` again. A manual reload
would lose the note. With the field empty, call `f.reload` with the current mix.
The tab reloads only after the initial restore and a successful save of the mix
and queued answers in session storage. Drafts stay out of storage and the shared
live file. Native players can still switch until they stop and start the game.

### Playing and answering

Switch with `[` and `]` on either page. Open or close with `\`.
When no part is open, press a letter to play a version.
**Try it** or Backspace closes the panel and replays the moment. Without a
moment **Resume** just closes the panel. **Choose** sends the version or mix
you want built in. **Choose Original** asks to leave the game as it was.
A note goes with your choice. To ask for a new round instead, press
**Ask for new versions** or type a note and press Enter.

**Adjust parts** opens the last part you used. Press 1–6 to open a particular
part from either page. On the five marks, Left and Right turn the part down
and up. The open part gives the technique's name. **Values** shows the numbers. While a part is open, press a letter
to take that part from the version. You can also move along **Take it from**
with Left and Right and press Enter. Changes stay when you switch.
**Undo** puts that part back under the version's control.

After two versions have each had two seconds of play, **Hide the names**
lets you compare by feel. Press 1–4 to switch. **Pick** shows the names.
You can still try other versions before you send an answer.

Up, Down and Tab move between controls. Enter or Space presses one.
On the note field this starts typing. Escape leaves the field, goes back
one page or closes the panel. On a phone, tap **Comment** to write.

Hold View and press left or right to switch, down to open, up to replay.
Use the cross to move, A to press and B to go back, including out of a note.
Writing needs a keyboard. During a round you can ask for new versions by pad
without a note.

Rebind with
`o.keys = blood_types.Keys { panel: app.KEY_Q }`. Use 0 to unbind a key or `ui.PAD_NONE`
to unbind View. For a release omit the session, its calls and the `blood_types` dependency.
