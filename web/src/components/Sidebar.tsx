import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Session, newChatAction, openChat, send, useStore, setView, View, savePref } from "../store";
import { I } from "./Icon";
import { MenuButton } from "./Menu";

function group(list: Session[]) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const g: Record<string, Session[]> = { Pinned: [], Today: [], Yesterday: [], "Previous 7 days": [], "Previous 30 days": [], Older: [] };
  for (const s of list) {
    if (s.pinned) g.Pinned.push(s);
    else if (s.updated >= day) g.Today.push(s);
    else if (s.updated >= day - 864e5) g.Yesterday.push(s);
    else if (s.updated >= day - 7 * 864e5) g["Previous 7 days"].push(s);
    else if (s.updated >= day - 30 * 864e5) g["Previous 30 days"].push(s);
    else g.Older.push(s);
  }
  return Object.entries(g);
}

// Smoothly animates rows to their new positions when the list reorders (pin, drag, new chat on top).
function useFlip(key: string) {
  const nodes = useRef(new Map<string, HTMLElement>());
  const last = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const next = new Map<string, DOMRect>();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    nodes.current.forEach((el, id) => {
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      next.set(id, r);
      const prev = last.current.get(id);
      if (!still && prev && Math.abs(prev.top - r.top) > 1) {
        el.animate([{ transform: `translateY(${prev.top - r.top}px)` }, { transform: "translateY(0)" }], { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    });
    last.current = next;
  }, [key]);
  return (id: string) => (el: HTMLElement | null) => { if (el) nodes.current.set(id, el); else nodes.current.delete(id); };
}

type DragState = { id: string; over?: string; where?: "before" | "after" | "pin" | "unpin" } | null;

function Row({ s, active, busy, refFn, drag, setDrag, onDrop }: {
  s: Session; active: boolean; busy: boolean; refFn: (el: HTMLElement | null) => void;
  drag: DragState; setDrag: (d: DragState) => void; onDrop: () => void;
}) {
  const needs = useStore((st) => (st.chats[s.id]?.perms.length || 0) > 0);
  const proj = useStore((st) => st.projects.find((p) => p.id === s.project));
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(s.title);
  const [confirm, setConfirm] = useState(false);
  const dragging = drag?.id === s.id;
  const marker = drag && drag.over === s.id && drag.id !== s.id ? drag.where : undefined;
  return (
    <div
      ref={refFn}
      className={`side-row ${active ? "on" : ""} ${dragging ? "dragging" : ""} ${marker ? "drop-" + marker : ""}`}
      draggable={!edit}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); setDrag({ id: s.id }); }}
      onDragEnd={() => setDrag(null)}
      onDragOver={(e) => {
        if (!drag) return;
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const where = s.pinned ? (e.clientY < r.top + r.height / 2 ? "before" : "after") : "unpin";
        if (drag.over !== s.id || drag.where !== where) setDrag({ ...drag, over: s.id, where });
      }}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
      onClick={() => !edit && openChat(s.id)}
      onDoubleClick={() => { setTitle(s.title); setEdit(true); }}
    >
      {(needs || busy) && <span className="row-lead">{needs ? <span className="needs" title="Waiting for your approval" /> : <span className="spin small" />}</span>}
      {edit ? (
        <input autoFocus className="rename" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => setEdit(false)}
          onKeyDown={(e) => { if (e.key === "Enter") { send({ t: "rename", sid: s.id, title }); setEdit(false); } if (e.key === "Escape") setEdit(false); }} />
      ) : <span className="side-title" title={s.title}>{proj && <span className="row-proj" title={proj.name}>{proj.emoji || "▪"}</span>}{s.title}</span>}
      {!edit && (
        <span className="row-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn" title={s.pinned ? "Unpin" : "Pin"} onClick={() => send({ t: "pin", sid: s.id, on: !s.pinned })}><I n={s.pinned ? "unpin" : "pin"} size={13} /></button>
          <button className="icon-btn" title="Rename" onClick={() => { setTitle(s.title); setEdit(true); }}><I n="rename" size={13} /></button>
          {confirm ? (
            <button className="icon-btn danger" title="Click again to delete" onClick={() => { send({ t: "delete", sid: s.id }); if (active) newChatAction(); }} onMouseLeave={() => setConfirm(false)}><I n="trash" size={13} /></button>
          ) : <button className="icon-btn" title="Delete" onClick={() => setConfirm(true)}><I n="trash" size={13} /></button>}
        </span>
      )}
    </div>
  );
}

const NAV: { view: View | "search"; icon: string; label: string; kbd?: string }[] = [
  { view: "search", icon: "search", label: "Search", kbd: "⌘K" },
  { view: "projects", icon: "projects", label: "Projects" },
  { view: "artifacts", icon: "artifacts", label: "Artifacts", kbd: "⌘⇧A" },
  { view: "scheduled", icon: "scheduled", label: "Scheduled" },
  { view: "plugins", icon: "plugins", label: "Plugins" },
];

export function Sidebar() {
  const { sessions, current, busyIds, fullName, model, view, schedules, set } = useStore();
  const [drag, setDrag] = useState<DragState>(null);
  const groups = group(sessions);
  const pinned = groups[0][1];
  const flip = useFlip(sessions.map((s) => s.id + (s.pinned ? "*" : "")).join("|"));
  const initials = (fullName || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const due = schedules.filter((x) => x.enabled).length;

  function drop(where?: string) {
    const d = drag;
    setDrag(null);
    if (!d) return;
    const pos = where ?? d.where;
    if (pos === "unpin") { if (sessions.find((x) => x.id === d.id)?.pinned) send({ t: "pin", sid: d.id, on: false }); return; }
    const order = pinned.map((x) => x.id).filter((id) => id !== d.id);
    let i = d.over ? order.indexOf(d.over) : order.length;
    if (i < 0) i = order.length;
    if (pos === "after") i++;
    order.splice(i, 0, d.id);
    send({ t: "pinOrder", order });
  }

  return (
    <aside className="sidebar">
      <div className="side-top drag">
        <span className="spacer" />
        <button className="icon-btn nodrag" title="Hide sidebar (⌘\)" onClick={() => { set({ sidebar: false }); savePref("sidebar", false); }}><I n="sidebar" /></button>
      </div>
      <nav className="side-nav">
        <button className="nav-item new" onClick={() => newChatAction()}><span className="nav-ic plus"><I n="plus" size={14} /></span>New chat<span className="kbd">⌘N</span></button>
        {NAV.map((n) => (
          <button key={n.view} className={`nav-item ${view === n.view || (n.view === "projects" && view === "project") ? "on" : ""}`}
            onClick={() => (n.view === "search" ? set({ palette: true }) : setView(n.view as View))}>
            <span className="nav-ic"><I n={n.icon} size={16} /></span>{n.label}
            {n.view === "scheduled" && due > 0 && <span className="nav-badge">{due}</span>}
            {n.kbd && <span className="kbd">{n.kbd}</span>}
          </button>
        ))}
      </nav>
      <div className="side-list">
        {groups.map(([name, list]) => {
          const isPinned = name === "Pinned";
          if (!list.length && !(isPinned && drag)) return null;
          return (
            <div key={name} className={`side-group ${isPinned && drag ? "drop-zone" : ""} ${isPinned && drag?.where === "pin" ? "drop-hot" : ""}`}
              onDragOver={(e) => { if (drag && isPinned && !list.length) { e.preventDefault(); if (drag.where !== "pin") setDrag({ ...drag, over: undefined, where: "pin" }); } }}
              onDrop={(e) => { if (isPinned && !list.length) { e.preventDefault(); drop("pin"); } }}>
              <div className="side-label">{name === "Today" && !pinned.length ? "Recents" : name}</div>
              {isPinned && !list.length && <div className="pin-hint">Drop here to pin</div>}
              {list.map((s) => (
                <Row key={s.id} s={s} active={s.id === current && view === "chat"} busy={busyIds.includes(s.id)} refFn={flip(s.id)} drag={drag} setDrag={setDrag} onDrop={() => drop()} />
              ))}
            </div>
          );
        })}
        {!sessions.length && <div className="muted small pad">No chats yet.</div>}
      </div>
      <div className="side-user">
        <MenuButton className="user-btn" align="start" menuTitle={fullName} items={[
          { icon: "settings", label: "Settings", kbd: "⌘,", onClick: () => setView("settings") },
          { icon: "palette", label: "Appearance & design sets", onClick: () => { setView("settings"); setTimeout(() => document.getElementById("appearance")?.scrollIntoView({ behavior: "smooth" }), 80); } },
          { icon: "gauge", label: "Environment & speed", kbd: "⌘⇧E", onClick: () => { setView("chat"); set({ pane: "environment" }); } },
          { icon: "activity", label: "Usage & API cost", onClick: () => { setView("settings"); setTimeout(() => document.getElementById("usage")?.scrollIntoView({ behavior: "smooth" }), 80); } },
          { icon: "plugins", label: "Plugins & connectors", onClick: () => setView("plugins") },
          { sep: true, label: "" },
          { icon: "keyboard", label: "Keyboard shortcuts", onClick: () => { setView("settings"); setTimeout(() => document.getElementById("shortcuts")?.scrollIntoView({ behavior: "smooth" }), 80); } },
        ]}>
          <span className="avatar">{initials}</span>
          <span className="side-user-text"><span>{fullName}</span><span className="muted small"><span className={`dot ${model?.loaded ? "on" : model?.note ? "mid" : "off"}`} /> Local · {model?.loaded ? "Qwen4 loaded" : "Qwen4 idle"}</span></span>
          <I n="chev-up" size={13} className="muted" />
        </MenuButton>
      </div>
    </aside>
  );
}
