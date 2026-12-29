# Blood Types on kit

Try a [round](../../skills/bones/references/blood-types.md) in a game that uses `kit`.
In `package.blood` add this line to `deps`.

```
Dep { name: "kit_types", caps: [.Scheduler] }, Dep { name: "blood_types" }
```

Add `session: kit_types.Session` to `Game`. In `init` make it like this, with
your game's name, and include `session` in the returned `Game`.

```blood
let session = kit_types.Session.open("meadow", || {
    let t = blood_types.BloodTypes {}
    assert t.number("mist", 0.0, .Some(0.0), .Some(0.1))
    t
})
```

Replace the call to `g.k.begin()` at the top of `frame` and read the dials there.

```blood
if !g.session.begin(mut g.k) { return }
if g.session.on() { g.k.desc.weather.fog = g.session.rules.num("mist") }
```

- Just before `show` (also `g.organs.show`) call `g.session.draw(mut g.k)`.
- After each `frame(mut g)`, in both `main` and `web_frame`, call `g.session.end(mut g.k)`.
  It restores held keys even on frames with no picture and sends the last answer on quit.
- After `g.k.keep(now.k)` add `g.session = now.session` so rewind keeps the current round.

Run `tools/bones types play meadow`. During play, `\` opens the panel and frees the mouse.
On a local web page use [a relay](../../docs/BLOOD_TYPES_PROTOCOL.md#local-web-relay).
For replay set `moment: true` on the dials and handle `g.session.replay` after `begin`.

With `BONES_BLOOD_TYPES` unset there is no panel, dial registration or polling.
Leave out the session and both dependencies for a smaller release.
