import React, { lazy, Suspense, useEffect, useState } from "react";
import { connect, interrupt, newChatAction, useStore, savePref, setView, emptyChat, api, openSide } from "./store";
import { useDesign, chooseSet } from "./design";
import { Sidebar } from "./components/Sidebar";
import { Transcript } from "./components/Transcript";
import { Composer } from "./components/Composer";
import { FolderPicker, SidePanel } from "./components/Panes";
import { ChatHeader } from "./components/Header";
import { Palette } from "./components/Palette";
import { I } from "./components/Icon";
import { Boundary } from "./components/Boundary";
import { ArtifactThumb } from "./pages/Artifacts";

import Artifacts from "./pages/Artifacts";
const Projects = lazy(() => import("./pages/Projects"));
const Scheduled = lazy(() => import("./pages/Scheduled"));
const Plugins = lazy(() => import("./pages/Plugins"));
const Settings = lazy(() => import("./pages/Settings"));

const STARTERS = [
  { icon: "book", t: "Teach me", p: "Teach me how the chain rule works, with a figure, then quiz me." },
  { icon: "video", t: "Summarize a video", p: "Summarize this YouTube video with timestamps: " },
  { icon: "slides", t: "Make slides", p: "Make a 6-slide deck on " },
  { icon: "globe", t: "Research", p: "Find recent, reliable sources on " },
  { icon: "figure", t: "Draw a figure", p: "Draw a labeled diagram of " },
];

// Inside the macOS app: menu actions call window.__qd; header drag regions are reported to the native window.
function useNativeBridge() {
  useEffect(() => {
    (window as any).__qd = {
      newChat: () => newChatAction(),
      toggleSidebar: () => { const v = !useStore.getState().sidebar; useStore.setState({ sidebar: v }); savePref("sidebar", v); },
      settings: () => setView("settings"),
      search: () => useStore.setState({ palette: true }),
      go: (v: any) => setView(v),
      design: (id: string) => chooseSet(id),
    };
    const h = (window as any).webkit?.messageHandlers?.qd;
    if (!h) return;
    let queued = false;
    const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    const report = () => {
      queued = false;
      h.postMessage({ drag: [...document.querySelectorAll(".drag")].map(rect), nodrag: [...document.querySelectorAll(".drag .nodrag, .drag button, .drag input, .drag select")].map(rect) });
    };
    const schedule = () => { if (!queued) { queued = true; setTimeout(report, 200); } };
    const ro = new ResizeObserver(schedule);
    ro.observe(document.body);
    const mo = new MutationObserver(schedule);
    mo.observe(document.getElementById("root")!, { childList: true, subtree: true });
    report();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
}

function useShortcuts() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const st = useStore.getState();
      const k = e.key.toLowerCase();
      if (mod && !e.shiftKey && k === "n") { e.preventDefault(); newChatAction(); }
      else if (mod && k === "k") { e.preventDefault(); useStore.setState({ palette: !st.palette }); }
      else if (mod && k === ",") { e.preventDefault(); setView("settings"); }
      else if (mod && e.key === "\\") { e.preventDefault(); const v = !st.sidebar; useStore.setState({ sidebar: v }); savePref("sidebar", v); }
      else if (mod && e.key === ".") { e.preventDefault(); interrupt(); }
      else if (mod && e.key === ";") { e.preventDefault(); openSide(st.current); }
      else if (mod && e.shiftKey && k === "p") { e.preventDefault(); useStore.setState({ pane: st.pane === "preview" ? "" : "preview" }); }
      else if (mod && e.shiftKey && k === "e") { e.preventDefault(); useStore.setState({ pane: st.pane === "environment" ? "" : "environment" }); }
      else if (mod && e.shiftKey && k === "d") { e.preventDefault(); useStore.setState({ pane: st.pane === "changes" ? "" : "changes" }); }
      else if (mod && e.shiftKey && k === "f") { e.preventDefault(); useStore.setState({ pane: st.pane === "files" ? "" : "files" }); }
      else if (mod && e.shiftKey && k === "a") { e.preventDefault(); setView("artifacts"); }
      else if (e.key === "Escape" && st.chats[st.current]?.busy && !document.querySelector(".slash-menu, .popover, .palette")) interrupt();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
}

function Home() {
  const s = useStore();
  const c = s.chats[s.current] || emptyChat();
  const [recent, setRecent] = useState<any[]>([]);
  useEffect(() => { api("/api/artifacts").then((r) => setRecent(r.items.filter((a: any) => a.source === "file" || a.kind !== "diagram").slice(0, 4))).catch(() => {}); }, [s.connected]);
  const hour = new Date().getHours();
  const greet = hour < 5 ? "Up late" : hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
  const first = (s.fullName || s.user).split(" ")[0];
  const proj = s.projects.find((p) => p.id === s.draft.project);
  const fill = (p: string) => { const ta = document.querySelector<HTMLTextAreaElement>(".composer textarea"); if (ta) { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(ta, p); ta.dispatchEvent(new Event("input", { bubbles: true })); ta.focus(); } };
  return (
    <div className="welcome">
      <h1><img className="logo big" src="/qwen-logo.svg" alt="" />{proj ? proj.name : `${greet}, ${first}`}</h1>
      {proj && <p className="muted welcome-sub">New chat in this project · {proj.folder.replace(s.home, "~")}</p>}
      <div className="welcome-composer"><Composer sid={s.current} c={c} /></div>
      <div className="starters">
        {STARTERS.map((x) => <button key={x.t} className="starter" onClick={() => fill(x.p)}><I n={x.icon} size={14} />{x.t}</button>)}
      </div>
      {recent.length > 0 && (
        <section className="recent">
          <div className="recent-head"><span>Recent artifacts</span><button className="link-btn" onClick={() => setView("artifacts")}>View all</button></div>
          <div className="recent-grid">
            {recent.map((a) => (
              <button key={a.id} className="recent-card" onClick={() => setView("artifacts", a.id)}>
                <div className="recent-thumb"><ArtifactThumb a={a} /></div>
                <div className="recent-meta"><span className="recent-title">{a.title}</span><span className="muted small">{new Date(a.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast glass strong">
          <span>{t.text}</span>
          {t.path && <button className="link-btn" onClick={() => useStore.setState({ preview: t.path!, pane: "preview" })}>Open</button>}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const s = useStore();
  const c = s.chats[s.current];
  useDesign();
  useEffect(() => { connect(); }, []);
  useNativeBridge();
  useShortcuts();
  const empty = !c || !c.items.length;
  const page = s.view !== "chat";
  return (
    <div className={`app ${s.sidebar ? "" : "no-side"} ${s.pane && !page ? "has-pane" : ""}`}>
      {s.sidebar && <Sidebar />}
      <main className={`main ${page ? "is-page" : ""}`}>
        {page ? (
          <Boundary label="This page hit an error">
            <Suspense fallback={<div className="page-loading"><span className="spark" /></div>}>
              {s.view === "artifacts" && <Artifacts />}
              {(s.view === "projects" || s.view === "project") && <Projects />}
              {s.view === "scheduled" && <Scheduled />}
              {s.view === "plugins" && <Plugins />}
              {s.view === "settings" && <Settings />}
            </Suspense>
          </Boundary>
        ) : (
          <>
            <ChatHeader />
            {empty ? <Home /> : (
              <div className="chat-body">
                <Transcript sid={s.current} c={c} />
                <div className="bottom"><Composer sid={s.current} c={c} /></div>
              </div>
            )}
          </>
        )}
      </main>
      {!page && <SidePanel c={c} />}
      <Palette />
      <FolderPicker />
      <Toasts />
    </div>
  );
}
