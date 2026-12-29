### Added
- `tools/bones types look GAME` shows Original and each version side by side and warns when a change is hard to see. Use `--file ROUND.json` before sending a round.
- Add Blood Types to a game on `kit` with `kit_types.Session`. Start it with `node tools/bones types play GAME`. The round waits in `games/GAME/.takes` until the player comes back.
- In input scripts, press `LeftBracket` or `RightBracket` to switch versions and `Backslash` to open the panel.
- `tools/bones types check` asks for the real name of each new technique where the player switches versions.
- `tools/bones types` checks and sends versions that teach one change at a time, then reads the player's answer. **Adjust parts** shows what each technique is called.
- Compare versions while playing with the new `blood_types` package. Set `BONES_BLOOD_TYPES` to the game's `.takes` folder or, in a local browser, the relay port. Switch with `[` and `]`, then press `\` to open the panel. Use **Adjust parts** to turn a part up or down or take it from another version. Try a blind test, choose your mix or ask for new versions.
