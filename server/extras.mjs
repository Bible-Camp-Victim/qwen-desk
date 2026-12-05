// Qwen Desk server helpers: artifacts library, thumbnails, environment info, live generation-speed meter.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const run = (cmd, args, opts = {}) => new Promise((res) => {
  execFile(cmd, args, { timeout: 60e3, maxBuffer: 8e6, ...opts }, (err, stdout, stderr) =>
    res({ code: err ? (err.code ?? 1) : 0, out: String(stdout || ""), err: String(stderr || "") }));
});

// ---------------- artifacts ----------------
const KIND = { svg: "figure", png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", heic: "image", html: "page", htm: "page",
  md: "document", pdf: "pdf", pptx: "slides", key: "slides", docx: "document", pages: "document", rtf: "document", typ: "document",
  xlsx: "sheet", csv: "sheet", numbers: "sheet", mmd: "diagram", mp4: "video", mov: "video", webm: "video", mp3: "audio", wav: "audio", ipynb: "notebook" };
const SKIP = new Set(["node_modules", ".git", ".venv", "venv", "__pycache__", ".cache", "dist", "build", ".next", "target"]);

export function kindOf(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  let k = KIND[ext] || "file";
  if (ext === "md") { try { if (/^---[\s\S]{0,400}?marp:\s*true/m.test(fs.readFileSync(file, "utf8").slice(0, 600))) k = "slides"; } catch {} }
  if ((ext === "html" || ext === "pdf") && /\/slides?\//i.test(file)) k = "slides";
  return k;
}

function walk(dir, depth, out) {
  if (depth < 0 || out.length > 800) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p, depth - 1, out); continue; }
    const ext = path.extname(e.name).slice(1).toLowerCase();
    if (!KIND[ext]) continue;
    try { const st = fs.statSync(p); out.push({ p, st }); } catch {}
  }
}

const inlineCache = new Map(); // transcript file -> { mtime, items }
const inlineCode = new Map();  // artifact id -> code
const FENCE = /```(svg|html|mermaid)[ \t]*\n([\s\S]*?)```/g;

function scanTranscript(file, sid, title) {
  const st = fs.statSync(file);
  const hit = inlineCache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit.items;
  const items = [];
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch {}
  for (const line of lines) {
    if (!line.includes("```")) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.type !== "assistant") continue;
    const text = (j.message?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    let m, n = 0;
    FENCE.lastIndex = 0;
    while ((m = FENCE.exec(text))) {
      const code = m[2].trim();
      if (code.length < 120) continue;
      const before = text.slice(0, m.index);
      const head = [...before.matchAll(/^#{1,4}\s+(.+)$/gm)].pop()?.[1] || (code.match(/<title>([^<]{3,80})<\/title>/i) || [])[1] || "";
      const id = `chat:${sid}:${j.uuid}:${n++}`;
      const hash = crypto.createHash("sha1").update(code).digest("hex").slice(0, 16);
      inlineCode.set(id, code.slice(0, 400e3));
      items.push({ id, hash, source: "chat", sid, kind: m[1] === "svg" ? "figure" : m[1] === "html" ? "page" : "diagram", ext: m[1] === "mermaid" ? "mmd" : m[1],
        title: head.replace(/[*_`#]/g, "").trim().slice(0, 80) || title || "Untitled", updated: Date.parse(j.timestamp) || st.mtimeMs, size: code.length });
    }
  }
  inlineCache.set(file, { mtime: st.mtimeMs, items });
  return items;
}

export function listArtifacts({ workspace, config, titles, hidden }) {
  const files = [];
  walk(workspace, 5, files);
  const out = files.map(({ p, st }) => ({ id: "file:" + p, source: "file", path: p, kind: kindOf(p), ext: path.extname(p).slice(1).toLowerCase(),
    title: path.basename(p), folder: path.relative(workspace, path.dirname(p)) || "", updated: st.mtimeMs, size: st.size }));
  const seen = new Set();
  const root = path.join(config, "projects");
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch {}
  for (const d of dirs) {
    let fl = [];
    try { fl = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".jsonl")); } catch {}
    for (const f of fl) {
      const sid = f.slice(0, -6);
      if (hidden.has(sid)) continue;
      for (const it of scanTranscript(path.join(root, d, f), sid, titles.get(sid))) {
        if (seen.has(it.hash)) continue;
        seen.add(it.hash);
        out.push({ ...it, chat: titles.get(sid) || "" });
      }
    }
  }
  return out.sort((a, b) => b.updated - a.updated).slice(0, 1000);
}
export const inlineArtifact = (id) => inlineCode.get(id);

// ---------------- thumbnails (Quick Look, cached) ----------------
export async function thumbnail(file, cacheDir) {
  const st = fs.statSync(file);
  const key = crypto.createHash("sha1").update(file + st.mtimeMs).digest("hex");
  const out = path.join(cacheDir, key + ".png");
  if (fs.existsSync(out)) return out;
  fs.mkdirSync(cacheDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(cacheDir, "t-"));
  try {
    if (kindOf(file) === "slides" && file.endsWith(".md")) {
      await run("marp", ["--no-stdin", "--image", "png", "-o", path.join(tmp, "s.png"), file], { timeout: 60e3 });
      const made = fs.readdirSync(tmp).find((f) => f.endsWith(".png"));
      if (made) fs.renameSync(path.join(tmp, made), out);
    }
    if (!fs.existsSync(out)) {
      await run("/usr/bin/qlmanage", ["-t", "-s", "560", "-o", tmp, file], { timeout: 30e3 });
      const made = fs.readdirSync(tmp).find((f) => f.endsWith(".png"));
      if (made) fs.renameSync(path.join(tmp, made), out);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return fs.existsSync(out) ? out : null;
}

// ---------------- environment ----------------
let staticInfo = null;
export async function environment({ modelStatus, omlx, key, model, label, contextMax, maxOutput, testSlot }) {
  if (!staticInfo) {
    const [chip, mem, osv, cores] = await Promise.all([run("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"]), run("/usr/sbin/sysctl", ["-n", "hw.memsize"]),
      run("/usr/bin/sw_vers", ["-productVersion"]), run("/usr/sbin/sysctl", ["-n", "hw.perflevel0.physicalcpu", "hw.perflevel1.physicalcpu"])]);
    const [p, e] = cores.out.trim().split("\n").map(Number);
    staticInfo = { chip: chip.out.trim() || os.cpus()[0]?.model, memGB: Math.round(Number(mem.out.trim()) / 2 ** 30), macos: osv.out.trim(), cores: p ? `${p}P + ${e || 0}E` : String(os.cpus().length), node: process.version };
  }
  const [ms, pressure, models, slots] = await Promise.all([
    modelStatus(),
    run("/usr/bin/memory_pressure", ["-Q"]),
    fetch(`${omlx}/v1/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(2500) }).then((r) => r.json()).catch(() => null),
    testSlot && fs.existsSync(testSlot) ? run(testSlot, ["status"], { timeout: 5000 }) : Promise.resolve(null),
  ]);
  const free = Number((pressure.out.match(/free percentage: (\d+)%/) || [])[1] || 0);
  return {
    ...staticInfo, memFreePct: free, model: { id: model, label, ...ms, contextMax, maxOutput, server: omlx },
    models: (models?.data || []).map((m) => ({ id: m.id, owned: m.owned_by })), slots: slots ? slots.out.trim().split("\n").slice(0, 14) : null,
  };
}

// ---------------- generation speed ----------------
// Taps the model's SSE stream as it passes through the proxy. Live samples estimate tokens from characters (calibrated
// against the exact output_tokens the server reports at the end of each message); each finished message gives an exact stat.
export class SpeedMeter {
  constructor({ file, onSample, onStat }) {
    this.file = file; this.onSample = onSample; this.onStat = onStat;
    this.active = new Set(); this.cpt = 3.6; this.timer = null; this.lastChars = 0; this.lastT = 0;
    try { this.history = JSON.parse(fs.readFileSync(file, "utf8")); } catch { this.history = []; }
  }
  tap(stream, sid, model) {
    const s = { t0: Date.now(), first: 0, chars: 0, input: 0, cached: 0, output: 0, buf: "", sid, model };
    this.active.add(s);
    this.ensureTimer();
    stream.on("data", (d) => {
      s.buf += d;
      let i;
      while ((i = s.buf.indexOf("\n")) >= 0) {
        const line = s.buf.slice(0, i); s.buf = s.buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        let j; try { j = JSON.parse(line.slice(5)); } catch { continue; }
        if (j.type === "message_start") { const u = j.message?.usage || {}; s.cached = u.cache_read_input_tokens || 0; s.input = (u.input_tokens || 0) + s.cached + (u.cache_creation_input_tokens || 0); }
        else if (j.type === "content_block_delta") {
          const d2 = j.delta || {};
          const n = (d2.text || d2.thinking || d2.partial_json || "").length;
          if (n && !s.first) s.first = Date.now();
          s.chars += n;
        } else if (j.type === "message_delta" && j.usage) {
          if (j.usage.output_tokens) s.output = j.usage.output_tokens;
          // with prompt caching (Claude Code marks cache_control) oMLX reports input only here, split into cache read/creation
          const u = j.usage, inp = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
          if (inp) { s.input = inp; s.cached = u.cache_read_input_tokens || 0; }
        }
      }
    });
    const done = () => {
      if (!this.active.delete(s)) return;
      const end = Date.now();
      if (s.output && s.chars) this.cpt = this.cpt * 0.7 + (s.chars / s.output) * 0.3;
      const out = s.output || Math.round(s.chars / this.cpt);
      if (!s.first || out < 2) return;
      // a reply that arrives in one burst (e.g. a single tool call) has almost no measurable decode time:
      // fall back to the whole request so the speed stays realistic instead of 100k+ tok/s
      let gen = Math.max(1, end - s.first) / 1000;
      if (gen < 0.25) gen = Math.max(1, end - s.t0) / 1000;
      const pre = Math.max(1, s.first - s.t0) / 1000;
      const stat = { id: crypto.randomUUID().slice(0, 8), at: end, sid: s.sid, model: s.model, input: s.input, cached: s.cached, output: out, ms: end - s.t0,
        ttft: Math.round(s.first - s.t0), tps: +(out / gen).toFixed(1), prefill: s.input ? Math.round(s.input / pre) : 0 };
      this.history = [stat, ...this.history].slice(0, 300);
      try { fs.writeFileSync(this.file, JSON.stringify(this.history)); } catch {}
      this.onStat(stat);
    };
    stream.on("end", done); stream.on("close", done); stream.on("error", done);
  }
  ensureTimer() {
    if (this.timer) return;
    this.lastChars = 0; this.lastT = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      const chars = [...this.active].reduce((a, s) => a + s.chars, 0) + (this.doneChars || 0);
      let delta = 0;
      for (const s of this.active) { delta += s.chars - (s.seen || 0); s.seen = s.chars; }
      const tps = +(delta / this.cpt / ((now - this.lastT) / 1000)).toFixed(1);
      this.lastT = now;
      this.onSample({ t: now, tps: Math.max(0, tps) }, this.active.size > 0);
      if (!this.active.size) { clearInterval(this.timer); this.timer = null; }
      void chars;
    }, 500);
  }
}

// ---------------- usage & API-price estimates ----------------
// What the tokens this Mac generated would cost on a pay-as-you-go API. Prices per 1M tokens, editable in Settings → Usage.
export const DEFAULT_PRICING = {
  "Qwen4-35B-A3B-oQ4e-mtp": { label: "Qwen4 35B-A3B", input: 0.06, cached: 0.003, output: 0.36, source: "Alibaba Cloud Model Studio, Dec 2026", url: "https://www.alibabacloud.com/help/en/model-studio/qwen4-35b-a3b" },
};
export class Usage {
  constructor(dir) {
    this.file = path.join(dir, "usage.json"); this.pfile = path.join(dir, "pricing.json");
    try { this.data = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { this.data = { days: {}, chats: {} }; }
    try { this.pricing = { ...DEFAULT_PRICING, ...JSON.parse(fs.readFileSync(this.pfile, "utf8")) }; } catch { this.pricing = { ...DEFAULT_PRICING }; }
  }
  add(stat) {
    const day = new Date(stat.at).toLocaleDateString("en-CA");
    const m = stat.model || "unknown";
    const d = ((this.data.days[day] ||= {})[m] ||= { in: 0, cached: 0, out: 0, req: 0, ms: 0 });
    d.in += stat.input - (stat.cached || 0); d.cached += stat.cached || 0; d.out += stat.output; d.req++; d.ms += stat.ms;
    if (stat.sid) { const c = (this.data.chats[stat.sid] ||= { in: 0, cached: 0, out: 0, req: 0, model: m }); c.in += stat.input - (stat.cached || 0); c.cached += stat.cached || 0; c.out += stat.output; c.req++; }
    clearTimeout(this.t); this.t = setTimeout(() => { try { fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch {} }, 2000);
  }
  cost(model, u) { const p = this.pricing[model]; return p ? (u.in * p.input + u.cached * p.cached + u.out * p.output) / 1e6 : 0; }
  chat(sid) { const c = this.data.chats[sid]; return c ? { ...c, cost: this.cost(c.model, c) } : null; }
  setPricing(p) { this.pricing = p; fs.writeFileSync(this.pfile, JSON.stringify(p, null, 1)); }
}
