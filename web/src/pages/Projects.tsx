// Projects: a folder of files Qwen can read, standing instructions, and the chats that belong together.
import React, { useEffect, useState } from "react";
import { newChatAction, openChat, send, setView, useStore, Project, fsUrl } from "../store";
import { I } from "../components/Icon";

const EMOJI = ["📘", "🧠", "🧪", "🫀", "📐", "💻", "🎨", "📊", "🌍", "🎵", "📝", "🚀"];

function Editor({ p, onDone }: { p?: Project; onDone: (id?: string) => void }) {
  const [name, setName] = useState(p?.name || "");
  const [emoji, setEmoji] = useState(p?.emoji || EMOJI[0]);
  const [instr, setInstr] = useState(p?.instructions || "");
  const [folder, setFolder] = useState(p?.folder || "");
  const save = () => {
    if (!name.trim()) return;
    send({ t: "project:save", project: { id: p?.id, name: name.trim(), emoji, instructions: instr, folder: folder.trim() || undefined } });
    onDone(p?.id);
  };
  return (
    <div className="proj-editor glass">
      <div className="proj-ed-row">
        <div className="emoji-pick">{EMOJI.map((e) => <button key={e} className={e === emoji ? "on" : ""} onClick={() => setEmoji(e)}>{e}</button>)}</div>
      </div>
      <input className="field big" autoFocus placeholder="Project name (e.g. Anatomy & Physiology)" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="field-label">Instructions <span className="muted">— Qwen follows these in every chat of this project</span></label>
      <textarea className="field" rows={6} placeholder="e.g. I'm studying for the Unit 4 exam. Quiz me with labeled figures, keep answers short, cite the slides in the folder." value={instr} onChange={(e) => setInstr(e.target.value)} />
      <label className="field-label">Folder <span className="muted">— its files are the project's knowledge (default: ~/Qwen/Projects/&lt;name&gt;)</span></label>
      <input className="field mono" placeholder="~/Qwen/Projects/…" value={folder} onChange={(e) => setFolder(e.target.value)} />
      <div className="proj-ed-foot"><span className="spacer" /><button className="btn" onClick={() => onDone()}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={save}>{p ? "Save" : "Create project"}</button></div>
    </div>
  );
}

function Detail({ p }: { p: Project }) {
  const { sessions, token, home } = useStore();
  const [files, setFiles] = useState<{ name: string; dir: boolean }[]>([]);
  const [edit, setEdit] = useState(false);
  const chats = sessions.filter((s) => s.project === p.id);
  useEffect(() => { fetch(`/api/ls?k=${token}&dir=${encodeURIComponent(p.folder)}`).then((r) => r.json()).then((j) => setFiles(j.items || [])).catch(() => setFiles([])); }, [p.folder]);
  return (
    <div className="page">
      <div className="page-head drag">
        <button className="icon-btn nodrag" onClick={() => setView("projects")}><I n="chev-left" /></button>
        <h1 className="page-title"><span className="proj-emoji">{p.emoji || "📁"}</span>{p.name}</h1>
        <div className="spacer" />
        <button className="btn nodrag" onClick={() => setEdit(!edit)}><I n="rename" size={14} />Edit</button>
        <button className="btn primary nodrag" onClick={() => newChatAction(p.id)}><I n="plus" size={14} />New chat</button>
      </div>
      <div className="page-body proj-detail">
        {edit && <Editor p={p} onDone={() => setEdit(false)} />}
        <div className="proj-cols">
          <section className="proj-chats">
            <h3>Chats</h3>
            {chats.length ? chats.map((s) => (
              <button key={s.id} className="proj-chat" onClick={() => { setView("chat"); openChat(s.id); }}>
                <span>{s.title}</span><span className="muted small">{new Date(s.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
              </button>
            )) : <p className="muted">No chats yet. Start one, or move a chat here from its title menu.</p>}
          </section>
          <aside className="proj-side">
            <section className="card">
              <h4>Instructions</h4>
              <p className={p.instructions ? "" : "muted"} style={{ whiteSpace: "pre-wrap" }}>{p.instructions || "None yet."}</p>
            </section>
            <section className="card">
              <h4>Knowledge <span className="muted small">· {files.filter((f) => !f.dir).length} files</span></h4>
              <p className="muted small mono">{p.folder.replace(home, "~")}</p>
              <div className="proj-files">
                {files.slice(0, 40).map((f) => <div key={f.name} className="proj-file"><I n={f.dir ? "folder" : "file"} size={13} /><span>{f.name}</span></div>)}
              </div>
              <button className="link-btn" onClick={() => fetch("/api/open", { method: "POST", headers: { "x-token": token, "content-type": "application/json" }, body: JSON.stringify({ path: p.folder }) })}>Open folder in Finder to add files</button>
            </section>
            <button className="link-btn danger" onClick={() => { if (confirm(`Delete the project “${p.name}”? Its chats and folder stay.`)) { send({ t: "project:delete", id: p.id }); setView("projects"); } }}>Delete project</button>
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function ProjectsPage() {
  const { projects, sessions, viewArg, view } = useStore();
  const [creating, setCreating] = useState(viewArg === "new");
  useEffect(() => { if (viewArg === "new") setCreating(true); }, [viewArg]);
  const open = view === "project" ? projects.find((p) => p.id === viewArg) : undefined;
  if (open) return <Detail p={open} />;
  return (
    <div className="page">
      <div className="page-head drag">
        <h1 className="page-title">Projects</h1>
        <div className="spacer" />
        <button className="btn primary nodrag" onClick={() => setCreating(true)}><I n="plus" size={14} />New project</button>
      </div>
      <div className="page-body">
        {creating && <Editor onDone={() => setCreating(false)} />}
        {!projects.length && !creating ? (
          <div className="empty-state"><I n="projects" size={34} className="muted" /><h3>Group chats by course or goal</h3><p className="muted">A project has its own instructions and a folder of files (slides, notes, PDFs) that Qwen reads when it helps.</p><button className="btn primary" onClick={() => setCreating(true)}>Create a project</button></div>
        ) : (
          <div className="proj-grid">
            {projects.map((p) => {
              const n = sessions.filter((s) => s.project === p.id).length;
              return (
                <button key={p.id} className="proj-card" onClick={() => setView("project", p.id)}>
                  <span className="proj-emoji big">{p.emoji || "📁"}</span>
                  <span className="proj-name">{p.name}</span>
                  <span className="muted small proj-desc">{p.instructions ? p.instructions.slice(0, 110) : "No instructions"}</span>
                  <span className="muted small">{n} chat{n === 1 ? "" : "s"} · updated {new Date(Math.max(p.created, ...sessions.filter((s) => s.project === p.id).map((s) => s.updated))).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
