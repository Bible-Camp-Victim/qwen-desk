# Models and servers

Qwen Desk talks to one model server through its Anthropic-compatible Messages API (`POST /v1/messages`). The Claude Code
harness sends tool definitions, streaming requests and an `output_config.effort` value; the server's job is to run them on
your model. Configure it in `~/.qwen-desk/config.json`:

| key | meaning | default |
|---|---|---|
| `baseUrl` | server root (no `/v1`) | `http://127.0.0.1:8095` |
| `apiKey` | sent as `x-api-key` / `Authorization: Bearer` | `omlx-local` |
| `model` | model id exactly as the server lists it in `/v1/models` | `Qwen4-35B-A3B-oQ4e-mtp` |
| `label` | name shown in the UI | `Qwen4 35B-A3B` |
| `contextTokens` | context budget; chats auto-compact before it | `128000` |
| `maxOutputTokens` | per-reply cap | `32000` |
| `about` | one line about you for the system prompt | `{{user}} is a student.` |
| `workspace` | where new files go (and Artifacts looks) | `~/Qwen` |
| `startCommand` / `stopCommand` | argv to start / stop the server, used by the first message and `/unload` | none |

## oMLX (recommended on Apple Silicon)
```bash
uv tool install "git+https://github.com/jundot/omlx"
omlx serve            # 127.0.0.1:8095, models in ~/.omlx/models
```
oMLX reports load state and memory, so the Environment panel and `/status` show them. MTP speculative decoding gives
Qwen4-35B-A3B about 140–155 tok/s on an M5 Max. The `off` thinking level is passed as `output_config.effort: "off"`.

## LM Studio (0.4.1+)
Load a model, start the server (port 1234), then:
```json
{ "baseUrl": "http://localhost:1234", "apiKey": "lmstudio", "model": "<model id from lms ls>" }
```

## Ollama (0.14+)
```json
{ "baseUrl": "http://localhost:11434", "apiKey": "ollama", "model": "qwen4:35b-a3b", "startCommand": ["ollama", "serve"] }
```

## Choosing a model
The agent depends on reliable tool calls and long context. Good fits on a 48 GB Mac: mixture-of-experts models with about
3B active parameters (fast) or dense models up to about 32B at 4-bit. Vision support lets `look_at` check figures. Add the
model's API price in Settings → Usage to see what your usage would cost on a pay-as-you-go API.

## Optional integrations
If `~/.local/bin/pi-delegate` and `~/.local/bin/test-slot` exist (the author's setup for sharing one Mac between several agent
sessions), Qwen Desk uses them to load the model and to queue politely behind GPU benchmarks. Without them it simply talks to
the server.
