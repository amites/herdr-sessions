# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- herdr-sessionsearch as an optional backend: when `herdr-sessionsearch list --json` answers, the list comes from its index; otherwise `index.js` lists as before (also after a 90 s timeout on a first index build).
- Full-text search of what was said: a `/` query and Enter, or Tab, runs `search --json` and shows the matching text under each result.
- Sessions from other machines, with the machine's name on the row and their own group; resuming runs `ssh -t <target> 'cd <folder> && <resume command>'` in a new tab (the Session's ssh `target`, else the machine name). A host that ssh could read as an option, or with whitespace or control characters, is refused, and `--` comes before it.
- Claude desktop app sessions: an `app` tag, archived ones shown with an `archived` tag, and **Open in Claude app** (`open "claude://code/continue?session=<id>"`, macOS). App-only records (no transcript on disk) show by title and folder and only open in the app.
- A details view: folder, branch, machine, agent, id, updated, turns, and for a local Claude Code transcript its cost, models and pull requests (`index.js facts`).
- A short summary in the details, from herdr-sessionsearch's cache or made on open with `claude -p --model claude-haiku-5-5`, with progress and errors inline. Never in the background.
- A right-click menu on rows: Resume, Open in Claude app, copy session ID, resume command, transcript path or folder.
- Pi sessions from herdr-sessionsearch resume with `pi --session <id>`.
- Node tests (`node --test tests/*.test.mjs`) with stand-ins for herdr-sessionsearch and `claude`.

### Changed
- Docked, a click on a session opens its details; the popup still resumes on click, with a hover button for the details. A docked block reloads when it is shown again (for example as a tab of a side panel stack).
- Enter in the search box opens the first session shown.
- Docked, the view fills its block's full width; the popup keeps its fixed size.
- Full-text search passes the typed words after `--`, so a word starting with `-` is searched for, not read as an option.
- herdr-sessionsearch is also looked for in `~/.cargo/bin` and `~/.local/bin`, for an app whose PATH lacks them.
- `index.js` is found through `appHome()`, so `HERDR_APP_HOME` is respected, and its Claude rows carry the transcript `path`.

## [0.2.2] - 2026-11-22

### Fixed
- Antigravity CLI sessions did not show up: the CLI keeps its own database in `~/.gemini/antigravity-cli`, separate from the IDE one in `~/.gemini/antigravity`. Both are read now, merged by id.
- Antigravity folders use the same path spelling as the other agents, so one folder is one group.

## [0.2.1] - 2026-11-22

### Added
- A row of agent filter chips (All, Claude, Codex, Agy, with counts) under the search box, shown only when at least two agents have sessions.

### Changed
- The `codex` / `agy` badge is a little larger and clearer (10 px, `muted`).
- The running-session dot sits in the left gutter, so titles no longer shift right.

## [0.2.0] - 2026-11-22

### Added
- Codex sessions, read from `~/.codex/sessions` and `session_index.jsonl`, resumed with `codex --no-daemon resume <id>`.
- Antigravity sessions, read from `~/.gemini/antigravity/conversation_summaries.db` through Node's built-in `node:sqlite` (read-only), resumed with `agy --conversation <id>`.
- A small `codex` / `agy` badge on those rows, searchable; the folder's "+" starts the agent of its newest session.

### Changed
- The mod is listed as "Agent Sessions".
- `index.js` is split into one isolated reader per agent; a missing agent never hides the others.
- Cursor CLI is documented as not supported yet.

## [0.1.0] - 2026-11-22

### Changed
- The mod is listed as "Claude Sessions" (`mod.json` title) so it is easy to tell apart from other session mods.

### Added
- Popup (`Ctrl+Shift+S`) that lists Claude Code sessions grouped by folder, with search. It can also be docked as a side panel.
- `keys.json` with the default shortcut.
- Hover actions on each folder heading: new Claude session in that folder, and a menu to sort groups (recent or name) or turn grouping off. The choice is saved in `localStorage`. The menu closes on Esc, on a click outside it or after choosing an option.
- SVG chevrons next to the folder names.
- `sessions-button`: a small "Sessions" button for the top bar that opens the popup, so the entry point is visible.
- Resume a session in a new tab with one click.
- Running sessions (detected from `~/.claude/sessions`) are marked with a dot; clicking one focuses its tab instead of running `claude --resume` a second time.
- A "claude.ai" section: your own pinned links (from the clipboard, `claude.ai` links only) plus Projects and Chats shortcuts.
- "Open links in" chip on the claude.ai heading, always showing the current choice and opening a dropdown to change it. Browser (Default, Brave, Chrome, Edge, Firefox) and mode (Normal, New window, Private) are chosen separately, so any combination works; a previously saved combined choice is migrated. Each link's tooltip says where it will open.

[Unreleased]: https://github.com/JhonZBM/herdr-sessions/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/JhonZBM/herdr-sessions/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/JhonZBM/herdr-sessions/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/JhonZBM/herdr-sessions/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/JhonZBM/herdr-sessions/releases/tag/v0.1.0
