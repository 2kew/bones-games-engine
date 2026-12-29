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

The numbers are today's value, the least and the most. See [other kinds of dial](../blood_types/README.md#in-your-game).
Replace `g.k.begin()` at the top of `frame` and read the dials there.

```blood
if !g.session.begin(mut g.k) { return }
if g.session.on() { g.k.desc.weather.fog = g.session.rules.num("mist") }
```

- Call `g.session.draw(mut g.k)` after the HUD on **every drawn frame**, even when paused.
  Put it just before `g.k.show`, `g.organs.show`, `g.vox.show`, `g.k.show_flat` or `g.k.open_scene`.
- After each `frame(mut g)`, in both `main` and `web_frame`, call `g.session.end(mut g.k)`.
  It restores held keys even on frames with no picture and sends the last answer on quit.
- After `g.k.keep(now.k)` add `g.session.keep(mut g.k, move now.session)` so rewind keeps the
  current round. Set a lamp or song from its dial again after rewind, even if the dial did not change.

Run `node tools/bones types play meadow`. During play, `\` opens the panel and frees the mouse.
While the game's own page is up (`k.lay_aside(true)`), it keeps the controls. The panel waits.
Draw your page only when `k.aside && !g.session.opened()`. In a game with seats the pads
belong to the players. Use the keyboard or tap the strip to switch versions.
On a local web page use [a relay](../../docs/BLOOD_TYPES_PROTOCOL.md#local-web-relay).
For replay start with `blood_types.BloodTypes { moment: true }`. For example, to let Backspace
repeat a sound, play it again when `g.session.replay` is true after `begin`.

With `BONES_BLOOD_TYPES` unset there is no panel, dial registration or polling.
Leave out the session and both dependencies for a smaller release.
