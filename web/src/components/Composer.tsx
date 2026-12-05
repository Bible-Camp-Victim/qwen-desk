import React, { useEffect, useMemo, useRef, useState } from "react";
import { Att, Chat, Cmd, interrupt, send, sendMessage, upload, useStore, fmtTok, fsUrl, savePref, nativeCall, setView } from "../store";
import { I } from "./Icon";
import { Menu, MenuItem } from "./Menu";

export const MODES = [
  { id: "default", label: "Ask permissions", short: "Ask", hint: "Asks before commands and file changes", icon: "shield" },
  { id: "acceptEdits", label: "Auto-accept edits", short: "Auto edits", hint: "Edits files without asking; still asks for commands", icon: "rename" },
  { id: "plan", label: "Plan mode", short: "Plan", hint: "Explores and plans, changes nothing", icon: "list" },
  { id: "bypassPermissions", label: "Bypass permissions", short: "Bypass", hint: "Runs everything without asking", icon: "bolt" },
];
export const EFFORTS = [
  { id: "off", label: "Off", hint: "Fastest, no thinking" },
  { id: "low", label: "Low", hint: "Brief thinking" },
  { id: "high", label: "High", hint: "Default" },
  { id: "xhigh", label: "Extra high", hint: "Most careful, slowest" },
];
export const CONTEXT_MAX = 128000;
export const money = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : n < 1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

export function Ring({ pct, size = 16 }: { pct: number; size?: number }) {
  const r = size / 2 - 1.5, len = 2 * Math.PI * r;
  return (
    <svg className={`ring-svg ${pct > 80 ? "hot" : ""}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-bg" />
      <circle cx={size / 2} cy={size / 2} r={r} className="ring" strokeDasharray={`${(Math.min(100, pct) / 100) * len} ${len}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

// The thin bar above the composer: context used, live speed, and what this chat would cost on a pay-as-you-go API.
function EnvBar({ sid, c }: { sid: string; c: Chat }) {
  const speed = useStore((s) => s.speed);
  const usage = useStore((s) => s.chatUsage[sid]);
  const set = useStore((s) => s.set);
  const pct = Math.min(100, Math.round((c.context / CONTEXT_MAX) * 100));
  const live = speed.live && c.busy ? speed.samples[speed.samples.length - 1]?.tps || 0 : 0;
  const last = speed.history.find((h) => h.sid === sid) || speed.last;
  if (!c.items.length) return null;
  return (
    <button className="envbar" title="Open Environment (⌘⇧E)" onClick={() => set({ pane: "environment" })}>
      <span className="eb-ctx"><Ring pct={pct} size={14} /><span>ctx</span><span className="eb-bar"><span style={{ width: `${pct}%` }} /></span><b>{pct}%</b><span className="muted">{fmtTok(c.context)}/{fmtTok(CONTEXT_MAX)}</span></span>
      <span className="eb-sep" />
      <span className={`eb-speed ${live ? "live" : ""}`}><I n="bolt" size={12} /><b>{live ? Math.round(live) : last ? Math.round(last.tps) : "–"}</b><span className="muted">tok/s</span></span>
      {usage && <><span className="eb-sep" /><span className="eb-cost" title={`${fmtTok(usage.in + usage.cached)} in · ${fmtTok(usage.out)} out over ${usage.req} requests, priced like the pay-as-you-go API`}>~{money(usage.cost)}<span className="muted"> API est.</span></span></>}
    </button>
  );
}

export function Composer({ sid, c }: { sid: string; c: Chat }) {
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Att[]>([]);
  const [menu, setMenu] = useState<{ which: string; el: HTMLElement } | null>(null);
  const [sel, setSel] = useState(0);
  const [uploading, setUploading] = useState(0);
  const [bump, setBump] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const { commands, model, draftCwd, home, set, draft, projects, native } = useStore();
  const started = c.items.length > 0;
  // a new chat keeps its choices locally until the first message, so changing them never leaves the new-chat screen
  const cfg = started && c.cfg ? c.cfg : { effort: draft.effort, mode: draft.mode, cwd: c.cfg?.cwd || draftCwd, project: draft.project };
  const proj = projects.find((p) => p.id === cfg.project);

  const slash = text.startsWith("/") && !text.includes(" ") && !text.includes("\n") ? text.slice(1).toLowerCase() : null;
  const cmdMatch = useMemo(() => {
    const m = text.match(/^\/([\w:-]+)(?=\s|$)/);
    return m && commands.some((x) => x.name === m[1]) ? m[0] : "";
  }, [text, commands]);
  const mirror = useRef<HTMLDivElement>(null);
  const matches: Cmd[] = useMemo(() => slash == null ? [] : commands.filter((x) => x.name.toLowerCase().includes(slash)).sort((a, b) => (a.name.startsWith(slash) ? 0 : 1) - (b.name.startsWith(slash) ? 0 : 1)).slice(0, 12), [slash, commands]);
  useEffect(() => setSel(0), [slash]);
  useEffect(() => { ta.current?.focus(); }, [sid]);
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(320, el.scrollHeight) + "px";
  }, [text]);
  useEffect(() => {
    const onDrop = async (e: DragEvent) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); await addFiles([...e.dataTransfer.files]); };
    const onOver = (e: DragEvent) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); };
    addEventListener("drop", onDrop);
    addEventListener("dragover", onOver);
    return () => { removeEventListener("drop", onDrop); removeEventListener("dragover", onOver); };
  }, []);

  async function addFiles(files: File[]) {
    setUploading((n) => n + files.length);
    for (const f of files) {
      try { const a = await upload(f); setAtts((x) => [...x, a]); } catch {}
      setUploading((n) => n - 1);
    }
    ta.current?.focus();
  }
  function submit(override?: string) {
    const t = (override ?? text).trim();
    if (!t && !atts.length) return;
    sendMessage(t || "(see attached)", atts);
    setText("");
    setAtts([]);
  }
  function pickCommand(cmd: Cmd) {
    if (cmd.argumentHint) { setText(`/${cmd.name} `); ta.current?.focus(); }
    else submit(`/${cmd.name}`);
  }
  function onKey(e: React.KeyboardEvent) {
    if (matches.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => (s + 1) % matches.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => (s - 1 + matches.length) % matches.length); return; }
      if (e.key === "Tab") { e.preventDefault(); setText(`/${matches[sel].name} `); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); pickCommand(matches[sel]); return; }
      if (e.key === "Escape") { setText(""); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); return; }
    if (e.key === "Escape" && c.busy) { e.preventDefault(); interrupt(); return; }
    if (e.key === "ArrowUp" && !text) {
      const last = [...c.items].reverse().find((i) => i.kind === "user") as any;
      if (last) { e.preventDefault(); setText(last.text); }
    }
  }
  const choose = (kind: "mode" | "effort", id: string) => {
    setBump(kind + id);
    if (!started) {
      const d = { ...draft, [kind]: id };
      set({ draft: d });
      savePref(kind === "mode" ? "draftMode" : "draftEffort", id);
    } else send({ t: kind === "mode" ? "setMode" : "setEffort", sid, [kind]: id });
  };
  const mode = MODES.find((m) => m.id === cfg.mode) || MODES[0];
  const effortLabel = EFFORTS.find((m) => m.id === cfg.effort)?.label || cfg.effort;
  const fullCwd = (cfg.cwd || draftCwd || "").replace(home, "~");
  const parts = fullCwd.split("/");
  const shortCwd = fullCwd.length > 24 && parts.length > 2 ? "…/" + parts.slice(-1).join("/") : fullCwd;
  const modelDot = model?.loaded ? "on" : model?.server || model?.note ? "mid" : "off";
  const open = (which: string) => (e: React.MouseEvent<HTMLElement>) => setMenu(menu?.which === which ? null : { which, el: e.currentTarget });

  const placeItems: MenuItem[] = [
    { icon: "folder", label: "Choose a folder…", hint: fullCwd, onClick: () => set({ folderPicker: true }) },
    ...(projects.length ? [{ sep: true, label: "" }] : []),
    ...projects.slice(0, 10).map((p) => ({ icon: "projects", label: p.name, hint: p.folder.replace(home, "~"), on: p.id === cfg.project, disabled: started,
      onClick: () => { set({ draft: { ...draft, project: p.id === cfg.project ? "" : p.id }, draftCwd: p.id === cfg.project ? useStore.getState().workspace : p.folder }); setBump("place"); } })),
    { sep: true, label: "" },
    { icon: "plus", label: "New project…", onClick: () => setView("projects", "new") },
  ];

  return (
    <div className="composer-wrap">
      <EnvBar sid={sid} c={c} />
      {matches.length > 0 && (
        <div className="slash-menu glass strong">
          {matches.map((m, i) => (
            <button key={m.name} className={`slash-item ${i === sel ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={() => pickCommand(m)}>
              <span className="mono">/{m.name}</span>{m.argumentHint && <span className="muted mono"> {m.argumentHint}</span>}
              <span className="muted slash-desc">{m.description}</span>
              {m.source === "agent" && <span className="slash-src">skill</span>}
            </button>
          ))}
        </div>
      )}
      <div className={`composer glass ${cfg.mode === "bypassPermissions" ? "danger" : ""} ${cfg.mode === "plan" ? "plan" : ""}`}>
        {(atts.length > 0 || uploading > 0) && (
          <div className="atts">
            {atts.map((a, i) => (
              <span key={i} className="att">
                {/^image\//.test(a.mime) ? <img src={fsUrl(a.path)} /> : <I n="file" size={14} />}
                <span className="att-name">{a.name}</span>
                <button className="icon-btn" onClick={() => setAtts(atts.filter((_, j) => j !== i))}><I n="close" size={12} /></button>
              </span>
            ))}
            {uploading > 0 && <span className="att muted">Uploading…</span>}
          </div>
        )}
        <div className={`ta-wrap ${cmdMatch ? "has-cmd" : ""}`}>
          {cmdMatch && <div className="ta-mirror" aria-hidden="true" ref={mirror}><span className="cmd-token">{cmdMatch}</span>{text.slice(cmdMatch.length)}{"​"}</div>}
          <textarea
            ref={ta} rows={1} value={text} placeholder={started ? "Reply to Qwen…" : proj ? `New chat in ${proj.name}…` : "How can I help you today?"}
            onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
            onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); addFiles(files); } }}
          />
        </div>
        <div className="composer-row">
          <button className="chip-btn icon round" title="Add files or photos" onClick={() => fileIn.current?.click()}><I n="plus" size={16} /></button>
          <input ref={fileIn} type="file" multiple hidden onChange={(e) => { addFiles([...(e.target.files || [])]); e.target.value = ""; }} />
          <button key={"m" + (bump.startsWith("mode") ? bump : "")} className={`chip-btn mode-${cfg.mode} ${bump.startsWith("mode") ? "bump" : ""}`} onClick={open("mode")} title={mode.hint}><I n={mode.icon} size={14} /><span className="chip-label">{mode.label}</span><I n="chev-down" size={11} /></button>
          <button key={"p" + (bump === "place" ? bump : "")} className={`chip-btn ${bump === "place" ? "bump" : ""}`} title={`Working folder: ${fullCwd}`} onClick={open("place")}>
            <I n={proj ? "projects" : "folder"} size={14} /><span className="cwd">{proj ? proj.name : shortCwd}</span><I n="chev-down" size={11} />
          </button>
          <div className="spacer" />
          <button key={"e" + (bump.startsWith("effort") ? bump : "")} className={`chip-btn ${bump.startsWith("effort") ? "bump" : ""}`} onClick={open("effort")} title="Thinking level"><I n="brain" size={14} />{effortLabel}<I n="chev-down" size={11} /></button>
          <button className="chip-btn" onClick={open("model")}><span className={`dot ${modelDot}`} />{model?.label || "Qwen4"}<I n="chev-down" size={11} /></button>
          {native && <button className="chip-btn icon" title="Dictate (macOS dictation)" onClick={() => { ta.current?.focus(); nativeCall("dictate").catch(() => {}); }}><I n="mic" size={15} /></button>}
          {c.busy && !text.trim() ? (
            <button className="send stop" title="Stop (Esc)" onClick={interrupt}><I n="stop" size={12} /></button>
          ) : (
            <button className="send" disabled={!text.trim() && !atts.length} title={c.busy ? "Queue message" : "Send (Enter)"} onClick={() => submit()}><I n="send" size={16} /></button>
          )}
        </div>
      </div>
      {menu?.which === "mode" && <Menu anchor={menu.el} title="Permissions" onClose={() => setMenu(null)} items={MODES.map((m) => ({ icon: m.icon, label: m.label, hint: m.hint, on: m.id === cfg.mode, onClick: () => choose("mode", m.id) }))} />}
      {menu?.which === "effort" && <Menu anchor={menu.el} title="Thinking" align="end" onClose={() => setMenu(null)} items={EFFORTS.map((m) => ({ label: m.label, hint: m.hint, on: m.id === cfg.effort, onClick: () => choose("effort", m.id) }))} />}
      {menu?.which === "place" && <Menu anchor={menu.el} title={started ? "Working folder" : "Project or folder"} onClose={() => setMenu(null)} items={placeItems} />}
      {menu?.which === "model" && <Menu anchor={menu.el} align="end" title="Model" onClose={() => setMenu(null)} items={[
        { icon: "chip", label: model?.id || "Qwen4", hint: model?.loaded ? `Loaded · ${model.gb} GB in memory` : model?.note || "Not loaded · loads on your next message", on: true },
        { icon: "play", label: "Load now", hint: "/load", onClick: () => (started ? sendMessage("/load") : send({ t: "command", sid, name: "load", quiet: true })) },
        { icon: "stop", label: "Unload and free memory", hint: "/unload", onClick: () => (started ? sendMessage("/unload") : send({ t: "command", sid, name: "unload", quiet: true })) },
        { sep: true, label: "" },
        { icon: "gauge", label: "Environment & speed", kbd: "⌘⇧E", onClick: () => set({ pane: "environment" }) },
      ]} />}
    </div>
  );
}
