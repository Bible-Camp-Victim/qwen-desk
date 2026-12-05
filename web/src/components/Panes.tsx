import React, { useEffect, useMemo, useState } from "react";
import { Chat, fsUrl, send, useStore, savePref, Panel, startSide, sendTo, api } from "../store";
import { HtmlWidget, Markdown, SvgFigure } from "./Markdown";
import { TodoList, Transcript } from "./Transcript";
import { Environment } from "./Environment";
import { I } from "./Icon";
import { openExternal, reveal, shareFiles } from "../exporter";

const IMG = /\.(png|jpe?g|gif|webp|bmp|heic)$/i;
const CODE = /\.(txt|csv|json|py|js|mjs|ts|tsx|css|sh|typ|tex|yaml|yml|toml|log|xml|mmd)$/i;

export function FilePreview({ path, nonce = 0 }: { path: string; nonce?: number }) {
  const [text, setText] = useState<string | null>(null);
  const url = fsUrl(path) + `?v=${nonce}`;
  const isText = /\.md$/i.test(path) || CODE.test(path);
  useEffect(() => {
    setText(null);
    if (isText) fetch(url).then((r) => r.text()).then(setText).catch(() => setText("(could not read file)"));
  }, [url]);
  if (/\.html?$/i.test(path)) return <iframe className="pane-frame" sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads" src={url} />;
  if (/\.pdf$/i.test(path)) return <iframe className="pane-frame" src={url} />;
  if (/\.svg$/i.test(path) || IMG.test(path)) return <div className="pane-img"><img src={url} /></div>;
  if (/\.(mp4|webm|mov)$/i.test(path)) return <video className="pane-img" src={url} controls />;
  if (/\.(mp3|wav|m4a)$/i.test(path)) return <div className="pane-empty"><audio src={url} controls /></div>;
  if (/\.md$/i.test(path)) return <div className="pane-doc"><Markdown text={(text ?? "").replace(/^---[\s\S]*?---\n/, "")} /></div>;
  if (isText) return <pre className="pane-code mono">{text ?? ""}</pre>;
  return (
    <div className="pane-empty">
      <img className="ql-thumb" src={`/api/thumb?path=${encodeURIComponent(path)}&k=${useStore.getState().token}`} onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
      <p>{path.split("/").pop()}</p>
      <button className="btn" onClick={() => openExternal(path)}><I n="external" size={14} /> Open in default app</button>
    </div>
  );
}

const TOOLS: { id: Panel; icon: string; label: string; kbd?: string }[] = [
  { id: "preview", icon: "eye", label: "Preview", kbd: "⇧⌘P" },
  { id: "changes", icon: "changes", label: "Changes", kbd: "⇧⌘D" },
  { id: "files", icon: "folder", label: "Files", kbd: "⇧⌘F" },
  { id: "environment", icon: "gauge", label: "Environment", kbd: "⇧⌘E" },
  { id: "side", icon: "side", label: "Side chat", kbd: "⌘;" },
  { id: "tasks", icon: "tasks", label: "Tasks" },
];

type Change = { path: string; add: number; del: number; edits: { old?: string; new?: string; write?: string }[] };
function changesOf(c?: Chat): Change[] {
  const m = new Map<string, Change>();
  for (const it of c?.items || []) {
    if (it.kind !== "assistant") continue;
    for (const b of it.blocks) {
      if (b.type !== "tool" || !/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(b.name) || b.isError) continue;
      const p = b.input?.file_path || b.input?.notebook_path;
      if (!p) continue;
      const ch = m.get(p) || { path: p, add: 0, del: 0, edits: [] };
      const lines = (t?: string) => (t ? String(t).split("\n").length : 0);
      if (b.name === "Write") { ch.add += lines(b.input.content); ch.edits.push({ write: b.input.content }); }
      else if (b.name === "MultiEdit") for (const e of b.input.edits || []) { ch.add += lines(e.new_string); ch.del += lines(e.old_string); ch.edits.push({ old: e.old_string, new: e.new_string }); }
      else { ch.add += lines(b.input.new_string || b.input.new_source); ch.del += lines(b.input.old_string); ch.edits.push({ old: b.input.old_string, new: b.input.new_string || b.input.new_source }); }
      m.set(p, ch);
    }
  }
  return [...m.values()];
}

function Changes({ c }: { c?: Chat }) {
  const list = useMemo(() => changesOf(c), [c?.items.length, c]);
  const [open, setOpen] = useState<string>("");
  const { home, set } = useStore();
  if (!list.length) return <div className="pane-empty"><I n="changes" size={28} className="muted" /><p>No file changes in this chat.</p><p className="muted small">Files Qwen writes or edits are listed here with their diffs.</p></div>;
  return (
    <div className="changes">
      {list.map((ch) => (
        <div key={ch.path} className="change">
          <div className="change-head" onClick={() => setOpen(open === ch.path ? "" : ch.path)}>
            <I n={open === ch.path ? "chev-down" : "chev-right"} size={12} />
            <span className="mono change-name" title={ch.path}>{ch.path.replace(home, "~")}</span>
            <span className="add">+{ch.add}</span>{ch.del ? <span className="del">−{ch.del}</span> : null}
            <button className="icon-btn" title="Preview" onClick={(e) => { e.stopPropagation(); set({ preview: ch.path, pane: "preview" }); }}><I n="eye" size={13} /></button>
          </div>
          {open === ch.path && (
            <pre className="tool-io mono diff change-diff">
              {ch.edits.map((e, k) => e.write != null
                ? String(e.write).split("\n").slice(0, 400).map((l, j) => <div key={k + "w" + j} className="add-line">+ {l}</div>)
                : [...String(e.old || "").split("\n").map((l, j) => <div key={k + "o" + j} className="del-line">- {l}</div>), ...String(e.new || "").split("\n").map((l, j) => <div key={k + "n" + j} className="add-line">+ {l}</div>), <div key={k + "s"} className="diff-sep" />])}
            </pre>
          )}
        </div>
      ))}
    </div>
  );
}

function Files({ c }: { c?: Chat }) {
  const { draftCwd, token, home, set } = useStore();
  const root = c?.cfg?.cwd || draftCwd || home;
  const [dir, setDir] = useState(root);
  const [items, setItems] = useState<{ name: string; dir: boolean }[]>([]);
  useEffect(() => setDir(root), [root]);
  useEffect(() => { fetch(`/api/ls?k=${token}&dir=${encodeURIComponent(dir)}`).then((r) => r.json()).then((j) => setItems(j.items || [])).catch(() => setItems([])); }, [dir]);
  const crumbs = dir.replace(home, "~").split("/").filter(Boolean);
  return (
    <div className="files">
      <div className="files-path">
        <button className="icon-btn" title="Up" onClick={() => setDir(dir.split("/").slice(0, -1).join("/") || "/")}><I n="chev-up" size={13} /></button>
        <span className="mono small files-crumbs">{crumbs.slice(-3).join(" / ")}</span>
        <button className="icon-btn" title="Show in Finder" onClick={() => reveal(dir)}><I n="folder-open" size={13} /></button>
      </div>
      {items.map((it) => (
        <div key={it.name} className={`file-row ${it.dir ? "dir" : ""}`} onClick={() => (it.dir ? setDir(dir.replace(/\/$/, "") + "/" + it.name) : set({ preview: dir.replace(/\/$/, "") + "/" + it.name, pane: "preview" }))}>
          <I n={it.dir ? "folder" : IMG.test(it.name) || /\.svg$/i.test(it.name) ? "image" : /\.html?$/i.test(it.name) ? "page" : /\.pdf$/i.test(it.name) ? "pdf" : "file"} size={14} />
          <span>{it.name}</span>
        </div>
      ))}
      {!items.length && <div className="muted small pad">Empty folder.</div>}
    </div>
  );
}

function SideChat() {
  const { current, sideSid, chats, sessions } = useStore();
  const side = sideSid[current];
  const sc = side ? chats[side] : undefined;
  const [text, setText] = useState("");
  const parentHas = !!sessions.find((s) => s.id === current);
  useEffect(() => { if (side && !chats[side]?.loaded) send({ t: "open", sid: side }); }, [side]);
  const go = () => { const t = text.trim(); if (!t) return; setText(""); side ? sendTo(side, t) : startSide(current, t); };
  return (
    <div className="side-chat">
      {sc && sc.items.length ? <Transcript sid={side!} c={sc} compact /> : (
        <div className="pane-empty"><I n="side" size={28} className="muted" /><p>Ask on the side</p><p className="muted small">A side chat starts from everything in this conversation, but nothing you ask here is added to it. Good for quick questions and tangents.</p></div>
      )}
      <div className="side-compose glass">
        <textarea rows={2} value={text} disabled={!parentHas} placeholder={parentHas ? "Ask a side question…" : "Send a message in the chat first"} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } }} />
        <div className="side-compose-row">
          {side && <button className="link-btn" onClick={() => { send({ t: "closeSide", sid: current }); const m = { ...useStore.getState().sideSid }; delete m[current]; useStore.setState({ sideSid: m }); }}>Start over</button>}
          <span className="spacer" />
          <button className="send" disabled={!text.trim() || sc?.busy} onClick={go}><I n="send" size={14} /></button>
        </div>
      </div>
    </div>
  );
}

export function SidePanel({ c }: { c?: Chat }) {
  const { pane, preview, paneWidth, set, home, view } = useStore();
  const [nonce, setNonce] = useState(0);
  const todos = useMemo(() => {
    if (!c) return [];
    for (let i = c.items.length - 1; i >= 0; i--) {
      const it = c.items[i];
      if (it.kind !== "assistant") continue;
      for (let j = it.blocks.length - 1; j >= 0; j--) { const b = it.blocks[j]; if (b.type === "tool" && b.name === "TodoWrite") return b.input?.todos || []; }
    }
    return [];
  }, [c?.items.length, c]);
  if (!pane || view !== "chat") return null;
  const inline = preview.startsWith("inline:") ? { type: preview.split(":")[1], code: preview.slice(preview.indexOf(":", 7) + 1) } : null;
  const startDrag = (e: React.MouseEvent) => {
    const x0 = e.clientX, w0 = paneWidth;
    const move = (ev: MouseEvent) => set({ paneWidth: Math.max(320, Math.min(window.innerWidth - 480, w0 + (x0 - ev.clientX))) });
    const up = () => { removeEventListener("mousemove", move); removeEventListener("mouseup", up); savePref("paneWidth", useStore.getState().paneWidth); document.body.classList.remove("dragging"); };
    document.body.classList.add("dragging");
    addEventListener("mousemove", move); addEventListener("mouseup", up);
  };
  const tool = TOOLS.find((t) => t.id === pane);
  return (
    <section className="pane" style={{ width: pane === "home" ? 300 : paneWidth }}>
      {pane !== "home" && <div className="pane-resize" onMouseDown={startDrag} />}
      <div className="pane-head drag">
        {pane !== "home" && <button className="icon-btn nodrag" title="All tools" onClick={() => set({ pane: "home" })}><I n="chev-left" size={14} /></button>}
        <span className="pane-title">{tool ? <><I n={tool.icon} size={14} />{tool.label}{pane === "tasks" && todos.length ? ` · ${todos.filter((t: any) => t.status === "completed").length}/${todos.length}` : ""}</> : "Tools"}</span>
        <div className="spacer" />
        {pane === "preview" && preview && !inline && (
          <span className="nodrag pane-actions">
            <span className="muted small pane-path" title={preview}>{preview.replace(home, "~").split("/").pop()}</span>
            <button className="icon-btn" title="Reload" onClick={() => setNonce(nonce + 1)}><I n="refresh" size={14} /></button>
            <button className="icon-btn" title="Share" onClick={(e) => shareFiles([preview], e.currentTarget).catch(() => {})}><I n="share" size={14} /></button>
            <button className="icon-btn" title="Open in default app" onClick={() => openExternal(preview)}><I n="external" size={14} /></button>
            <button className="icon-btn" title="Show in Finder" onClick={() => reveal(preview)}><I n="folder-open" size={14} /></button>
          </span>
        )}
        <button className="icon-btn nodrag" title="Close" onClick={() => set({ pane: "" })}><I n="close" size={15} /></button>
      </div>
      <div className="pane-body">
        {pane === "home" && (
          <div className="pane-launch">
            {TOOLS.map((t) => (
              <button key={t.id} className="launch-item" onClick={() => set({ pane: t.id })}>
                <I n={t.icon} size={16} /><span>{t.label}</span>
                {t.id === "changes" && c ? <span className="add small">{changesOf(c).length || ""}</span> : null}
                {t.kbd && <span className="menu-kbd">{t.kbd}</span>}
              </button>
            ))}
          </div>
        )}
        {pane === "environment" && <Environment />}
        {pane === "changes" && <Changes c={c} />}
        {pane === "files" && <Files c={c} />}
        {pane === "side" && <SideChat />}
        {pane === "tasks" && (todos.length ? <div className="pad"><TodoList todos={todos} /></div> : <div className="pane-empty"><I n="tasks" size={28} className="muted" /><p>No task list in this chat yet.</p><p className="muted small">Qwen keeps one here for multi-step work.</p></div>)}
        {pane === "preview" && (inline ? (inline.type === "svg" ? <div className="pane-img"><SvgFigure code={inline.code} inPane /></div> : <HtmlWidget code={inline.code} inPane />)
          : preview ? <FilePreview path={preview} nonce={nonce} /> : <div className="pane-empty"><I n="eye" size={28} className="muted" /><p>Nothing to preview yet.</p><p className="muted small">Figures, slides, documents and pages Qwen makes open here.</p></div>)}
      </div>
    </section>
  );
}

export function FolderPicker() {
  const { folderPicker, set, current, chats, draftCwd, home, token, workspace } = useStore();
  const c = chats[current];
  const startDir = c?.cfg?.cwd || draftCwd || home;
  const [dir, setDir] = useState(startDir);
  const [items, setItems] = useState<{ name: string; dir: boolean }[]>([]);
  useEffect(() => { if (folderPicker) setDir(startDir); }, [folderPicker]);
  useEffect(() => {
    if (!folderPicker) return;
    fetch(`/api/ls?k=${token}&dir=${encodeURIComponent(dir)}`).then((r) => r.json()).then((j) => { setItems(j.items); setDir(j.dir); }).catch(() => {});
  }, [dir, folderPicker]);
  if (!folderPicker) return null;
  const choose = () => {
    if (c?.items.length) send({ t: "send", sid: current, text: `/cwd ${dir}` });
    else set({ draftCwd: dir, draft: { ...useStore.getState().draft, project: "" } });
    set({ folderPicker: false });
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) set({ folderPicker: false }); }}>
      <div className="modal glass strong">
        <div className="modal-head"><b>Working folder</b><button className="icon-btn" onClick={() => set({ folderPicker: false })}><I n="close" size={15} /></button></div>
        <div className="picker-path">
          <button className="icon-btn" title="Up" onClick={() => setDir(dir.split("/").slice(0, -1).join("/") || "/")}><I n="chev-up" size={14} /></button>
          <input className="mono" value={dir} onChange={(e) => setDir(e.target.value)} />
        </div>
        <div className="picker-quick">
          {[["Qwen workspace", workspace], ["Home", home], ["Documents", home + "/Documents"], ["Desktop", home + "/Desktop"], ["Downloads", home + "/Downloads"], ["Code", home + "/Code"]].map(([l, p]) => <button key={p} className="chip-btn" onClick={() => setDir(p)}>{l}</button>)}
        </div>
        <div className="picker-list">
          {items.map((it) => (
            <div key={it.name} className={`picker-item ${it.dir ? "" : "file"}`} onDoubleClick={() => it.dir && setDir(dir.replace(/\/$/, "") + "/" + it.name)}>
              <I n={it.dir ? "folder" : "file"} size={14} /><span>{it.name}</span>
            </div>
          ))}
        </div>
        <div className="modal-foot"><span className="muted small">Double-click a folder to open it.</span><div className="spacer" /><button className="btn" onClick={() => set({ folderPicker: false })}>Cancel</button><button className="btn primary" onClick={choose}>Use this folder</button></div>
      </div>
    </div>
  );
}
