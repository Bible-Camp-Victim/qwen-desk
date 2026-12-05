# Qwen Desk

**A Claude-desktop-style Mac app for local models.** Chat, learn, research, make figures, slides and documents, and run real agent tools, with everything on your Mac.

Qwen Desk runs the Claude Code agent harness (through the Claude Agent SDK) against a model served on your Mac by **oMLX**, **LM Studio** or **Ollama**. You get Claude Code's tools, skills, permissions, `/compact` and `/context`, plus a full desktop UI. Built and tuned for **Qwen4-35B-A3B** on Apple Silicon, it works with any model whose server speaks the Anthropic Messages API.

![Design sets](docs/images/design-sets.png)

## Features

| | |
|---|---|
| **Chat like Claude** | Streaming answers with markdown, KaTeX math, code highlighting, thinking blocks and tool rows. Edit or retry any prompt; edits branch the chat and the previous version stays one click away. Copy messages, queue messages while it works, and use slash commands (recognised commands turn blue). |
| **Files in the chat** | Slides, figures, images, PDFs and pages the model makes show up as cards with live previews at the end of its answer. |
| **Rendering** | Inline ```svg figures, ```html interactive widgets (they can send answers back with `sendPrompt`, which is good for quizzes), ```mermaid diagrams, and ```openui generative UI (Thesys OpenUI). |
| **Artifacts** | A library of everything the model made: files in your workspace plus inline figures from chats. Includes a viewer, a code editor with live preview (CodeMirror), "ask the model to change this", export (PNG, PDF, PPTX, DOCX, HTML), present full screen, share and duplicate. |
| **Projects** | A folder of reference files plus standing instructions, shared by related chats. |
| **Scheduled** | Prompts that run on their own: daily, weekdays, hourly, every N minutes or once. The model can create them too. |
| **Plugins** | Browse and install Claude Code plugin marketplaces (including Anthropic's), search the official MCP Registry and add connectors, and install skills from `anthropics/skills`. |
| **Side panel** | Preview, Changes (files edited, with diffs), Files, **Environment**, Side chat (ask a tangent without touching the main thread) and Tasks. |
| **Environment** | Live tokens-per-second chart, average and peak decode speed, time to first token, prefill speed, context ring, model and memory state, and tool servers. |
| **Usage & cost** | Token usage per chat and per day, priced as if you used the model's pay-as-you-go API, plus a monthly cost calculator. Prices are editable and you can add any model. |
| **Share** | Export a chat as PDF, a self-contained web page or Markdown, or send it with the macOS share sheet (AirDrop, Messages, Mail, Notes). |
| **12 design sets** | Each set combines a look (Claude opaque, Clay Glass, Graphite, Noir, Mist), an accent, one of 12 icon styles, a matching app icon and type. Change any part of a set and keep your version. Glass looks use real macOS vibrancy. |
| **Native app** | Swift + WKWebView with a translucent title bar, Liquid Glass vibrancy, a Dock icon that follows your design set, dictation (macOS), ⌘K search and the usual shortcuts. |
| **Tools** | Web search and reading (Exa, with Brave/DuckDuckGo fallbacks), deep research through ChatGPT (Codex CLI), YouTube transcripts (captions or local Whisper), `look_at` (render a file and check it), icon and Wikimedia Commons search, plus whatever CLIs you have (pandoc, marp, typst, …). |

## Requirements

- macOS 14+ on Apple Silicon (32 GB+ recommended for 30B-class models), Node.js 20+, Xcode command-line tools (to build the app).
- A local model server with an **Anthropic-compatible `/v1/messages` endpoint**:
  - [oMLX](https://github.com/jundot/omlx) (fast MLX server with MTP; what this was built on)
  - [LM Studio](https://lmstudio.ai) 0.4.1 or newer, `http://localhost:1234` ([docs](https://lmstudio.ai/docs/developer/anthropic-compat))
  - [Ollama](https://ollama.com) 0.14 or newer, `http://localhost:11434` ([docs](https://docs.ollama.com/api/anthropic-compatibility))
- Optional: `marp`, `pandoc`, `typst`, `rsvg-convert`, `yt-dlp`, `mlx-whisper`, and Google Chrome (HTML→PDF).

## Install

```bash
git clone https://github.com/Bible-Camp-Victim/qwen-desk && cd qwen-desk
./scripts/install.sh
```

The installer builds the UI, sets up the agent's own config in `~/.qwen-desk/claude` (skills, permissions, memory), writes `~/.qwen-desk/config.json` and installs **Qwen Desk.app** to /Applications.

## Configure your model

Edit `~/.qwen-desk/config.json` (see [docs/MODELS.md](docs/MODELS.md)):

```json
{ "baseUrl": "http://localhost:1234", "apiKey": "lmstudio", "model": "qwen4-35b-a3b", "label": "Qwen4 35B-A3B", "contextTokens": 128000 }
```

Pick a model that handles tool calls well, because the agent relies on them. Give it the largest context your memory allows. Chats auto-compact before they reach `contextTokens`.

## How it works

```
Qwen Desk.app (Swift, WKWebView) ──► web UI (React, Vite)
                                       │ WebSocket + JSON API (127.0.0.1:8097, token-protected)
                                       ▼
                              server/index.mjs (Node)
                     ├─ one Claude Agent SDK session per chat (own CLAUDE_CONFIG_DIR)
                     ├─ proxy ─► your model server (/v1/messages): live speed + usage metering
                     ├─ in-process MCP tools (server/tools.mjs) + research MCP (bin/research)
                     └─ artifacts, projects, schedules, plugins (server/plugins.mjs), exports
```

Nothing goes to Anthropic: telemetry, error reporting and update checks are disabled, and the model endpoint is your local server. Web tools reach the internet only when the model searches or reads a page.

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DESIGN.md](docs/DESIGN.md)

## Commands and shortcuts

`/load` `/unload` `/status` `/effort off|low|high|xhigh` `/mode` `/cwd` `/rename` `/memory` `/skills` `/mcp` `/help`, plus Claude Code's `/compact`, `/context`, `/init` and your skills.

⌘N new chat · ⌘K search · ⌘, settings · ⌘\ sidebar · ⌘. stop · ⌘; side chat · ⇧⌘P preview · ⇧⌘E environment · ⇧⌘D changes · ⇧⌘F files · ⇧⌘A artifacts

## Development

```bash
npm run icons      # rebuild icon sets (web/public/icons) and app icons (web/public/appicons)
npm run build      # UI → web/dist
node server/index.mjs   # prints http://127.0.0.1:8097/?k=<token>
./app/build.sh     # Swift app → /Applications
```

Logs: `~/.qwen-desk/server.log`. Chats are Claude Code transcripts in `~/.qwen-desk/claude/projects`.

## License

MIT for this code. The Claude Agent SDK is installed from npm under Anthropic's terms. Qwen is a trademark of Alibaba Cloud. This project is independent and not affiliated with Alibaba Cloud or Anthropic. See [LICENSE](LICENSE) for icon-set licenses.
