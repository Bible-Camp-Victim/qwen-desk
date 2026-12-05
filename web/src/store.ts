import { create } from "zustand";

export type Att = { path: string; name: string; mime: string };
export type Block =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "tool"; id: string; name: string; input: any; inputText?: string; result?: string; images?: string[]; isError?: boolean; done?: boolean };
export type Item =
  | { kind: "user"; key: string; text: string; attachments?: Att[]; command?: string; idx?: number }
  | { kind: "assistant"; key: string; mid: string; blocks: Block[]; draft: Block[]; v?: number }
  | { kind: "local"; key: string; text: string; command?: string }
  | { kind: "notice"; key: string; text: string; tone?: "error" | "info"; detail?: string }
  | { kind: "turn"; key: string; ms: number; tokens: number; turns: number };
export type Perm = { id: string; tool: string; input: any; title?: string; reason?: string; suggestions?: any[] };
export type Cfg = { effort: string; mode: string; cwd: string; titled?: boolean; project?: string };
export type Chat = {
  items: Item[]; busy: boolean; perms: Perm[]; cfg?: Cfg; status: string; wait: string; streamChars: number; turnStart: number;
  context: number; loaded: boolean; curMid?: string; queued: number; prompts: number;
};
export type Session = { id: string; title: string; updated: number; created?: number; cwd?: string; pinned: boolean; project?: string };
export type Cmd = { name: string; description?: string; argumentHint?: string; source?: string };
export type ModelStatus = { server: boolean; loaded: boolean; loading: boolean; gb: number; note: string; label: string; id: string };
export type View = "chat" | "artifacts" | "projects" | "project" | "scheduled" | "plugins" | "settings";
export type Panel = "" | "home" | "preview" | "changes" | "files" | "environment" | "tasks" | "side";
export type Project = { id: string; name: string; folder: string; instructions: string; created: number; emoji?: string };
export type Schedule = { id: string; name: string; prompt: string; every: string; at?: string; days?: number[]; project?: string; enabled: boolean; lastRun?: number; lastSid?: string; next?: number };
export type SpeedStat = { id: string; at: number; tps: number; ttft: number; prefill: number; input: number; output: number; ms: number; sid?: string };
export type SpeedSample = { t: number; tps: number };
export type Look = "claude" | "clay" | "graphite" | "noir" | "mist";

const LS = {
  get(k: string, d: any) { try { const v = localStorage.getItem("qd:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: any) { try { localStorage.setItem("qd:" + k, JSON.stringify(v)); } catch {} },
};

const newChat = (): Chat => ({ items: [], busy: false, perms: [], status: "", wait: "", streamChars: 0, turnStart: 0, context: 0, loaded: false, queued: 0, prompts: 0 });
let keySeq = 0;
const k = () => `k${++keySeq}`;

type State = {
  token: string; connected: boolean; user: string; fullName: string; workspace: string; home: string;
  sessions: Session[]; commands: Cmd[]; model?: ModelStatus; busyIds: string[];
  chats: Record<string, Chat>; current: string; draftCwd: string;
  theme: "system" | "light" | "dark"; chatFont: "serif" | "sans"; sidebar: boolean; pane: Panel; paneWidth: number;
  preview: string; search: string; settingsOpen: boolean; folderPicker: boolean;
  look: Look; accent: string; view: View; viewArg: string; palette: boolean;
  projects: Project[]; schedules: Schedule[];
  draft: { mode: string; effort: string; project: string };
  speed: { samples: SpeedSample[]; live: boolean; last?: SpeedStat; history: SpeedStat[] };
  sideSid: Record<string, string>; // parent chat -> side chat
  branches: Record<string, string>; // edited chat -> the version it replaced
  iconSet: string; designSet: string; custom: Record<string, any>;
  chatUsage: Record<string, { in: number; cached: number; out: number; req: number; cost: number }>;
  toasts: { id: number; text: string; path?: string }[];
  native: boolean;
  set: (p: Partial<State>) => void;
};

// URL options (read once, before the token is stripped from the address): ?design=<set>&theme=light|dark&chat=<id>&pane=<panel>
const Q = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
export const urlOpt = (k: string) => Q.get(k) || "";
function initialToken() {
  try {
    const t = new URL(location.href).searchParams.get("k");
    if (t) { sessionStorage.setItem("qd:k", t); history.replaceState(null, "", "/"); return t; }
    return sessionStorage.getItem("qd:k") || "";
  } catch { return ""; }
}
export const useStore = create<State>((set) => ({
  token: initialToken(), connected: false, user: "", fullName: "", workspace: "", home: "",
  sessions: [], commands: [], busyIds: [], chats: {}, current: crypto.randomUUID(), draftCwd: "",
  theme: (urlOpt("theme") as any) || LS.get("theme", "system"), chatFont: LS.get("chatFont", "serif"), sidebar: LS.get("sidebar", true),
  pane: (urlOpt("pane") as any) || "", paneWidth: LS.get("paneWidth", 520), preview: "", search: "", settingsOpen: false, folderPicker: false,
  look: LS.get("look", "clay"), accent: LS.get("accent", "auto"), view: (urlOpt("view") as any) || "chat", viewArg: "", palette: false,
  projects: [], schedules: [], draft: { mode: LS.get("draftMode", "default"), effort: LS.get("draftEffort", "high"), project: "" },
  speed: { samples: [], live: false, history: [] }, sideSid: {}, branches: {},
  chatUsage: {}, toasts: [], iconSet: LS.get("iconSet", "ph"), designSet: urlOpt("design") || LS.get("designSet", "clay"), custom: LS.get("custom", {}), native: !!(window as any).webkit?.messageHandlers?.qd,
  set: (p) => set(p as any),
}));
export const savePref = (k2: string, v: any) => LS.set(k2, v);

const S = () => useStore.getState();
function chat(sid: string): Chat {
  const st = S();
  if (!st.chats[sid]) st.chats[sid] = newChat();
  return st.chats[sid];
}
function touch(sid: string) {
  const st = S();
  useStore.setState({ chats: { ...st.chats, [sid]: { ...chat(sid) } } });
}
const pending = new Set<string>();
let raf = 0;
function touchSoon(sid: string) {
  pending.add(sid);
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; for (const x of pending) touch(x); pending.clear(); });
}

// ---------- transcript reducer ----------
function textOf(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  return "";
}
function findTool(c: Chat, id: string): Extract<Block, { type: "tool" }> | undefined {
  for (let i = c.items.length - 1; i >= 0; i--) {
    const it = c.items[i];
    if (it.kind !== "assistant") continue;
    for (const b of [...it.blocks, ...it.draft]) if (b && b.type === "tool" && b.id === id) { it.v = (it.v || 0) + 1; return b; }
  }
}
function assistantItem(c: Chat, mid: string) {
  for (let i = c.items.length - 1; i >= Math.max(0, c.items.length - 12); i--) {
    const it = c.items[i];
    if (it.kind === "assistant" && it.mid === mid) { it.v = (it.v || 0) + 1; return it; }
  }
  const it: Item = { kind: "assistant", key: k(), mid, blocks: [], draft: [], v: 0 };
  c.items.push(it);
  return it as Extract<Item, { kind: "assistant" }>;
}
function toBlock(b: any): Block | null {
  if (b.type === "text") return { type: "text", text: b.text || "" };
  if (b.type === "thinking") return { type: "thinking", text: b.thinking || "" };
  if (b.type === "redacted_thinking") return null;
  if (b.type === "tool_use" || b.type === "server_tool_use" || b.type === "mcp_tool_use") return { type: "tool", id: b.id, name: b.name, input: b.input || {} };
  return null;
}
function applyToolResult(c: Chat, r: any, extra?: any) {
  const t = findTool(c, r.tool_use_id);
  if (!t) return;
  let txt = "";
  const imgs: string[] = [];
  if (typeof r.content === "string") txt = r.content;
  else if (Array.isArray(r.content)) for (const x of r.content) {
    if (x.type === "text") txt += (txt ? "\n" : "") + x.text;
    else if (x.type === "image" && x.source?.data) imgs.push(`data:${x.source.media_type};base64,${x.source.data}`);
  }
  t.result = txt;
  t.images = imgs;
  t.isError = !!r.is_error;
  t.done = true;
  if (extra?.file?.filePath && !t.input?.file_path) t.input = { ...t.input, file_path: extra.file.filePath };
}

const TAGGED = /^<(local-command-caveat|system-reminder|command-message|command-args)>/;
function userText(c: Chat, raw: string, history: boolean, m: any) {
  const cmd = raw.match(/<command-name>\/?([^<]+)<\/command-name>/);
  if (cmd) { if (history) c.items.push({ kind: "user", key: k(), text: "/" + cmd[1].replace(/^\//, ""), command: cmd[1] }); return; }
  const out = raw.match(/<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/);
  if (out) { const t = out[1].trim(); if (t) c.items.push({ kind: "local", key: k(), text: t }); return; }
  if (TAGGED.test(raw.trim()) || m?.isMeta) return;
  if (m?.isCompactSummary || /^This session is being continued from a previous conversation/.test(raw)) {
    c.items.push({ kind: "notice", key: k(), text: "Earlier conversation summarized", detail: raw, tone: "info" });
    return;
  }
  if (!history) return; // live user messages are shown from the userEcho event
  const atts: Att[] = [];
  const clean = raw.replace(/\n*\((image|file) attached: ([^)]+)\)/g, (_s, _k2, p) => { atts.push({ path: p, name: p.split("/").pop(), mime: "" }); return ""; });
  c.items.push({ kind: "user", key: k(), text: clean.trim(), attachments: atts, idx: c.prompts++ });
}

export function applySdk(sid: string, m: any, history = false) {
  const c = chat(sid);
  switch (m.type) {
    case "stream_event": {
      const e = m.event;
      if (m.parent_tool_use_id) break;
      if (e.type === "message_start") {
        c.curMid = e.message.id;
        const it = assistantItem(c, e.message.id);
        it.draft = [];
        const u = e.message.usage;
        if (u) { const tot = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); if (tot) c.context = tot; }
        c.status = "Thinking";
      } else if (e.type === "content_block_start" && c.curMid) {
        const it = assistantItem(c, c.curMid);
        const b = toBlock(e.content_block);
        if (b) { if (b.type === "tool") b.inputText = ""; it.draft[e.index] = b; }
        c.status = b?.type === "tool" ? `Preparing ${toolLabel(b.name)}` : b?.type === "thinking" ? "Thinking" : "Writing";
      } else if (e.type === "content_block_delta" && c.curMid) {
        const it = assistantItem(c, c.curMid);
        const b = it.draft[e.index];
        const d = e.delta;
        if (!b) break;
        if (d.type === "text_delta" && b.type === "text") { b.text += d.text; c.streamChars += d.text.length; }
        else if (d.type === "thinking_delta" && b.type === "thinking") { b.text += d.thinking; c.streamChars += d.thinking.length; }
        else if (d.type === "input_json_delta" && b.type === "tool") { b.inputText = (b.inputText || "") + d.partial_json; c.streamChars += d.partial_json.length; }
      }
      break;
    }
    case "assistant": {
      if (m.parent_tool_use_id) break;
      const msg = m.message;
      if (msg.model === "<synthetic>") {
        const t = textOf(msg.content).trim();
        if (t && !/^No response requested/.test(t)) c.items.push({ kind: "local", key: k(), text: t });
        break;
      }
      const it = assistantItem(c, msg.id);
      const u = msg.usage;
      if (u) { const tot = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0); if (tot > 50) c.context = tot; }
      for (const raw of msg.content || []) {
        const b = toBlock(raw);
        if (!b) continue;
        if (b.type === "tool") {
          const ex = it.blocks.find((x) => x.type === "tool" && x.id === b.id) as any;
          if (ex) { ex.input = b.input; continue; }
          c.status = toolStatus(b.name, b.input);
        }
        if (b.type === "thinking" && !b.text.trim()) { it.blocks.push(b); continue; }
        it.blocks.push(b);
      }
      if (msg.content?.some((b: any) => b.type === "text" && /API Error|Connection error/i.test(b.text))) c.status = "";
      break;
    }
    case "user": {
      if (m.parent_tool_use_id) break;
      const content = m.message?.content;
      if (Array.isArray(content) && content.some((b: any) => b.type === "tool_result")) {
        for (const b of content) if (b.type === "tool_result") applyToolResult(c, b, m.tool_use_result);
        c.status = "Thinking";
        break;
      }
      userText(c, textOf(content), history || !!m.isReplay, m);
      break;
    }
    case "system": {
      if (m.subtype === "status") {
        if (m.status === "compacting") c.status = "Compacting conversation";
        else if (m.status === "requesting") c.status = c.status || "Thinking";
        if (m.compact_result === "failed") c.items.push({ kind: "notice", key: k(), text: "Compacting failed", tone: "error" });
      } else if (m.subtype === "compact_boundary") {
        const md = m.compact_metadata || {};
        c.items.push({ kind: "notice", key: k(), tone: "info", text: `Conversation compacted${md.pre_tokens ? ` · ${fmtTok(md.pre_tokens)} → ${fmtTok(md.post_tokens || 0)} tokens` : ""}` });
        if (md.post_tokens) c.context = md.post_tokens;
      } else if (m.subtype === "api_retry") {
        c.status = `Retrying (attempt ${m.attempt || "?"})`;
      } else if (m.subtype === "api_error" || m.subtype === "error") {
        c.items.push({ kind: "notice", key: k(), tone: "error", text: m.error || m.message || "Error" });
      }
      break;
    }
    case "tool_progress": c.status = `Running ${toolLabel(m.tool_name)} · ${Math.round(m.elapsed_time_seconds || 0)}s`; break;
    case "result": {
      c.busy = false;
      c.status = "";
      c.wait = "";
      c.perms = [];
      for (const it of c.items) if (it.kind === "assistant" && it.draft.length > it.blocks.length) { it.draft = []; it.v = (it.v || 0) + 1; }
      if (m.is_error || (m.subtype && m.subtype !== "success")) {
        const why = m.subtype === "error_max_turns" ? "Stopped: reached the turn limit." : m.subtype === "error_during_execution" ? "" : (m.result || (m.errors || []).join("\n") || m.subtype);
        if (why) c.items.push({ kind: "notice", key: k(), tone: "error", text: String(why).slice(0, 2000) });
      } else if (m.num_turns > 0 && m.duration_ms) {
        c.items.push({ kind: "turn", key: k(), ms: m.duration_ms, tokens: m.usage?.output_tokens || 0, turns: m.num_turns });
      }
      break;
    }
  }
}
export function isWebTool(name: string, input: any) {
  return /^mcp__(web|openai-websearch)__/.test(name) || name === "WebFetch" || (name === "Bash" && /^\s*research\s/.test(String(input?.command || "")));
}
function toolStatus(name: string, input: any) {
  const q = input?.query || input?.input;
  if (/__search/.test(name) || /web_search/.test(name)) return q ? `Searching the web for “${String(q).slice(0, 60)}”` : "Searching the web";
  if (/__fetch/.test(name) || name === "WebFetch") {
    const u = input?.urls?.[0] || input?.url || "";
    let h = u; try { h = new URL(u).hostname; } catch {}
    return `Reading ${h || "web pages"}${input?.urls?.length > 1 ? ` and ${input.urls.length - 1} more` : ""}`;
  }
  if (name === "Bash" && /^\s*research\s+deep/.test(String(input?.command || ""))) return "Deep research with ChatGPT";
  if (name === "Bash" && /^\s*research\s/.test(String(input?.command || ""))) return "Searching the web";
  return `Running ${toolLabel(name)}`;
}
export const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
export function toolLabel(name: string) {
  const map: Record<string, string> = { Bash: "command", Read: "Read", Write: "Write", Edit: "Edit", MultiEdit: "Edit", Glob: "file search", Grep: "search", WebFetch: "fetch",
    TodoWrite: "plan", Skill: "skill", AskUserQuestion: "question", NotebookEdit: "notebook edit" };
  if (map[name]) return map[name];
  const m = name.match(/^mcp__([^_]+)__(.+)$/);
  return m ? m[2].replace(/_/g, " ") : name;
}

// ---------- connection ----------
let ws: WebSocket | null = null;
let retry = 0;
export function connect() {
  const token = S().token;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws?k=${token}`);
  ws.onopen = () => { retry = 0; useStore.setState({ connected: true }); send({ t: "hello" }); if (urlOpt("chat") && !S().chats[urlOpt("chat")]?.loaded) { openChat(urlOpt("chat"), true); return; } const cur = S().current; if (S().sessions.find((s) => s.id === cur) || chat(cur).items.length) openChat(cur, true); };
  ws.onclose = () => { useStore.setState({ connected: false }); setTimeout(connect, Math.min(5000, 300 * 2 ** retry++)); };
  ws.onmessage = (ev) => onServer(JSON.parse(ev.data));
}
export function send(msg: any) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); }

function onServer(msg: any) {
  const st = S();
  switch (msg.t) {
    case "hello":
      if (urlOpt("demo")) { msg.user = "you"; msg.fullName = "Alex Rivera"; }
      useStore.setState({ user: msg.user, fullName: msg.fullName, workspace: msg.workspace, home: msg.home, commands: msg.commands, draftCwd: st.draftCwd || msg.workspace,
        projects: msg.projects || [], schedules: msg.schedules || [], sideSid: msg.sides || {}, branches: msg.branches || {} });
      break;
    case "sessions": useStore.setState({ sessions: urlOpt("demo") ? msg.list.filter((x: Session) => /deriv|heart|neuron|chain|quiz|slides|figure/i.test(x.title)) : msg.list }); break;
    case "commands": send({ t: "hello" }); break;
    case "status": {
      const busyIds: string[] = msg.busy || [];
      useStore.setState({ model: msg.model, busyIds });
      break;
    }
    case "history": {
      const c = newChat();
      st.chats[msg.sid] = c;
      for (const m of msg.messages || []) applySdk(msg.sid, m, true);
      for (const it of c.items) if (it.kind === "assistant") for (const b of it.blocks) if (b.type === "tool" && !b.done) b.done = true;
      c.loaded = true;
      c.cfg = msg.cfg;
      c.busy = !!msg.busy;
      c.perms = msg.perms || [];
      if (c.busy) { c.turnStart = Date.now() - (msg.elapsed || 0); c.status = "Working"; }
      touch(msg.sid);
      break;
    }
    case "chatcfg": { const c = chat(msg.sid); c.cfg = msg.cfg; touch(msg.sid); break; }
    case "userEcho": {
      const c = chat(msg.sid);
      c.busy = true; if (!c.status || c.status === "Starting") c.status = "Thinking"; c.wait = "";
      touch(msg.sid);
      break;
    }
    case "sdk": applySdk(msg.sid, msg.m); if (msg.m.type === "stream_event") touchSoon(msg.sid); else touch(msg.sid); break;
    case "local": {
      const c = chat(msg.sid || st.current);
      c.items.push({ kind: "local", key: k(), text: msg.text, command: msg.command });
      touch(msg.sid || st.current);
      break;
    }
    case "perm": { const c = chat(msg.sid); c.perms = [...c.perms.filter((p) => p.id !== msg.id), msg]; touch(msg.sid); break; }
    case "permDone": { const c = chat(msg.sid); c.perms = c.perms.filter((p) => p.id !== msg.id); touch(msg.sid); break; }
    case "wait": { const c = chat(msg.sid); c.wait = msg.text; touch(msg.sid); break; }
    case "preview": useStore.setState({ preview: msg.path, pane: "preview" }); break;
    case "projects": useStore.setState({ projects: msg.list }); break;
    case "toast": toast(String(msg.text || "").replace(/\*\*/g, "").slice(0, 200)); break;
    case "schedules": useStore.setState({ schedules: msg.list }); break;
    case "speed": {
      const sp = st.speed;
      const samples = msg.sample ? [...sp.samples, msg.sample].slice(-180) : sp.samples;
      const history = msg.stat ? [msg.stat, ...sp.history].slice(0, 60) : msg.history || sp.history;
      useStore.setState({ speed: { samples, live: msg.live ?? sp.live, last: msg.stat || sp.last || history[0], history },
        ...(msg.chat ? { chatUsage: { ...st.chatUsage, [msg.chat.sid]: msg.chat } } : {}) });
      break;
    }
    case "forked": {
      if (msg.side) { useStore.setState({ sideSid: { ...st.sideSid, [msg.from]: msg.to }, pane: "side" }); const c = chat(msg.to); c.loaded = true; if (msg.text) sendTo(msg.to, msg.text); break; }
      const c = chat(msg.to);
      c.loaded = true;
      useStore.setState({ current: msg.to });
      send({ t: "open", sid: msg.to });
      if (msg.text) setTimeout(() => sendMessage(msg.text, msg.attachments || []), 150);
      break;
    }
    case "error": {
      const sid = msg.sid || st.current;
      const c = chat(sid);
      c.items.push({ kind: "notice", key: k(), tone: "error", text: msg.text });
      c.busy = false; c.status = ""; c.wait = "";
      touch(sid);
      break;
    }
  }
}

// ---------- actions ----------
export function openChat(sid: string, force = false) {
  useStore.setState({ current: sid, view: "chat" });
  const c = S().chats[sid];
  if (force || !c?.loaded) send({ t: "open", sid });
  if (!S().chatUsage[sid]) api(`/api/usage?sid=${sid}`).then((u) => u.chat && useStore.setState({ chatUsage: { ...S().chatUsage, [sid]: u.chat } })).catch(() => {});
}
export const emptyChat = newChat;
// round trip to the macOS app (share sheet, PDF, dictation…); resolves with the app's reply
let callSeq = 0;
const calls = new Map<number, (v: any) => void>();
(window as any).__qdReply = (id: number, v: any) => { calls.get(id)?.(v); calls.delete(id); };
export function nativeCall(type: string, payload: any = {}): Promise<any> {
  const h = (window as any).webkit?.messageHandlers?.qd;
  if (!h) return Promise.reject(new Error("Only available in the Qwen Desk app"));
  const id = ++callSeq;
  return new Promise((r) => { calls.set(id, r); h.postMessage({ call: id, type, ...payload }); });
}
export function newChatAction(project = "") {
  const sid = crypto.randomUUID();
  const p = project ? S().projects.find((x) => x.id === project) : undefined;
  useStore.setState({ current: sid, draftCwd: p?.folder || S().workspace, view: "chat", draft: { ...S().draft, project } });
  chat(sid).loaded = true;
  touch(sid);
}
export function sendMessage(text: string, attachments: Att[] = []) {
  const st = S();
  const sid = st.current;
  const c = chat(sid);
  c.loaded = true;
  const isLocal = /^\/(load|unload|status|effort|mode|cwd|rename|model|mcp|skills|memory|help)\b/.test(text.trim());
  if (/^\/clear\b/.test(text.trim())) return newChatAction();
  if (/^\/resume\b/.test(text.trim())) { useStore.setState({ sidebar: true }); setTimeout(() => (document.getElementById("chat-search") as HTMLInputElement)?.focus(), 50); return; }
  if (isLocal) c.items.push({ kind: "user", key: k(), text: text.trim(), command: text.trim().split(/\s/)[0] });
  else {
    const command = /^\/[\w:-]+(\s|$)/.test(text.trim()) ? text.trim().split(/\s/)[0] : undefined;
    c.items.push({ kind: "user", key: k(), text, attachments, command, idx: command ? undefined : c.prompts++ });
    if (c.busy) c.queued++; else { c.busy = true; c.status = "Starting"; c.turnStart = Date.now(); c.streamChars = 0; }
  }
  touch(sid);
  const fresh = !st.sessions.some((x) => x.id === sid) && !c.cfg?.titled;
  send({ t: "send", sid, text, attachments, cwd: c.cfg?.cwd || st.draftCwd, ...(fresh ? { draft: st.draft } : {}) });
}
// a message to a chat that isn't the one on screen (side chats)
export function sendTo(sid: string, text: string) {
  const c = chat(sid);
  c.items.push({ kind: "user", key: k(), text, idx: c.prompts++ });
  c.busy = true; c.status = "Starting"; c.turnStart = Date.now(); c.streamChars = 0;
  touch(sid);
  send({ t: "send", sid, text, attachments: [] });
}
// edit a past prompt (or retry the last one): the server forks the chat just before it and the new branch replaces it
export function editPrompt(sid: string, idx: number, text: string) { send({ t: "edit", sid, idx, text }); }
export function retryLast(sid: string) {
  const c = S().chats[sid];
  const last = c && [...c.items].reverse().find((i) => i.kind === "user" && !i.command) as any;
  if (last && last.idx != null) editPrompt(sid, last.idx, last.text);
}
export function openSide(parent: string) {
  const side = S().sideSid[parent];
  if (side) { useStore.setState({ pane: "side" }); if (!S().chats[side]?.loaded) send({ t: "open", sid: side }); return; }
  useStore.setState({ pane: "side" });
}
export function startSide(parent: string, text: string) {
  const side = S().sideSid[parent];
  if (side) return sendTo(side, text);
  send({ t: "fork", sid: parent, side: true, text });
}
export function setView(view: View, viewArg = "") { useStore.setState({ view, viewArg, palette: false }); }
export const interrupt = () => send({ t: "interrupt", sid: S().current });
export const answerPerm = (sid: string, id: string, decision: "allow" | "always" | "deny", extra: any = {}) => {
  const c = chat(sid);
  c.perms = c.perms.filter((p) => p.id !== id);
  touch(sid);
  send({ t: "perm", sid, id, decision, ...extra });
};
export const fsUrl = (p: string) => `/fs/${S().token}${p.split("/").map(encodeURIComponent).join("/")}`;
export async function upload(file: File): Promise<Att> {
  const r = await fetch("/api/upload", { method: "POST", headers: { "x-token": S().token, "x-name": encodeURIComponent(file.name || "pasted.png"), "content-type": file.type || "application/octet-stream" }, body: file });
  const j = await r.json();
  return { path: j.path, name: j.name, mime: file.type || j.mime };
}

// JSON helper for the server's /api routes (token in a header).
export async function api<T = any>(path: string, body?: any, method?: string): Promise<T> {
  if (urlOpt("demo") && path === "/api/artifacts") { // screenshots: only study material
    const r: any = await api("/api/artifacts?demo=0");
    return { items: r.items.filter((a: any) => /deriv|heart|limit|secant|tangent|average|local_lin|membrane|neuron|quotient|deck/i.test(a.title + (a.folder || ""))) } as any;
  }
  const r = await fetch(path, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: { "x-token": S().token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let j: any = null; try { j = t ? JSON.parse(t) : null; } catch { j = { error: t }; }
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  return j as T;
}

// small notices at the bottom of the window ("Saved: deck.pdf  Show")
export type Toast = { id: number; text: string; path?: string };
let toastSeq = 0;
export function toast(text: string, path?: string) {
  const t = { id: ++toastSeq, text, path };
  useStore.setState({ toasts: [...(S().toasts || []), t].slice(-3) });
  setTimeout(() => useStore.setState({ toasts: (S().toasts || []).filter((x) => x.id !== t.id) }), 4200);
}
