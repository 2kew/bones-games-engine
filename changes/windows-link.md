### Added
- `tools/bones` plays native games on Windows: `run`, `play`, `state`, `look`, `screenshot`, `playtest`, `test` and the server for assistants (`mcp`) work there as elsewhere. The game listens on a named pipe that only the same user can open. `record`, `players`, `bench`, live editing and the realm server still need Linux or macOS ([docs/WINDOWS.md](docs/WINDOWS.md)).

### Fixed
- `model`: on Windows a recipe finds the files that it names with `use` and the pictures that it prints.
- `kit`: a folder of assets given as a full path with a drive (`C:/…`, `C:\…`) is taken as one on Windows; `bones scene` and `bones seq` found no scene there.
