// Plugins / Connectors / Skills management API for Qwen Desk.
// Called by the main server for every /api/plugins/* path (after the auth check).
//   pluginsApi(req, res, url, ctx)  ctx = { CONFIG, CLAUDE_BIN, HOME, log, restartChats }
// Plugins and marketplaces go through the bundled `claude plugin ...` CLI, user-scope MCP servers through
// `claude mcp add-json/remove --scope user` (they live in $CONFIG/.claude.json -> mcpServers), skills are plain
// folders in $CONFIG/skills/<name>/. Everything runs with CLAUDE_CONFIG_DIR=ctx.CONFIG.
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const CLI_TIMEOUT = 120_000;
const REGISTRY = "https://registry.modelcontextprotocol.io/v0.1/servers";
const SKILLS_REPO = "anthropics/skills";
const BUILTIN_MARKET = "anthropic-plugin-directory";

// Storefronts worth offering before they are added (all verified to carry .claude-plugin/marketplace.json).
const SUGGESTED = [
  { name: "claude-plugins-official", source: "anthropics/claude-plugins-official", description: "Anthropic's official plugin marketplace (LSP, MCP, skills and workflow plugins)." },
  { name: "claude-code-plugins", source: "anthropics/claude-code", description: "Example plugins that ship with the Claude Code repository." },
  { name: "knowledge-work-plugins", source: "anthropics/knowledge-work-plugins", description: "Role and tool plugins for knowledge work: sales, support, data, finance, legal and more." },
  { name: "life-sciences", source: "anthropics/life-sciences", description: "Life-science plugins: clinical trial protocols and research workflows." },
  { name: "superpowers-marketplace", source: "obra/superpowers-marketplace", description: "Community marketplace by Jesse Vincent: the Superpowers skills library and friends." },
];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

// ---------- small helpers ----------
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 2_000_000) throw bad("request body too large");
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") || {}; }
  catch { throw bad("invalid JSON body"); }
}

const str = (v) => (typeof v === "string" ? v.trim() : "");
function need(v, what) { const s = str(v); if (!s) throw bad(`${what} is required`); return s; }
function checkPluginId(id) {
  if (!/^[A-Za-z0-9][\w.-]*(@[A-Za-z0-9][\w.-]*)?$/.test(id)) throw bad("invalid plugin id");
  return id;
}
function checkName(n, what = "name") {
  if (!/^[A-Za-z0-9][\w.-]*$/.test(n)) throw bad(`invalid ${what} (letters, digits, dot, dash, underscore)`);
  return n;
}
function checkSource(s) {
  if (!s || s.startsWith("-") || /[\n\r\0]/.test(s)) throw bad("invalid marketplace source");
  return s;
}

// serialise everything that writes CLI-managed config so two clicks never race
let lock = Promise.resolve();
function exclusive(fn) {
  const run = lock.then(fn, fn);
  lock = run.then(() => {}, () => {});
  return run;
}

function cliEnv(ctx) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    // the desk server runs inside a Claude-ish environment; a child CLI must not inherit session/auth vars
    if (/^(ANTHROPIC_|OPENAI_|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_|AI_AGENT$|CLAUDE_PID$|CLAUDE_EFFORT$)/.test(k)) continue;
    env[k] = v;
  }
  env.CLAUDE_CONFIG_DIR = ctx.CONFIG;
  env.NO_COLOR = "1";
  return env;
}

function cli(ctx, args, { timeout = CLI_TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(ctx.CLAUDE_BIN, args, { env: cliEnv(ctx), timeout, maxBuffer: 64 * 1024 * 1024, cwd: ctx.HOME }, (err, stdout, stderr) => {
      const out = String(stdout || ""), errOut = String(stderr || "");
      if (err) {
        const msg = (errOut.trim() || out.trim() || err.message).split("\n").filter((l) => !/^Warning: no stdin/.test(l)).join("\n").trim();
        const e = new HttpError(err.killed ? 504 : 500, err.killed ? `claude ${args.slice(0, 2).join(" ")} timed out` : msg || "command failed");
        e.stdout = out; e.stderr = errOut;
        return reject(e);
      }
      resolve({ stdout: out, stderr: errOut });
    });
    child.stdin?.end(); // no TTY, no input
  });
}

async function cliJson(ctx, args, opts) {
  const { stdout } = await cli(ctx, args, opts);
  try { return JSON.parse(stdout); } catch { throw new HttpError(502, `unexpected CLI output for ${args.slice(0, 3).join(" ")}`); }
}

const sh = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const c = execFile(cmd, args, { timeout: 60_000, maxBuffer: 64 * 1024 * 1024, encoding: "buffer", ...opts }, (e, so, se) => e ? reject(Object.assign(e, { stderr: String(se || "") })) : resolve(so));
  c.stdin?.end();
});

async function fetchJson(u, headers = {}, timeout = 30_000) {
  const r = await fetch(u, { headers: { accept: "application/json", "user-agent": "qwen-desk", ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new HttpError(r.status === 404 ? 404 : 502, `${new URL(u).host} answered ${r.status}`);
  return r.json();
}

// ---------- caches ----------
let availCache = null; // { at, data }  (claude plugin list --available --json)
let installedCache = null;
const invalidate = () => { availCache = null; installedCache = null; };

async function listJson(ctx, extra = []) {
  return cliJson(ctx, ["plugin", "list", "--json", ...extra]);
}
async function getInstalled(ctx) {
  const list = await listJson(ctx);
  return list.filter((p) => !String(p.id).endsWith("@builtin"));
}
async function getAvailable(ctx) {
  if (availCache && Date.now() - availCache.at < 5 * 60_000) return availCache.data;
  const d = await listJson(ctx, ["--available"]);
  availCache = { at: Date.now(), data: d.available || [] };
  return availCache.data;
}
async function getMarkets(ctx) {
  const m = await cliJson(ctx, ["plugin", "marketplace", "list", "--json"]).catch(() => []);
  return Array.isArray(m) ? m : [];
}

const authorName = (a) => (!a ? "" : typeof a === "string" ? a : a.name || "");

// ---------- MCP config ----------
const claudeJson = (ctx) => path.join(ctx.CONFIG, ".claude.json");
const uiFile = (ctx) => path.join(ctx.CONFIG, ".qwen-desk-plugins.json"); // our own bookkeeping (disabled servers, skill origins)

async function readJsonFile(f, dflt) {
  try { return JSON.parse(await fsp.readFile(f, "utf8")); } catch { return dflt; }
}
async function writeJsonAtomic(f, obj) {
  const tmp = `${f}.tmp-${process.pid}-${Date.now()}`;
  await fsp.writeFile(tmp, JSON.stringify(obj, null, 2));
  await fsp.rename(tmp, f);
}
const readUi = async (ctx) => {
  const d = await readJsonFile(uiFile(ctx), {});
  d.mcpDisabled ||= {}; d.skills ||= {};
  return d;
};

function describeMcp(name, cfg, enabled) {
  const type = cfg.type || (cfg.url ? "http" : "stdio");
  return { name, type, ...(cfg.command ? { command: cfg.command } : {}), ...(cfg.args ? { args: cfg.args } : {}),
    ...(cfg.url ? { url: cfg.url } : {}), envKeys: Object.keys(cfg.env || {}), enabled, scope: "user" };
}

async function listMcp(ctx) {
  const cj = await readJsonFile(claudeJson(ctx), {});
  const ui = await readUi(ctx);
  const out = Object.entries(cj.mcpServers || {}).map(([n, c]) => describeMcp(n, c || {}, true));
  for (const [n, c] of Object.entries(ui.mcpDisabled)) if (!out.some((x) => x.name === n)) out.push(describeMcp(n, c || {}, false));
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- skills ----------
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let [, k, v] = kv;
    if (/^[>|][+-]?$/.test(v)) {
      const parts = [];
      while (i + 1 < lines.length && /^\s+\S|^\s*$/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(v.startsWith(">") ? " " : "\n").trim();
    } else {
      const parts = [v];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(" ").trim();
    }
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

async function listLocalSkills(ctx) {
  const dir = path.join(ctx.CONFIG, "skills");
  const ui = await readUi(ctx);
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return []; }
  const out = [];
  for (const n of names.sort()) {
    if (n.startsWith(".")) continue;
    const sk = path.join(dir, n, "SKILL.md");
    let text;
    try { text = await fsp.readFile(sk, "utf8"); } catch { continue; }
    const fm = parseFrontmatter(text);
    out.push({ name: fm.name || n, folder: n, description: fm.description || "", path: path.join(dir, n), source: ui.skills[n] ? "github" : "local" });
  }
  return out;
}

let skillCache = null; // { at, tree, items }
async function ghApi(endpoint) {
  try {
    const so = await sh("gh", ["api", endpoint]);
    return JSON.parse(so.toString("utf8"));
  } catch {
    return fetchJson(`https://api.github.com/${endpoint}`);
  }
}
async function ghRaw(repoPath, ref = "HEAD") {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${SKILLS_REPO}/${ref}/${repoPath.split("/").map(encodeURIComponent).join("/")}`, { signal: AbortSignal.timeout(30_000), headers: { "user-agent": "qwen-desk" } });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
  } catch { /* fall through to gh */ }
  const so = await sh("gh", ["api", `repos/${SKILLS_REPO}/contents/${repoPath.split("/").map(encodeURIComponent).join("/")}`, "-H", "Accept: application/vnd.github.raw"]);
  return so;
}
async function skillTree() {
  if (skillCache && Date.now() - skillCache.at < 10 * 60_000) return skillCache;
  const t = await ghApi(`repos/${SKILLS_REPO}/git/trees/HEAD?recursive=1`);
  const tree = t.tree || [];
  const dirs = tree.filter((e) => e.type === "blob" && /^skills\/[^/]+\/SKILL\.md$/.test(e.path)).map((e) => e.path.split("/")[1]);
  const items = await Promise.all(dirs.map(async (d) => {
    let fm = {};
    try { fm = parseFrontmatter((await ghRaw(`skills/${d}/SKILL.md`)).toString("utf8")); } catch { /* keep empty */ }
    return { name: fm.name || d, description: fm.description || "", path: `skills/${d}` };
  }));
  items.sort((a, b) => a.name.localeCompare(b.name));
  skillCache = { at: Date.now(), tree, items };
  return skillCache;
}

// ---------- registry ----------
function mapRegistry(entry) {
  const s = entry.server || entry;
  const meta = entry._meta?.["io.modelcontextprotocol.registry/official"] || {};
  const packages = (s.packages || []).map((p) => ({
    type: p.registryType, identifier: p.identifier, version: p.version, transport: p.transport?.type || "stdio",
    runtimeHint: p.runtimeHint,
    env: (p.environmentVariables || []).map((e) => e.name),
    envInfo: (p.environmentVariables || []).map((e) => ({ name: e.name, description: e.description || "", required: !!e.isRequired, secret: !!e.isSecret, default: e.default })),
    args: (p.packageArguments || []).filter((a) => a.type === "positional" && a.value).map((a) => a.value),
    runtimeArgs: (p.runtimeArguments || []).filter((a) => a.type === "positional" && a.value).map((a) => a.value),
  }));
  const remotes = (s.remotes || []).map((r) => ({
    type: r.type === "streamable-http" ? "http" : r.type, url: r.url,
    headers: (r.headers || []).map((h) => ({ name: h.name, description: h.description || "", required: !!h.isRequired, secret: !!h.isSecret })),
  }));
  return { name: s.name, title: s.title || "", description: s.description || "", version: s.version || "", website: s.websiteUrl || "",
    repository: s.repository?.url || "", updatedAt: meta.updatedAt || "", packages, remotes };
}

// ---------- routes ----------
async function routeState(ctx) {
  const [installed, markets, avail, mcp, skills] = await Promise.all([
    getInstalled(ctx), getMarkets(ctx), getAvailable(ctx).catch(() => []), listMcp(ctx), listLocalSkills(ctx),
  ]);
  const descById = new Map(avail.map((a) => [a.pluginId, a.description || ""]));
  const marketplaces = [{ name: BUILTIN_MARKET, source: "Anthropic plugin directory (built in)", installed: true, builtin: true }]
    .concat(markets.map((m) => ({ name: m.name, source: m.repo || m.url || m.path || m.source, installed: true })));
  const plugins = await Promise.all(installed.map(async (p) => {
    const [name, marketplace = ""] = String(p.id).split("@");
    let description = descById.get(p.id) || p.summary || "";
    if (!description && p.installPath) {
      const man = await readJsonFile(path.join(p.installPath, ".claude-plugin", "plugin.json"), {});
      description = man.description || "";
    }
    return { id: p.id, name, marketplace, version: p.version || "", enabled: !!p.enabled, scope: p.scope, description };
  }));
  return { marketplaces, plugins, mcp, skills };
}

async function routeCatalog(ctx, url) {
  const market = str(url.searchParams.get("market")) || BUILTIN_MARKET;
  checkName(market, "market");
  const q = str(url.searchParams.get("q")).toLowerCase();
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "150", 10) || 150, 1), 500);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);

  const [installed, avail, markets] = await Promise.all([getInstalled(ctx), getAvailable(ctx), getMarkets(ctx)]);
  const instMap = new Map(installed.map((p) => [p.id, p]));
  let raw = avail.filter((a) => a.marketplaceName === market).map((a) => ({
    name: a.name, description: a.description || "", version: a.version || "", author: "", category: "", homepage: "",
  }));

  // enrich from the marketplace's own marketplace.json (local clone if the CLI keeps one, else GitHub for known repos)
  let manifest = null;
  const known = markets.find((m) => m.name === market);
  if (known?.installLocation) manifest = await readJsonFile(path.join(known.installLocation, ".claude-plugin", "marketplace.json"), null);
  if (!manifest && !raw.length) {
    const sug = SUGGESTED.find((s) => s.name === market);
    if (sug) manifest = await fetchJson(`https://raw.githubusercontent.com/${sug.source}/HEAD/.claude-plugin/marketplace.json`).catch(() => null);
  }
  if (manifest?.plugins) {
    const byName = new Map(manifest.plugins.map((p) => [p.name, p]));
    if (!raw.length) raw = manifest.plugins.map((p) => ({ name: p.name, description: p.description || "", version: p.version || "", author: "", category: "", homepage: "" }));
    for (const it of raw) {
      const p = byName.get(it.name);
      if (!p) continue;
      it.author = authorName(p.author) || authorName(manifest.owner);
      it.category = p.category || "";
      it.homepage = p.homepage || p.repository || "";
      it.description ||= p.description || "";
      it.version ||= p.version || "";
    }
  }
  const items = raw.map((it) => {
    const inst = instMap.get(`${it.name}@${market}`);
    return { ...it, installed: !!inst, enabled: !!inst?.enabled };
  }).filter((it) => !q || `${it.name} ${it.description} ${it.category} ${it.author}`.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { market, total: items.length, items: items.slice(offset, offset + limit) };
}

async function routeSuggested(ctx) {
  const markets = await getMarkets(ctx);
  const have = new Set(markets.map((m) => m.name).concat(BUILTIN_MARKET));
  return { suggested: SUGGESTED.map((s) => ({ ...s, added: have.has(s.name) })) };
}

async function pluginMutation(ctx, verb, id) {
  checkPluginId(id);
  const args = ["plugin", verb, id];
  if (verb === "install") args.push("--json");
  const r = await exclusive(() => cli(ctx, args));
  invalidate();
  ctx.restartChats?.();
  let detail = r.stdout.trim().split("\n").pop();
  try { detail = JSON.parse(detail).message || detail; } catch { /* plain text */ }
  return { ok: true, message: detail };
}

function parseDetails(text) {
  const num = (s) => { const m = /~?([\d.]+)\s*(k?)/i.exec(s || ""); return m ? Math.round(parseFloat(m[1]) * (m[2] ? 1000 : 1)) : null; };
  const always = /Always-on:\s*(~?[\d.]+k?)\s*tok/i.exec(text);
  const rows = [...text.matchAll(/^\s{2}(\S.*?)\s{2,}(~?[\d.]+k?)\s+(~?[\d.]+k?)\s*$/gm)].filter((m) => !/^component$/i.test(m[1]))
    .map((m) => ({ component: m[1], alwaysOn: num(m[2]), onInvoke: num(m[3]) }));
  const inv = {};
  for (const m of text.matchAll(/^\s{2}(Skills|Agents|Hooks|MCP servers|LSP servers)\s+\((\d+)\)\s*(.*)$/gm)) inv[m[1]] = { count: +m[2], names: m[3].trim() };
  return { alwaysOnTokens: always ? num(always[1]) : null, components: rows, inventory: inv };
}

async function routeDetails(ctx, url) {
  const id = checkPluginId(need(url.searchParams.get("id"), "id"));
  let stdout;
  try { ({ stdout } = await cli(ctx, ["plugin", "details", id], { timeout: 90_000 })); }
  catch (e) {
    // the CLI only inspects installed plugins; for a store entry there is nothing to measure yet
    if (/not found/i.test(e.message)) return { id, text: "", installed: false, alwaysOnTokens: null, components: [], inventory: {} };
    throw e;
  }
  return { id, text: stdout.trim(), installed: true, ...parseDetails(stdout) };
}

async function routeRegistry(ctx, url) {
  const q = str(url.searchParams.get("q")), cursor = str(url.searchParams.get("cursor"));
  const u = new URL(REGISTRY);
  u.searchParams.set("version", "latest");
  u.searchParams.set("limit", "24");
  if (q) u.searchParams.set("search", q);
  if (cursor) u.searchParams.set("cursor", cursor);
  const d = await fetchJson(u.toString());
  return { items: (d.servers || []).map(mapRegistry), next: d.metadata?.nextCursor || null };
}

function buildMcpJson(b) {
  const type = b.type === "streamable-http" ? "http" : b.type;
  if (!["stdio", "http", "sse"].includes(type)) throw bad("type must be stdio, http or sse");
  const cfg = { type };
  if (type === "stdio") {
    const command = need(b.command, "command");
    cfg.command = command;
    cfg.args = Array.isArray(b.args) ? b.args.map(String) : typeof b.args === "string" && b.args.trim() ? splitArgs(b.args) : [];
  } else {
    const u = need(b.url, "url");
    try { if (!/^https?:$/.test(new URL(u).protocol)) throw 0; } catch { throw bad("url must be http(s)"); }
    cfg.url = u;
    if (b.headers && typeof b.headers === "object") cfg.headers = Object.fromEntries(Object.entries(b.headers).filter(([k, v]) => k && v !== "" && v != null).map(([k, v]) => [k, String(v)]));
  }
  if (b.env && typeof b.env === "object") {
    const env = Object.fromEntries(Object.entries(b.env).filter(([k, v]) => k && v !== "" && v != null).map(([k, v]) => [k, String(v)]));
    if (Object.keys(env).length) cfg.env = env;
  }
  return cfg;
}
// minimal shell-like splitter for a free-text args field (quotes allowed, no expansion)
function splitArgs(s) {
  const out = []; let cur = "", q = null, has = false;
  for (const ch of s) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; has = true; }
    else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ""; has = false; }
    else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

async function mcpAdd(ctx, b) {
  const name = checkName(need(b.name, "name"));
  const cfg = buildMcpJson(b);
  if ((await listMcp(ctx)).some((s) => s.name === name)) throw new HttpError(409, `a connector named "${name}" already exists`);
  await exclusive(() => cli(ctx, ["mcp", "add-json", "--scope", "user", name, JSON.stringify(cfg)]));
  ctx.restartChats?.();
  return { ok: true, name };
}
async function mcpRemove(ctx, b) {
  const name = checkName(need(b.name, "name"));
  await exclusive(async () => {
    const ui = await readUi(ctx);
    if (ui.mcpDisabled[name]) { delete ui.mcpDisabled[name]; await writeJsonAtomic(uiFile(ctx), ui); return; }
    await cli(ctx, ["mcp", "remove", "--scope", "user", name]);
  });
  ctx.restartChats?.();
  return { ok: true };
}
async function mcpToggle(ctx, b) {
  const name = checkName(need(b.name, "name"));
  const enabled = !!b.enabled;
  await exclusive(async () => {
    const ui = await readUi(ctx);
    const cj = await readJsonFile(claudeJson(ctx), {});
    const live = cj.mcpServers?.[name];
    if (enabled) {
      const cfg = ui.mcpDisabled[name];
      if (!cfg) { if (live) return; throw new HttpError(404, "no such connector"); }
      await cli(ctx, ["mcp", "add-json", "--scope", "user", name, JSON.stringify(cfg)]);
      delete ui.mcpDisabled[name];
    } else {
      if (!live) { if (ui.mcpDisabled[name]) return; throw new HttpError(404, "no such connector"); }
      ui.mcpDisabled[name] = live; // park the config so it can come back unchanged (env values included)
      await writeJsonAtomic(uiFile(ctx), ui);
      try { await cli(ctx, ["mcp", "remove", "--scope", "user", name]); }
      catch (e) { delete ui.mcpDisabled[name]; await writeJsonAtomic(uiFile(ctx), ui); throw e; }
      return;
    }
    await writeJsonAtomic(uiFile(ctx), ui);
  });
  ctx.restartChats?.();
  return { ok: true, enabled };
}

async function skillsInstall(ctx, b) {
  const p = need(b.path, "path");
  const m = /^skills\/([A-Za-z0-9][\w.-]*)$/.exec(p);
  if (!m) throw bad("path must look like skills/<name>");
  const folder = m[1];
  const { tree } = await skillTree();
  const files = tree.filter((e) => e.type === "blob" && e.path.startsWith(`${p}/`));
  if (!files.some((e) => e.path === `${p}/SKILL.md`)) throw new HttpError(404, "no such skill in the repository");
  const root = path.join(ctx.CONFIG, "skills");
  const dest = path.join(root, folder);
  await fsp.mkdir(root, { recursive: true });
  if (fs.existsSync(dest)) throw new HttpError(409, `skills/${folder} already exists; remove it first`);
  const tmp = path.join(root, `.${folder}.tmp-${process.pid}-${Date.now()}`);
  try {
    for (const f of files) {
      const rel = f.path.slice(p.length + 1);
      const target = path.join(tmp, rel);
      if (!target.startsWith(tmp + path.sep)) throw bad("unsafe path in repository");
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, await ghRaw(f.path), { mode: f.mode === "100755" ? 0o755 : 0o644 });
    }
    if (fs.existsSync(dest)) throw new HttpError(409, `skills/${folder} already exists; remove it first`);
    await fsp.rename(tmp, dest);
  } catch (e) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  const ui = await readUi(ctx);
  ui.skills[folder] = `github:${SKILLS_REPO}/${p}`;
  await writeJsonAtomic(uiFile(ctx), ui);
  ctx.restartChats?.();
  return { ok: true, name: folder, path: dest };
}

async function skillsRemove(ctx, b) {
  const name = checkName(need(b.name, "name"), "skill name");
  const dir = path.join(ctx.CONFIG, "skills", name);
  const st = await fsp.lstat(dir).catch(() => null);
  if (!st) throw new HttpError(404, "no such skill");
  const trash = path.join(ctx.HOME, ".Trash");
  await fsp.mkdir(trash, { recursive: true });
  let dest = path.join(trash, name);
  if (fs.existsSync(dest)) dest = path.join(trash, `${name} ${new Date().toISOString().replace(/[:.]/g, "-")}`);
  await fsp.rename(dir, dest);
  const ui = await readUi(ctx);
  if (ui.skills[name]) { delete ui.skills[name]; await writeJsonAtomic(uiFile(ctx), ui); }
  ctx.restartChats?.();
  return { ok: true, trashed: dest };
}

export async function pluginsApi(req, res, url, ctx) {
  try {
    const route = url.pathname.replace(/^\/api\/plugins\/?/, "").replace(/\/$/, "");
    const get = req.method === "GET";
    const post = req.method === "POST";
    if (get) {
      switch (route) {
        case "state": return send(res, 200, await routeState(ctx));
        case "catalog": return send(res, 200, await routeCatalog(ctx, url));
        case "suggested": return send(res, 200, await routeSuggested(ctx));
        case "details": return send(res, 200, await routeDetails(ctx, url));
        case "registry": return send(res, 200, await routeRegistry(ctx, url));
        case "skills/catalog": {
          const [{ items }, local] = await Promise.all([skillTree(), listLocalSkills(ctx)]);
          const have = new Set(local.map((s) => s.folder));
          return send(res, 200, { items: items.map((s) => ({ ...s, installed: have.has(s.path.split("/")[1]) })) });
        }
      }
    } else if (post) {
      const b = await readBody(req);
      switch (route) {
        case "market/add": {
          const source = checkSource(need(b.source, "source"));
          const r = await exclusive(() => cli(ctx, ["plugin", "marketplace", "add", source]));
          invalidate(); ctx.restartChats?.();
          return send(res, 200, { ok: true, message: r.stdout.trim().split("\n").pop() });
        }
        case "market/remove": {
          const name = checkName(need(b.name, "name"), "marketplace name");
          if (name === BUILTIN_MARKET) throw bad("the built-in directory cannot be removed");
          const r = await exclusive(() => cli(ctx, ["plugin", "marketplace", "remove", name]));
          invalidate(); ctx.restartChats?.();
          return send(res, 200, { ok: true, message: r.stdout.trim().split("\n").pop() });
        }
        case "market/update": {
          const args = ["plugin", "marketplace", "update"];
          if (str(b.name)) args.push(checkName(str(b.name), "marketplace name"));
          const r = await exclusive(() => cli(ctx, args));
          invalidate(); ctx.restartChats?.();
          return send(res, 200, { ok: true, message: r.stdout.trim().split("\n").pop() });
        }
        case "install": return send(res, 200, await pluginMutation(ctx, "install", need(b.id, "id")));
        case "uninstall": return send(res, 200, await pluginMutation(ctx, "uninstall", need(b.id, "id")));
        case "enable": return send(res, 200, await pluginMutation(ctx, "enable", need(b.id, "id")));
        case "disable": return send(res, 200, await pluginMutation(ctx, "disable", need(b.id, "id")));
        case "mcp/add": return send(res, 200, await mcpAdd(ctx, b));
        case "mcp/remove": return send(res, 200, await mcpRemove(ctx, b));
        case "mcp/toggle": return send(res, 200, await mcpToggle(ctx, b));
        case "skills/install": return send(res, 200, await skillsInstall(ctx, b));
        case "skills/remove": return send(res, 200, await skillsRemove(ctx, b));
      }
    } else {
      return send(res, 405, { error: "method not allowed" });
    }
    return send(res, 404, { error: `unknown plugins route: ${route}` });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    ctx.log?.("[plugins]", req.method, url.pathname, e.message);
    send(res, status, { error: String(e.message || e).slice(0, 2000) });
  }
}
