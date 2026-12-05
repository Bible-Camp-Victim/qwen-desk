// Settings: general defaults, appearance (12 design sets + revisions), model, usage calculator, memory, shortcuts.
import React, { useEffect, useMemo, useState } from "react";
import { api, fmtTok, savePref, setView, toast, useStore } from "../store";
import { I } from "../components/Icon";
import { SETS, ICON_STYLES, APP_ICONS, ACCENTS, LOOKS, effectiveSet, chooseSet, reviseSet, resetSet, DesignSet } from "../design";
import { MODES, EFFORTS, money } from "../components/Composer";

const SECTIONS: [string, string, string][] = [["general", "General", "settings"], ["appearance", "Appearance", "palette"], ["model", "Model", "chip"], ["usage", "Usage & cost", "activity"], ["memory", "Memory", "brain"], ["shortcuts", "Shortcuts", "keyboard"], ["about", "About", "help"]];

function SetPreview({ ds, dark }: { ds: DesignSet; dark: boolean }) {
  return (
    <div className="set-preview" data-look={ds.look} data-theme={dark ? "dark" : "light"} data-accent={ds.accent}>
      <div className="sp-side"><span className="sp-dot" /><span className="sp-line w60" /><span className="sp-line w80 on" /><span className="sp-line w50" /></div>
      <div className="sp-main">
        <span className="sp-bubble" />
        <span className="sp-text w90" /><span className="sp-text w70" />
        <div className="sp-composer"><I n="plus" size={9} set={ds.icons} /><span className="sp-grow" /><span className="sp-send"><I n="send" size={8} set={ds.icons} /></span></div>
      </div>
    </div>
  );
}

function Appearance() {
  const { designSet, custom, theme } = useStore();
  const ds = effectiveSet(designSet, custom);
  const dark = document.documentElement.dataset.theme === "dark";
  const edited = !!custom[designSet] && Object.keys(custom[designSet]).length > 0;
  const rev = (patch: Partial<DesignSet>) => reviseSet(designSet, patch);
  return (
    <>
      <p className="muted">A design set pairs colors and material, an icon style, an app icon and type. Pick one, then change any part of it below; your changes stay with that set.</p>
      <div className="set-grid">
        {SETS.map((s) => {
          const e = effectiveSet(s.id, custom);
          return (
            <button key={s.id} className={`set-card ${s.id === designSet ? "on" : ""}`} onClick={() => chooseSet(s.id)}>
              <SetPreview ds={e} dark={e.appearance === "dark" || (e.appearance === "system" && dark)} />
              <div className="set-meta">
                <img className="set-appicon" src={`/appicons/${e.appIcon}.png`} alt="" />
                <div className="set-text"><b>{s.name}{custom[s.id] ? " ·  edited" : ""}</b><span className="muted small">{s.blurb}</span></div>
              </div>
              <div className="set-icons">{["new-chat", "search", "artifacts", "settings", "share"].map((n) => <I key={n} n={n} size={14} set={e.icons} />)}</div>
            </button>
          );
        })}
      </div>

      <div className="revise card">
        <div className="revise-head"><b>Revise “{SETS.find((s) => s.id === designSet)?.name}”</b>{edited && <button className="link-btn" onClick={() => resetSet(designSet)}>Reset to original</button>}</div>
        <div className="setting"><span>Look</span><div className="seg wrap">{LOOKS.map(([k, l]) => <button key={k} className={ds.look === k ? "on" : ""} onClick={() => rev({ look: k })}>{l}</button>)}</div></div>
        <div className="setting"><span>Appearance</span><div className="seg">{(["system", "light", "dark"] as const).map((t) => <button key={t} className={ds.appearance === t ? "on" : ""} onClick={() => rev({ appearance: t })}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div></div>
        {theme !== "system" && <div className="setting"><span className="muted small">A global override ({theme}) is on</span><button className="link-btn" onClick={() => { useStore.setState({ theme: "system" }); savePref("theme", "system"); }}>Follow the set</button></div>}
        <div className="setting"><span>Accent</span><div className="swatches">{ACCENTS.map(([k, c]) => (
          <button key={k} className={`swatch ${ds.accent === k ? "on" : ""} ${k === "auto" ? "auto" : ""}`} title={k === "auto" ? "Set default" : k} style={k === "auto" ? undefined : { background: c }} onClick={() => rev({ accent: k })}>{k === "auto" && "A"}</button>
        ))}</div></div>
        <div className="setting col"><span>Icons</span><div className="icon-styles">{ICON_STYLES.map(([k, l]) => (
          <button key={k} className={`icon-style ${ds.icons === k ? "on" : ""}`} onClick={() => rev({ icons: k })}>
            <span className="is-row">{["new-chat", "search", "projects", "artifacts", "settings"].map((n) => <I key={n} n={n} size={15} set={k} />)}</span><span className="small">{l}</span>
          </button>
        ))}</div></div>
        <div className="setting col"><span>App icon</span><div className="appicons">{APP_ICONS.map((k) => (
          <button key={k} className={`appicon ${ds.appIcon === k ? "on" : ""}`} title={k} onClick={() => rev({ appIcon: k })}><img src={`/appicons/${k}.png`} alt={k} /></button>
        ))}</div></div>
        <div className="setting"><span>Chat font</span><div className="seg">{([["serif", "Serif"], ["sans", "Sans"]] as const).map(([k, l]) => <button key={k} className={ds.chatFont === k ? "on" : ""} onClick={() => rev({ chatFont: k })}>{l}</button>)}</div></div>
        <div className="setting"><span>Accent tint in backgrounds</span><input type="range" min={0} max={0.12} step={0.01} value={ds.tint} onChange={(e) => rev({ tint: Number(e.target.value) })} /></div>
        <div className="setting"><span>Corner roundness</span><input type="range" min={0.6} max={1.5} step={0.05} value={ds.radius} onChange={(e) => rev({ radius: Number(e.target.value) })} /></div>
        <div className="setting"><span>Line icon weight</span><input type="range" min={1.25} max={2.5} step={0.25} value={ds.stroke} onChange={(e) => rev({ stroke: Number(e.target.value) })} /></div>
      </div>
    </>
  );
}

const PERIODS: [string, string, number][] = [["today", "Today", 1], ["7d", "7 days", 7], ["30d", "30 days", 30], ["all", "All time", 100000]];
function Usage() {
  const [u, setU] = useState<any>(null);
  const [period, setPeriod] = useState("30d");
  const [prices, setPrices] = useState<any>(null);
  const [calc, setCalc] = useState({ perDay: 40, inTok: 12000, outTok: 900, cacheShare: 0.6 });
  useEffect(() => { api("/api/usage").then((r) => { setU(r); setPrices(r.pricing); }).catch(() => {}); }, []);
  const totals = useMemo(() => {
    if (!u) return null;
    const days = PERIODS.find((p) => p[0] === period)![2];
    const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    const per: Record<string, any> = {};
    let nDays = 0;
    for (const [day, models] of Object.entries<any>(u.days)) {
      if (new Date(day + "T00:00") < since) continue;
      nDays++;
      for (const [m, x] of Object.entries<any>(models)) { const t = (per[m] ||= { in: 0, cached: 0, out: 0, req: 0 }); t.in += x.in; t.cached += x.cached; t.out += x.out; t.req += x.req; }
    }
    return { per, nDays };
  }, [u, period]);
  const cost = (m: string, x: any) => { const p = prices?.[m]; return p ? (x.in * p.input + x.cached * p.cached + x.out * p.output) / 1e6 : null; };
  // averages from real use feed the calculator
  useEffect(() => {
    if (!totals) return;
    const all = Object.values<any>(totals.per).reduce((a, x) => ({ in: a.in + x.in, cached: a.cached + x.cached, out: a.out + x.out, req: a.req + x.req }), { in: 0, cached: 0, out: 0, req: 0 });
    if (all.req > 5) setCalc((c) => ({ ...c, perDay: Math.max(1, Math.round(all.req / Math.max(1, totals.nDays))), inTok: Math.round((all.in + all.cached) / all.req), outTok: Math.round(all.out / all.req), cacheShare: +(all.cached / Math.max(1, all.in + all.cached)).toFixed(2) }));
  }, [totals?.nDays]);
  if (!u || !prices) return <p className="muted">Loading…</p>;
  const models = Object.keys(prices);
  const monthly = (m: string) => { const p = prices[m]; const inT = calc.inTok * (1 - calc.cacheShare), cT = calc.inTok * calc.cacheShare; return ((inT * p.input + cT * p.cached + calc.outTok * p.output) / 1e6) * calc.perDay * 30; };
  const savePrices = () => api("/api/usage", { pricing: prices }).then(() => toast("Prices saved"));
  return (
    <>
      <p className="muted">Everything runs on this Mac, so it costs only electricity. These numbers show what the same tokens would cost on a pay-as-you-go API, from real usage counted at the model server.</p>
      <div className="seg">{PERIODS.map(([k, l]) => <button key={k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{l}</button>)}</div>
      <table className="usage-table">
        <thead><tr><th>Model</th><th>Calls</th><th>Input</th><th>Cached</th><th>Output</th><th>API estimate</th></tr></thead>
        <tbody>
          {Object.entries<any>(totals!.per).map(([m, x]) => <tr key={m}><td>{prices[m]?.label || m}</td><td>{x.req}</td><td>{fmtTok(x.in)}</td><td>{fmtTok(x.cached)}</td><td>{fmtTok(x.out)}</td><td><b>{cost(m, x) == null ? "no price" : money(cost(m, x)!)}</b></td></tr>)}
          {!Object.keys(totals!.per).length && <tr><td colSpan={6} className="muted">No usage in this period yet.</td></tr>}
        </tbody>
      </table>

      <h4>Calculator</h4>
      <div className="calc">
        <label>Requests per day<input className="field" type="number" min={1} value={calc.perDay} onChange={(e) => setCalc({ ...calc, perDay: Number(e.target.value) })} /></label>
        <label>Input tokens per request<input className="field" type="number" min={0} value={calc.inTok} onChange={(e) => setCalc({ ...calc, inTok: Number(e.target.value) })} /></label>
        <label>Output tokens per request<input className="field" type="number" min={0} value={calc.outTok} onChange={(e) => setCalc({ ...calc, outTok: Number(e.target.value) })} /></label>
        <label>Share of input from cache<input className="field" type="number" min={0} max={1} step={0.05} value={calc.cacheShare} onChange={(e) => setCalc({ ...calc, cacheShare: Number(e.target.value) })} /></label>
      </div>
      <div className="calc-out">{models.map((m) => <div key={m} className="calc-model card"><span className="muted small">{prices[m].label || m}</span><b>{money(monthly(m))}<span className="muted small"> / month</span></b><span className="muted small">{money(monthly(m) / 30)} / day</span></div>)}</div>
      <p className="muted small">Prefilled from your averages once there are enough calls. One request = one model call; a chat turn with tools makes several.</p>

      <h4>Prices <span className="muted small">(USD per 1M tokens)</span></h4>
      <table className="usage-table prices">
        <thead><tr><th>Model id</th><th>Label</th><th>Input</th><th>Cached input</th><th>Output</th><th /></tr></thead>
        <tbody>
          {models.map((m) => (
            <tr key={m}>
              <td className="mono small">{m}</td>
              <td><input className="field" value={prices[m].label || ""} onChange={(e) => setPrices({ ...prices, [m]: { ...prices[m], label: e.target.value } })} /></td>
              {(["input", "cached", "output"] as const).map((k) => <td key={k}><input className="field" type="number" step="0.001" value={prices[m][k]} onChange={(e) => setPrices({ ...prices, [m]: { ...prices[m], [k]: Number(e.target.value) } })} /></td>)}
              <td>{prices[m].url ? <a href={prices[m].url} target="_blank" rel="noreferrer" title={prices[m].source}><I n="external" size={13} /></a> : <button className="icon-btn" onClick={() => { const p = { ...prices }; delete p[m]; setPrices(p); }}><I n="trash" size={13} /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row-gap"><button className="btn" onClick={() => { const id = prompt("Model id exactly as the server names it (e.g. Qwen5-…)"); if (id) setPrices({ ...prices, [id]: { label: id, input: 0, cached: 0, output: 0 } }); }}><I n="plus" size={13} />Add a model</button>
        <button className="btn primary" onClick={savePrices}>Save prices</button></div>
    </>
  );
}

function Memory() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { api("/api/memory").then((r) => setText(r.text)).catch(() => setText("")); }, []);
  return (
    <>
      <p className="muted">Qwen reads this at the start of every chat. Tell it about yourself, your courses, and how you like answers.</p>
      <textarea className="field mono memory-box" rows={14} value={text ?? ""} onChange={(e) => setText(e.target.value)} />
      <div className="row-gap"><button className="btn primary" onClick={() => api("/api/memory", { text }).then(() => toast("Memory saved"))}>Save</button></div>
    </>
  );
}

const KEYS: [string, string][] = [["⌘N", "New chat"], ["⌘K", "Search chats, artifacts, actions"], ["⌘,", "Settings"], ["⌘\\", "Toggle sidebar"], ["⌘.  or  Esc", "Stop Qwen"], ["⌘;", "Side chat"],
  ["⇧⌘P", "Preview panel"], ["⇧⌘E", "Environment & speed"], ["⇧⌘D", "Changes"], ["⇧⌘F", "Files"], ["⇧⌘A", "Artifacts"], ["↑", "Edit your last message (empty composer)"], ["/", "Commands and skills"], ["1 / 2 / 3", "Allow / always / deny a permission"]];

export default function SettingsPage() {
  const { draft, set, model, fullName, workspace, home } = useStore();
  const [sec, setSec] = useState("general");
  useEffect(() => {
    const root = document.querySelector(".settings-body");
    if (!root) return;
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setSec(v.target.id); }, { root, rootMargin: "-10% 0px -70% 0px" });
    root.querySelectorAll("section[id]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  return (
    <div className="page settings">
      <div className="page-head drag"><h1 className="page-title">Settings</h1><div className="spacer" /><button className="icon-btn nodrag" title="Close" onClick={() => setView("chat")}><I n="close" /></button></div>
      <div className="settings-wrap">
        <nav className="settings-nav">{SECTIONS.map(([id, l, ic]) => <button key={id} className={sec === id ? "on" : ""} onClick={() => go(id)}><I n={ic} size={15} />{l}</button>)}</nav>
        <div className="settings-body">
          <section id="general"><h2>General</h2>
            <div className="setting"><span>Name</span><span className="muted">{fullName} (from macOS)</span></div>
            <div className="setting"><span>Default permissions for new chats</span><select className="field" value={draft.mode} onChange={(e) => { set({ draft: { ...draft, mode: e.target.value } }); savePref("draftMode", e.target.value); }}>{MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>
            <div className="setting"><span>Default thinking</span><select className="field" value={draft.effort} onChange={(e) => { set({ draft: { ...draft, effort: e.target.value } }); savePref("draftEffort", e.target.value); }}>{EFFORTS.map((m) => <option key={m.id} value={m.id}>{m.label} — {m.hint}</option>)}</select></div>
            <div className="setting"><span>Workspace (new files)</span><span className="mono small">{workspace.replace(home, "~")}</span></div>
          </section>
          <section id="appearance"><h2>Appearance</h2><Appearance /></section>
          <section id="model"><h2>Model</h2>
            <div className="setting"><span>Model</span><span className="mono small">{model?.id}</span></div>
            <div className="setting"><span>State</span><span>{model?.loaded ? `Loaded · ${model.gb} GB` : "Not loaded (loads on your next message, ~10 s)"}</span></div>
            <div className="setting col"><span>How it runs</span><span className="muted small">Qwen4-35B-A3B on oMLX (127.0.0.1:8095), shared with pi-delegate and Pi. It unloads after 15 idle minutes; /load and /unload work any time. The agent harness is Claude Code (Agent SDK) with its own settings, skills and chats in ~/.qwen-desk/claude.</span></div>
            <div className="setting"><span>Speed, memory and live stats</span><button className="btn small" onClick={() => { setView("chat"); set({ pane: "environment" }); }}>Open Environment</button></div>
          </section>
          <section id="usage"><h2>Usage & cost</h2><Usage /></section>
          <section id="memory"><h2>Memory</h2><Memory /></section>
          <section id="shortcuts"><h2>Keyboard shortcuts</h2><div className="keys">{KEYS.map(([k, l]) => <div key={k} className="key-row"><span>{l}</span><kbd>{k}</kbd></div>)}</div></section>
          <section id="about"><h2>About</h2><p className="muted">Qwen Desk 0.2 — a Claude-desktop-style app for a local model. Runs entirely on this Mac; web tools only reach out when Qwen searches or reads a page. Qwen is a trademark of Alibaba Cloud; this app is not affiliated with Alibaba or Anthropic.</p></section>
        </div>
      </div>
    </div>
  );
}
