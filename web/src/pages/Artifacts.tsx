// Artifacts: every figure, page, deck, document and image Qwen made — files in ~/Qwen plus figures drawn inline in chats —
// with a viewer, a code editor with live preview, "ask Qwen to change it", export, present, share.
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { api, fsUrl, newChatAction, openChat, sendMessage, setView, toast, useStore } from "../store";
import { I } from "../components/Icon";
import { HtmlWidget, Markdown, Mermaid, SvgFigure } from "../components/Markdown";
import { kindLabel } from "../components/FileCard";
import { MenuButton } from "../components/Menu";
import { openExternal, reveal, shareFiles } from "../exporter";

const Editor = lazy(() => import("./Editor"));

export type Artifact = { id: string; source: "file" | "chat"; path?: string; sid?: string; kind: string; ext: string; title: string; folder?: string; chat?: string; updated: number; size: number };
const FILTERS: [string, string, (a: Artifact) => boolean][] = [
  ["all", "All", () => true],
  ["figure", "Figures", (a) => a.kind === "figure" || a.kind === "diagram"],
  ["page", "Pages & widgets", (a) => a.kind === "page"],
  ["slides", "Slides", (a) => a.kind === "slides"],
  ["document", "Documents", (a) => a.kind === "document" || a.kind === "pdf" || a.kind === "sheet"],
  ["image", "Images", (a) => a.kind === "image"],
  ["chat", "From chats", (a) => a.source === "chat"],
];
const codeCache = new Map<string, string>();
async function getCode(id: string) {
  if (codeCache.has(id)) return codeCache.get(id)!;
  const r = await api<{ code: string }>(`/api/artifact?id=${encodeURIComponent(id)}`);
  codeCache.set(id, r.code);
  return r.code;
}
const iconOf = (a: Artifact) => (a.kind === "figure" ? "figure" : a.kind === "diagram" ? "diagram" : a.kind === "page" ? "page" : a.kind === "slides" ? "slides" : a.kind === "image" ? "image" : a.kind === "pdf" ? "pdf" : a.kind === "sheet" ? "sheet" : a.kind === "video" ? "video" : "file");
const TEXTY = /^(svg|html?|md|mmd|txt|csv|json|css|js|py|typ|tex)$/i;

function useVisible<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || vis) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setVis(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [vis]);
  return [ref, vis] as const;
}

export function ArtifactThumb({ a }: { a: Artifact }) {
  const token = useStore((s) => s.token);
  const [ref, vis] = useVisible<HTMLDivElement>();
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (vis && a.source === "chat" && a.ext !== "mmd") getCode(a.id).then(setCode).catch(() => setFailed(true)); }, [vis, a.id]);
  let body: React.ReactNode = null;
  if (!vis) body = null;
  else if (a.source === "chat") body = code == null ? null : a.ext === "svg" ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(code)}`} alt="" />
    : a.ext === "html" ? <iframe className="thumb-frame" srcDoc={code} sandbox="allow-scripts" tabIndex={-1} title="" /> : null;
  else if (a.kind === "image" || a.ext === "svg") body = <img src={fsUrl(a.path!)} alt="" loading="lazy" onError={() => setFailed(true)} />;
  else if (/^html?$/.test(a.ext)) body = <iframe className="thumb-frame" src={fsUrl(a.path!)} sandbox="allow-scripts" tabIndex={-1} loading="lazy" title="" />;
  else if (!failed) body = <img className="ql" src={`/api/thumb?path=${encodeURIComponent(a.path!)}&k=${token}`} alt="" loading="lazy" onError={() => setFailed(true)} />;
  return <div ref={ref} className={`a-thumb kind-${a.kind}`}>{body && !failed ? body : <I n={iconOf(a)} size={30} className="a-thumb-ic" />}</div>;
}

function Preview({ a, code }: { a: Artifact; code: string | null }) {
  const live = code != null;
  if (a.ext === "svg") return live ? <div className="v-figure"><SvgFigure code={code!} inPane /></div> : <div className="v-img"><img src={fsUrl(a.path!)} /></div>;
  if (a.ext === "mmd") return <div className="v-figure"><Mermaid code={code || ""} /></div>;
  if (/^html?$/.test(a.ext)) return live ? <HtmlWidget code={code!} inPane /> : <iframe className="v-frame" src={fsUrl(a.path!)} sandbox="allow-scripts allow-forms allow-popups allow-modals" />;
  if (a.kind === "slides" && a.ext === "md") return <SlidesPreview a={a} code={code} />;
  if (a.ext === "md") return <div className="v-doc"><Markdown text={(code || "").replace(/^---[\s\S]*?---\n/, "")} /></div>;
  if (a.kind === "image") return <div className="v-img"><img src={fsUrl(a.path!)} /></div>;
  if (a.ext === "pdf") return <iframe className="v-frame" src={fsUrl(a.path!)} />;
  if (/^(mp4|mov|webm)$/.test(a.ext)) return <div className="v-img"><video src={fsUrl(a.path!)} controls /></div>;
  if (code != null) return <pre className="v-code mono">{code}</pre>;
  return (
    <div className="v-office">
      <img className="ql-big" src={`/api/thumb?path=${encodeURIComponent(a.path!)}&k=${useStore.getState().token}`} alt="" />
      <button className="btn" onClick={() => openExternal(a.path!)}><I n="external" size={14} />Open in {a.ext === "pptx" || a.ext === "key" ? "Keynote" : a.ext === "xlsx" || a.ext === "numbers" ? "Numbers" : "Pages"}</button>
    </div>
  );
}

// Marp decks: rendered to HTML by marp (cached until the file changes)
function SlidesPreview({ a, code }: { a: Artifact; code: string | null }) {
  const [html, setHtml] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { setHtml(""); api<{ path: string }>("/api/convert", { path: a.path, to: "html" }).then((r) => setHtml(r.path)).catch((e) => setErr(e.message)); }, [a.path, a.updated, code === null]);
  if (err) return <div className="v-doc"><p className="muted">Couldn't render the deck: {err}</p><Markdown text={code || ""} /></div>;
  return html ? <iframe className="v-frame" src={fsUrl(html) + "?t=" + Date.now()} /> : <div className="page-loading"><span className="spark" /> Rendering slides…</div>;
}

function Viewer({ a, onClose, onChanged }: { a: Artifact; onClose: () => void; onChanged: (id?: string) => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState("");
  const { native, home } = useStore();
  const texty = a.source === "chat" || TEXTY.test(a.ext);
  useEffect(() => { setCode(null); setDraft(null); setEditing(false); if (texty) getCode(a.id).then((c) => { setCode(c); setDraft(c); }).catch(() => {}); }, [a.id]);
  const dirty = draft != null && code != null && draft !== code;
  const save = async () => {
    if (draft == null) return;
    const r = await api<{ path: string }>("/api/artifact/save", a.source === "file" ? { path: a.path, content: draft } : { name: a.title, ext: a.ext === "mmd" ? "mmd" : a.ext, content: draft });
    codeCache.delete(a.id); codeCache.set("file:" + r.path, draft);
    setCode(draft);
    toast(a.source === "file" ? "Saved" : `Saved as ${r.path.split("/").pop()}`, r.path);
    onChanged(a.source === "file" ? a.id : "file:" + r.path);
  };
  const exportTo = async (to: string) => {
    if (!a.path) return toast("Save it as a file first (Edit → Save)");
    setBusy("Exporting…");
    try { const r = await api<{ path: string }>("/api/convert", { path: a.path, to }); toast(`Exported ${r.path.split("/").pop()}`, r.path); onChanged(); } catch (e: any) { toast(e.message); }
    setBusy("");
  };
  const askQwen = () => {
    const t = ask.trim();
    if (!t) return;
    const where = a.path ? `the file ${a.path.replace(home, "~")}` : `this ${a.ext.toUpperCase()} artifact from an earlier chat (save your new version under ~/Qwen/artifacts)`;
    const prompt = `Revise ${where}: ${t}\n\nEdit it in place, check the result with look_at, then attach the updated file.${a.source === "chat" && code ? `\n\nCurrent version:\n\`\`\`${a.ext === "mmd" ? "mermaid" : a.ext}\n${code}\n\`\`\`` : ""}`;
    if (a.source === "chat" && a.sid) openChat(a.sid); else newChatAction();
    setView("chat");
    setTimeout(() => sendMessage(prompt), 120);
  };
  const exports = a.ext === "svg" ? [["png", "PNG image"]] : a.kind === "slides" && a.ext === "md" ? [["pdf", "PDF"], ["pptx", "PowerPoint"], ["html", "Web page"]] : /^html?$/.test(a.ext) ? [["pdf", "PDF"]] : a.ext === "md" ? [["docx", "Word document"], ["pdf", "PDF"], ["html", "Web page"]] : [];
  const present = () => {
    const el = document.querySelector(".viewer-stage") as HTMLElement | null;
    el?.requestFullscreen?.().catch(() => {});
  };
  return (
    <div className="viewer">
      <div className="page-head drag viewer-head">
        <button className="icon-btn nodrag" title="All artifacts" onClick={onClose}><I n="chev-left" /></button>
        <div className="viewer-title nodrag">
          <span className="v-ic"><I n={iconOf(a)} size={16} /></span>
          <span className="v-name">{a.title}</span>
          <span className="muted small">{kindLabel(a.path || "x." + a.ext)} · {a.source === "chat" ? `from “${a.chat || "a chat"}”` : (a.folder || "~/Qwen")} · {new Date(a.updated).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
        </div>
        <div className="spacer" />
        <span className="nodrag viewer-actions">
          {busy && <span className="muted small"><span className="spin small" /> {busy}</span>}
          {texty && <button className={`btn small ${editing ? "on" : ""}`} onClick={() => setEditing(!editing)}><I n="code" size={14} />{editing ? "Done" : "Edit"}</button>}
          {editing && <button className="btn small primary" disabled={!dirty && a.source === "file"} onClick={save}>{a.source === "file" ? "Save" : "Save as file"}</button>}
          {(a.kind === "slides" || /^html?$/.test(a.ext) || a.ext === "pdf") && <button className="btn small" onClick={present}><I n="play" size={14} />Present</button>}
          {exports.length > 0 && <MenuButton className="btn small" items={exports.map(([to, label]) => ({ icon: "download", label, onClick: () => exportTo(to) }))} align="end" menuTitle="Export as">
            <I n="download" size={14} />Export<I n="chev-down" size={11} /></MenuButton>}
          <MenuButton className="icon-btn" title="More" align="end" items={[
            ...(a.path ? [
              ...(native ? [{ icon: "share", label: "Share…", onClick: () => shareFiles([a.path!]).catch(() => {}) }] : []),
              { icon: "external", label: "Open in its app", onClick: () => openExternal(a.path!) },
              { icon: "folder-open", label: "Show in Finder", onClick: () => reveal(a.path!) },
              { icon: "copy", label: "Duplicate", onClick: async () => { const r = await api("/api/artifact/duplicate", { path: a.path }); onChanged("file:" + r.path); } },
              { icon: "rename", label: "Rename…", onClick: async () => { const n = prompt("New name", a.title); if (n && n !== a.title) { try { const r = await api("/api/artifact/rename", { path: a.path, name: n }); onChanged("file:" + r.path); } catch (e: any) { toast(e.message); } } } },
            ] : []),
            ...(a.sid ? [{ icon: "side", label: "Open the chat it came from", onClick: () => { setView("chat"); openChat(a.sid!); } }] : []),
            ...(a.path ? [{ sep: true, label: "" }, { icon: "trash", label: "Move to Trash", danger: true, onClick: async () => { if (confirm(`Move “${a.title}” to the Trash?`)) { await api("/api/artifact/trash", { path: a.path }); toast("Moved to Trash"); onClose(); onChanged(); } } }] : []),
          ]}><I n="more" /></MenuButton>
        </span>
      </div>
      <div className={`viewer-body ${editing ? "split" : ""}`}>
        {editing && (
          <div className="viewer-editor">
            <Suspense fallback={<div className="page-loading"><span className="spark" /></div>}>
              <Editor value={draft ?? ""} ext={a.ext} onChange={setDraft} onSave={save} />
            </Suspense>
          </div>
        )}
        <div className="viewer-stage"><Preview a={a} code={editing ? draft : code} /></div>
      </div>
      <div className="viewer-ask glass">
        <I n="wand" size={16} className="muted" />
        <input value={ask} placeholder={`Ask Qwen to change this ${kindLabel(a.path || "x." + a.ext).toLowerCase()}… (e.g. “use a cooler palette”, “label the axons”)`} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") askQwen(); }} />
        <button className="send" disabled={!ask.trim()} onClick={askQwen}><I n="send" size={14} /></button>
      </div>
    </div>
  );
}

export default function ArtifactsPage() {
  const { viewArg, connected } = useStore();
  const [items, setItems] = useState<Artifact[] | null>(null);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const load = (select?: string) => api<{ items: Artifact[] }>("/api/artifacts").then((r) => { setItems(r.items); if (select) setView("artifacts", select); }).catch(() => setItems([]));
  useEffect(() => { load(); }, [connected]);
  const shown = useMemo(() => {
    const f = FILTERS.find((x) => x[0] === filter)![2];
    const t = q.trim().toLowerCase();
    return (items || []).filter((a) => f(a) && (!t || a.title.toLowerCase().includes(t) || (a.chat || "").toLowerCase().includes(t) || (a.folder || "").toLowerCase().includes(t)));
  }, [items, filter, q]);
  const sel = items?.find((a) => a.id === viewArg);
  if (sel) return <div className="page"><Viewer a={sel} onClose={() => setView("artifacts")} onChanged={(id) => load(id)} /></div>;
  const counts = Object.fromEntries(FILTERS.map(([k, , f]) => [k, (items || []).filter(f).length]));
  return (
    <div className="page">
      <div className="page-head drag">
        <h1 className="page-title">Artifacts</h1>
        <div className="spacer" />
        <div className="page-search nodrag"><I n="search" size={14} /><input value={q} placeholder="Search artifacts" onChange={(e) => setQ(e.target.value)} /></div>
        <div className="seg nodrag">
          <button className={layout === "grid" ? "on" : ""} title="Grid" onClick={() => setLayout("grid")}><I n="grid" size={14} /></button>
          <button className={layout === "list" ? "on" : ""} title="List" onClick={() => setLayout("list")}><I n="list" size={14} /></button>
        </div>
      </div>
      <div className="page-body">
        <div className="filter-row">
          {FILTERS.map(([k, label]) => <button key={k} className={`pill ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{label}{counts[k] ? <span className="pill-n">{counts[k]}</span> : null}</button>)}
        </div>
        {items == null ? <div className="page-loading"><span className="spark" /></div> : !shown.length ? (
          <div className="empty-state"><I n="artifacts" size={34} className="muted" /><h3>{items.length ? "Nothing matches" : "No artifacts yet"}</h3><p className="muted">Figures, slides, documents and pages Qwen makes collect here, ready to view, edit, present and share.</p></div>
        ) : layout === "grid" ? (
          <div className="a-grid">
            {shown.map((a) => (
              <button key={a.id} className="a-card" onClick={() => setView("artifacts", a.id)}>
                <ArtifactThumb a={a} />
                <div className="a-meta">
                  <span className="a-title" title={a.title}>{a.title}</span>
                  <span className="muted small a-sub"><I n={iconOf(a)} size={12} />{kindLabel(a.path || "x." + a.ext)} · {new Date(a.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{a.source === "chat" ? " · in chat" : ""}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="a-list">
            {shown.map((a) => (
              <button key={a.id} className="a-row" onClick={() => setView("artifacts", a.id)}>
                <I n={iconOf(a)} size={16} /><span className="a-title">{a.title}</span><span className="muted small">{a.source === "chat" ? a.chat : a.folder || "~/Qwen"}</span>
                <span className="spacer" /><span className="muted small">{kindLabel(a.path || "x." + a.ext)}</span><span className="muted small a-date">{new Date(a.updated).toLocaleDateString()}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
