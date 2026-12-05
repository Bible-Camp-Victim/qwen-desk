// Environment: the model and machine this runs on, live generation speed, context and an API-price cost estimate.
import React, { useEffect, useMemo, useState } from "react";
import { api, fmtTok, sendMessage, send, useStore, setView, SpeedStat } from "../store";
import { I } from "./Icon";
import { CONTEXT_MAX, Ring, money } from "./Composer";

function LiveChart({ samples, live }: { samples: { t: number; tps: number }[]; live: boolean }) {
  const W = 320, H = 96, span = 60e3;
  const now = live ? Date.now() : samples[samples.length - 1]?.t || Date.now();
  const pts = samples.filter((s) => s.t > now - span);
  const max = Math.max(60, ...pts.map((p) => p.tps)) * 1.15;
  const x = (t: number) => W - ((now - t) / span) * W;
  const y = (v: number) => H - (v / max) * (H - 6) - 2;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.tps).toFixed(1)}`).join("");
  const area = pts.length ? `${line}L${x(pts[pts.length - 1].t).toFixed(1)},${H}L${x(pts[0].t).toFixed(1)},${H}Z` : "";
  const grid = [50, 100, 150, 200].filter((v) => v < max);
  return (
    <svg className="env-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Tokens per second over the last minute">
      <defs><linearGradient id="spdfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".35" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
      {grid.map((v) => <g key={v}><line x1="0" x2={W} y1={y(v)} y2={y(v)} className="grid" /><text x="4" y={y(v) - 3} className="gl">{v}</text></g>)}
      {area && <path d={area} fill="url(#spdfill)" />}
      {line && <path d={line} className="spd" vectorEffect="non-scaling-stroke" />}
      {!pts.length && <text x={W / 2} y={H / 2 + 4} textAnchor="middle" className="gl">Live speed appears while Qwen writes</text>}
    </svg>
  );
}

function Bars({ stats }: { stats: SpeedStat[] }) {
  const last = stats.slice(0, 30).reverse();
  const max = Math.max(1, ...last.map((s) => s.tps));
  return (
    <div className="env-bars" title="Decode speed of the last 30 model calls">
      {last.map((s) => <span key={s.id} style={{ height: `${Math.max(6, (s.tps / max) * 100)}%` }} title={`${s.tps} tok/s · ${fmtTok(s.output)} tokens · TTFT ${(s.ttft / 1000).toFixed(1)}s`} />)}
    </div>
  );
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function Environment() {
  const { speed, model, current, chats, chatUsage } = useStore();
  const c = chats[current];
  const [env, setEnv] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => { api("/api/env").then(setEnv).catch(() => {}); api("/api/usage").then(setUsage).catch(() => {}); };
    load();
    const t = setInterval(load, 15e3);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { if (!speed.live) return; const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, [speed.live]);
  const hist = speed.history.length ? speed.history : env?.speed || [];
  const recent = hist.slice(0, 20);
  const cur = speed.live ? speed.samples[speed.samples.length - 1]?.tps || 0 : 0;
  const decode = avg(recent.map((s: SpeedStat) => s.tps));
  const peak = Math.max(0, ...hist.slice(0, 100).map((s: SpeedStat) => s.tps));
  const ttft = avg(recent.map((s: SpeedStat) => s.ttft)) / 1000;
  const prefill = avg(recent.filter((s: SpeedStat) => s.prefill).map((s: SpeedStat) => s.prefill));
  const pct = c ? Math.min(100, Math.round((c.context / CONTEXT_MAX) * 100)) : 0;
  const today = useMemo(() => {
    if (!usage) return null;
    const d = usage.days[new Date().toLocaleDateString("en-CA")] || {};
    let cost = 0, tin = 0, tout = 0, req = 0;
    for (const [m, u] of Object.entries<any>(d)) { const p = usage.pricing[m]; if (p) cost += (u.in * p.input + u.cached * p.cached + u.out * p.output) / 1e6; tin += u.in + u.cached; tout += u.out; req += u.req; }
    return { cost, tin, tout, req };
  }, [usage]);
  const cu = chatUsage[current];
  return (
    <div className="env">
      <section className="env-hero glass">
        <div className="env-big"><span className={`env-num ${speed.live ? "live" : ""}`}>{Math.round(cur || speed.last?.tps || 0)}</span><span className="muted">tok/s {speed.live ? "now" : "last reply"}</span></div>
        <LiveChart samples={speed.samples} live={speed.live} />
        <div className="env-tiles">
          <div><b>{decode ? Math.round(decode) : "–"}</b><span>avg decode</span></div>
          <div><b>{peak ? Math.round(peak) : "–"}</b><span>peak tok/s</span></div>
          <div><b>{ttft ? ttft.toFixed(1) + "s" : "–"}</b><span>first token</span></div>
          <div><b>{prefill ? fmtTok(Math.round(prefill)) : "–"}</b><span>prefill tok/s</span></div>
        </div>
        <Bars stats={hist} />
      </section>

      <section className="env-card">
        <div className="env-row"><Ring pct={pct} size={30} /><div className="env-col"><b>Context {pct}%</b><span className="muted small">{fmtTok(c?.context || 0)} of {fmtTok(CONTEXT_MAX)} tokens in this chat. /compact frees space.</span></div>
          <button className="btn small" disabled={!c?.items.length || c?.busy} onClick={() => sendMessage("/compact")}>Compact</button></div>
        <div className="env-meter"><span style={{ width: `${pct}%` }} /></div>
      </section>

      <section className="env-card">
        <div className="env-title"><I n="chip" size={15} /> Model</div>
        <div className="env-kv"><span>Model</span><b>{model?.id || "…"}</b></div>
        <div className="env-kv"><span>State</span><b><span className={`dot ${model?.loaded ? "on" : model?.note ? "mid" : "off"}`} /> {model?.loaded ? `Loaded · ${model.gb} GB` : model?.note || (model?.server ? "Server up, not in memory" : "Not loaded")}</b></div>
        <div className="env-kv"><span>Server</span><b className="mono">{env?.model?.server || "127.0.0.1:8095"} (oMLX)</b></div>
        <div className="env-kv"><span>Context / output</span><b>{fmtTok(CONTEXT_MAX)} / {fmtTok(env?.model?.maxOutput || 32000)} tokens</b></div>
        {env?.models?.length > 1 && <div className="env-kv"><span>Installed</span><b className="small">{env.models.map((m: any) => m.id).join(", ")}</b></div>}
        <div className="env-actions">
          <button className="btn small" onClick={() => send({ t: "command", sid: current, name: "load", quiet: true })}><I n="play" size={13} />Load</button>
          <button className="btn small" onClick={() => send({ t: "command", sid: current, name: "unload", quiet: true })}><I n="stop" size={13} />Unload</button>
        </div>
      </section>

      <section className="env-card">
        <div className="env-title"><I n="activity" size={15} /> Usage at API prices</div>
        <div className="env-kv"><span>This chat</span><b>{cu ? `~${money(cu.cost)} · ${fmtTok(cu.in + cu.cached)} in · ${fmtTok(cu.out)} out` : "–"}</b></div>
        <div className="env-kv"><span>Today</span><b>{today ? `~${money(today.cost)} · ${today.req} calls · ${fmtTok(today.tin)} in · ${fmtTok(today.tout)} out` : "–"}</b></div>
        <p className="muted small">What these tokens would cost pay-as-you-go ({usage?.pricing?.[model?.id || ""] ? `$${usage.pricing[model!.id].input}/M in, $${usage.pricing[model!.id].output}/M out` : "no price set"}). Running locally they cost only electricity.</p>
        <button className="link-btn" onClick={() => { setView("settings"); setTimeout(() => document.getElementById("usage")?.scrollIntoView({ behavior: "smooth" }), 80); }}>Usage calculator & prices →</button>
      </section>

      <section className="env-card">
        <div className="env-title"><I n="memory" size={15} /> This Mac</div>
        <div className="env-kv"><span>Chip</span><b>{env?.chip || "…"}{env?.cores ? ` · ${env.cores} cores` : ""}</b></div>
        <div className="env-kv"><span>Memory</span><b>{env ? `${env.memGB} GB · ${env.memFreePct}% free` : "…"}</b></div>
        <div className="env-kv"><span>macOS</span><b>{env?.macos || "…"}</b></div>
        {env?.mcp && <div className="env-kv"><span>Tool servers</span><b className="small">{env.mcp.map((m: any) => `${m.name} ${m.status === "connected" ? "✓" : "·"}`).join("  ")}</b></div>}
        {env?.slots && <details className="env-slots"><summary className="muted small">Shared resources (test-slot)</summary><pre className="mono small">{env.slots.join("\n")}</pre></details>}
      </section>
    </div>
  );
}
