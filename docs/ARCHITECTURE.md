# Architecture

- **app/QwenDesk.swift**: native window (AppKit + WKWebView). Starts `server/index.mjs` if it isn't running and stops it on quit.
  Puts an `NSVisualEffectView` behind the transparent page for glass looks, sets the Dock icon from the design set, and
  handles the share sheet, PDF export and dictation. The page reports header drag regions so the window can be moved.
- **server/index.mjs**: HTTP and WebSocket on 127.0.0.1 with a random token (`~/.qwen-desk/token`). Each open chat is one Claude Agent SDK
  `query()` in streaming-input mode with `CLAUDE_CONFIG_DIR=~/.qwen-desk/claude`. Chats are Claude Code transcripts, so
  `/compact`, `/context`, resume, fork (edit/retry, side chats) and plugins work as they do in Claude Code.
  - Model traffic goes through `/omlx/<effort>~<chat>/…`, which rewrites the `off` effort, meters each streamed response
    (time to first token, prefill and decode speed, input/cached/output tokens) and forwards it to the configured server.
  - Local slash commands: /load /unload /status /effort /mode /cwd /rename /model /mcp /skills /memory /help.
  - JSON API: artifacts (index of workspace files plus inline figures in transcripts), thumbnails (Quick Look, or marp for decks),
    conversions (rsvg, marp, pandoc, Chrome), environment, usage and prices, chat search, memory.
- **server/tools.mjs**: in-process MCP tools: youtube_transcript, look_at, icon_search, commons_search, open_preview,
  attach_files (file cards in the chat), schedule_task.
- **server/plugins.mjs**: plugin marketplaces (`claude plugin …`), the MCP Registry, and skills from anthropics/skills.
- **server/extras.mjs**: artifacts scan, thumbnails, environment info, the speed meter, and usage/pricing.
- **bin/research**: web search and fetch as a CLI and stdio MCP server (Exa → Brave → DuckDuckGo → Wikipedia), and `research deep`
  (ChatGPT with web search through the Codex CLI, if you're signed in).
- **web/**: React 19 + zustand. `store.ts` turns SDK messages into transcript items. Components live in `components/`, full-page
  views in `pages/`, design sets in `design.ts`, and tokens and looks in `theme.css`.
- **agent/**: starting config for the agent: skills (figures, teach, slides with topic palettes, documents, openui, google,
  browser), permissions, and a memory template.

Security: the server listens only on 127.0.0.1, every route needs the token, WebSocket origins are checked, `/fs/` serves only files
under your home folder, and the agent asks before commands and file changes unless you pick another permission mode.
