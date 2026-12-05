import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../store";
import { icon } from "../components/Icon";
// icons follow the active design set's icon style
const Plug = icon("plugins"), Puzzle = icon("plugins"), Sparkles = icon("sparkle"), Search = icon("search"), Plus = icon("plus"), Trash2 = icon("trash"),
  Check = icon("check"), X = icon("close"), RefreshCw = icon("refresh"), ExternalLink = icon("external"), Store = icon("store"), Server = icon("server"),
  Globe = icon("globe"), Terminal = icon("terminal"), Info = icon("help");
import "./plugins.css";

// ---------- types (mirror server/plugins.mjs) ----------
type Market = { name: string; source: string; installed: boolean; builtin?: boolean };
type Plugin = { id: string; name: string; marketplace: string; version: string; enabled: boolean; description: string };
type Mcp = { name: string; type: string; command?: string; args?: string[]; url?: string; envKeys?: string[]; enabled: boolean; scope: string };
type Skill = { name: string; folder?: string; description: string; path: string; source: "local" | "github" };
type PState = { marketplaces: Market[]; plugins: Plugin[]; mcp: Mcp[]; skills: Skill[] };
type CatItem = { name: string; description: string; version: string; author: string; category: string; homepage: string; installed: boolean; enabled: boolean };
type Suggested = { name: string; source: string; description: string; added: boolean };
type Details = { id: string; installed?: boolean; alwaysOnTokens: number | null; components: { component: string; alwaysOn: number | null; onInvoke: number | null }[]; inventory: Record<string, { count: number; names: string }> };
type EnvInfo = { name: string; description: string; required: boolean; secret: boolean };
type RegPkg = { type: string; identifier: string; version?: string; transport: string; env: string[]; envInfo: EnvInfo[]; args: string[]; runtimeArgs: string[] };
type RegRemote = { type: string; url: string; headers: { name: string; description: string; required: boolean; secret: boolean }[] };
type RegItem = { name: string; title: string; description: string; version: string; website: string; repository: string; packages: RegPkg[]; remotes: RegRemote[] };
type SkillCat = { name: string; description: string; path: string; installed: boolean };

type Tab = "plugins" | "connectors" | "skills";

const fmtTok = (n: number | null | undefined) => (n == null ? "?" : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${n}`);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const quoteArg = (a: string) => (/[\s"']/.test(a) ? JSON.stringify(a) : a);

// ---------- small shared pieces ----------
function Spinner() { return <span className="plg-spin" aria-hidden="true" />; }

function Switch({ on, busy, onChange, label }: { on: boolean; busy?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy}
      className={`plg-switch${on ? " on" : ""}${busy ? " busy" : ""}`} onClick={() => onChange(!on)}>
      <span className="plg-knob" />
    </button>
  );
}

function ErrorBar({ msg, onClose }: { msg: string; onClose: () => void }) {
  if (!msg) return null;
  return (
    <div className="plg-banner plg-err" role="alert">
      <span className="plg-banner-text">{msg}</span>
      <button className="icon-btn" onClick={onClose} aria-label="Dismiss"><X size={14} /></button>
    </div>
  );
}

function Notice({ msg, onClose }: { msg: string; onClose: () => void }) {
  if (!msg) return null;
  return (
    <div className="plg-banner plg-ok" role="status">
      <Check size={14} /><span className="plg-banner-text">{msg}</span>
      <button className="icon-btn" onClick={onClose} aria-label="Dismiss"><X size={14} /></button>
    </div>
  );
}

// Remove button with an inline confirm step.
function ConfirmRemove({ label, busy, onConfirm }: { label: string; busy?: boolean; onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!ask) return; const t = setTimeout(() => setAsk(false), 5000); return () => clearTimeout(t); }, [ask]);
  if (busy) return <span className="plg-inline"><Spinner /></span>;
  if (!ask) return <button className="icon-btn danger" title={label} aria-label={label} onClick={() => setAsk(true)}><Trash2 size={14} /></button>;
  return (
    <span className="plg-inline">
      <button className="btn plg-btn-danger" onClick={() => { setAsk(false); onConfirm(); }}>Remove</button>
      <button className="btn" onClick={() => setAsk(false)}>Cancel</button>
    </span>
  );
}

function Section({ title, hint, right, children }: { title: string; hint?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="plg-section">
      <div className="plg-section-head">
        <div>
          <h2 className="plg-h2">{title}</h2>
          {hint && <div className="plg-hint">{hint}</div>}
        </div>
        <div className="spacer" />
        {right}
      </div>
      {children}
    </section>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="plg-search">
      <Search size={14} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} />
      {value && <button type="button" className="icon-btn" onClick={() => onChange("")} aria-label="Clear"><X size={13} /></button>}
    </label>
  );
}

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

type Ctl = {
  state: PState | null;
  refresh: () => Promise<void>;
  setError: (m: string) => void;
  setNote: (m: string) => void;
};

// Run an async action with a busy key and inline error reporting.
function useBusy(ctl: Ctl) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const run = useCallback(async (key: string, fn: () => Promise<string | void>, refresh = true) => {
    setBusy((b) => ({ ...b, [key]: true }));
    ctl.setError("");
    try {
      const msg = await fn();
      if (msg) ctl.setNote(msg);
      if (refresh) await ctl.refresh();
      return true;
    } catch (e) {
      ctl.setError(errMsg(e));
      return false;
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[key]; return n; });
    }
  }, [ctl]);
  return { busy, run };
}

// ---------- Plugins tab ----------
function CostLine({ d }: { d: Details | undefined }) {
  if (!d) return null;
  if (d.alwaysOnTokens == null) return null;
  return (
    <span className="plg-cost" title="Tokens added to every chat while this plugin is enabled. The local model has a 128k context.">
      ~{fmtTok(d.alwaysOnTokens)} tokens per chat
    </span>
  );
}

function PluginsTab({ ctl }: { ctl: Ctl }) {
  const { state } = ctl;
  const { busy, run } = useBusy(ctl);
  const [suggested, setSuggested] = useState<Suggested[]>([]);
  const [market, setMarket] = useState("anthropic-plugin-directory");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [cat, setCat] = useState<{ items: CatItem[]; total: number } | null>(null);
  const [catLoading, setCatLoading] = useState(false);
  const [catErr, setCatErr] = useState("");
  const [addSrc, setAddSrc] = useState("");
  const [costs, setCosts] = useState<Record<string, Details>>({});
  const [open, setOpen] = useState<string>("");
  const seq = useRef(0);

  useEffect(() => { api<{ suggested: Suggested[] }>("/api/plugins/suggested").then((r) => setSuggested(r.suggested)).catch(() => {}); }, [state?.marketplaces.length]);

  const loadCat = useCallback(async () => {
    const my = ++seq.current;
    setCatLoading(true); setCatErr("");
    try {
      const r = await api<{ items: CatItem[]; total: number }>(`/api/plugins/catalog?market=${encodeURIComponent(market)}&q=${encodeURIComponent(dq)}&limit=120`);
      if (my === seq.current) setCat(r);
    } catch (e) { if (my === seq.current) { setCat(null); setCatErr(errMsg(e)); } }
    finally { if (my === seq.current) setCatLoading(false); }
  }, [market, dq]);
  useEffect(() => { loadCat(); }, [loadCat]);
  // re-read the storefront after installs/removals so badges stay right
  const installedKey = state?.plugins.map((p) => `${p.id}:${p.enabled}`).join("|") ?? "";
  useEffect(() => { if (cat) loadCat(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [installedKey]);

  const loadCost = async (id: string) => {
    try { const d = await api<Details>(`/api/plugins/details?id=${encodeURIComponent(id)}`); if (d.installed !== false) setCosts((c) => ({ ...c, [id]: d })); return d; }
    catch { return undefined; }
  };
  useEffect(() => { state?.plugins.forEach((p) => { if (!costs[p.id]) loadCost(p.id); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [state?.plugins.map((p) => p.id).join("|")]);

  const install = (name: string) => {
    const id = `${name}@${market}`;
    return run(`i:${id}`, async () => {
      await api("/api/plugins/install", { id });
      const d = await loadCost(id);
      return `Installed ${name}${d?.alwaysOnTokens != null ? ` (adds about ${fmtTok(d.alwaysOnTokens)} tokens to every chat)` : ""}. It applies to new chats.`;
    });
  };

  const addMarket = async (source: string) => {
    const ok = await run(`m:add:${source}`, async () => { const r = await api<{ message: string }>("/api/plugins/market/add", { source }); return r.message; });
    if (ok) setAddSrc("");
  };

  const markets = state?.marketplaces ?? [];
  const pending = suggested.filter((s) => !s.added);

  return (
    <>
      <Section title="Installed" hint="Plugins and their skills, agents and connectors. Changes apply to new chats.">
        {!state ? <div className="plg-empty"><Spinner /> Loading</div>
          : state.plugins.length === 0 ? <div className="plg-empty">No plugins installed yet. Pick one from the storefront below.</div>
          : <div className="plg-list">
            {state.plugins.map((p) => (
              <div key={p.id} className="plg-row">
                <div className="plg-row-main">
                  <div className="plg-row-title">
                    <span className="plg-name">{p.name}</span>
                    <span className="plg-tag">{p.marketplace}</span>
                    {p.version && <span className="plg-tag mono">{p.version.split("-")[0]}</span>}
                    <CostLine d={costs[p.id]} />
                  </div>
                  {p.description && <div className="plg-desc">{p.description}</div>}
                  {open === p.id && costs[p.id] && <DetailsPanel d={costs[p.id]} />}
                </div>
                <button className="icon-btn" title="Show token cost and contents" aria-label="Show details" onClick={() => setOpen(open === p.id ? "" : p.id)}><Info size={14} /></button>
                <Switch on={p.enabled} busy={!!busy[`t:${p.id}`]} label={`${p.enabled ? "Disable" : "Enable"} ${p.name}`}
                  onChange={(v) => run(`t:${p.id}`, async () => { await api(v ? "/api/plugins/enable" : "/api/plugins/disable", { id: p.id }); loadCost(p.id); return `${p.name} ${v ? "enabled" : "disabled"}. It applies to new chats.`; })} />
                <ConfirmRemove label={`Uninstall ${p.name}`} busy={!!busy[`u:${p.id}`]}
                  onConfirm={() => run(`u:${p.id}`, async () => { await api("/api/plugins/uninstall", { id: p.id }); return `${p.name} uninstalled.`; })} />
              </div>
            ))}
          </div>}
      </Section>

      <Section title="Storefronts" hint="A marketplace is a catalog of plugins, hosted on GitHub or any git URL."
        right={<button className="btn" disabled={!!busy["m:update"]} onClick={() => run("m:update", async () => { const r = await api<{ message: string }>("/api/plugins/market/update", {}); await loadCat(); return r.message.replace(/^.*?(?=Successfully)/, ""); })}>
          {busy["m:update"] ? <Spinner /> : <RefreshCw size={13} />} Refresh</button>}>
        <div className="plg-chips">
          {markets.map((m) => (
            <span key={m.name} className={`plg-chip${market === m.name ? " on" : ""}`}>
              <button className="plg-chip-main" onClick={() => setMarket(m.name)} title={m.source}><Store size={13} />{m.name}</button>
              {!m.builtin && (
                <button className="plg-chip-x" aria-label={`Remove ${m.name}`} title="Remove this marketplace" disabled={!!busy[`m:rm:${m.name}`]}
                  onClick={() => run(`m:rm:${m.name}`, async () => { await api("/api/plugins/market/remove", { name: m.name }); if (market === m.name) setMarket("anthropic-plugin-directory"); return `Removed ${m.name}.`; })}>
                  {busy[`m:rm:${m.name}`] ? <Spinner /> : <X size={12} />}
                </button>
              )}
            </span>
          ))}
        </div>
        {pending.length > 0 && (
          <div className="plg-suggest">
            <div className="plg-hint">Suggested</div>
            <div className="plg-chips">
              {pending.map((s) => (
                <button key={s.name} className="plg-chip ghost" title={`${s.description} (${s.source})`} disabled={!!busy[`m:add:${s.source}`]} onClick={() => addMarket(s.source)}>
                  {busy[`m:add:${s.source}`] ? <Spinner /> : <Plus size={13} />}{s.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <form className="plg-addrow" onSubmit={(e) => { e.preventDefault(); if (addSrc.trim()) addMarket(addSrc.trim()); }}>
          <input className="plg-input" value={addSrc} onChange={(e) => setAddSrc(e.target.value)} placeholder="Add marketplace: owner/repo or git URL" spellCheck={false} />
          <button className="btn primary" disabled={!addSrc.trim() || !!busy[`m:add:${addSrc.trim()}`]}>{busy[`m:add:${addSrc.trim()}`] ? <Spinner /> : <Plus size={13} />} Add</button>
        </form>
      </Section>

      <Section title="Browse" hint={cat ? `${cat.total} plugin${cat.total === 1 ? "" : "s"} in ${market}` : market}
        right={<SearchBox value={q} onChange={setQ} placeholder="Search plugins" />}>
        {catErr && <div className="plg-banner plg-err">{catErr}</div>}
        {catLoading && !cat ? <div className="plg-empty"><Spinner /> Loading catalog</div>
          : cat && cat.items.length === 0 ? <div className="plg-empty">Nothing matches.</div>
          : <div className={`plg-grid${catLoading ? " dim" : ""}`}>
            {cat?.items.map((it) => {
              const id = `${it.name}@${market}`;
              return (
                <article key={id} className="plg-card">
                  <div className="plg-card-top">
                    <span className="plg-icon"><Puzzle size={16} /></span>
                    <div className="plg-card-title">
                      <div className="plg-name">{it.name}</div>
                      <div className="plg-meta">{[it.author, it.category, it.version && `v${it.version}`].filter(Boolean).join(" · ")}</div>
                    </div>
                  </div>
                  <div className="plg-card-desc">{it.description || "No description."}</div>
                  <div className="plg-card-foot">
                    {it.homepage && <a className="icon-btn" href={it.homepage} target="_blank" rel="noreferrer" title="Homepage" aria-label="Homepage"><ExternalLink size={14} /></a>}
                    <div className="spacer" />
                    {it.installed
                      ? <span className="plg-badge"><Check size={12} /> Installed</span>
                      : <button className="btn" disabled={!!busy[`i:${id}`]} onClick={() => install(it.name)}>{busy[`i:${id}`] ? <Spinner /> : <Plus size={13} />} {busy[`i:${id}`] ? "Installing" : "Install"}</button>}
                  </div>
                </article>
              );
            })}
          </div>}
        {cat && cat.total > cat.items.length && <div className="plg-hint plg-more">Showing {cat.items.length} of {cat.total}. Search to narrow the list.</div>}
      </Section>
    </>
  );
}

function DetailsPanel({ d }: { d: Details }) {
  return (
    <div className="plg-details">
      <div className="plg-details-line">Always on: <b>~{fmtTok(d.alwaysOnTokens)}</b> tokens per chat</div>
      {Object.entries(d.inventory).filter(([, v]) => v.count > 0).map(([k, v]) => (
        <div key={k} className="plg-details-line muted">{k} ({v.count}): {v.names}</div>
      ))}
      {d.components.length > 0 && (
        <table className="plg-table">
          <thead><tr><th>Component</th><th>Always on</th><th>When used</th></tr></thead>
          <tbody>{d.components.map((c) => <tr key={c.component}><td>{c.component}</td><td>~{fmtTok(c.alwaysOn)}</td><td>~{fmtTok(c.onInvoke)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

// ---------- Connectors tab ----------
type Draft = {
  name: string; type: "stdio" | "http" | "sse"; command: string; args: string; url: string;
  env: Record<string, string>; envInfo: EnvInfo[]; headers: Record<string, string>;
};
const blankDraft = (): Draft => ({ name: "", type: "stdio", command: "", args: "", url: "", env: {}, envInfo: [], headers: {} });

function safeName(n: string) {
  const last = n.split("/").pop() || n;
  return last.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 48);
}

function draftFromPackage(it: RegItem, p: RegPkg): Draft {
  let command = "", args: string[] = [];
  if (p.type === "npm") { command = "npx"; args = ["-y", ...p.runtimeArgs.filter((a) => a !== "-y"), p.identifier, ...p.args]; }
  else if (p.type === "pypi") { command = "uvx"; args = [...p.runtimeArgs, p.identifier, ...p.args]; }
  else if (p.type === "oci") { command = "docker"; args = ["run", "-i", "--rm", ...p.env.flatMap((e) => ["-e", e]), p.identifier, ...p.args]; }
  else if (p.type === "nuget") { command = "dnx"; args = [p.identifier, "--yes", ...p.args]; }
  else if (p.type === "mcpb") { command = ""; args = []; }
  return { ...blankDraft(), name: safeName(it.name), type: "stdio", command, args: args.map(quoteArg).join(" "), env: Object.fromEntries(p.env.map((e) => [e, ""])), envInfo: p.envInfo };
}
function draftFromRemote(it: RegItem, r: RegRemote): Draft {
  return { ...blankDraft(), name: safeName(it.name), type: r.type === "sse" ? "sse" : "http", url: r.url, headers: Object.fromEntries(r.headers.map((h) => [h.name, ""])), envInfo: [] };
}

function McpForm({ draft, setDraft, onSubmit, onCancel, busy, submitLabel, free }: {
  draft: Draft; setDraft: (d: Draft) => void; onSubmit: () => void; onCancel?: () => void; busy: boolean; submitLabel: string; free?: boolean;
}) {
  const upd = (p: Partial<Draft>) => setDraft({ ...draft, ...p });
  const [envText, setEnvText] = useState("");
  const infoFor = (k: string) => draft.envInfo.find((e) => e.name === k);
  const valid = draft.name.trim() && (draft.type === "stdio" ? draft.command.trim() : draft.url.trim());
  return (
    <form className="plg-form" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onSubmit(); }}>
      <div className="plg-form-grid">
        <label className="plg-field"><span>Name</span>
          <input className="plg-input" value={draft.name} onChange={(e) => upd({ name: e.target.value })} placeholder="my-server" spellCheck={false} />
        </label>
        {free && (
          <div className="plg-field"><span>Type</span>
            <div className="seg">{(["stdio", "http", "sse"] as const).map((t) => <button type="button" key={t} className={draft.type === t ? "on" : ""} onClick={() => upd({ type: t })}>{t}</button>)}</div>
          </div>
        )}
        {draft.type === "stdio" ? (
          <>
            <label className="plg-field"><span>Command</span>
              <input className="plg-input mono" value={draft.command} onChange={(e) => upd({ command: e.target.value })} placeholder="npx" spellCheck={false} />
            </label>
            <label className="plg-field wide"><span>Arguments</span>
              <input className="plg-input mono" value={draft.args} onChange={(e) => upd({ args: e.target.value })} placeholder="-y @scope/server" spellCheck={false} />
            </label>
          </>
        ) : (
          <label className="plg-field wide"><span>URL</span>
            <input className="plg-input mono" value={draft.url} onChange={(e) => upd({ url: e.target.value })} placeholder="https://example.com/mcp" spellCheck={false} />
          </label>
        )}
        {Object.keys(draft.env).map((k) => {
          const info = infoFor(k);
          return (
            <label key={k} className="plg-field wide"><span className="mono">{k}{info?.required && <em className="plg-req"> required</em>}</span>
              <input className="plg-input mono" type={info?.secret ? "password" : "text"} value={draft.env[k]} onChange={(e) => upd({ env: { ...draft.env, [k]: e.target.value } })}
                placeholder={info?.description || "value"} autoComplete="off" spellCheck={false} />
            </label>
          );
        })}
        {Object.keys(draft.headers).map((k) => (
          <label key={k} className="plg-field wide"><span className="mono">{k} header</span>
            <input className="plg-input mono" type="password" value={draft.headers[k]} onChange={(e) => upd({ headers: { ...draft.headers, [k]: e.target.value } })} placeholder="value" autoComplete="off" spellCheck={false} />
          </label>
        ))}
        {draft.type === "stdio" && (
          <label className="plg-field wide"><span>Add environment variables{Object.keys(draft.env).length ? " (more)" : ""}</span>
            <textarea className="plg-input mono" rows={2} value={envText} placeholder={"KEY=value\nOTHER=value"} spellCheck={false}
              onChange={(e) => {
                setEnvText(e.target.value);
                const extra = Object.fromEntries(e.target.value.split("\n").map((l) => /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(l)).filter(Boolean).map((m) => [m![1], m![2].trim()]));
                const base = Object.fromEntries(Object.entries(draft.env).filter(([k]) => draft.envInfo.some((i) => i.name === k)));
                upd({ env: { ...base, ...extra } });
              }} />
          </label>
        )}
      </div>
      <div className="plg-form-foot">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" disabled={!valid || busy}>{busy ? <Spinner /> : <Plus size={13} />} {submitLabel}</button>
      </div>
    </form>
  );
}

function mcpBody(d: Draft) {
  const body: Record<string, unknown> = { name: d.name.trim(), type: d.type };
  if (d.type === "stdio") { body.command = d.command.trim(); body.args = d.args; if (Object.keys(d.env).length) body.env = d.env; }
  else { body.url = d.url.trim(); if (Object.keys(d.headers).length) body.headers = d.headers; }
  return body;
}

function ConnectorsTab({ ctl }: { ctl: Ctl }) {
  const { state } = ctl;
  const { busy, run } = useBusy(ctl);
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const [items, setItems] = useState<RegItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [regErr, setRegErr] = useState("");
  const [adding, setAdding] = useState<{ key: string; draft: Draft; opts: { label: string; draft: Draft }[]; pick: number } | null>(null);
  const [custom, setCustom] = useState<Draft | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (cursor?: string) => {
    const my = ++seq.current;
    setLoading(true); setRegErr("");
    try {
      const r = await api<{ items: RegItem[]; next: string | null }>(`/api/plugins/registry?q=${encodeURIComponent(dq)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (my !== seq.current) return;
      setItems((cur) => (cursor ? [...cur, ...r.items] : r.items)); setNext(r.next);
    } catch (e) { if (my === seq.current) { setRegErr(errMsg(e)); if (!cursor) setItems([]); } }
    finally { if (my === seq.current) setLoading(false); }
  }, [dq]);
  useEffect(() => { load(); }, [load]);

  const have = new Set(state?.mcp.map((m) => m.name));
  const startAdd = (it: RegItem) => {
    const opts = [
      ...it.remotes.map((r) => ({ label: `Remote (${r.type}) ${r.url}`, draft: draftFromRemote(it, r) })),
      ...it.packages.filter((p) => p.type !== "mcpb").map((p) => ({ label: `${p.type}: ${p.identifier}`, draft: draftFromPackage(it, p) })),
    ];
    if (!opts.length) { ctl.setError(`${it.name} has no package or remote endpoint we can run. Use "Add custom server" instead.`); return; }
    setAdding({ key: it.name, draft: opts[0].draft, opts, pick: 0 });
  };

  const submit = (d: Draft, closeFn: () => void) =>
    run(`add:${d.name}`, async () => { await api("/api/plugins/mcp/add", mcpBody(d)); closeFn(); return `Added ${d.name}. It applies to new chats.`; });

  return (
    <>
      <Section title="Installed" hint="Connectors are MCP servers. Their tools and prompts cost context in every chat, so keep only what you use."
        right={<button className="btn" onClick={() => setCustom(custom ? null : blankDraft())}><Plus size={13} /> Add custom server</button>}>
        {custom && (
          <div className="plg-panel">
            <McpForm free draft={custom} setDraft={setCustom} busy={!!busy[`add:${custom.name}`]} submitLabel="Add server" onCancel={() => setCustom(null)} onSubmit={() => submit(custom, () => setCustom(null))} />
          </div>
        )}
        {!state ? <div className="plg-empty"><Spinner /> Loading</div>
          : state.mcp.length === 0 ? <div className="plg-empty">No connectors yet. Search the registry below or add a custom server.</div>
          : <div className="plg-list">
            {state.mcp.map((m) => (
              <div key={m.name} className={`plg-row${m.enabled ? "" : " off"}`}>
                <span className="plg-icon">{m.type === "stdio" ? <Terminal size={16} /> : <Globe size={16} />}</span>
                <div className="plg-row-main">
                  <div className="plg-row-title"><span className="plg-name">{m.name}</span><span className="plg-tag">{m.type}</span></div>
                  <div className="plg-desc mono">{m.type === "stdio" ? [m.command, ...(m.args ?? [])].join(" ") : m.url}</div>
                  {!!m.envKeys?.length && <div className="plg-hint">env: {m.envKeys.join(", ")}</div>}
                </div>
                <Switch on={m.enabled} busy={!!busy[`t:${m.name}`]} label={`${m.enabled ? "Disable" : "Enable"} ${m.name}`}
                  onChange={(v) => run(`t:${m.name}`, async () => { await api("/api/plugins/mcp/toggle", { name: m.name, enabled: v }); return `${m.name} ${v ? "enabled" : "disabled"}. It applies to new chats.`; })} />
                <ConfirmRemove label={`Remove ${m.name}`} busy={!!busy[`r:${m.name}`]}
                  onConfirm={() => run(`r:${m.name}`, async () => { await api("/api/plugins/mcp/remove", { name: m.name }); return `${m.name} removed.`; })} />
              </div>
            ))}
          </div>}
      </Section>

      <Section title="Browse" hint="Search the official MCP Registry." right={<SearchBox value={q} onChange={setQ} placeholder="Search connectors" />}>
        {regErr && <div className="plg-banner plg-err">{regErr}</div>}
        {loading && items.length === 0 ? <div className="plg-empty"><Spinner /> Searching</div>
          : items.length === 0 && !regErr ? <div className="plg-empty">Nothing found.</div>
          : <div className={`plg-grid${loading ? " dim" : ""}`}>
            {items.map((it) => {
              const open = adding?.key === it.name;
              const installed = have.has(safeName(it.name));
              return (
                <article key={`${it.name}@${it.version}`} className={`plg-card${open ? " open wide" : ""}`}>
                  <div className="plg-card-top">
                    <span className="plg-icon"><Server size={16} /></span>
                    <div className="plg-card-title">
                      <div className="plg-name" title={it.name}>{it.title || it.name}</div>
                      <div className="plg-meta">{[it.title ? it.name : "", it.version && `v${it.version}`, it.remotes.length ? "remote" : "", it.packages[0]?.type].filter(Boolean).join(" · ")}</div>
                    </div>
                  </div>
                  <div className="plg-card-desc">{it.description || "No description."}</div>
                  {open && adding ? (
                    <div className="plg-card-form">
                      {adding.opts.length > 1 && (
                        <label className="plg-field"><span>Source</span>
                          <select className="plg-input" value={adding.pick} onChange={(e) => { const i = +e.target.value; setAdding({ ...adding, pick: i, draft: adding.opts[i].draft }); }}>
                            {adding.opts.map((o, i) => <option key={i} value={i}>{o.label}</option>)}
                          </select>
                        </label>
                      )}
                      <McpForm draft={adding.draft} setDraft={(d) => setAdding({ ...adding, draft: d })} busy={!!busy[`add:${adding.draft.name}`]} submitLabel="Add connector"
                        onCancel={() => setAdding(null)} onSubmit={() => submit(adding.draft, () => setAdding(null))} />
                    </div>
                  ) : (
                    <div className="plg-card-foot">
                      {(it.website || it.repository) && <a className="icon-btn" href={it.website || it.repository} target="_blank" rel="noreferrer" title="Open page" aria-label="Open page"><ExternalLink size={14} /></a>}
                      <div className="spacer" />
                      {installed ? <span className="plg-badge"><Check size={12} /> Added</span>
                        : <button className="btn" onClick={() => startAdd(it)}><Plus size={13} /> Add</button>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>}
        {next && <div className="plg-more"><button className="btn" disabled={loading} onClick={() => load(next)}>{loading ? <Spinner /> : null} Load more</button></div>}
      </Section>
    </>
  );
}

// ---------- Skills tab ----------
function SkillsTab({ ctl }: { ctl: Ctl }) {
  const { state } = ctl;
  const { busy, run } = useBusy(ctl);
  const [cat, setCat] = useState<SkillCat[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try { setCat((await api<{ items: SkillCat[] }>("/api/plugins/skills/catalog")).items); }
    catch (e) { setErr(errMsg(e)); setCat([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const installedKey = state?.skills.map((s) => s.folder || s.name).join("|");
  useEffect(() => { if (cat) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [installedKey]);

  const shown = useMemo(() => (cat ?? []).filter((s) => !q || `${s.name} ${s.description}`.toLowerCase().includes(q.toLowerCase())), [cat, q]);

  return (
    <>
      <Section title="Installed" hint="Skills live in the desk's own config folder and are loaded into new chats on demand.">
        {!state ? <div className="plg-empty"><Spinner /> Loading</div>
          : state.skills.length === 0 ? <div className="plg-empty">No skills installed.</div>
          : <div className="plg-list">
            {state.skills.map((s) => {
              const folder = s.folder || s.name;
              return (
                <div key={folder} className="plg-row">
                  <span className="plg-icon"><Sparkles size={16} /></span>
                  <div className="plg-row-main">
                    <div className="plg-row-title"><span className="plg-name">{s.name}</span><span className="plg-tag">{s.source === "github" ? "anthropics/skills" : "local"}</span></div>
                    {s.description && <div className="plg-desc plg-clamp">{s.description}</div>}
                  </div>
                  <ConfirmRemove label={`Remove ${s.name}`} busy={!!busy[`r:${folder}`]}
                    onConfirm={() => run(`r:${folder}`, async () => { await api("/api/plugins/skills/remove", { name: folder }); return `${s.name} moved to the Trash.`; })} />
                </div>
              );
            })}
          </div>}
      </Section>

      <Section title="Browse" hint="Skills from github.com/anthropics/skills." right={<SearchBox value={q} onChange={setQ} placeholder="Search skills" />}>
        {err && <div className="plg-banner plg-err">{err}</div>}
        {cat === null ? <div className="plg-empty"><Spinner /> Loading catalog</div>
          : shown.length === 0 && !err ? <div className="plg-empty">Nothing matches.</div>
          : <div className="plg-grid">
            {shown.map((s) => (
              <article key={s.path} className="plg-card">
                <div className="plg-card-top">
                  <span className="plg-icon"><Sparkles size={16} /></span>
                  <div className="plg-card-title"><div className="plg-name">{s.name}</div><div className="plg-meta mono">{s.path}</div></div>
                </div>
                <div className="plg-card-desc">{s.description || "No description."}</div>
                <div className="plg-card-foot">
                  <div className="spacer" />
                  {s.installed ? <span className="plg-badge"><Check size={12} /> Installed</span>
                    : <button className="btn" disabled={!!busy[`i:${s.path}`]} onClick={() => run(`i:${s.path}`, async () => { await api("/api/plugins/skills/install", { path: s.path }); return `Installed ${s.name}. It applies to new chats.`; })}>
                      {busy[`i:${s.path}`] ? <Spinner /> : <Plus size={13} />} {busy[`i:${s.path}`] ? "Installing" : "Install"}</button>}
                </div>
              </article>
            ))}
          </div>}
      </Section>
    </>
  );
}

// ---------- page ----------
export default function PluginsPage() {
  const [tab, setTab] = useState<Tab>("plugins");
  const [state, setState] = useState<PState | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    try { setState(await api<PState>("/api/plugins/state")); }
    catch (e) { setError(errMsg(e)); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 8000); return () => clearTimeout(t); }, [note]);

  const ctl: Ctl = useMemo(() => ({ state, refresh, setError, setNote }), [state, refresh]);
  const counts = { plugins: state?.plugins.length, connectors: state?.mcp.length, skills: state?.skills.length };

  return (
    <div className="page">
      <div className="page-head drag">
        <h1 className="page-title">Plugins</h1>
        <div className="spacer" />
        <div className="seg" role="tablist">
          {([["plugins", "Plugins", Puzzle], ["connectors", "Connectors", Plug], ["skills", "Skills", Sparkles]] as const).map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              <Icon size={13} className="plg-tabicon" />{label}{counts[k] ? <span className="plg-count">{counts[k]}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="page-body">
        <div className="plg-wrap">
          <div className="plg-note">New or changed plugins, connectors and skills apply to new chats. Chats already open keep what they started with.</div>
          <ErrorBar msg={error} onClose={() => setError("")} />
          <Notice msg={note} onClose={() => setNote("")} />
          {tab === "plugins" && <PluginsTab ctl={ctl} />}
          {tab === "connectors" && <ConnectorsTab ctl={ctl} />}
          {tab === "skills" && <SkillsTab ctl={ctl} />}
        </div>
      </div>
    </div>
  );
}
