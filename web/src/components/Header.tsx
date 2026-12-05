import React, { useState } from "react";
import { useStore, send, newChatAction, savePref, openChat, toast, retryLast } from "../store";
import { I } from "./Icon";
import { Menu, MenuButton, MenuItem } from "./Menu";
import { chatMarkdown, exportHtml, exportMarkdown, exportPdf, shareFiles, reveal } from "../exporter";

export function ChatHeader() {
  const s = useStore();
  const c = s.chats[s.current];
  const sess = s.sessions.find((x) => x.id === s.current);
  const title = sess?.title || (c?.items.length ? "New chat" : "");
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState("");
  const [shareEl, setShareEl] = useState<HTMLElement | null>(null);
  const proj = s.projects.find((p) => p.id === (c?.cfg?.project || sess?.project));
  const prev = s.branches[s.current];
  const sid = s.current;
  const run = async (what: string, f: () => Promise<any>) => {
    try { const r = await f(); if (typeof r === "string") toast(`${what}: ${r.split("/").pop()}`, r); else toast(what); } catch (e: any) { toast(String(e.message || e)); }
  };
  const titleItems = (): MenuItem[] => [
    { icon: "rename", label: "Rename", onClick: () => { setVal(title); setEdit(true); } },
    { icon: sess?.pinned ? "unpin" : "pin", label: sess?.pinned ? "Unpin" : "Pin", disabled: !sess, onClick: () => send({ t: "pin", sid, on: !sess?.pinned }) },
    { icon: "retry", label: "Retry last answer", disabled: !c?.items.length || c?.busy, onClick: () => retryLast(sid) },
    ...(prev ? [{ icon: "history", label: "Show the version before your edit", onClick: () => { send({ t: "restoreBranch", sid: prev }); openChat(prev); } }] : []),
    ...(sess && s.projects.length ? [{ sep: true, label: "" }, ...s.projects.slice(0, 8).map((p) => ({ icon: "projects", label: p.name, hint: p.id === proj?.id ? "This chat's project" : "Move here", on: p.id === proj?.id,
      onClick: () => send({ t: "chat:project", sid, project: p.id === proj?.id ? "" : p.id }) }))] : []),
    { sep: true, label: "" },
    { icon: "trash", label: "Delete chat", danger: true, disabled: !sess, onClick: () => { if (confirm(`Delete “${title}”?`)) { send({ t: "delete", sid }); newChatAction(); } } },
  ];
  const shareItems: MenuItem[] = [
    { icon: "share", label: "Share…", hint: "AirDrop, Messages, Mail, Notes", disabled: !s.native, onClick: () => run("Shared", async () => { const p = await exportPdf(sid); await shareFiles([p], shareEl); return ""; }) },
    { icon: "copy", label: "Copy as Markdown", onClick: () => { navigator.clipboard.writeText(chatMarkdown(sid)); toast("Copied the chat as Markdown"); } },
    { sep: true, label: "" },
    { icon: "page", label: "Export as web page", hint: "Figures, math and widgets as you see them", onClick: () => run("Saved", () => exportHtml(sid)) },
    { icon: "pdf", label: "Export as PDF", onClick: () => run("Saved", () => exportPdf(sid)) },
    { icon: "file", label: "Export as Markdown", onClick: () => run("Saved", () => exportMarkdown(sid)) },
  ];
  return (
    <header className="main-head drag">
      {!s.sidebar && (
        <span className="nodrag head-left">
          <button className="icon-btn" title="Show sidebar (⌘\)" onClick={() => { useStore.setState({ sidebar: true }); savePref("sidebar", true); }}><I n="sidebar" /></button>
          <button className="icon-btn" title="New chat (⌘N)" onClick={() => newChatAction()}><I n="new-chat" /></button>
        </span>
      )}
      {proj && <span className="head-proj nodrag" title={proj.folder}>{proj.emoji || <I n="projects" size={13} />} {proj.name} <span className="muted">/</span></span>}
      {edit ? (
        <input className="head-rename nodrag" autoFocus value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => setEdit(false)}
          onKeyDown={(e) => { if (e.key === "Enter") { send({ t: "rename", sid, title: val }); setEdit(false); } if (e.key === "Escape") setEdit(false); }} />
      ) : title ? (
        <span className="nodrag"><MenuButton className="head-title" items={titleItems}>{title}<I n="chev-down" size={12} /></MenuButton></span>
      ) : null}
      {!s.connected && <span className="offline">Reconnecting…</span>}
      <div className="spacer" />
      <span className="nodrag head-right">
        {c?.items.length ? <button className={`icon-btn ${shareEl ? "on" : ""}`} title="Share or export" onClick={(e) => setShareEl(shareEl ? null : e.currentTarget)}><I n="share" /></button> : null}
        {shareEl && <Menu anchor={shareEl} items={shareItems} onClose={() => setShareEl(null)} align="end" title="Share chat" />}
        <button className={`icon-btn ${s.pane ? "on" : ""}`} title="Side panel" onClick={() => s.set({ pane: s.pane ? "" : "home" })}><I n="panel" /></button>
      </span>
    </header>
  );
}
