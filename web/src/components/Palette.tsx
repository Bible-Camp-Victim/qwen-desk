// ⌘K: search chats (titles and full text), artifacts, pages and actions in one place, like Claude's search.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, newChatAction, openChat, setView, useStore } from "../store";
import { I } from "./Icon";

type Hit = { key: string; icon: string; label: string; sub?: string; run: () => void; group: string };

export function Palette() {
  const { palette, sessions, set } = useStore();
  const [q, setQ] = useState("");
  const [full, setFull] = useState<any[]>([]);
  const [arts, setArts] = useState<any[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (palette) { setQ(""); setSel(0); setTimeout(() => input.current?.focus(), 20); api("/api/artifacts").then((r) => setArts(r.items)).catch(() => {}); } }, [palette]);
  useEffect(() => {
    if (!palette || q.trim().length < 2) { setFull([]); return; }
    const t = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q.trim())}`).then((r) => setFull(r.items)).catch(() => {}), 160);
    return () => clearTimeout(t);
  }, [q, palette]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out: Hit[] = [];
    const close = () => set({ palette: false });
    const actions: Hit[] = [
      { key: "a:new", icon: "new-chat", label: "New chat", sub: "⌘N", group: "Actions", run: () => { close(); newChatAction(); } },
      { key: "a:art", icon: "artifacts", label: "Artifacts", sub: "Everything Qwen made", group: "Go to", run: () => setView("artifacts") },
      { key: "a:proj", icon: "projects", label: "Projects", group: "Go to", run: () => setView("projects") },
      { key: "a:sch", icon: "scheduled", label: "Scheduled tasks", group: "Go to", run: () => setView("scheduled") },
      { key: "a:plg", icon: "plugins", label: "Plugins & connectors", group: "Go to", run: () => setView("plugins") },
      { key: "a:set", icon: "settings", label: "Settings", sub: "⌘,", group: "Go to", run: () => setView("settings") },
      { key: "a:env", icon: "gauge", label: "Environment & speed", sub: "⌘⇧E", group: "Go to", run: () => { setView("chat"); set({ pane: "environment" }); } },
    ];
    for (const a of actions) if (!t || a.label.toLowerCase().includes(t)) out.push(a);
    const seen = new Set<string>();
    for (const s of sessions) {
      if (out.filter((h) => h.group === "Chats").length >= (t ? 8 : 6)) break;
      if (t && !s.title.toLowerCase().includes(t)) continue;
      seen.add(s.id);
      out.push({ key: "c:" + s.id, icon: "side", label: s.title, sub: new Date(s.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" }), group: "Chats", run: () => { close(); openChat(s.id); } });
    }
    for (const f of full) {
      if (seen.has(f.sid)) continue;
      seen.add(f.sid);
      out.push({ key: "f:" + f.sid, icon: "search", label: f.title, sub: f.snippet, group: "In chats", run: () => { close(); openChat(f.sid); } });
    }
    if (t) for (const a of arts.filter((a) => a.title.toLowerCase().includes(t) || (a.chat || "").toLowerCase().includes(t)).slice(0, 6))
      out.push({ key: "r:" + a.id, icon: a.kind === "slides" ? "slides" : a.kind === "image" ? "image" : a.kind === "page" ? "page" : a.kind === "figure" ? "figure" : "file", label: a.title, sub: a.folder || a.chat || a.kind, group: "Artifacts", run: () => setView("artifacts", a.id) });
    return out;
  }, [q, sessions, full, arts]);
  useEffect(() => setSel(0), [q]);
  if (!palette) return null;
  let lastGroup = "";
  return (
    <div className="modal-bg palette-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) set({ palette: false }); }}>
      <div className="palette glass strong">
        <div className="palette-in"><I n="search" size={16} /><input ref={input} value={q} placeholder="Search chats, artifacts and actions…" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); hits[sel]?.run(); }
            else if (e.key === "Escape") set({ palette: false });
          }} /><kbd>esc</kbd></div>
        <div className="palette-list">
          {hits.map((h, i) => {
            const head = h.group !== lastGroup ? <div className="palette-group">{(lastGroup = h.group)}</div> : null;
            return (
              <React.Fragment key={h.key}>
                {head}
                <button className={`palette-item ${i === sel ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={h.run}>
                  <I n={h.icon} size={15} /><span className="palette-label">{h.label}</span>{h.sub && <span className="muted small palette-sub">{h.sub}</span>}
                </button>
              </React.Fragment>
            );
          })}
          {!hits.length && <div className="muted pad">Nothing found.</div>}
        </div>
      </div>
    </div>
  );
}
