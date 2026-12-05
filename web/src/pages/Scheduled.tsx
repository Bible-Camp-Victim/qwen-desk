// Scheduled: prompts that run on their own (daily, weekdays, hourly, every N minutes, once) while Qwen Desk is open.
import React, { useState } from "react";
import { openChat, send, setView, useStore, Schedule } from "../store";
import { I } from "../components/Icon";

const EVERY: [string, string][] = [["day", "Every day"], ["weekday", "Weekdays"], ["hour", "Every hour"], ["minutes", "Every N minutes"], ["once", "Once"]];
const IDEAS = [
  { name: "Morning brief", prompt: "Give me a short morning brief: today's weather where I am, three headlines worth knowing, and one study tip. Keep it under 150 words.", every: "weekday", at: "07:30" },
  { name: "Daily flashcards", prompt: "Quiz me with 5 flashcard-style questions from my recent study chats, as an interactive card.", every: "day", at: "19:00" },
  { name: "Weekly model news", prompt: "Search for new open-weight models from the past week that could run on a 48 GB Mac and summarize the notable ones with sources.", every: "day", at: "09:00" },
];

function Form({ s, onDone }: { s?: Partial<Schedule>; onDone: () => void }) {
  const { projects } = useStore();
  const [v, setV] = useState<any>({ name: "", prompt: "", every: "day", at: "08:00", minutes: 60, project: "", ...s });
  const up = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="proj-editor glass">
      <input className="field big" autoFocus placeholder="Name" value={v.name} onChange={up("name")} />
      <textarea className="field" rows={4} placeholder="What should Qwen do each time?" value={v.prompt} onChange={up("prompt")} />
      <div className="sched-row">
        <select className="field" value={v.every} onChange={up("every")}>{EVERY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {v.every === "minutes" ? <input className="field" type="number" min={5} value={v.minutes} onChange={up("minutes")} /> : v.every === "hour" ? <input className="field" placeholder="minute, e.g. :15" value={v.at} onChange={up("at")} /> : <input className="field" type="time" value={v.at} onChange={up("at")} />}
        <select className="field" value={v.project} onChange={up("project")}><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </div>
      <div className="proj-ed-foot"><span className="muted small">Runs in a new chat while Qwen Desk is open. Anything that needs approval waits for you.</span><span className="spacer" />
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn primary" disabled={!v.name.trim() || !v.prompt.trim()} onClick={() => { send({ t: "schedule:save", schedule: { ...v, minutes: Number(v.minutes) || 60 } }); onDone(); }}>{s?.id ? "Save" : "Create"}</button></div>
    </div>
  );
}

export default function ScheduledPage() {
  const { schedules } = useStore();
  const [form, setForm] = useState<Partial<Schedule> | null>(null);
  const when = (s: Schedule) => s.every === "minutes" ? `Every ${(s as any).minutes || 60} min` : s.every === "hour" ? `Hourly${s.at ? " at " + s.at.replace(/^\d*:?/, ":") : ""}` : `${EVERY.find((e) => e[0] === s.every)?.[1]} at ${s.at || "08:00"}`;
  return (
    <div className="page">
      <div className="page-head drag">
        <h1 className="page-title">Scheduled</h1>
        <div className="spacer" />
        <button className="btn primary nodrag" onClick={() => setForm({})}><I n="plus" size={14} />New task</button>
      </div>
      <div className="page-body">
        {form && <Form s={form} onDone={() => setForm(null)} />}
        {schedules.length ? (
          <div className="sched-list">
            {schedules.map((s) => (
              <div key={s.id} className={`sched card ${s.enabled ? "" : "off"}`}>
                <div className="sched-main">
                  <div className="sched-name">{s.name}</div>
                  <div className="muted small">{when(s)}{s.next && s.enabled ? ` · next ${new Date(s.next).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}{s.lastRun ? ` · last ran ${new Date(s.lastRun).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}</div>
                  <div className="sched-prompt">{s.prompt}</div>
                </div>
                <div className="sched-actions">
                  <label className="switch" title={s.enabled ? "On" : "Off"}><input type="checkbox" checked={s.enabled} onChange={(e) => send({ t: "schedule:save", schedule: { id: s.id, enabled: e.target.checked } })} /><span /></label>
                  <button className="icon-btn" title="Run now" onClick={() => send({ t: "schedule:run", id: s.id })}><I n="play" size={14} /></button>
                  {s.lastSid && <button className="icon-btn" title="Open last run" onClick={() => { setView("chat"); openChat(s.lastSid!); }}><I n="side" size={14} /></button>}
                  <button className="icon-btn" title="Edit" onClick={() => setForm(s)}><I n="rename" size={14} /></button>
                  <button className="icon-btn" title="Delete" onClick={() => { if (confirm(`Delete “${s.name}”?`)) send({ t: "schedule:delete", id: s.id }); }}><I n="trash" size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        ) : !form && (
          <div className="empty-state">
            <I n="scheduled" size={34} className="muted" /><h3>Let Qwen do things on a schedule</h3>
            <p className="muted">A scheduled task runs a prompt in a new chat at the time you pick. You can also just ask Qwen: “every weekday at 7:30, brief me on…”.</p>
            <div className="idea-row">{IDEAS.map((x) => <button key={x.name} className="pill" onClick={() => setForm(x as any)}><I n="sparkle" size={13} />{x.name}</button>)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
