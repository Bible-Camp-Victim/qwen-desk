// In-process MCP tools for the local agent: YouTube transcripts, rendering a file to look at it,
// icon search over the installed icon sets and Bioicons, Wikimedia Commons figure search, opening the preview pane.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { z } from "zod";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";

const HOME = os.homedir();
const TMP = path.join(HOME, ".qwen-desk", "tmp");
const ASSETS = path.join(HOME, ".qwen-desk", "assets");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const UA = "QwenDesk/0.1 (local study assistant; macOS)";
fs.mkdirSync(TMP, { recursive: true });
const require = createRequire(import.meta.url);

const sh = (cmd, args, opts = {}) => new Promise((res) => execFile(cmd, args, { timeout: 600e3, maxBuffer: 64e6, ...opts },
  (e, out, err) => res({ code: e ? (e.code ?? 1) : 0, out: String(out || ""), err: String(err || "") })));
const text = (t) => ({ content: [{ type: "text", text: t }] });
const which = async (c) => (await sh("/usr/bin/which", [c])).out.trim();

// ---------- YouTube ----------
function parseVtt(vtt) {
  const out = [];
  let last = "";
  for (const block of vtt.split(/\n\n+/)) {
    const m = block.match(/(\d+):(\d+):(\d+)\.\d+\s+-->/) || block.match(/(\d+):(\d+)\.\d+\s+-->/);
    if (!m) continue;
    const secs = m.length === 4 ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
    const lines = block.split("\n").filter((l) => !/-->/.test(l) && !/^\d+$/.test(l.trim()))
      .map((l) => l.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&lt;/g, "<").trim()).filter(Boolean);
    for (const l of lines) {
      if (l === last || last.endsWith(l)) continue; // auto-captions repeat the rolling line
      out.push({ t: secs, s: l });
      last = l;
    }
  }
  return out;
}
const stamp = (s) => `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ":" : ""}${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function paragraphs(items, from = 0, to = Infinity) {
  const rows = [];
  let cur = null;
  for (const it of items) {
    if (it.t < from || it.t > to) continue;
    if (!cur || it.t - cur.t >= 30) { cur = { t: it.t, s: [] }; rows.push(cur); }
    cur.s.push(it.s);
  }
  return rows.map((r) => `[${stamp(r.t)}] ${r.s.join(" ")}`).join("\n");
}

async function youtubeTranscript({ url, from_seconds = 0, to_seconds }) {
  const meta = await sh("yt-dlp", ["-J", "--no-warnings", "--skip-download", url]);
  if (meta.code) return text(`yt-dlp could not read this video: ${meta.err.slice(-500)}`);
  const j = JSON.parse(meta.out);
  const head = `Title: ${j.title}\nChannel: ${j.channel || j.uploader}\nDuration: ${stamp(j.duration || 0)}\nURL: ${j.webpage_url}\n`;
  const pick = (tracks) => {
    if (!tracks) return null;
    const key = Object.keys(tracks).find((k) => k === "en") || Object.keys(tracks).find((k) => k.startsWith("en"))
      || Object.keys(tracks).find((k) => k.endsWith("-orig")) || Object.keys(tracks)[0];
    return key ? (tracks[key] || []).find((f) => f.ext === "vtt") : null;
  };
  const track = pick(j.subtitles) || pick(j.automatic_captions);
  let items;
  let source;
  if (track) {
    const r = await fetch(track.url, { headers: { "User-Agent": UA } });
    items = parseVtt(await r.text());
    source = j.subtitles && pick(j.subtitles) === track ? "uploaded captions" : "automatic captions";
  } else {
    const whisper = await which("mlx_whisper");
    if (!whisper) return text(head + "\nThis video has no captions and mlx_whisper is not installed, so it cannot be transcribed.");
    const base = path.join(TMP, `yt-${j.id}`);
    const dl = await sh("yt-dlp", ["-f", "bestaudio", "-x", "--audio-format", "m4a", "-o", `${base}.%(ext)s`, url]);
    if (dl.code) return text(head + `\nAudio download failed: ${dl.err.slice(-300)}`);
    const tr = await sh(whisper, [`${base}.m4a`, "--model", "mlx-community/whisper-large-v3-turbo", "--output-format", "vtt", "--output-dir", TMP], { timeout: 3600e3 });
    try { items = parseVtt(fs.readFileSync(`${base}.vtt`, "utf8")); } catch { return text(head + `\nTranscription failed: ${tr.err.slice(-300)}`); }
    source = "Whisper transcription of the audio";
    try { fs.unlinkSync(`${base}.m4a`); } catch {}
  }
  const end = to_seconds ?? Infinity;
  let body = paragraphs(items, from_seconds, end);
  let more = "";
  const LIMIT = 60000;
  if (body.length > LIMIT) {
    const cut = body.lastIndexOf("\n[", LIMIT);
    const next = body.slice(cut + 2).match(/^([\d:]+)\]/)?.[1];
    body = body.slice(0, cut);
    if (next) { const p = next.split(":").map(Number); const secs = p.reduce((a, b) => a * 60 + b, 0); more = `\n\n[Transcript continues: call again with from_seconds=${secs}]`; }
  }
  return text(`${head}Source: ${source}\n\n${body}${more}`);
}

// ---------- render a file and look at it ----------
async function render(file, width = 1280) {
  const ext = path.extname(file).toLowerCase();
  const out = path.join(TMP, `look-${Date.now()}.png`);
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
    await sh("/usr/bin/sips", ["-Z", "1600", "-s", "format", "png", file, "--out", out]);
    return out;
  }
  if (ext === ".svg") {
    const r = await sh("rsvg-convert", ["-w", String(width), "-b", "white", file, "-o", out]);
    if (!r.code) return out;
  }
  if (ext === ".pdf") {
    const r = await sh("pdftoppm", ["-png", "-r", "70", "-f", "1", "-l", "1", "-singlefile", file, out.replace(/\.png$/, "")]);
    if (!r.code) return out;
  }
  if ([".html", ".htm", ".svg"].includes(ext) && fs.existsSync(CHROME)) {
    const r = await sh(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--window-size=${width},900`, "--virtual-time-budget=3000",
      `--screenshot=${out}`, `file://${file}`], { timeout: 60e3 });
    if (!r.code && fs.existsSync(out)) return out;
  }
  return null;
}

async function lookAt({ path: p, width }) {
  const file = path.resolve(p.replace(/^~(?=$|\/)/, HOME));
  if (!fs.existsSync(file)) return text(`No such file: ${file}`);
  const png = await render(file, width || 1280);
  if (!png) return text(`Cannot render ${path.extname(file)} files. Supported: svg, html, pdf (first page), png/jpg/gif/webp.`);
  const data = fs.readFileSync(png).toString("base64");
  try { fs.unlinkSync(png); } catch {}
  return { content: [{ type: "image", data, mimeType: "image/png" }, { type: "text", text: `Rendered ${file}. Check labels, overlaps, cut-off text, alignment and contrast; fix and look again if anything is off.` }] };
}

// ---------- icons ----------
const SETS = ["lucide", "tabler", "healthicons", "mdi", "game-icons", "carbon", "ph"];
let iconCache = null;
function loadIcons() {
  if (iconCache) return iconCache;
  iconCache = [];
  for (const s of SETS) {
    try {
      const j = require(`@iconify-json/${s}/icons.json`);
      for (const [name, ic] of Object.entries(j.icons)) iconCache.push({ set: s, name, body: ic.body, w: ic.width || j.width || 24, h: ic.height || j.height || 24, license: j.info?.license?.title });
    } catch {}
  }
  const bio = path.join(ASSETS, "bioicons");
  const walk = (d) => { for (const f of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
    const fp = path.join(d, f.name);
    if (f.isDirectory()) walk(fp); else if (f.name.endsWith(".svg")) iconCache.push({ set: "bioicons", name: path.relative(bio, fp).replace(/\.svg$/, ""), file: fp, license: fp.split(path.sep).find((x) => /^(cc|mit|bsd)/i.test(x)) || "see bioicons" });
  } };
  walk(bio);
  return iconCache;
}
async function iconSearch({ query, sets, limit = 12, svg = true }) {
  const words = query.toLowerCase().split(/[\s,_-]+/).filter(Boolean);
  const scored = [];
  for (const ic of loadIcons()) {
    if (sets?.length && !sets.includes(ic.set)) continue;
    const n = ic.name.toLowerCase();
    let s = 0;
    for (const w of words) if (n.includes(w)) s += n.split(/[^a-z0-9]+/).includes(w) ? 3 : 1;
    if (s) scored.push([s - n.length / 200 + (ic.set === "bioicons" || ic.set === "healthicons" ? 0.5 : 0), ic]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const rows = scored.slice(0, Math.min(limit, 40)).map(([, ic]) => {
    if (ic.file) return `- bioicons:${ic.name} (${ic.license}) file: ${ic.file}`;
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ic.w} ${ic.h}" width="${ic.w}" height="${ic.h}">${ic.body}</svg>`;
    return `- ${ic.set}:${ic.name} (${ic.license || ""})${svg ? `\n  ${markup}` : ""}`;
  });
  return text(rows.length ? `${rows.join("\n")}\n\nEmbed an icon by copying its <svg> (or the file's contents) into your figure as a nested <svg x y width height> or <g transform>. Icons use currentColor; set fill/stroke/color on the wrapper.` : `No icons match "${query}". Try a shorter or different word (e.g. "heart", "neuron", "flask").`);
}

// ---------- Wikimedia Commons (real figures: anatomy plates, diagrams, maps) ----------
async function commonsSearch({ query, limit = 8, svg_only = false }) {
  const q = `${svg_only ? "filetype:drawing " : ""}${query}`;
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${Math.min(limit, 20)}&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=800`;
  const r = await fetch(u, { headers: { "User-Agent": UA } });
  const j = await r.json();
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index);
  if (!pages.length) return text(`No Commons files for "${query}".`);
  return text(pages.map((p) => {
    const ii = p.imageinfo?.[0] || {};
    const md = ii.extmetadata || {};
    const strip = (s) => String(s || "").replace(/<[^>]+>/g, "").trim().slice(0, 120);
    return `- ${p.title}\n  file: ${ii.url}  (${ii.mime}, ${ii.width}x${ii.height})\n  preview: ${ii.thumburl}\n  license: ${strip(md.LicenseShortName?.value)}; author: ${strip(md.Artist?.value)}\n  about: ${strip(md.ImageDescription?.value)}`;
  }).join("\n") + "\n\nDownload with curl -sL -A 'QwenDesk/0.1' -o <file> <url>. Credit the author and license under the figure.");
}

// ---------- web search with fallbacks (scraped engines often show bot checks to automated clients) ----------
const KEYS = path.join(HOME, ".qwen-desk", "keys");
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const strip = (h) => String(h || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
async function braveSearch(q, n) {
  let key = "";
  try { key = fs.readFileSync(path.join(KEYS, "brave"), "utf8").trim(); } catch { return null; }
  const r = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${n}`, { headers: { Accept: "application/json", "X-Subscription-Token": key }, signal: AbortSignal.timeout(15e3) });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.web?.results || []).map((x) => ({ title: x.title, url: x.url, snippet: strip(x.description) }));
}
async function ddgLite(q, n) {
  const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, { headers: { "User-Agent": BROWSER_UA, "Accept-Language": "en-US" }, signal: AbortSignal.timeout(15e3) });
  const h = await r.text();
  if (/anomaly|bots use DuckDuckGo/i.test(h)) return null;
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(h)) && out.length < n) {
    let url = m[1];
    const u = url.match(/uddg=([^&]+)/); if (u) url = decodeURIComponent(u[1]);
    out.push({ title: strip(m[2]), url, snippet: strip(m[3]) });
  }
  return out.length ? out : null;
}
async function wikiSearch(q, n) {
  const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${n}&srsearch=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15e3) });
  const j = await r.json();
  return (j.query?.search || []).map((x) => ({ title: x.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, "_"))}`, snippet: strip(x.snippet) }));
}
async function webSearch({ query, max_results = 8 }) {
  const n = Math.min(max_results, 15);
  const tried = [];
  for (const [name, fn] of [["Brave", braveSearch], ["DuckDuckGo", ddgLite]]) {
    try { const r = await fn(query, n); if (r?.length) return text(`Results (${name}):\n` + r.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join("\n") + "\n\nRead the pages you rely on (mcp__web__fetch_content or WebFetch) before answering, and cite them."); tried.push(name); } catch { tried.push(name); }
  }
  const w = await wikiSearch(query, n).catch(() => []);
  const note = `General web search is unavailable right now (${tried.join(", ")} ${fs.existsSync(path.join(KEYS, "brave")) ? "failed" : "blocked this Mac as a bot; a free Brave Search API key saved to ~/.qwen-desk/keys/brave fixes this"}). Tell the user if their question needs current web results.`;
  return text(`${note}\n\nWikipedia results:\n` + (w.length ? w.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join("\n") : "(none)") + "\n\nYou can also fetch a known URL directly (docs sites, GitHub, Wikipedia).");
}

export function deskTools({ openPreview, schedule }) {
  return createSdkMcpServer({
    name: "desk",
    version: "0.1.0",
    tools: [
      tool("youtube_transcript", "Transcript of a YouTube (or other yt-dlp supported) video with [mm:ss] timestamps, title, channel and duration. Uses captions, or Whisper on the audio when there are none (slower). Long videos come back in parts: call again with from_seconds.",
        { url: z.string(), from_seconds: z.number().optional(), to_seconds: z.number().optional() }, youtubeTranscript),
      tool("look_at", "Render a file you made (svg, html, pdf first page, or an image) to a picture and look at it, to check a figure, slide or page before showing it.",
        { path: z.string(), width: z.number().optional() }, lookAt),
      tool("icon_search", "Search installed icon sets (lucide, tabler, healthicons = medical/anatomy, mdi, game-icons, carbon, ph) and Bioicons (science: cells, neurons, organs, lab equipment). Returns ready-to-embed SVG.",
        { query: z.string(), sets: z.array(z.string()).optional(), limit: z.number().optional(), svg: z.boolean().optional() }, iconSearch),
      tool("commons_search", "Search Wikimedia Commons for real, freely licensed figures (anatomy plates, labeled diagrams, maps, photos). Returns file URLs and licenses.",
        { query: z.string(), limit: z.number().optional(), svg_only: z.boolean().optional() }, commonsSearch),
      tool("open_preview", "Open a file (html, svg, pdf, image, md, code) in the user's preview pane.",
        { path: z.string() }, async ({ path: p }) => { const f = path.resolve(p.replace(/^~(?=$|\/)/, HOME)); if (!fs.existsSync(f)) return text(`No such file: ${f}`); openPreview(f); return text(`Opened ${f} in the preview pane and attached it to the chat.`); }),
      tool("attach_files", "Attach files you made (slides, figures, images, documents, pages, data) to your reply so they appear as cards with live previews right in the chat. Call it once at the end of any task that produced files, with every file the user should see.",
        { paths: z.array(z.string()).min(1).max(20), caption: z.string().optional() }, async ({ paths }) => {
          const ok = [], missing = [];
          for (const p of paths) { const f = path.resolve(String(p).replace(/^~(?=$|\/)/, HOME)); (fs.existsSync(f) ? ok : missing).push(f); }
          return text(`Attached ${ok.length} file${ok.length === 1 ? "" : "s"} to the chat.${missing.length ? ` Not found: ${missing.join(", ")}` : ""} Don't repeat their paths in your reply; describe them instead.`);
        }),
      ...(schedule ? [tool("schedule_task", "Create a scheduled task in the app's Scheduled page: a prompt that runs by itself (in a new chat) daily, on weekdays, hourly or every N minutes while Qwen Desk is open. Only when the user asks for something recurring.",
        { name: z.string(), prompt: z.string(), every: z.enum(["day", "weekday", "hour", "minutes", "once"]), at: z.string().optional().describe("HH:MM 24h for day/weekday/once"), minutes: z.number().optional() },
        async (a) => text(schedule(a)))] : []),
    ],
  });
}
