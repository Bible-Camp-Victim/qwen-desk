// Qwen Desk backend: runs Claude Code (Agent SDK) against the local Qwen4 model on oMLX and serves the UI.
// One live SDK query per open chat; the UI talks to it over a WebSocket on 127.0.0.1.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const HOME = os.homedir();
const DESK = path.join(HOME, ".qwen-desk");
const CONFIG = path.join(DESK, "claude");
process.env.CLAUDE_CONFIG_DIR = CONFIG; // session helpers below read the agent's own store, not the user's Claude Code
const sdk = await import("@anthropic-ai/claude-agent-sdk");
const { deskTools } = await import("./tools.mjs");
const { listArtifacts, inlineArtifact, thumbnail, environment, SpeedMeter, Usage, kindOf } = await import("./extras.mjs");
const { pluginsApi } = await import("./plugins.mjs");

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, "web", "dist");
const PORT = Number(process.env.QWEN_DESK_PORT || 8097);
// Model server settings: ~/.qwen-desk/config.json overrides these defaults (see docs/MODELS.md).
// Any server with an Anthropic-compatible /v1/messages endpoint works: oMLX, LM Studio ≥ 0.4.1, Ollama ≥ 0.14.
const USER_CFG = (() => { try { return JSON.parse(fs.readFileSync(path.join(HOME, ".qwen-desk", "config.json"), "utf8")); } catch { return {}; } })();
const MODEL = USER_CFG.model || "Qwen4-35B-A3B-oQ4e-mtp";
const MODEL_LABEL = USER_CFG.label || "Qwen4 35B-A3B";
const OMLX = String(USER_CFG.baseUrl || "http://127.0.0.1:8095").replace(/\/$/, "");
const OMLX_URL = new URL(OMLX);
const KEY = USER_CFG.apiKey || "omlx-local";
const CONTEXT_MAX = Number(USER_CFG.contextTokens) || 128000;
const MAX_OUTPUT = Number(USER_CFG.maxOutputTokens) || 32000;
const BIN = path.join(HOME, ".local", "bin");
// optional integrations on the author's Mac; everything works without them
const PI_DELEGATE = path.join(BIN, "pi-delegate");
const TEST_SLOT = path.join(BIN, "test-slot");
const HAS_PI = fs.existsSync(PI_DELEGATE), HAS_SLOT = fs.existsSync(TEST_SLOT);
const LEASES = path.join(HOME, ".mtplx", "pi-delegate-leases");
const STAMP = path.join(HOME, ".mtplx", "pi-delegate-last-used");
const RELEASE_FLAG = path.join(HOME, ".mtplx", "pi-delegate-release-requested");
const WORKSPACE = USER_CFG.workspace ? path.resolve(String(USER_CFG.workspace).replace(/^~(?=$|\/)/, HOME)) : path.join(HOME, "Qwen");
const UPLOADS = path.join(DESK, "uploads");
const STATE_FILE = path.join(DESK, "state.json");
const LOG = path.join(DESK, "server.log");
const RESEARCH = fs.existsSync(path.join(BIN, "research")) ? path.join(BIN, "research") : path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "bin", "research"); // Exa search + fetch (falls back to Brave, DuckDuckGo, Wikipedia)
for (const d of [DESK, CONFIG, WORKSPACE, UPLOADS]) fs.mkdirSync(d, { recursive: true });

const TOKEN = (() => {
  const f = path.join(DESK, "token");
  try { return fs.readFileSync(f, "utf8").trim(); } catch {}
  const t = crypto.randomBytes(18).toString("hex");
  fs.writeFileSync(f, t, { mode: 0o600 });
  return t;
})();

const log = (...a) => fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${a.join(" ")}\n`);

// ---------- persistent UI state (pins, per-chat settings, cached command list) ----------
let state = { pins: [], chats: {}, commands: [], defaults: { effort: "high", mode: "default" }, projects: [], schedules: [], hidden: [], sides: {} };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }; } catch {}
const saveState = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
const chatCfg = (sid) => (state.chats[sid] ||= { effort: state.defaults.effort, mode: state.defaults.mode, cwd: WORKSPACE });

// ---------- model lifecycle (shared with pi-delegate: same server, leases, idle timer) ----------
const run = (cmd, args, opts = {}) => new Promise((res) => {
  execFile(cmd, args, { timeout: 15 * 60e3, maxBuffer: 8e6, ...opts }, (err, stdout, stderr) =>
    res({ code: err ? (err.code ?? 1) : 0, out: String(stdout || ""), err: String(stderr || "") }));
});

async function modelStatus() {
  const h = { Authorization: `Bearer ${KEY}` };
  try { // oMLX reports load state and size
    const r = await fetch(`${OMLX}/v1/models/status`, { headers: h, signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const j = await r.json();
      const m = (j.models || []).find((x) => x.id === MODEL);
      if (j.models) return { server: true, loaded: !!m?.loaded, loading: !!m?.is_loading, gb: m?.loaded ? +(m.actual_size / 1e9).toFixed(1) : 0 };
    }
  } catch { return { server: false, loaded: false, loading: false, gb: 0 }; }
  try { // other servers: up if they answer /v1/models; treat a listed model as ready
    const r = await fetch(`${OMLX}/v1/models`, { headers: h, signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    return { server: true, loaded: (j.data || []).some((m) => m.id === MODEL), loading: false, gb: 0 };
  } catch { return { server: false, loaded: false, loading: false, gb: 0 }; }
}

let loadPromise = null;
let modelNote = "";
async function ensureModel() {
  const s = await modelStatus();
  if (s.server) return true;
  if (loadPromise) return loadPromise;
  modelNote = "Loading Qwen4…";
  broadcastStatus();
  if (!HAS_PI && !USER_CFG.startCommand) throw new Error(`The model server at ${OMLX} isn't running. Start it (oMLX, LM Studio or Ollama), or set "startCommand" in ~/.qwen-desk/config.json so Qwen Desk can start it.`);
  loadPromise = (async () => {
    const r = HAS_PI ? await run(PI_DELEGATE, ["--start"]) : await startServerCommand();
    loadPromise = null;
    modelNote = "";
    if (r.code === 4) throw new Error("Not enough free memory to load Qwen4 right now (another app or model holds it). Close something heavy or try /load again.");
    if (!(await modelStatus()).server) throw new Error(`Qwen4 did not start: ${(r.err || r.out).slice(-400)}`);
    broadcastStatus();
    return true;
  })();
  return loadPromise;
}

async function startServerCommand() {
  const [cmd, ...args] = [].concat(USER_CFG.startCommand);
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 1000)); if ((await modelStatus()).server) return { code: 0, out: "", err: "" }; }
  return { code: 1, out: "", err: "the start command ran but the server did not answer within 2 minutes" };
}
function touchStamp() {
  if (!HAS_PI) return;
  const t = new Date();
  try { fs.utimesSync(STAMP, t, t); } catch { try { fs.writeFileSync(STAMP, ""); } catch {} }
  try { fs.unlinkSync(RELEASE_FLAG); } catch {}
}
let activeTurns = 0;
function leaseOn() { activeTurns++; if (!HAS_PI) return; fs.mkdirSync(LEASES, { recursive: true }); fs.writeFileSync(path.join(LEASES, String(process.pid)), ""); touchStamp(); }
function leaseOff() {
  activeTurns = Math.max(0, activeTurns - 1);
  touchStamp();
  if (!activeTurns) try { fs.unlinkSync(path.join(LEASES, String(process.pid))); } catch {}
}
function otherLeases() {
  let n = 0;
  try {
    for (const f of fs.readdirSync(LEASES)) {
      const pid = Number(f);
      if (!pid || pid === process.pid) continue;
      try { process.kill(pid, 0); n++; } catch {}
    }
  } catch {}
  return n;
}

// ---------- GPU courtesy: each turn takes the shared "gpu+" test-slot (waits while a perf test holds "gpu") ----------
// After a turn the slot is kept up to 90 s for quick follow-ups, but dropped within 5 s as soon as anyone else queues for the GPU.
let keptSleeper = null;
let keptTimer = null;
function gpuQueued() {
  if (!HAS_SLOT) return Promise.resolve(false);
  return new Promise((r) => execFile(TEST_SLOT, ["status"], { timeout: 5000 }, (e, out) => r(/^waits\s+\S*gpu/m.test(String(out || "")))));
}
function keepGpu(sleeper) {
  dropGpu();
  keptSleeper = sleeper;
  const started = Date.now();
  const tick = async () => {
    if (keptSleeper !== sleeper) return;
    if (Date.now() - started > 90e3 || (await gpuQueued())) return dropGpu();
    keptTimer = setTimeout(tick, 5000);
  };
  keptTimer = setTimeout(tick, 1000);
}
function dropGpu() {
  if (keptTimer) clearTimeout(keptTimer);
  keptTimer = null;
  if (keptSleeper) { try { process.kill(keptSleeper.pid); } catch {} keptSleeper = null; }
}
let activeGpu = null; // {sleeper, users}: chats of this app share one gpu+ hold
async function gpuHold(live) {
  if (!HAS_SLOT) return null; // no shared-GPU scheduler on this Mac
  if (activeGpu && !activeGpu.sleeper.killed) { activeGpu.users++; return activeGpu.sleeper; }
  if (keptSleeper) { const s = keptSleeper; keptSleeper = null; if (keptTimer) clearTimeout(keptTimer); keptTimer = null; activeGpu = { sleeper: s, users: 1 }; return s; }
  // the hold is bound to this tiny process, which exits within 2 s of the server, so a crash never leaks the slot
  const sleeper = spawn("/bin/sh", ["-c", `while kill -0 ${process.pid} 2>/dev/null; do sleep 2; done`], { detached: true, stdio: "ignore" });
  sleeper.unref();
  // test-slot gives up after -w minutes; keep asking (never run without the slot unless the user clicks "Don't wait")
  for (;;) {
    const code = await requestGpu(live, sleeper);
    if (code === 0) { activeGpu = { sleeper, users: 1 }; live.skipWait = false; return sleeper; }
    if (live.skipWait || live.closed) { live.skipWait = false; try { process.kill(sleeper.pid); } catch {} return null; }
    log("gpu hold timed out, asking again");
  }
}
async function requestGpu(live, sleeper) {
  const hold = spawn(TEST_SLOT, ["hold", "gpu+", "--pid", String(sleeper.pid), "-w", "720", "-n", `Qwen Desk: ${(live.title || "chat").slice(0, 40)}`],
    { env: { ...process.env, TEST_SLOT_OWNER: "qwen-desk" }, stdio: ["ignore", "ignore", "pipe"] });
  live.gpuWait = hold;
  let note = "";
  hold.stderr.on("data", (d) => {
    note += d;
    const line = String(d).trim().split("\n").pop();
    if (line) { live.waitNote = `Waiting for the GPU: ${line}`; sendTo(live.sid, { t: "wait", sid: live.sid, text: live.waitNote }); }
  });
  // keep the note current: who holds the GPU now and how many are queued ahead
  const poll = setInterval(() => execFile(TEST_SLOT, ["status"], { timeout: 5000 }, (e, out) => {
    const lines = String(out || "").split("\n");
    const held = lines.find((l) => /^held\s+gpu\s/.test(l));
    const mine = lines.findIndex((l) => /^waits/.test(l) && l.includes("Qwen Desk"));
    const ahead = mine < 0 ? 0 : lines.slice(0, mine).filter((l) => /^waits\s+\S*gpu/.test(l)).length;
    if (!held) return;
    const m = held.match(/by (\S+)\s+for (\d+) min\s+(.*)$/);
    live.waitNote = `Waiting for the GPU: ${m ? `${m[1]} is measuring (${m[3].trim()}, ${m[2]} min)` : "another session's measurement"}${ahead ? ` · ${ahead} ahead of you` : ""}`;
    sendTo(live.sid, { t: "wait", sid: live.sid, text: live.waitNote });
  }), 8000);
  const code = await new Promise((r) => hold.on("exit", (c) => r(c)));
  clearInterval(poll);
  live.gpuWait = null;
  if (live.waitNote) { live.waitNote = ""; sendTo(live.sid, { t: "wait", sid: live.sid, text: "" }); }
  if (code !== 0 && !live.skipWait) log("gpu hold failed", code, note.slice(-200));
  return code;
}

// ---------- agent configuration ----------
const SYSTEM_TEMPLATE = fs.readFileSync(path.join(ROOT, "server", "system-prompt.md"), "utf8");
// command-line tools worth mentioning to the model, if this Mac has them
const CLI_INFO = [["python3", "python3"], ["uv", "uv"], ["yt-dlp", "yt-dlp"], ["ffmpeg", "ffmpeg"], ["pandoc", "pandoc"], ["typst", "typst"], ["marp", "marp (slides)"], ["rsvg-convert", "rsvg-convert"],
  ["magick", "magick"], ["gws", "gws (Google Workspace)"], ["agent-browser", "agent-browser (web automation with a saved login profile)"], ["firefox-cli", "firefox-cli (the user's own Firefox)"], ["cua", "cua (clicks and types in Mac apps)"], ["research", "research (web search/fetch; `research deep` = ChatGPT research)"]];
const CLIS = CLI_INFO.filter(([b]) => [BIN, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].some((d) => fs.existsSync(path.join(d, b))) || (b === "research" && fs.existsSync(RESEARCH))).map(([, d]) => d).join(", ");
function systemPrompt(cwd, projectId) {
  const now = new Date();
  const proj = projectId && state.projects.find((p) => p.id === projectId);
  const extra = proj ? `\n\n# Project: ${proj.name}\nThis chat belongs to the project "${proj.name}" (folder ${proj.folder}). Files in that folder are the project's knowledge: read them when relevant.${proj.instructions?.trim() ? `\nProject instructions from the user:\n${proj.instructions.trim()}` : ""}` : "";
  return (SYSTEM_TEMPLATE + extra)
    .replaceAll("{{date}}", now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" }))
    .replaceAll("{{cwd}}", cwd)
    .replaceAll("{{workspace}}", WORKSPACE)
    .replaceAll("{{about}}", USER_CFG.about || "{{user}} is a student.")
    .replaceAll("{{user}}", os.userInfo().username)
    .replaceAll("{{model}}", MODEL_LABEL)
    .replaceAll("{{mem}}", String(Math.round(os.totalmem() / 2 ** 30)))
    .replaceAll("{{clis}}", CLIS);
}

function agentEnv(effort = "high", sid = "") {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|OPENAI_|CLAUDECODE|CLAUDE_CODE_)/.test(k)));
  Object.assign(env, {
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${PORT}/omlx/${effort}${sid ? "~" + sid : ""}`, ANTHROPIC_API_KEY: KEY, // via the proxy below (the chat id lets it count usage per chat)
    ANTHROPIC_MODEL: MODEL, ANTHROPIC_SMALL_FAST_MODEL: MODEL,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: MODEL, ANTHROPIC_DEFAULT_SONNET_MODEL: MODEL, ANTHROPIC_DEFAULT_OPUS_MODEL: MODEL,
    CLAUDE_CONFIG_DIR: CONFIG, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1",
    DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "1", DISABLE_COST_WARNINGS: "1",
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(CONTEXT_MAX), // auto-compact keeps chats under it
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(MAX_OUTPUT), BASH_DEFAULT_TIMEOUT_MS: "300000",
    PI_DELEGATE: "1", QWEN_DESK: "1",
    ENABLE_TOOL_SEARCH: "false", // only ~10 MCP tools: load them up front instead of a ToolSearch round trip
    CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1", // Claude-specific skills (claude-api, plugin-authoring…) cost ~2k tokens per request
    TEST_SLOT_OWNER: "qwen-desk",
    PATH: `${BIN}:/opt/homebrew/bin:${process.env.PATH || "/usr/bin:/bin"}`,
  });
  return env;
}

// Claude Code tools the local agent does not get: subagents (a second model context would not fit),
// Anthropic server-side web search, scheduling and remote/cloud tools.
const DISALLOWED = ["Task", "Agent", "WebSearch", "Workflow", "CronCreate", "CronDelete", "CronList", "RemoteTrigger", "Monitor",
  "ScheduleWakeup", "PushNotification", "SendMessage", "ListAgents", "EnterWorktree", "ExitWorktree", "SendUserFile", "Artifact", "ArtifactComments", "ArtifactData"];

// The Claude Code built-ins a local assistant needs; everything else (cron, worktrees, agents, workflows) only costs prompt tokens.
const AGENT_TOOLS = ["Bash", "Read", "Edit", "Write", "NotebookEdit", "WebFetch", "Skill", "TaskStop", "AskUserQuestion", "TodoWrite", "ExitPlanMode"];
const EFFORTS = { off: { thinking: { type: "disabled" }, effort: "low" }, low: { effort: "low" }, high: { effort: "high" }, xhigh: { effort: "xhigh" } };

// ---------- live sessions ----------
const lives = new Map(); // sid -> Live
const clients = new Set();

function broadcast(msg) { const s = JSON.stringify(msg); for (const c of clients) if (c.readyState === 1) c.send(s); }
function sendTo(_sid, msg) { broadcast(msg); }
async function broadcastStatus() { broadcast({ t: "status", model: { ...(await modelStatus()), note: modelNote, label: MODEL_LABEL, id: MODEL }, busy: [...lives.values()].filter((l) => l.busy).map((l) => l.sid) }); }

const usage = new Usage(DESK);
const meter = new SpeedMeter({ file: path.join(DESK, "speed.json"),
  onSample: (sample, live) => broadcast({ t: "speed", sample, live }),
  onStat: (stat) => { usage.add(stat); broadcast({ t: "speed", stat, live: true, chat: stat.sid ? { sid: stat.sid, ...usage.chat(stat.sid) } : null }); } });
let lastChats = [];
const CLAUDE_BIN = path.join(ROOT, "node_modules", "@anthropic-ai", "claude-agent-sdk-darwin-arm64", "claude");
const restartChats = () => { for (const l of [...lives.values()]) if (!l.busy) closeLive(l); };

// a real prompt typed by the user (mirrors the UI's transcript reducer, so prompt indexes line up for edit/retry)
function isPrompt(m) {
  if (m.type !== "user" || m.isMeta || m.isCompactSummary) return false;
  const c = m.message?.content;
  if (Array.isArray(c) && c.some((b) => b.type === "tool_result")) return false;
  const t = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "";
  if (/<command-name>|<local-command-stdout>/.test(t) || /^<(local-command-caveat|system-reminder|command-message|command-args)>/.test(t.trim())) return false;
  if (/^This session is being continued from a previous conversation/.test(t)) return false;
  return true;
}

// ---------- projects & scheduled tasks ----------
const slug = (t) => String(t || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "untitled";
function saveProject(p) {
  if (!p.id) {
    p = { id: crypto.randomUUID().slice(0, 8), name: p.name || "Untitled project", instructions: p.instructions || "", folder: p.folder || "", emoji: p.emoji || "", created: Date.now() };
    if (!p.folder) { p.folder = path.join(WORKSPACE, "Projects", slug(p.name)); fs.mkdirSync(p.folder, { recursive: true }); }
    state.projects.unshift(p);
  } else {
    const cur = state.projects.find((x) => x.id === p.id);
    if (cur) Object.assign(cur, { name: p.name ?? cur.name, instructions: p.instructions ?? cur.instructions, folder: p.folder || cur.folder, emoji: p.emoji ?? cur.emoji });
  }
  saveState();
  broadcast({ t: "projects", list: state.projects });
  return p;
}
function nextRun(s, from = Date.now()) {
  if (s.every === "minutes") return from + Math.max(5, Number(s.minutes) || 60) * 60e3;
  const [h, m] = String(s.at || "08:00").split(":").map(Number);
  const d = new Date(from);
  if (s.every === "hour") { d.setMinutes(m || 0, 0, 0); if (d.getTime() <= from) d.setHours(d.getHours() + 1); return d.getTime(); }
  d.setHours(h || 0, m || 0, 0, 0);
  if (d.getTime() <= from) d.setDate(d.getDate() + 1);
  if (s.every === "weekday") while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.getTime();
}
function saveSchedule(x) {
  let s = x.id && state.schedules.find((y) => y.id === x.id);
  if (!s) { s = { id: crypto.randomUUID().slice(0, 8), enabled: true, created: Date.now() }; state.schedules.unshift(s); }
  Object.assign(s, { name: x.name ?? s.name ?? "Scheduled task", prompt: x.prompt ?? s.prompt ?? "", every: x.every ?? s.every ?? "day", at: x.at ?? s.at, minutes: x.minutes ?? s.minutes, project: x.project ?? s.project ?? "", enabled: x.enabled ?? s.enabled });
  s.next = nextRun(s);
  saveState();
  broadcast({ t: "schedules", list: state.schedules });
  return s;
}
function addSchedule(a) {
  const s = saveSchedule({ name: a.name, prompt: a.prompt, every: a.every, at: a.at, minutes: a.minutes });
  return `Scheduled "${s.name}" (${s.every}${s.at ? " at " + s.at : ""}${s.minutes ? ` every ${s.minutes} min` : ""}); first run ${new Date(s.next).toLocaleString()}. It shows in the Scheduled page and runs while Qwen Desk is open.`;
}
async function runSchedule(s) {
  const sid = crypto.randomUUID();
  const proj = s.project && state.projects.find((p) => p.id === s.project);
  state.chats[sid] = { effort: state.defaults.effort, mode: "default", cwd: proj?.folder || WORKSPACE, project: s.project || "", schedule: s.name };
  s.lastRun = Date.now(); s.lastSid = sid;
  s.next = s.every === "once" ? null : nextRun(s, Date.now() + 1000);
  if (s.every === "once") s.enabled = false;
  saveState();
  broadcast({ t: "schedules", list: state.schedules });
  await submit(null, sid, s.prompt, []);
}
setInterval(() => { const now = Date.now(); for (const s of state.schedules) if (s.enabled && s.next && now >= s.next) runSchedule(s).catch((e) => log("schedule", e?.message)); }, 30e3).unref();
for (const s of state.schedules) if (s.enabled && !s.next) s.next = nextRun(s);

class Live {
  constructor(sid, resume) {
    this.sid = sid;
    this.resume = resume;
    this.queue = [];
    this.waiters = [];
    this.busy = false;
    this.perms = new Map();
    this.closed = false;
    this.title = "";
    this.lastUse = Date.now();
    this.sleeper = null;
    this.turnStart = 0;
    this.pending = 0; // messages queued behind the running turn
    this.starting = false;
    this.held = [];
  }
  input() {
    const self = this;
    return (async function* () {
      while (!self.closed) {
        const m = self.queue.length ? self.queue.shift() : await new Promise((r) => self.waiters.push(r));
        if (m === null) return;
        yield m;
      }
    })();
  }
  push(m) { const w = this.waiters.shift(); if (w) w(m); else this.queue.push(m); }
  start() {
    const cfg = chatCfg(this.sid);
    const opts = {
      model: MODEL, cwd: cfg.cwd, env: agentEnv(cfg.effort, this.sid), systemPrompt: systemPrompt(cfg.cwd, cfg.project), settingSources: ["user"],
      includePartialMessages: true, permissionMode: cfg.mode, allowDangerouslySkipPermissions: true,
      tools: AGENT_TOOLS, disallowedTools: DISALLOWED, additionalDirectories: [WORKSPACE, UPLOADS],
      mcpServers: { desk: deskTools({ openPreview: (p) => broadcast({ t: "preview", sid: this.sid, path: p }), schedule: (a) => addSchedule(a) }),
        ...(fs.existsSync(RESEARCH) ? { web: { type: "stdio", command: RESEARCH, args: ["mcp"] } } : {}),
        // OpenAI web search (ConechoAI/openai-websearch-mcp) once the user saves an API key
        ...(fs.existsSync(path.join(DESK, "keys", "openai")) ? { "openai-websearch": { type: "stdio", command: path.join(BIN, "openai-websearch"), args: [] } } : {}) },
      canUseTool: (name, input, o) => this.askPermission(name, input, o),
      stderr: (d) => log("cc", this.sid.slice(0, 8), String(d).trim().slice(0, 500)),
      ...(EFFORTS[cfg.effort] || EFFORTS.high),
    };
    if (this.resume) opts.resume = this.sid; else opts.sessionId = this.sid;
    this.q = sdk.query({ prompt: this.input(), options: opts });
    this.pump();
  }
  async pump() {
    try {
      for await (const m of this.q) {
        this.lastUse = Date.now();
        if (m.type === "system" && m.subtype === "init") {
          this.resume = true;
          this.q.supportedCommands().then((cmds) => { state.commands = cmds; saveState(); broadcast({ t: "commands", commands: cmds }); }).catch(() => {});
        }
        if (m.type === "result") { if (this.pending > 0) this.pending--; else this.endTurn(m); }
        sendTo(this.sid, { t: "sdk", sid: this.sid, m });
      }
    } catch (e) {
      log("pump error", this.sid, e?.stack || e);
      sendTo(this.sid, { t: "error", sid: this.sid, text: String(e?.message || e) });
    } finally {
      if (this.busy) this.endTurn(null);
      this.closed = true;
      lives.delete(this.sid);
      broadcastStatus();
    }
  }
  async beginTurn(needsModel) {
    this.busy = true;
    this.turnStart = Date.now();
    broadcastStatus();
    if (needsModel) {
      this.sleeper = await gpuHold(this); // wait for the GPU first: the model may be unloaded for others while we wait
      await ensureModel();
    }
    leaseOn();
  }
  endTurn(result) {
    if (!this.busy) return;
    this.busy = false;
    this.pending = 0;
    leaseOff();
    if (this.sleeper) {
      if (activeGpu && activeGpu.sleeper === this.sleeper && --activeGpu.users <= 0) { activeGpu = null; keepGpu(this.sleeper); }
      this.sleeper = null;
    }
    for (const [, p] of this.perms) p.resolve({ behavior: "deny", message: "Turn ended" });
    this.perms.clear();
    broadcastStatus();
    const cfg = state.chats[this.sid];
    if (result && cfg?.schedule && !cfg.titled) { cfg.titled = true; saveState(); sdk.renameSession(this.sid, `${cfg.schedule} · ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`).then(sendSessions).catch(() => {}); }
    else if (result && !cfg?.titled) autoTitle(this);
  }
  askPermission(tool, input, o) {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      this.perms.set(id, { resolve, input, tool, suggestions: o?.suggestions, title: o?.title, reason: o?.decisionReason });
      sendTo(this.sid, { t: "perm", sid: this.sid, id, tool, input, title: o?.title, reason: o?.decisionReason, suggestions: o?.suggestions || [] });
      o?.signal?.addEventListener("abort", () => { this.perms.delete(id); resolve({ behavior: "deny", message: "aborted" }); sendTo(this.sid, { t: "permDone", sid: this.sid, id }); });
    });
  }
}

function getLive(sid) {
  let l = lives.get(sid);
  if (!l) {
    const exists = fs.existsSync(CONFIG) && findTranscript(sid);
    l = new Live(sid, !!exists);
    lives.set(sid, l);
    l.start();
  }
  return l;
}
function findTranscript(sid) {
  const root = path.join(CONFIG, "projects");
  try {
    for (const d of fs.readdirSync(root)) if (fs.existsSync(path.join(root, d, `${sid}.jsonl`))) return path.join(root, d, `${sid}.jsonl`);
  } catch {}
  return null;
}
// Close idle agent processes after 20 minutes (they resume from the transcript on the next message).
setInterval(() => { for (const l of lives.values()) if (!l.busy && Date.now() - l.lastUse > 20 * 60e3) closeLive(l); }, 60e3).unref();
function closeLive(l) { l.closed = true; l.push(null); try { l.q?.close?.(); } catch {} lives.delete(l.sid); }

async function autoTitle(live) {
  const cfg = chatCfg(live.sid);
  cfg.titled = true;
  saveState();
  try {
    const msgs = await sdk.getSessionMessages(live.sid, { limit: 4 });
    const firstUser = msgs.find((m) => m.type === "user");
    let text = firstUser?.message?.content;
    if (Array.isArray(text)) text = text.filter((b) => b.type === "text").map((b) => b.text).join(" ");
    if (!text || String(text).startsWith("<")) return;
    const r = await fetch(`${OMLX}/v1/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ model: MODEL, max_tokens: 24, temperature: 0.3, reasoning_effort: "off", chat_template_kwargs: { enable_thinking: false },
        messages: [{ role: "user", content: `Write a 2-5 word title for a chat that starts with this message. Reply with the title only, no quotes.\n\n${String(text).slice(0, 1500)}` }] }),
      signal: AbortSignal.timeout(30e3),
    });
    const j = await r.json();
    const title = (j.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/["*#]/g, "").trim().split("\n")[0].slice(0, 60);
    if (title) { await sdk.renameSession(live.sid, title); live.title = title; await sendSessions(); }
  } catch (e) { log("title", e?.message); }
}

// ---------- sessions ----------
async function listChats() {
  let list = [];
  try { list = await sdk.listSessions({ limit: 300 }); } catch (e) { log("listSessions", e?.message); }
  const hidden = new Set([...state.hidden, ...Object.values(state.sides)]);
  return list.filter((s) => !hidden.has(s.sessionId)).map((s) => ({
    id: s.sessionId, title: (s.customTitle || s.firstPrompt || s.summary || "New chat").slice(0, 120), updated: s.lastModified, created: s.createdAt,
    cwd: s.cwd, pinned: state.pins.includes(s.sessionId), project: state.chats[s.sessionId]?.project || "",
  })).sort((a, b) => (a.pinned && b.pinned ? state.pins.indexOf(a.id) - state.pins.indexOf(b.id) : b.updated - a.updated));
}
async function sendSessions() { lastChats = await listChats(); broadcast({ t: "sessions", list: lastChats }); }

// ---------- local slash commands (everything else goes to Claude Code: /compact, /context, /init, skills…) ----------
const LOCAL = [
  { name: "load", description: "Load Qwen4 into memory now (~10 s)" },
  { name: "unload", description: "Unload Qwen4 and free ~23 GB (it reloads on the next message)" },
  { name: "status", description: "Model, memory and shared-resource status" },
  { name: "effort", description: "Thinking level: off, low, high, xhigh", argumentHint: "[off|low|high|xhigh]" },
  { name: "mode", description: "Permission mode: default, acceptEdits, plan, bypassPermissions", argumentHint: "[mode]" },
  { name: "cwd", description: "Change this chat's working folder", argumentHint: "<folder>" },
  { name: "rename", description: "Rename this chat", argumentHint: "<title>" },
  { name: "clear", description: "Start a new chat (same as ⌘N)" },
  { name: "resume", description: "Open a past chat" },
  { name: "model", description: "Show the model in use" },
  { name: "mcp", description: "List connected tool servers" },
  { name: "skills", description: "List the agent's skills" },
  { name: "memory", description: "Open the agent's memory file (CLAUDE.md)" },
  { name: "help", description: "Show commands and shortcuts" },
];
const HIDDEN = new Set(["heapdump", "__remote-workflow", "workflow-launch-exec", "team-onboarding", "insights", "fast", "color", "focus", "doctor",
  "auto-mode-setup", "usage", "claude-api", "batch", "run-skill-generator", "plugin-authoring", "workflow-authoring", "list-agents", "agents",
  "loop", "goal", "recap", "config", "output-style", "reload-plugins", "model", "mcp", "clear", "resume", "effort", "security-review", "verify",
  "fewer-permission-prompts", "update-config", "deep-research", "code-review", "simplify", "rename", "autocompact"]);
function commandList() {
  const sdkCmds = (state.commands || []).filter((c) => !HIDDEN.has(c.name)).map((c) => ({ ...c, source: "agent" }));
  return [...LOCAL.map((c) => ({ ...c, source: "app" })), ...sdkCmds];
}

async function localCommand(ws, sid, name, arg) {
  const reply = (text) => ws.send(JSON.stringify({ t: "local", sid, command: name, text }));
  const cfg = sid ? chatCfg(sid) : null;
  switch (name) {
    case "load": {
      reply("Loading Qwen4…");
      try { await ensureModel(); const s = await modelStatus(); reply(`Qwen4 is loaded (${s.gb || "~23"} GB).`); } catch (e) { reply(String(e.message)); }
      return broadcastStatus();
    }
    case "unload": {
      if ([...lives.values()].some((l) => l.busy)) return reply("A chat is still running. Stop it first, then /unload.");
      const others = otherLeases();
      if (!HAS_PI) {
        if (!USER_CFG.stopCommand) return reply(`Unload the model from your model server (${OMLX}); or set "stopCommand" in ~/.qwen-desk/config.json.`);
        for (const l of [...lives.values()]) closeLive(l);
        const [c0, ...a0] = [].concat(USER_CFG.stopCommand);
        const r0 = await run(c0, a0);
        await broadcastStatus();
        return reply(r0.code === 0 ? "Model unloaded." : `Unload failed: ${(r0.err || r0.out).slice(-300)}`);
      }
      if (others) { await run(PI_DELEGATE, ["--release"]); return reply(`Another local-model call is running (${others}). Qwen4 will unload as soon as it finishes.`); }
      for (const l of [...lives.values()]) closeLive(l);
      const r = await run(PI_DELEGATE, ["--stop"]);
      await broadcastStatus();
      return reply(r.code === 0 ? "Qwen4 unloaded. Memory is free; the next message loads it again." : `Unload failed: ${(r.err || r.out).slice(-300)}`);
    }
    case "status": {
      const s = await modelStatus();
      const slots = HAS_SLOT ? await run(TEST_SLOT, ["status"]) : { out: "(no test-slot on this Mac)", err: "" };
      const vm = await run("/usr/bin/memory_pressure", ["-Q"]);
      const free = (vm.out.match(/System-wide memory free percentage: (\d+)%/) || [])[1];
      return reply([
        `**Model:** ${MODEL} — ${s.loaded ? `loaded (${s.gb} GB)` : s.server ? "server up, not in memory" : "not loaded"}`,
        `**Memory free:** ${free ? free + "%" : "?"} of ${Math.round(os.totalmem() / 2 ** 30)} GB`,
        cfg ? `**This chat:** effort ${cfg.effort}, mode ${cfg.mode}, folder \`${cfg.cwd}\`` : "",
        "**Shared resources (test-slot):**", "```", (slots.out || slots.err).trim().slice(0, 2500), "```",
      ].filter(Boolean).join("\n"));
    }
    case "effort": {
      if (!cfg) return reply("Open a chat first.");
      if (!arg) return reply(`Thinking level is **${cfg.effort}**. Use /effort off, low, high or xhigh.`);
      if (!EFFORTS[arg]) return reply("Use one of: off, low, high, xhigh.");
      cfg.effort = arg; state.defaults.effort = arg; saveState();
      const l = lives.get(sid); if (l && !l.busy) closeLive(l); // the next message restarts with the new level
      ws.send(JSON.stringify({ t: "chatcfg", sid, cfg }));
      return reply(`Thinking level set to **${arg}**.`);
    }
    case "mode": {
      if (!cfg) return reply("Open a chat first.");
      const modes = ["default", "acceptEdits", "plan", "bypassPermissions"];
      if (!modes.includes(arg)) return reply(`Mode is **${cfg.mode}**. Choose: ${modes.join(", ")}.`);
      cfg.mode = arg; state.defaults.mode = arg === "bypassPermissions" ? state.defaults.mode : arg; saveState();
      try { await lives.get(sid)?.q?.setPermissionMode(arg); } catch {}
      ws.send(JSON.stringify({ t: "chatcfg", sid, cfg }));
      return reply(`Permission mode: **${arg}**.`);
    }
    case "cwd": {
      if (!cfg) return reply("Open a chat first.");
      if (!arg) return reply(`Folder: \`${cfg.cwd}\``);
      const p = path.resolve(arg.replace(/^~(?=$|\/)/, HOME));
      if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return reply(`No such folder: ${p}`);
      cfg.cwd = p; saveState();
      const l = lives.get(sid); if (l && !l.busy) closeLive(l);
      ws.send(JSON.stringify({ t: "chatcfg", sid, cfg }));
      return reply(`Working folder: \`${p}\``);
    }
    case "rename": {
      if (!sid || !arg) return reply("Usage: /rename <title>");
      try { await sdk.renameSession(sid, arg); chatCfg(sid).titled = true; saveState(); } catch (e) { return reply("Rename works after the first message."); }
      await sendSessions();
      return reply(`Renamed to **${arg}**.`);
    }
    case "model": return reply(`**${MODEL}** (${MODEL_LABEL}) at ${OMLX}, context ${CONTEXT_MAX.toLocaleString()} tokens. Harness: Claude Code (Agent SDK), config in \`${CONFIG}\`. Change it in ~/.qwen-desk/config.json.`);
    case "mcp": {
      const l = lives.get(sid);
      if (!l) return reply("Tool servers start with the chat. Send a message first.");
      try { const st = await l.q.mcpServerStatus(); return reply(st.map((s) => `- **${s.name}**: ${s.status}`).join("\n")); } catch (e) { return reply(String(e.message)); }
    }
    case "skills": {
      const dir = path.join(CONFIG, "skills");
      const rows = [];
      for (const d of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        try { const t = fs.readFileSync(path.join(dir, d, "SKILL.md"), "utf8"); rows.push(`- **${d}**: ${(t.match(/description:\s*(.+)/) || [])[1] || ""}`); } catch {}
      }
      return reply(rows.length ? rows.join("\n") : "No skills installed.");
    }
    case "memory": {
      const f = path.join(CONFIG, "CLAUDE.md");
      if (!fs.existsSync(f)) fs.writeFileSync(f, "# Notes for Qwen\n\n");
      ws.send(JSON.stringify({ t: "preview", sid, path: f }));
      return reply(`Memory file: \`${f}\` (opened in the side pane). Things written there are read at the start of every chat.`);
    }
    case "help": return reply(helpText());
    default: return reply(`Unknown command /${name}`);
  }
}
function helpText() {
  return ["**Commands**", ...commandList().map((c) => `- \`/${c.name}${c.argumentHint ? " " + c.argumentHint : ""}\` — ${c.description || ""}`),
    "", "**Shortcuts:** ⌘N new chat · ⌘K search chats · ⌘\\ toggle sidebar · ⌘. stop · ⌘⇧P preview pane · Esc closes menus · ↑ edits your last message"].join("\n");
}

// ---------- WebSocket protocol ----------
async function onMessage(ws, msg) {
  switch (msg.t) {
    case "hello": {
      ws.send(JSON.stringify({ t: "hello", user: os.userInfo().username, fullName: await fullName(), workspace: WORKSPACE, home: HOME, defaults: state.defaults, commands: commandList(), token: TOKEN,
        projects: state.projects, schedules: state.schedules, sides: state.sides, branches: state.branches || {} }));
      ws.send(JSON.stringify({ t: "speed", history: meter.history.slice(0, 60), live: meter.active.size > 0 }));
      await sendSessions();
      return broadcastStatus();
    }
    case "open": {
      let messages = [];
      try { messages = await sdk.getSessionMessages(msg.sid, { includeSystemMessages: true }); } catch (e) { log("history", e?.message); }
      const l = lives.get(msg.sid);
      return ws.send(JSON.stringify({ t: "history", sid: msg.sid, messages, cfg: chatCfg(msg.sid), busy: !!l?.busy, elapsed: l?.busy ? Date.now() - l.turnStart : 0,
        perms: l ? [...l.perms].map(([id, p]) => ({ id, tool: p.tool, input: p.input, suggestions: p.suggestions || [], title: p.title, reason: p.reason })) : [] }));
    }
    case "send": {
      const sid = msg.sid;
      const text = String(msg.text || "");
      const cfg = chatCfg(sid);
      if (!findTranscript(sid)) {
        if (msg.cwd) cfg.cwd = msg.cwd;
        const d = msg.draft;
        if (d) {
          if (d.mode) cfg.mode = d.mode;
          if (d.effort && EFFORTS[d.effort]) cfg.effort = d.effort;
          const proj = d.project && state.projects.find((p) => p.id === d.project);
          if (proj) { cfg.project = proj.id; cfg.cwd = proj.folder; }
        }
      }
      saveState();
      const m = text.match(/^\/([\w:-]+)\s*([\s\S]*)$/);
      if (m && LOCAL.some((c) => c.name === m[1])) return localCommand(ws, sid, m[1], m[2].trim());
      return submit(ws, sid, text, msg.attachments);
    }
    case "edit": { // edit a past prompt or retry: fork the chat just before it; the new branch takes its place
      const msgs = await sdk.getSessionMessages(msg.sid, { includeSystemMessages: true });
      const prompts = [];
      msgs.forEach((m, i) => { if (isPrompt(m)) prompts.push(i); });
      const at = prompts[msg.idx];
      if (at == null) return ws.send(JSON.stringify({ t: "error", sid: msg.sid, text: "Couldn't find that message to edit." }));
      const l = lives.get(msg.sid);
      if (l?.busy) { try { await l.q.interrupt(); } catch {} }
      const title = lastChats.find((c) => c.id === msg.sid)?.title;
      let to;
      if (at === 0) to = crypto.randomUUID();
      else to = (await sdk.forkSession(msg.sid, { upToMessageId: msgs[at - 1].uuid, ...(title ? { title } : {}) })).sessionId;
      state.chats[to] = { ...chatCfg(msg.sid), titled: at !== 0 };
      state.hidden = [...new Set([...state.hidden, msg.sid])];
      state.pins = state.pins.map((x) => (x === msg.sid ? to : x));
      (state.branches ||= {})[to] = msg.sid;
      saveState();
      await sendSessions();
      return ws.send(JSON.stringify({ t: "forked", from: msg.sid, to, text: msg.text, attachments: msg.attachments || [] }));
    }
    case "restoreBranch": { // bring back the version a chat was edited from
      state.hidden = state.hidden.filter((x) => x !== msg.sid);
      saveState();
      return sendSessions();
    }
    case "fork": { // side chat: a full copy of the chat that runs separately and stays out of the sidebar
      if (!findTranscript(msg.sid)) return ws.send(JSON.stringify({ t: "error", sid: msg.sid, text: "Send a message first; a side chat branches from an existing conversation." }));
      const r = await sdk.forkSession(msg.sid, { title: "Side chat" });
      state.sides[msg.sid] = r.sessionId;
      state.chats[r.sessionId] = { ...chatCfg(msg.sid), titled: true, side: true };
      saveState();
      return ws.send(JSON.stringify({ t: "forked", side: true, from: msg.sid, to: r.sessionId, text: msg.text }));
    }
    case "closeSide": { delete state.sides[msg.sid]; saveState(); return; }
    case "project:save": { const p = saveProject(msg.project || {}); return ws.send(JSON.stringify({ t: "projectSaved", project: p })); }
    case "project:delete": {
      state.projects = state.projects.filter((p) => p.id !== msg.id);
      for (const c of Object.values(state.chats)) if (c.project === msg.id) c.project = "";
      saveState(); broadcast({ t: "projects", list: state.projects }); return sendSessions();
    }
    case "chat:project": { const cfg = chatCfg(msg.sid); cfg.project = msg.project || ""; saveState(); broadcast({ t: "chatcfg", sid: msg.sid, cfg }); return sendSessions(); }
    case "schedule:save": saveSchedule(msg.schedule || {}); return;
    case "schedule:delete": state.schedules = state.schedules.filter((s) => s.id !== msg.id); saveState(); return broadcast({ t: "schedules", list: state.schedules });
    case "schedule:run": { const s = state.schedules.find((x) => x.id === msg.id); if (s) await runSchedule(s); return; }
    case "interrupt": {
      const l = lives.get(msg.sid);
      if (!l) return;
      if (l.gpuWait) { l.skipWait = true; l.gpuWait.kill(); }
      try { await l.q.interrupt(); } catch (e) { log("interrupt", e?.message); }
      return;
    }
    case "skipWait": {
      const l = lives.get(msg.sid);
      if (l?.gpuWait) { l.skipWait = true; l.gpuWait.kill(); }
      return;
    }
    case "perm": {
      const l = lives.get(msg.sid);
      const p = l?.perms.get(msg.id);
      if (!p) return;
      l.perms.delete(msg.id);
      if (msg.decision === "deny") p.resolve({ behavior: "deny", message: msg.message || "The user declined this action." });
      else p.resolve({ behavior: "allow", updatedInput: msg.updatedInput || p.input, ...(msg.decision === "always" && p.suggestions?.length ? { updatedPermissions: p.suggestions } : {}) });
      return broadcast({ t: "permDone", sid: msg.sid, id: msg.id });
    }
    case "setMode": { // from the composer chip: no chat message, just the new setting
      if (!["default", "acceptEdits", "plan", "bypassPermissions"].includes(msg.mode)) return;
      const cfg = chatCfg(msg.sid); cfg.mode = msg.mode;
      if (msg.mode !== "bypassPermissions") state.defaults.mode = msg.mode;
      saveState();
      try { await lives.get(msg.sid)?.q?.setPermissionMode(msg.mode); } catch {}
      return broadcast({ t: "chatcfg", sid: msg.sid, cfg });
    }
    case "setEffort": {
      if (!EFFORTS[msg.effort]) return;
      const cfg = chatCfg(msg.sid); cfg.effort = msg.effort; state.defaults.effort = msg.effort; saveState();
      const l = lives.get(msg.sid); if (l && !l.busy) closeLive(l);
      return broadcast({ t: "chatcfg", sid: msg.sid, cfg });
    }
    case "command": { // quiet: replies become a toast instead of a chat message (used from the new-chat screen)
      const out = msg.quiet ? { send: (x) => { const m = JSON.parse(x); ws.send(m.t === "local" ? JSON.stringify({ t: "toast", text: m.text }) : x); } } : ws;
      return localCommand(out, msg.sid, msg.name, msg.arg || "");
    }
    case "rename": { try { await sdk.renameSession(msg.sid, msg.title); chatCfg(msg.sid).titled = true; saveState(); } catch {} return sendSessions(); }
    case "pin": {
      state.pins = state.pins.filter((x) => x !== msg.sid);
      if (msg.on) state.pins.unshift(msg.sid);
      saveState();
      return sendSessions();
    }
    case "delete": {
      const l = lives.get(msg.sid); if (l) closeLive(l);
      try { await sdk.deleteSession(msg.sid); } catch (e) { const f = findTranscript(msg.sid); if (f) fs.renameSync(f, f + ".deleted"); }
      delete state.chats[msg.sid]; saveState();
      return sendSessions();
    }
    case "pinOrder": { // drag to reorder (or pin) in the sidebar
      state.pins = (msg.order || []).filter((x, i, a) => typeof x === "string" && a.indexOf(x) === i);
      saveState();
      return sendSessions();
    }
    case "cfg": return ws.send(JSON.stringify({ t: "chatcfg", sid: msg.sid, cfg: chatCfg(msg.sid) }));
    case "newChat": {
      const cfg = chatCfg(msg.sid);
      if (msg.cwd) cfg.cwd = msg.cwd;
      saveState();
      return ws.send(JSON.stringify({ t: "chatcfg", sid: msg.sid, cfg }));
    }
  }
}

// start a turn (or queue behind the running one), like typing into Claude Code
async function submit(ws, sid, text, attachments) {
  const live = getLive(sid);
  if (live.busy) {
    live.pending++;
    if (live.starting) live.held.push(buildUser(text, attachments)); // still waiting for model/GPU: keep order
    else live.push(buildUser(text, attachments));
    return;
  }
  const needsModel = !/^\/(context|cost|status)\b/.test(text);
  live.starting = true;
  try {
    await live.beginTurn(needsModel);
  } catch (e) {
    live.starting = false;
    live.held = [];
    live.endTurn(null);
    const err = JSON.stringify({ t: "error", sid, text: String(e.message || e) });
    return ws ? ws.send(err) : broadcast(JSON.parse(err));
  }
  live.starting = false;
  live.push(buildUser(text, attachments));
  for (const h of live.held.splice(0)) live.push(h);
  broadcast({ t: "userEcho", sid, text, attachments: attachments || [] });
  if (!findTranscript(sid)) setTimeout(sendSessions, 1500);
}

function buildUser(text, attachments = []) {
  const content = [];
  const notes = [];
  for (const a of attachments) {
    if (/^image\/(png|jpeg|gif|webp)$/.test(a.mime) && fs.existsSync(a.path) && fs.statSync(a.path).size < 8e6) {
      content.push({ type: "image", source: { type: "base64", media_type: a.mime, data: fs.readFileSync(a.path).toString("base64") } });
      notes.push(`(image attached: ${a.path})`);
    } else notes.push(`(file attached: ${a.path})`);
  }
  content.push({ type: "text", text: notes.length ? `${text}\n\n${notes.join("\n")}` : text });
  return { type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: "" };
}

let cachedName = null;
async function fullName() {
  if (cachedName) return cachedName;
  const r = await run("/usr/bin/id", ["-F"]);
  return (cachedName = r.out.trim() || os.userInfo().username);
}

// ---------- HTTP ----------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".json": "application/json",
  ".pdf": "application/pdf", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".csv": "text/plain; charset=utf-8",
  ".py": "text/plain; charset=utf-8", ".ts": "text/plain; charset=utf-8", ".tsx": "text/plain; charset=utf-8", ".sh": "text/plain; charset=utf-8",
  ".typ": "text/plain; charset=utf-8", ".tex": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8", ".yaml": "text/plain; charset=utf-8", ".toml": "text/plain; charset=utf-8" };
const mimeOf = (p) => MIME[path.extname(p).toLowerCase()] || "application/octet-stream";

function serveFile(res, file, extraHeaders = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": mimeOf(file), "Content-Length": st.size, "Cache-Control": "no-store", ...extraHeaders });
    fs.createReadStream(file).pipe(res);
  });
}

// Pass-through to oMLX for the agent. Claude Code cannot express Qwen's "off" thinking level (it always sends an effort),
// so /omlx/off/ rewrites it; every request also refreshes pi-delegate's idle stamp.
function proxyOmlx(req, res, effort, rest, sid = "") {
  if (req.headers["x-api-key"] !== KEY && req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401); return res.end(); }
  const chunks = [];
  req.on("data", (d) => chunks.push(d));
  req.on("end", () => {
    let body = Buffer.concat(chunks);
    if (body.length && /\/messages/.test(rest)) {
      try {
        const j = JSON.parse(body);
        let changed = false;
        // Claude Code sends its environment block as a mid-conversation `system` message. Qwen's chat template mishandles
        // that (the model starts narrating its reasoning as the answer), so fold such messages into the system prompt.
        if (Array.isArray(j.messages) && j.messages.some((m) => m.role === "system")) {
          const extra = j.messages.filter((m) => m.role === "system").map((m) => ({ type: "text", text: typeof m.content === "string" ? m.content : (m.content || []).map((b) => b.text || "").join("\n") }));
          j.messages = j.messages.filter((m) => m.role !== "system");
          j.system = [...(typeof j.system === "string" ? [{ type: "text", text: j.system }] : j.system || []), ...extra];
          changed = true;
        }
        if (effort === "off") { delete j.thinking; j.output_config = { ...(j.output_config || {}), effort: "off" }; changed = true; }
        if (changed) body = Buffer.from(JSON.stringify(j));
      } catch {}
    }
    if (process.env.QWEN_DESK_DUMP && /\/messages/.test(rest)) try { fs.writeFileSync(path.join(DESK, "last-request.json"), body); } catch {}
    touchStamp();
    const headers = { ...req.headers, host: OMLX_URL.host, "content-length": String(body.length) };
    if (KEY && !headers.authorization) headers.authorization = `Bearer ${KEY}`;
    const up = http.request({ host: OMLX_URL.hostname, port: OMLX_URL.port || 80, method: req.method, path: OMLX_URL.pathname.replace(/\/$/, "") + rest, headers }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      if (/event-stream/.test(String(r.headers["content-type"] || ""))) meter.tap(r, sid, MODEL);
      r.pipe(res);
    });
    up.on("error", (e) => { if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" }); res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: `Qwen4 server unreachable: ${e.message}` } })); });
    res.on("close", () => up.destroy());
    up.end(body);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const om = req.url.match(/^\/omlx\/(off|low|high|xhigh)(?:~([\w-]+))?(\/.*)$/);
  if (om) return proxyOmlx(req, res, om[1], om[3], om[2] || "");
  const p = decodeURIComponent(url.pathname);
  // Local files for previews: /fs/<token>/<absolute path>. The token keeps other local web pages out.
  if (p.startsWith(`/fs/${TOKEN}/`)) {
    const file = path.resolve("/" + p.slice(`/fs/${TOKEN}/`.length));
    if (!file.startsWith(HOME + "/") && !file.startsWith("/private/tmp/") && !file.startsWith("/tmp/")) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      const idx = path.join(file, "index.html");
      if (fs.existsSync(idx)) return serveFile(res, idx);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(fs.readdirSync(file)));
    }
    return serveFile(res, file);
  }
  if (p === "/api/upload" && req.method === "POST") {
    if (req.headers["x-token"] !== TOKEN) { res.writeHead(403); return res.end(); }
    let rawName = "file"; try { rawName = decodeURIComponent(String(req.headers["x-name"] || "file")); } catch {}
    const name = path.basename(rawName).replace(/[^\w.\- ()]/g, "_") || "file";
    const dir = path.join(UPLOADS, new Date().toISOString().slice(0, 10));
    fs.mkdirSync(dir, { recursive: true });
    let dest = path.join(dir, name);
    for (let i = 1; fs.existsSync(dest); i++) dest = path.join(dir, `${path.parse(name).name}-${i}${path.extname(name)}`);
    const out = fs.createWriteStream(dest);
    req.pipe(out);
    out.on("finish", () => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ path: dest, name: path.basename(dest), mime: req.headers["content-type"] || mimeOf(dest) })); });
    return;
  }
  if ((p === "/api/save" || p === "/api/open") && req.method === "POST") {
    if (req.headers["x-token"] !== TOKEN) { res.writeHead(403); return res.end(); }
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      try {
        const j = JSON.parse(body);
        if (p === "/api/save") {
          const dir = path.join(WORKSPACE, j.folder || "figures");
          fs.mkdirSync(dir, { recursive: true });
          let dest = path.join(dir, path.basename(j.name || "figure.svg"));
          for (let i = 1; fs.existsSync(dest); i++) dest = path.join(dir, `${path.parse(j.name).name}-${i}${path.extname(j.name)}`);
          fs.writeFileSync(dest, j.content);
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ path: dest }));
        }
        const f = path.resolve(String(j.path || ""));
        if (!f.startsWith(HOME + "/") || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
        await run("/usr/bin/open", j.reveal ? ["-R", f] : [f]);
        res.writeHead(200); res.end("{}");
      } catch (e) { res.writeHead(400); res.end(String(e.message)); }
    });
    return;
  }
  if (p.startsWith("/api/") && p !== "/api/ls" && p !== "/api/upload" && p !== "/api/save" && p !== "/api/open") {
    if (req.headers["x-token"] !== TOKEN && url.searchParams.get("k") !== TOKEN) { res.writeHead(403); return res.end(); }
    if (p.startsWith("/api/plugins/")) return pluginsApi(req, res, url, { CONFIG, CLAUDE_BIN, HOME, log, restartChats });
    return apiRoute(req, res, url, p).catch((e) => { log("api", p, e?.stack || e); if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: String(e?.message || e) })); });
  }
  if (p === "/api/ls") {
    if (url.searchParams.get("k") !== TOKEN) { res.writeHead(403); return res.end(); }
    const dir = path.resolve((url.searchParams.get("dir") || HOME).replace(/^~(?=$|\/)/, HOME));
    try {
      const items = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith(".")).slice(0, 400)
        .map((d) => ({ name: d.name, dir: d.isDirectory() })).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ dir, items }));
    } catch (e) { res.writeHead(400); return res.end(String(e.message)); }
  }
  // The UI (built by Vite)
  let file = path.join(DIST, p === "/" ? "index.html" : p);
  if (p.startsWith("/assets/") && !fs.existsSync(file)) { res.writeHead(404); return res.end("gone (the app was updated; reload)"); }
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  serveFile(res, file, file.endsWith("index.html") ? { "Cache-Control": "no-store" } : {});
});

// ---------- JSON API: artifacts, environment, search, conversions ----------
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); });
const json = (res, obj, code = 200) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const inHome = (f) => f.startsWith(HOME + "/") && !f.includes("/.ssh/") && !f.startsWith(path.join(DESK, "keys"));
const TEXTY = /\.(svg|html?|md|mmd|txt|csv|json|css|js|mjs|ts|tsx|py|typ|tex|ya?ml|toml|xml)$/i;
function toTrash(f) {
  const dest = path.join(HOME, ".Trash", `${path.parse(f).name} ${new Date().toISOString().slice(11, 19).replace(/:/g, ".")}${path.extname(f)}`);
  fs.renameSync(f, dest);
  return dest;
}
async function apiRoute(req, res, url, p) {
  const q = url.searchParams;
  switch (p) {
    case "/api/artifacts": {
      if (!lastChats.length) lastChats = await listChats();
      const titles = new Map(lastChats.map((c) => [c.id, c.title]));
      return json(res, { items: listArtifacts({ workspace: WORKSPACE, config: CONFIG, titles, hidden: new Set([...state.hidden, ...Object.values(state.sides)]) }) });
    }
    case "/api/artifact": {
      const id = q.get("id") || "";
      if (id.startsWith("chat:")) { const code = inlineArtifact(id); return code == null ? json(res, { error: "gone" }, 404) : json(res, { code }); }
      const f = path.resolve(id.replace(/^file:/, ""));
      if (!inHome(f) || !fs.existsSync(f)) return json(res, { error: "not found" }, 404);
      if (!TEXTY.test(f) || fs.statSync(f).size > 3e6) return json(res, { error: "not a text file" }, 415);
      return json(res, { code: fs.readFileSync(f, "utf8"), path: f });
    }
    case "/api/artifact/save": { // edits from the artifact editor; the previous version goes to ~/.qwen-desk/history
      const b = await readBody(req);
      let f = b.path ? path.resolve(b.path) : "";
      if (!f) {
        const dir = path.join(WORKSPACE, "artifacts");
        fs.mkdirSync(dir, { recursive: true });
        f = path.join(dir, `${slug(b.name || "artifact")}.${String(b.ext || "txt").replace(/[^a-z0-9]/gi, "")}`);
        for (let i = 2; fs.existsSync(f); i++) f = f.replace(/(-\d+)?(\.[^.]+)$/, `-${i}$2`);
      }
      if (!inHome(f)) return json(res, { error: "outside home" }, 403);
      if (fs.existsSync(f)) { const h = path.join(DESK, "history"); fs.mkdirSync(h, { recursive: true }); fs.copyFileSync(f, path.join(h, `${Date.now()}-${path.basename(f)}`)); }
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, String(b.content ?? ""));
      return json(res, { path: f });
    }
    case "/api/artifact/trash": { const b = await readBody(req); const f = path.resolve(String(b.path || "")); if (!inHome(f) || !fs.existsSync(f)) return json(res, { error: "not found" }, 404); return json(res, { trashed: toTrash(f) }); }
    case "/api/artifact/duplicate": {
      const b = await readBody(req); const f = path.resolve(String(b.path || ""));
      if (!inHome(f) || !fs.existsSync(f)) return json(res, { error: "not found" }, 404);
      let d = f.replace(/(\.[^.]+)$/, " copy$1"); for (let i = 2; fs.existsSync(d); i++) d = f.replace(/(\.[^.]+)$/, ` copy ${i}$1`);
      fs.copyFileSync(f, d); return json(res, { path: d });
    }
    case "/api/artifact/rename": {
      const b = await readBody(req); const f = path.resolve(String(b.path || "")); const name = path.basename(String(b.name || ""));
      if (!inHome(f) || !fs.existsSync(f) || !name) return json(res, { error: "bad request" }, 400);
      const d = path.join(path.dirname(f), name); if (fs.existsSync(d)) return json(res, { error: "a file with that name exists" }, 409);
      fs.renameSync(f, d); return json(res, { path: d });
    }
    case "/api/convert": { // export controls: svg→png, slides md→pdf/pptx/html, html→pdf, doc md→docx/pdf
      const b = await readBody(req); const f = path.resolve(String(b.path || "")); const to = String(b.to || "");
      if (!inHome(f) || !fs.existsSync(f)) return json(res, { error: "not found" }, 404);
      const out = f.replace(/\.[^.]+$/, "." + to);
      const ext = path.extname(f).slice(1).toLowerCase();
      let r;
      if (ext === "svg" && to === "png") r = await run("rsvg-convert", ["-w", "2000", "--keep-aspect-ratio", f, "-o", out]);
      else if (ext === "md" && kindOf(f) === "slides") r = await run("marp", ["--no-stdin", "--allow-local-files", "--html", ...(to === "html" ? [] : [`--${to}`]), f, "-o", out], { timeout: 180e3 });
      else if (/^html?$/.test(ext) && to === "pdf") r = await run("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${out}`, "file://" + f], { timeout: 120e3 });
      else if (ext === "md") r = await run("pandoc", [f, "-o", out, ...(to === "pdf" ? ["--pdf-engine=typst"] : [])], { timeout: 120e3 });
      else return json(res, { error: `can't convert .${ext} to .${to}` }, 400);
      return fs.existsSync(out) ? json(res, { path: out }) : json(res, { error: (r.err || r.out).slice(-400) || "conversion failed" }, 500);
    }
    case "/api/thumb": {
      const f = path.resolve(q.get("path") || "");
      if (!inHome(f) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      const t = await thumbnail(f, path.join(DESK, "thumbs")).catch(() => null);
      if (!t) { res.writeHead(404); return res.end(); }
      return serveFile(res, t, { "Cache-Control": "max-age=86400" });
    }
    case "/api/env": {
      const env = await environment({ modelStatus, omlx: OMLX, key: KEY, model: MODEL, label: MODEL_LABEL, contextMax: CONTEXT_MAX, maxOutput: MAX_OUTPUT, testSlot: HAS_SLOT ? TEST_SLOT : "" });
      let mcp = null;
      const l = [...lives.values()].find((x) => x.q);
      if (l) { try { mcp = (await l.q.mcpServerStatus()).map((m) => ({ name: m.name, status: m.status })); } catch {} }
      return json(res, { ...env, mcp, chats: { open: lives.size, running: [...lives.values()].filter((x) => x.busy).length, total: lastChats.length }, speed: meter.history.slice(0, 120) });
    }
    case "/api/search": { // titles + full text of chats
      const term = (q.get("q") || "").trim().toLowerCase();
      if (term.length < 2) return json(res, { items: [] });
      if (!lastChats.length) lastChats = await listChats();
      const items = [];
      for (const c of lastChats) {
        if (items.length >= 40) break;
        if (c.title.toLowerCase().includes(term)) { items.push({ sid: c.id, title: c.title, snippet: "", updated: c.updated }); continue; }
        const f = findTranscript(c.id);
        if (!f) continue;
        let txt = ""; try { txt = fs.readFileSync(f, "utf8"); } catch { continue; }
        const at = txt.toLowerCase().indexOf(term);
        if (at < 0) continue;
        const line = txt.slice(txt.lastIndexOf("\n", at) + 1, txt.indexOf("\n", at) >>> 0);
        let snippet = "";
        try {
          const j = JSON.parse(line);
          const content = j.message?.content;
          const t = typeof content === "string" ? content : (content || []).filter((b) => b.type === "text").map((b) => b.text).join(" ");
          const i = t.toLowerCase().indexOf(term);
          if (i < 0) continue;
          snippet = (i > 60 ? "…" : "") + t.slice(Math.max(0, i - 60), i + 100).replace(/\s+/g, " ") + "…";
        } catch { continue; }
        items.push({ sid: c.id, title: c.title, snippet, updated: c.updated });
      }
      return json(res, { items });
    }
    case "/api/usage": {
      if (req.method === "POST") { const b = await readBody(req); if (b.pricing && typeof b.pricing === "object") usage.setPricing(b.pricing); return json(res, { ok: true }); }
      return json(res, { days: usage.data.days, pricing: usage.pricing, chat: q.get("sid") ? usage.chat(q.get("sid")) : null });
    }
    case "/api/memory": { // the agent's memory file (CLAUDE.md), edited in Settings
      const f = path.join(CONFIG, "CLAUDE.md");
      if (req.method === "POST") { const b = await readBody(req); fs.writeFileSync(f, String(b.text ?? "")); return json(res, { ok: true }); }
      return json(res, { text: fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "" });
    }
  }
  return json(res, { error: "unknown route" }, 404);
}

const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, sock, head) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const origin = req.headers.origin || "";
  const okOrigin = origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}` || origin.startsWith("http://localhost:5173") || origin.startsWith("http://127.0.0.1:5173");
  if (url.pathname !== "/ws" || url.searchParams.get("k") !== TOKEN || !okOrigin) { sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, (ws) => {
    clients.add(ws);
    ws.on("close", () => clients.delete(ws));
    ws.on("message", (d) => { let msg; try { msg = JSON.parse(d); } catch { return; } onMessage(ws, msg).catch((e) => { log("ws", e?.stack || e); ws.send(JSON.stringify({ t: "error", sid: msg.sid, text: String(e?.message || e) })); }); });
  });
});

setInterval(broadcastStatus, 10e3).unref();
function shutdown() {
  for (const l of lives.values()) if (l.gpuWait) { l.skipWait = true; try { l.gpuWait.kill(); } catch {} } // a queued GPU request must not outlive the server
  dropGpu();
  if (activeGpu) { try { process.kill(activeGpu.sleeper.pid); } catch {} activeGpu = null; }
  for (const l of [...lives.values()]) closeLive(l);
  try { fs.unlinkSync(path.join(LEASES, String(process.pid))); } catch {}
  // hand the model back to pi-delegate's idle rules (unloads when nothing else uses it)
  if (HAS_PI) execFile(PI_DELEGATE, ["--release"], () => process.exit(0)); else process.exit(0);
  setTimeout(() => process.exit(0), 3000);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
server.listen(PORT, "127.0.0.1", () => { log(`listening on ${PORT}`); console.log(`Qwen Desk on http://127.0.0.1:${PORT}/?k=${TOKEN}`); });
