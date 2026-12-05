// Files Qwen made, shown as cards right in the chat (live previews for images, figures and pages; Quick Look
// thumbnails for PDFs, slides and documents), so nothing hides behind a file path or the side panel.
import React, { useState } from "react";
import { Block, fsUrl, useStore } from "../store";
import { I } from "./Icon";
import { openExternal, reveal, shareFiles } from "../exporter";

const DELIVERABLE = /\.(svg|png|jpe?g|gif|webp|heic|html?|pdf|pptx|key|docx|pages|xlsx|numbers|csv|md|mmd|ipynb|mp4|mov|webm|mp3|wav|typ|txt)$/i;
const IMG = /\.(svg|png|jpe?g|gif|webp|heic)$/i;

export function filesOf(blocks: Block[]): string[] {
  const out: string[] = [];
  const add = (p?: string) => { if (p && !out.includes(p)) out.push(p); };
  for (const b of blocks) {
    if (b.type !== "tool" || !b.done || b.isError) continue;
    const i = b.input || {};
    if (/attach_files$/.test(b.name)) for (const p of i.paths || []) add(String(p).replace(/^~(?=\/)/, useStore.getState().home));
    else if (/open_preview$/.test(b.name)) add(String(i.path || "").replace(/^~(?=\/)/, useStore.getState().home));
    else if (b.name === "Write" && DELIVERABLE.test(i.file_path || "") && !/\/(\.|tmp\/|node_modules\/)/.test(i.file_path)) add(i.file_path);
  }
  return out;
}

export const kindLabel = (p: string) => {
  const e = (p.split(".").pop() || "").toLowerCase();
  return ({ svg: "Figure", png: "Image", jpg: "Image", jpeg: "Image", webp: "Image", gif: "Image", heic: "Image", html: "Web page", htm: "Web page", pdf: "PDF", pptx: "Slides", key: "Slides",
    docx: "Document", pages: "Document", md: "Markdown", xlsx: "Spreadsheet", numbers: "Spreadsheet", csv: "Data", mmd: "Diagram", ipynb: "Notebook", mp4: "Video", mov: "Video", webm: "Video", mp3: "Audio", wav: "Audio", typ: "Document", txt: "Text" } as any)[e] || e.toUpperCase();
};
const iconFor = (p: string) => (IMG.test(p) ? "image" : /\.html?$/i.test(p) ? "page" : /\.pdf$/i.test(p) ? "pdf" : /\.(pptx|key)$/i.test(p) ? "slides" : /\.(xlsx|numbers|csv)$/i.test(p) ? "sheet" : /\.(mp4|mov|webm)$/i.test(p) ? "video" : "file");

function Thumb({ path, live }: { path: string; live: boolean }) {
  const token = useStore((s) => s.token);
  const [failed, setFailed] = useState(false);
  if (IMG.test(path)) return <img className="fc-img" src={fsUrl(path)} alt="" loading="lazy" onError={() => setFailed(true)} style={failed ? { display: "none" } : undefined} />;
  if (live && /\.html?$/i.test(path)) return <iframe className="fc-frame" src={fsUrl(path)} sandbox="allow-scripts allow-forms allow-popups allow-modals" loading="lazy" title={path} />;
  if (live && /\.pdf$/i.test(path)) return <iframe className="fc-frame tall" src={fsUrl(path)} loading="lazy" title={path} />;
  if (/\.(mp4|mov|webm)$/i.test(path)) return <video className="fc-img" src={fsUrl(path)} controls preload="metadata" />;
  if (failed) return <div className="fc-icon"><I n={iconFor(path)} size={34} /></div>;
  return <img className="fc-img ql" src={`/api/thumb?path=${encodeURIComponent(path)}&k=${token}`} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function Actions({ path }: { path: string }) {
  const { set, native } = useStore();
  return (
    <span className="file-actions">
      <button className="icon-btn" title="Open in side panel" onClick={(e) => { e.stopPropagation(); set({ preview: path, pane: "preview" }); }}><I n="panel" size={14} /></button>
      <button className="icon-btn" title="Open in its app" onClick={(e) => { e.stopPropagation(); openExternal(path); }}><I n="external" size={14} /></button>
      {native && <button className="icon-btn" title="Share" onClick={(e) => { e.stopPropagation(); shareFiles([path], e.currentTarget).catch(() => {}); }}><I n="share" size={14} /></button>}
      <button className="icon-btn" title="Show in Finder" onClick={(e) => { e.stopPropagation(); reveal(path); }}><I n="folder-open" size={14} /></button>
    </span>
  );
}

function BigCard({ path }: { path: string }) {
  const livable = /\.(html?|pdf)$/i.test(path);
  const [live, setLive] = useState(/\.html?$/i.test(path));
  const name = path.split("/").pop();
  return (
    <div className="file-card glass">
      <div className={`fc-preview ${live ? "live" : ""}`} onClick={() => !live && useStore.getState().set({ preview: path, pane: "preview" })}><Thumb path={path} live={live} /></div>
      <div className="fc-bar">
        <span className="fc-ic"><I n={iconFor(path)} size={15} /></span>
        <span className="fc-name" title={path}>{name}</span>
        <span className="muted small">{kindLabel(path)}</span>
        <span className="spacer" />
        {livable && <button className="link-btn" onClick={() => setLive(!live)}>{live ? "Thumbnail" : "Show here"}</button>}
        <Actions path={path} />
      </div>
    </div>
  );
}

export function FileCards({ paths, big = false }: { paths: string[]; big?: boolean }) {
  const [open, setOpen] = useState("");
  if (!paths.length) return null;
  if (big && paths.length <= 2) return <div className="file-cards">{paths.map((p) => <BigCard key={p} path={p} />)}</div>;
  return (
    <div className="file-cards">
      <div className="fc-grid">
        {paths.map((p) => (
          <button key={p} className={`fc-tile glass ${open === p ? "on" : ""}`} onClick={() => setOpen(open === p ? "" : p)} title={p}>
            <div className="fc-tile-thumb"><Thumb path={p} live={false} /></div>
            <div className="fc-tile-meta"><I n={iconFor(p)} size={13} /><span className="fc-name">{p.split("/").pop()}</span></div>
          </button>
        ))}
      </div>
      {open && <BigCard path={open} />}
    </div>
  );
}
