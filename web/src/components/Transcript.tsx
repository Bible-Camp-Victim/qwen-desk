import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Block, Chat, Item, Perm, answerPerm, fmtTok, fsUrl, toolLabel, useStore, send, isWebTool, editPrompt, retryLast } from "../store";
import { Markdown, CopyButton } from "./Markdown";
import { Boundary } from "./Boundary";
import { I } from "./Icon";
import { FileCards, filesOf } from "./FileCard";

const PREVIEWABLE = /\.(html?|svg|pdf|png|jpe?g|gif|webp|md|txt|csv|json|py|js|ts|tsx|css|typ|tex)$/i;
const base = (p = "") => String(p).split("/").pop() || p;

function toolIcon(name: string) {
  if (name === "Bash") return "terminal";
  if (name === "Read") return "file";
  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(name)) return "rename";
  if (name === "Grep" || name === "Glob") return "search";
  if (name === "WebFetch" || /fetch/.test(name)) return "globe";
  if (/search$/.test(name) && /web/.test(name)) return "search";
  if (/youtube/.test(name)) return "video";
  if (/look_at/.test(name)) return "eye";
  if (/icon_search/.test(name)) return "artifacts";
  if (/commons/.test(name)) return "book";
  if (/Todo|Task/.test(name)) return "tasks";
  if (name === "Skill") return "sparkle";
  if (/open_preview|attach_files/.test(name)) return "attach";
  if (/schedule_task/.test(name)) return "scheduled";
  if (name === "AskUserQuestion") return "help";
  return "plugins";
}

function toolSummary(b: Extract<Block, { type: "tool" }>): React.ReactNode {
  const i = b.input || {};
  const n = b.name;
  const running = !b.done;
  if (n === "Bash") return <><b>{running ? "Running" : "Ran"}</b> <span className="mono">{i.description || String(i.command || "").split("\n")[0].slice(0, 90)}</span></>;
  if (n === "Read") return <><b>Read</b> <span className="mono">{base(i.file_path)}</span>{i.offset ? <span className="muted"> · lines {i.offset}–{(i.offset || 0) + (i.limit || 0)}</span> : null}</>;
  if (n === "Write") return <><b>{running ? "Writing" : "Wrote"}</b> <span className="mono">{base(i.file_path)}</span></>;
  if (n === "Edit" || n === "MultiEdit") {
    const add = String(i.new_string || "").split("\n").length, del = String(i.old_string || "").split("\n").length;
    return <><b>Edited</b> <span className="mono">{base(i.file_path)}</span> <span className="add">+{add}</span> <span className="del">−{del}</span></>;
  }
  if (n === "Grep") return <><b>Searched</b> <span className="mono">{i.pattern}</span>{i.path ? <span className="muted"> in {base(i.path)}</span> : null}</>;
  if (n === "Glob") return <><b>Found files</b> <span className="mono">{i.pattern}</span></>;
  if (n === "WebFetch") { let h = i.url; try { h = new URL(i.url).hostname; } catch {} return <><b>Fetched</b> <span className="mono">{h}</span></>; }
  if (/^mcp__web__search/.test(n)) return <><b>Searched the web</b> <span className="mono">{i.query}</span></>;
  if (/^mcp__web__fetch/.test(n)) { let h = i.url; try { h = new URL(i.url).hostname; } catch {} return <><b>Read</b> <span className="mono">{h}</span></>; }
  if (/youtube_transcript/.test(n)) return <><b>{running ? "Transcribing" : "Transcribed"} video</b> <span className="mono">{i.url}</span></>;
  if (/look_at/.test(n)) return <><b>Looked at</b> <span className="mono">{base(i.path)}</span></>;
  if (/icon_search/.test(n)) return <><b>Icons</b> <span className="mono">{i.query}</span></>;
  if (/commons_search/.test(n)) return <><b>Wikimedia Commons</b> <span className="mono">{i.query}</span></>;
  if (/open_preview/.test(n)) return <><b>Opened</b> <span className="mono">{base(i.path)}</span></>;
  if (/attach_files/.test(n)) return <><b>Attached</b> <span className="muted">{(i.paths || []).length} file{(i.paths || []).length === 1 ? "" : "s"}</span></>;
  if (/schedule_task/.test(n)) return <><b>Scheduled</b> <span className="mono">{i.name}</span></>;
  if (n === "Skill") return <><b>Loaded skill</b> <span className="mono">{i.skill || i.command || i.name}</span></>;
  if (n === "TodoWrite") return <><b>Updated plan</b> <span className="muted">{(i.todos || []).filter((t: any) => t.status === "completed").length}/{(i.todos || []).length} done</span></>;
  if (n === "AskUserQuestion") return <><b>Asked</b> <span className="muted">{i.questions?.[0]?.question}</span></>;
  return <><b>{toolLabel(n)}</b> <span className="mono muted">{JSON.stringify(i).slice(0, 80)}</span></>;
}

// Height-animated disclosure: content mounts on first open and slides open/closed after that.
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [seen, setSeen] = useState(open);
  useEffect(() => { if (open) setSeen(true); }, [open]);
  return <div className={`collapse ${open ? "open" : ""}`}><div className="collapse-inner">{seen ? children : null}</div></div>;
}

function ToolRow({ b }: { b: Extract<Block, { type: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const set = useStore((s) => s.set);
  const icon = toolIcon(b.name);
  const i = b.input || {};
  const file = i.file_path || (/open_preview|look_at/.test(b.name) ? i.path : "");
  const canPreview = file && PREVIEWABLE.test(file) && b.done && !b.isError;
  let inputView: React.ReactNode = null;
  if (b.name === "Bash") inputView = <pre className="tool-io mono">$ {i.command}</pre>;
  else if (b.name === "Edit" || b.name === "MultiEdit") inputView = (
    <pre className="tool-io mono diff">{String(i.old_string || "").split("\n").map((l, k) => <div key={"o" + k} className="del-line">- {l}</div>)}{String(i.new_string || "").split("\n").map((l, k) => <div key={"n" + k} className="add-line">+ {l}</div>)}</pre>);
  else if (b.name === "Write") inputView = <pre className="tool-io mono">{String(i.content || "").slice(0, 6000)}</pre>;
  else if (b.name === "TodoWrite") inputView = <TodoList todos={i.todos || []} />;
  else inputView = <pre className="tool-io mono">{b.inputText && !Object.keys(i).length ? b.inputText : JSON.stringify(i, null, 2)}</pre>;
  return (
    <div className={`tool ${b.isError ? "err" : ""}`}>
      <div className="tool-head" onClick={() => setOpen(!open)}>
        <I n="chev-right" size={13} className={`chev ${open ? "open" : ""}`} />
        <I n={icon} size={14} className="tool-icon" />
        <span className="tool-sum">{toolSummary(b)}</span>
        {!b.done && <span className="spin" />}
        {b.isError && <span className="tag-err">error</span>}
        {canPreview && <button className="link-btn" onClick={(e) => { e.stopPropagation(); set({ preview: file, pane: "preview" }); }}><I n="panel" size={13} /> Open</button>}
      </div>
      {b.name === "TodoWrite" && !open && <TodoList todos={i.todos || []} compact />}
      {b.images?.length ? <div className="tool-images">{b.images.map((src, k) => <img key={k} src={src} />)}</div> : null}
      <Collapse open={open}>
        <div className="tool-body">
          {inputView}
          {b.result != null && b.name !== "TodoWrite" && <div className="tool-out"><div className="tool-out-head"><span>{b.isError ? "Error" : "Output"}</span><CopyButton text={b.result} /></div><pre className="tool-io mono">{b.result.length > 20000 ? b.result.slice(0, 20000) + "\n… (truncated)" : b.result || "(no output)"}</pre></div>}
        </div>
      </Collapse>
    </div>
  );
}

export function TodoList({ todos, compact = false }: { todos: any[]; compact?: boolean }) {
  return (
    <ul className={`todos ${compact ? "compact" : ""}`}>
      {todos.map((t, k) => <li key={k} className={t.status}><span className="box">{t.status === "completed" ? "✓" : t.status === "in_progress" ? "●" : ""}</span>{t.status === "in_progress" ? t.activeForm || t.content : t.content}</li>)}
    </ul>
  );
}

function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (!text.trim() && !live) return null;
  return (
    <div className="thinking">
      <div className="thinking-head" onClick={() => setOpen(!open)}>
        <I n="chev-right" size={13} className={`chev ${open ? "open" : ""}`} />
        <span>{live ? "Thinking…" : "Thought process"}</span>
      </div>
      {live && !open ? <div className="thinking-body peek">{text.trim()}</div> : <Collapse open={open}><div className="thinking-body">{text.trim()}</div></Collapse>}
    </div>
  );
}

const AssistantItem = React.memo(AssistantItemInner, (a, b) => a.v === b.v && a.live === b.live && a.it === b.it);
// Web research summary for one assistant message: searches run, pages read, sources found.
function researchInfo(blocks: Block[]) {
  const searches: string[] = [];
  const sources = new Map<string, string>();
  let running = false;
  for (const b of blocks) {
    if (b.type !== "tool" || !isWebTool(b.name, b.input)) continue;
    if (!b.done) running = true;
    const i = b.input || {};
    if (/search/.test(b.name) || /research\s+(search|deep)/.test(String(i.command || ""))) searches.push(String(i.query || i.command?.replace(/^\s*research\s+\w+\s+/, "") || "").replace(/^"|"$/g, ""));
    const urls: string[] = [...(i.urls || []), ...(i.url ? [i.url] : [])];
    for (const m of String(b.result || "").matchAll(/https?:\/\/[^\s)\]>"']+/g)) urls.push(m[0]);
    for (const u of urls) { try { const h = new URL(u).hostname.replace(/^www\./, ""); if (!sources.has(h) && !/exa\.ai$/.test(h)) sources.set(h, u); } catch {} }
  }
  return { searches: searches.filter(Boolean), sources: [...sources.entries()], running };
}

function ResearchBar({ blocks }: { blocks: Block[] }) {
  const [open, setOpen] = useState(false);
  const r = researchInfo(blocks);
  if (!r.searches.length && !r.sources.length && !r.running) return null;
  return (
    <div className={`research ${r.running ? "live" : ""}`}>
      <div className="research-head" onClick={() => setOpen(!open)}>
        <I n="globe" size={14} className={r.running ? "globe-spin" : ""} />
        <span>{r.running ? "Researching the web" : "Researched the web"}{r.searches.length ? ` · ${r.searches.length} search${r.searches.length > 1 ? "es" : ""}` : ""}{r.sources.length ? ` · ${r.sources.length} source${r.sources.length > 1 ? "s" : ""}` : ""}</span>
        <I n="chev-right" size={13} className={`chev ${open ? "open" : ""}`} />
      </div>
      <div className="research-sources">
        {r.sources.slice(0, open ? 40 : 6).map(([h, u]) => <a key={h} className="src" href={u} target="_blank" rel="noreferrer" title={u}>{h}</a>)}
        {!open && r.sources.length > 6 && <button className="src more" onClick={() => setOpen(true)}>+{r.sources.length - 6}</button>}
      </div>
      {open && r.searches.length > 0 && <ul className="research-queries">{r.searches.map((q, k) => <li key={k}><I n="search" size={12} /> {q}</li>)}</ul>}
    </div>
  );
}

function AssistantItemInner({ it, live }: { it: Extract<Item, { kind: "assistant" }>; live: boolean; v?: number }) {
  const blocks = [...it.blocks, ...it.draft.slice(it.blocks.length)].filter(Boolean);
  return (
    <div className="msg assistant">
      <ResearchBar blocks={blocks} />
      {blocks.map((b, k) => {
        const streaming = live && k >= it.blocks.length;
        if (b.type === "text") return b.text.trim() ? <Markdown key={k} text={b.text} streaming={streaming} /> : null;
        if (b.type === "thinking") return <Thinking key={k} text={b.text} live={streaming} />;
        return <ToolRow key={b.id || k} b={b} />;
      })}
    </div>
  );
}

function UserItem({ it, sid, busy }: { it: Extract<Item, { kind: "user" }>; sid: string; busy: boolean }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(it.text);
  if (edit) return (
    <div className="msg user">
      <div className="bubble editing glass">
        <textarea autoFocus value={val} rows={Math.min(10, val.split("\n").length + 1)} onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (val.trim()) { editPrompt(sid, it.idx!, val.trim()); setEdit(false); } } if (e.key === "Escape") setEdit(false); }} />
        <div className="edit-row"><span className="muted small">Sends as a new version of the chat from here</span><span className="spacer" />
          <button className="btn small" onClick={() => setEdit(false)}>Cancel</button>
          <button className="btn small primary" disabled={!val.trim()} onClick={() => { editPrompt(sid, it.idx!, val.trim()); setEdit(false); }}>Send</button></div>
      </div>
    </div>
  );
  return (
    <div className="msg user">
      <div className="bubble">
        {it.attachments?.length ? (
          <div className="atts">{it.attachments.map((a, k) => /\.(png|jpe?g|gif|webp)$/i.test(a.path) ? <img key={k} src={fsUrl(a.path)} className="att-img" /> : <span key={k} className="chip">{a.name}</span>)}</div>
        ) : null}
        {it.command ? <span className="cmd-sent"><span className="cmd-token">{it.text.split(/\s/)[0]}</span>{it.text.slice(it.text.split(/\s/)[0].length)}</span> : <div className="user-text">{it.text}</div>}
      </div>
      {!it.command && (
        <div className="msg-actions user-actions">
          <CopyButton text={it.text} />
          {it.idx != null && !busy && <button className="icon-btn" title="Edit message" onClick={() => { setVal(it.text); setEdit(true); }}><I n="rename" size={14} /></button>}
        </div>
      )}
    </div>
  );
}

// After the last message of an answer: the files it made (as cards with previews), then copy / retry and timing.
function TurnEnd({ sid, items, last, busy, foot }: { sid: string; items: Item[]; last: boolean; busy: boolean; foot?: Extract<Item, { kind: "turn" }> }) {
  const blocks = items.flatMap((x) => (x.kind === "assistant" ? x.blocks : []));
  const files = filesOf(blocks);
  const text = blocks.filter((b) => b.type === "text").map((b: any) => b.text).join("\n\n").trim();
  return (
    <>
      {files.length > 0 && <FileCards paths={files} big />}
      {!busy && text && (
        <div className="msg-actions">
          <CopyButton text={text} />
          {last && <button className="icon-btn" title="Retry" onClick={() => retryLast(sid)}><I n="retry" size={14} /></button>}
          {foot && <span className="turn-meta">{(foot.ms / 1000).toFixed(1)}s{foot.tokens ? ` · ${fmtTok(foot.tokens)} tokens · ${Math.round(foot.tokens / (foot.ms / 1000))} tok/s` : ""}</span>}
        </div>
      )}
    </>
  );
}

function PermissionCard({ sid, p }: { sid: string; p: Perm }) {
  const i = p.input || {};
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (p.tool === "AskUserQuestion") return;
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "1") answerPerm(sid, p.id, "allow");
      if (e.key === "2" && p.suggestions?.length) answerPerm(sid, p.id, "always");
      if (e.key === "3" || e.key === "Escape") answerPerm(sid, p.id, "deny");
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [p.id]);
  if (p.tool === "AskUserQuestion") {
    const qs = i.questions || [];
    return (
      <div className="perm">
        {qs.map((q: any, k: number) => (
          <div key={k} className="ask">
            <div className="perm-title">{q.question}</div>
            <div className="ask-opts">
              {(q.options || []).map((o: any, j: number) => (
                <button key={j} className={`opt ${answers[q.question] === o.label ? "on" : ""}`} onClick={() => setAnswers({ ...answers, [q.question]: o.label })}>
                  <b>{o.label}</b>{o.description && <span className="muted"> — {o.description}</span>}
                </button>
              ))}
              <input placeholder="Other…" value={!q.options?.some((o: any) => o.label === answers[q.question]) ? answers[q.question] || "" : ""} onChange={(e) => setAnswers({ ...answers, [q.question]: e.target.value })} />
            </div>
          </div>
        ))}
        <div className="perm-actions">
          <button className="btn primary" disabled={qs.some((q: any) => !answers[q.question])} onClick={() => answerPerm(sid, p.id, "allow", { updatedInput: { ...i, answers } })}>Submit</button>
          <button className="btn" onClick={() => answerPerm(sid, p.id, "deny", { message: "The user skipped the question." })}>Skip</button>
        </div>
      </div>
    );
  }
  let detail: React.ReactNode = null;
  if (p.tool === "Bash") detail = <pre className="tool-io mono">$ {i.command}</pre>;
  else if (i.file_path) detail = <pre className="tool-io mono">{i.file_path}{i.content ? `\n\n${String(i.content).slice(0, 1500)}` : ""}{i.new_string ? `\n\n- ${String(i.old_string).slice(0, 600)}\n+ ${String(i.new_string).slice(0, 600)}` : ""}</pre>;
  else if (i.url) detail = <pre className="tool-io mono">{i.url}</pre>;
  else detail = <pre className="tool-io mono">{JSON.stringify(i, null, 2).slice(0, 1500)}</pre>;
  const verb = p.tool === "Bash" ? "run this command" : p.tool === "Write" ? "create this file" : /Edit/.test(p.tool) ? "edit this file" : p.tool === "WebFetch" ? "fetch this page" : `use ${toolLabel(p.tool)}`;
  return (
    <div className="perm">
      <div className="perm-title">Allow Qwen to {verb}?</div>
      {p.reason && <div className="muted small">{String(p.reason)}</div>}
      {detail}
      <div className="perm-actions">
        <button className="btn primary" onClick={() => answerPerm(sid, p.id, "allow")}>Allow once <kbd>1</kbd></button>
        {p.suggestions?.length ? <button className="btn" onClick={() => answerPerm(sid, p.id, "always")}>Always allow in this chat <kbd>2</kbd></button> : null}
        <input className="perm-msg" placeholder="Or tell Qwen what to do instead…" value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && msg.trim()) answerPerm(sid, p.id, "deny", { message: msg }); }} />
        <button className="btn" onClick={() => answerPerm(sid, p.id, "deny", msg ? { message: msg } : {})}>Deny <kbd>3</kbd></button>
      </div>
    </div>
  );
}

export function StatusLine({ sid, c }: { sid: string; c: Chat }) {
  const [, tick] = useState(0);
  const model = useStore((s) => s.model);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  if (!c.busy) return null;
  const secs = Math.max(0, Math.round((Date.now() - c.turnStart) / 1000));
  let label = c.status || "Thinking";
  if (model?.note) label = model.note.replace(/…$/, "");
  return (
    <div className="statusline">
      {/^(Searching|Reading|Deep research)/.test(label) ? <I n="globe" size={16} className="globe-spin status-globe" /> : <span className="spark" />}
      <span className="status-label">{label}…</span>
      <span className="muted">{secs}s{c.streamChars ? ` · ↓ ${fmtTok(Math.round(c.streamChars / 3.6))} tokens` : ""}</span>
      {c.wait && <span className="wait"><I n="scheduled" size={12} /> {c.wait.replace(/^Waiting for the GPU: (test-slot: )?/, "Waiting for GPU · ")} <button className="link-btn" onClick={() => send({ t: "skipWait", sid })}>Don't wait</button></span>}
      <span className="muted hint">esc to interrupt</span>
    </div>
  );
}

export function Transcript({ sid, c, compact = false }: { sid: string; c: Chat; compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const chatFont = useStore((s) => s.chatFont);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  useEffect(() => { stick.current = true; }, [sid]);
  const firstCount = useRef<{ sid: string; n: number }>({ sid: "", n: 0 });
  if (firstCount.current.sid !== sid) firstCount.current = { sid, n: c.items.length };
  const enter = (idx: number) => (idx >= firstCount.current.n ? " enter" : "");
  const lastAssistant = (() => { for (let i = c.items.length - 1; i >= 0; i--) if (c.items[i].kind === "assistant") return i; return -1; })();
  // group each answer (the assistant messages between two prompts) so its files and actions show once, at its end
  const turnOf: number[] = [];
  let turn = 0;
  c.items.forEach((it, i) => { if (it.kind === "user") turn++; turnOf[i] = turn; });
  const endOfTurn = new Set<number>();
  const lastTurn = turn;
  for (let i = 0; i < c.items.length; i++) {
    if (c.items[i].kind !== "assistant") continue;
    let j = i + 1;
    while (j < c.items.length && c.items[j].kind !== "assistant" && c.items[j].kind !== "user") j++;
    if (j >= c.items.length || c.items[j].kind === "user") endOfTurn.add(i);
  }
  return (
    <div className="transcript" ref={ref} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      <div className={`transcript-inner font-${chatFont} ${compact ? "compact" : ""}`}>
        {c.items.map((it, idx) => {
          if (it.kind === "user") return <div key={it.key} className={"anim-wrap" + enter(idx)}><UserItem it={it} sid={sid} busy={c.busy} /></div>;
          if (it.kind === "assistant") {
            const end = endOfTurn.has(idx);
            const t = turnOf[idx];
            const foot = end ? (c.items.slice(idx + 1).find((x) => x.kind === "turn" || x.kind === "user") as any) : null;
            return (
              <div key={it.key} className={"anim-wrap" + enter(idx)}>
                <Boundary><AssistantItem it={it} v={it.v} live={c.busy && idx === lastAssistant} /></Boundary>
                {end && <TurnEnd sid={sid} items={c.items.filter((x, k) => turnOf[k] === t)} last={t === lastTurn} busy={c.busy && t === lastTurn} foot={foot?.kind === "turn" ? foot : undefined} />}
              </div>
            );
          }
          if (it.kind === "local") return <div key={it.key} className={"msg local anim-wrap" + enter(idx)}><Markdown text={it.text} /></div>;
          if (it.kind === "notice") return <Notice key={it.key} it={it} />;
          return null;
        })}
        {c.perms.map((p) => <PermissionCard key={p.id} sid={sid} p={p} />)}
        <StatusLine sid={sid} c={c} />
      </div>
    </div>
  );
}

function Notice({ it }: { it: Extract<Item, { kind: "notice" }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`notice ${it.tone || ""}`}>
      {it.tone === "error" ? <I n="help" size={14} /> : <I n="sparkle" size={14} />}
      <span>{it.text}</span>
      {it.detail && <button className="link-btn" onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} summary</button>}
      {open && it.detail && <div className="notice-detail"><Markdown text={it.detail} /></div>}
    </div>
  );
}


