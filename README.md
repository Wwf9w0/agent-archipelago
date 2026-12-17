<div align="center">

# 🏝️ Agent Archipelago

**Watch your Claude Code, Codex and Antigravity sessions and subagents come alive as a 3D archipelago.**

Every project is an island, every agent an animal. See at a glance who is working, who is waiting for you, and who is done.

![Node.js ≥ 20](https://img.shields.io/badge/node-%E2%89%A5%2020-3c873a?logo=node.js&logoColor=white)
![Zero dependencies](https://img.shields.io/badge/dependencies-none-2ea44f)
![Local only](https://img.shields.io/badge/data-local%20only-0a7ea4)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/screenshot.jpg" alt="Agent Archipelago: projects listed on the left, a 3D island in the middle where each agent of the selected session is an animal" width="900">

</div>

---

## Contents

- [Why](#why)
- [Quick start](#quick-start)
- [Let your agent set it up](#let-your-agent-set-it-up)
- [Codex and Antigravity](#codex-and-antigravity)
- [How it works](#how-it-works)
- [Reading the interface](#reading-the-interface)
- [Commands](#commands)
- [Configuration](#configuration)
- [Connecting other agents](#connecting-other-agents)
- [Privacy and security](#privacy-and-security)
- [Troubleshooting](#troubleshooting)
- [Uninstall](#uninstall)
- [Development](#development)
- [License](#license)

## Why

Once you run several agent sessions at the same time (Claude Code, Codex, Antigravity), each spawning its own subagents, it gets hard to tell which one is busy, which one needs your approval and which one finished an hour ago. Agent Archipelago puts all of them in one live window:

- **Status at a glance.** Projects in the sidebar are color-coded and sorted automatically: 🟢 working on top, 🔴 waiting for you in the middle, ⚪ stopped at the bottom.
- **Your project's own icon.** The app icon of your iOS, Android, Flutter, Expo, Godot or web project is detected and shown next to its name.
- **Only what is happening now.** Finished and abandoned subagents are hidden; one click brings them back.
- **Details one click away.** Click an animal to see that agent's task, the tools it used, an activity chart and a full timeline.
- **Never miss a question.** A waiting agent keeps its question above its head; optional desktop notifications and sounds are available.
- **Nothing to install.** No `npm install`. three.js and Rapier ship with the project and it works offline.

## Quick start

**Requirements:** [Node.js](https://nodejs.org) 20 or newer, at least one of Claude Code, Codex or Antigravity, and a recent browser with WebGL 2. Works on macOS and Linux.

```bash
git clone <repo-url> agent-archipelago
cd agent-archipelago
node setup.mjs
```

That is all. `setup.mjs`:

1. backs up `~/.claude/settings.json`,
2. adds a small Claude Code hook that reports every event to the dashboard (your other settings and hooks are left untouched, and running it again never adds a duplicate),
3. starts the server in the background.

Then open **<http://127.0.0.1:4777>**. Every Claude Code session you start from now on shows up by itself.

> [!TIP]
> Sessions that were already open before setup pick up the hook after you open and close the `/hooks` menu once inside Claude Code.

**Want to look around first?** Play a fake team without installing any hooks:

```bash
node server.mjs      # in one terminal
node demo.mjs        # in another: replays a ~45 second sample session
```

## Let your agent set it up

You can also ask your coding agent to do the installation. Paste the prompt below into a Claude Code session and replace `<FOLDER>` with the path you cloned the project to. For Codex and Antigravity use the same prompt; see [the differences](#codex-and-antigravity) below.

```text
There is a project called "Agent Archipelago" in <FOLDER>. It shows the Claude Code sessions
and subagents running on this machine in a live dashboard.

Connect every Claude Code session on this machine to it, including this one and all
subagents, so that each session's activity streams to the dashboard automatically.

1. Read README.md and setup.mjs first, then tell me briefly what you are going to change.
2. Install with `node setup.mjs`. It adds hooks to ~/.claude/settings.json and makes a
   backup first. Do not touch any other settings or hooks, and never add the same hook twice.
3. Confirm the server is running with `node server.mjs status`, then open http://127.0.0.1:4777.
4. Check that your own session appears on the dashboard. In sessions that were already open,
   hooks take effect after the /hooks menu has been opened and closed once.
5. Finish with a summary: what you changed, where the backup is, and how I can undo it.
```

## Codex and Antigravity

Agent Archipelago works the same way with Codex and Antigravity. Everything is shared (the server, the dashboard, the event format, `report.mjs`, the configuration), with only two differences:

| | Claude Code | Codex · Antigravity |
| --- | --- | --- |
| Agent folder | `.claude/` | `.agent/` |
| Instruction file | `CLAUDE.md` | `AGENT.md` |

So wherever this README says `.claude`, read `.agent`, and wherever it says `CLAUDE.md`, read `AGENT.md`. When you use the setup prompt above in Codex or Antigravity, the agent writes its reporting instructions to `AGENT.md` and keeps its files in `.agent/`.

A minimal `AGENT.md` block that makes the agent report itself through [`report.mjs`](#connecting-other-agents):

```markdown
## Agent Archipelago
Report your progress to the dashboard in <FOLDER>:
- At the start of a session run `node <FOLDER>/report.mjs init --name "<project>" --cwd "$PWD"`
  and remember the printed session id.
- When your state changes run
  `node <FOLDER>/report.mjs --session <id> --agent main --status working|thinking|waiting|idle|done|error --msg "<short note>"`.
- Report each subagent with its own `--agent <name> --parent main`.
```

## How it works

```mermaid
flowchart LR
    A["Claude Code<br/>sessions and subagents"] -- "hook events<br/>(async)" --> B["claude-hook.mjs"]
    B -- "appends a line" --> C[("data/events/<br/>&lt;session&gt;.ndjson")]
    C -- "watches" --> D["server.mjs<br/>127.0.0.1:4777"]
    D -- "live stream (SSE)" --> E["Browser<br/>3D archipelago"]
```

1. **Hook.** On every event (prompt, tool call, subagent start and stop, notification, session end…) Claude Code runs `claude-hook.mjs`. The hook runs **asynchronously**, so it never slows down or blocks Claude; if anything goes wrong it exits silently.
2. **Log.** Each session appends one-line JSON events to its own `data/events/<session>.ndjson` file. Sessions never write to each other's files, so there are no conflicts.
3. **Server.** `server.mjs` watches these files, merges the events and streams them to the browser with [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events). If the server is not running, the first hook starts it.
4. **Interface.** The page in `public/` draws everything with three.js and uses Rapier for physics.

The server has zero dependencies; it only uses Node.js built-in modules.

## Reading the interface

### Projects (sidebar)

| Color | Meaning | Position |
| :--: | --- | --- |
| 🟢 Green | At least one agent is working or thinking | Top |
| 🔴 Red | An agent is waiting for your approval or hit an error | Middle |
| ⚪ Gray | No agent is working | Bottom |

When its state changes, a project slides into its new group. The state is also written next to the color, so it never depends on color alone. Each row shows the project's app icon; projects without one get a monogram.

**Rename a project:** hover over it and click the ✎ pencil (or double-click its name), type the new name and press `Enter` (`Esc` cancels). The name belongs to the project folder, so future sessions there keep it. Clear the field to go back to the folder name. Custom names are stored in `data/names.json`.

### Agents (island)

| Above the animal | State |
| --- | --- |
| Spinning tool cube | Working |
| Orbiting spheres | Thinking |
| Pink exclamation mark and light beam | Waiting for you |
| zZz | Idle |
| Star | Done |
| Red smoke | Error |

The main agent wears a crown and subagents wear colored scarves; stepping-stone paths connect each parent to its children. Every tool call drops a small crate on the island, and messages appear in speech bubbles. You can drag an animal and throw it; if it lands in the sea, it swims back.

**Only the current state is shown.** Finished subagents disappear after 90 seconds, and subagents that have been silent for 30 minutes are hidden right away. The main agent and anyone waiting for you are always visible. Nothing is deleted: use the **show** link under the agent list, or ⚙ Settings › **Show finished agents**, to bring them back.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `⌘K` / `Ctrl K` / `/` | Search projects, agents and commands |
| `1`–`9` · `0` | Jump to a project in the list · whole archipelago |
| `[` `]` | Previous / next agent |
| `F` | Focus the selection |
| `N` | Cycle lighting (real time, day, sunset, night) |
| `M` | Toggle sound |
| `?` | Help |
| `Esc` | Back |

Your selection is kept in the address bar (`#p=project&a=agent`), so a reload brings you back to the same place.

## Commands

| Command | What it does |
| --- | --- |
| `node setup.mjs` | Install or update the hooks and start the server |
| `node setup.mjs --dry-run` | Show what would change without changing anything |
| `node setup.mjs --uninstall` | Remove the hooks (your other hooks are kept) |
| `node server.mjs` | Run the server in the foreground (stop with `Ctrl+C`) |
| `node server.mjs start -d` | Run the server in the background |
| `node server.mjs stop` | Stop the background server |
| `node server.mjs restart` | Restart it; use this after updating |
| `node server.mjs status` | Is the server running? |
| `node demo.mjs` | Replay a fake session |

The same commands are available as `npm run setup`, `npm start`, `npm run stop`, `npm run restart`, `npm run status` and `npm run demo`.

## Configuration

| Environment variable | Default | Description |
| --- | --- | --- |
| `AGENT_UI_PORT` | `4777` | Server port (must match for the hook and the server) |
| `AGENT_UI_DATA` | `./data` | Folder for event logs and cached icons |
| `AGENT_UI_KEEP_DAYS` | `7` | Session files older than this are not loaded at startup (they are not deleted); `0` means no limit |
| `AGENT_UI_OFF` | – | Set to `1` to make the hook a no-op (temporary off switch) |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code settings folder that `setup.mjs` edits |

The settings panel (⚙) covers lighting, quality (Ultra / High / Low, automatic by frame rate by default), sound, desktop notifications, the cinematic camera and showing finished agents. Preferences are stored in the browser. URL parameters work too: `?q=low`, `?light=night`.

## Connecting other agents

The dashboard is not tied to Claude Code; Codex, Antigravity or any tool that can write to an event file can show up. The easiest way is `report.mjs`:

```bash
node report.mjs init --name "Nightly scan"               # → session=nightly-scan-1a2b
node report.mjs --session nightly-scan-1a2b --agent scanner --parent main \
    --name "Scanner" --status working --tool Bash --msg "npm audit"
node report.mjs --session nightly-scan-1a2b --agent scanner --status done
```

Or append lines to `data/events/<session>.ndjson` yourself:

```json
{"ts":1765000000000,"session":"nightly-scan","agent":"scanner","parent":"main","name":"Scanner","status":"working","tool":"Bash","msg":"npm audit","sessionName":"Nightly scan","cwd":"/path/to/project"}
```

States: `working`, `thinking`, `waiting`, `idle`, `done`, `error`. If `cwd` is set, the project icon is detected from there.

## Privacy and security

- **Everything stays on your machine.** The server only listens on `127.0.0.1`; no data leaves your computer and there is no telemetry.
- **Logs contain your prompts.** `data/` holds shortened copies of your prompts and tool summaries. The folder is in `.gitignore`; review it before sharing. **Clear finished** in the sidebar, or the **×** next to a project, deletes logs.
- **Browser protections.** The server only accepts `localhost` / `127.0.0.1` Host headers (against DNS rebinding), checks the origin of delete requests, and never serves files outside `public/`. Responses carry `nosniff`, `X-Frame-Options: DENY` and `no-referrer` headers.
- **Icons are read narrowly.** Only image files inside the project root are read; a small copy is cached in `data/icons/`.
- **The hook cannot affect Claude.** It runs asynchronously, has a 5 second timeout and exits silently on any error.

## Troubleshooting

<details>
<summary><b>The dashboard is empty, my sessions do not show up</b></summary>

- Check the server with `node server.mjs status`; start it with `node server.mjs start -d` if needed.
- In sessions opened before setup, open and close the `/hooks` menu once inside Claude Code, or start a new session.
- `node setup.mjs --dry-run` tells you whether the hooks are installed.
- If the hook cannot find `node` on `PATH` (for example with nvm), make sure Node.js is available in the shell Claude Code starts from.
</details>

<details>
<summary><b>New features do not appear after updating</b></summary>

Node.js reads the server code only at startup: run `node server.mjs restart`, then reload the page.
</details>

<details>
<summary><b>Port 4777 is already in use</b></summary>

Pick another port: `AGENT_UI_PORT=5000 node server.mjs`. Add the variable to your shell profile so the hook uses the same port.
</details>

<details>
<summary><b>The interface is slow</b></summary>

Quality drops automatically based on frame rate. To choose it yourself, use ⚙ Settings › Image quality › Low, or add `?q=low` to the address.
</details>

<details>
<summary><b>The project icon is wrong or missing</b></summary>

The icon is searched for in this order:

1. An icon declared in a config file (`flutter_launcher_icons`, Expo `app.json`, Godot `project.godot`).
2. iOS/macOS `AppIcon.appiconset` and Android `mipmap` icons.
3. Web manifest and favicon.

Flutter's default template icons are used only when nothing else is found. After you change your icon, the new one shows up within a few minutes.
</details>

## Uninstall

```bash
node setup.mjs --uninstall   # removes the hooks and backs up your settings file
node server.mjs stop         # stops the server
```

Then delete the folder. Logs only live in `data/` inside it.

## Development

```bash
npm test     # hook, server, icon, setup and syntax tests (node:test, no dependencies)
```

```text
├── setup.mjs          Install / uninstall the hooks
├── claude-hook.mjs    Claude Code hook bridge (event → ndjson)
├── report.mjs         Reporting CLI for other tools
├── server.mjs         File watcher + SSE + static server + start/stop
├── icons.mjs          Project icon detection and cache
├── demo.mjs           Fake session player
├── public/            Interface (three.js, Rapier, post-processing, sound)
│   └── vendor/        Bundled libraries (no internet needed)
├── test/              node:test tests
└── data/              Local logs (never committed)
```

GitHub Actions runs the tests on macOS and Linux with Node 20, 22 and 24 for every push and pull request.

## License

[MIT](LICENSE). Bundled libraries keep their own licenses: [three.js](https://threejs.org) (MIT, `public/vendor/LICENSE-three.txt`) and [Rapier](https://rapier.rs) (Apache-2.0, `public/vendor/LICENSE-rapier.txt`).
