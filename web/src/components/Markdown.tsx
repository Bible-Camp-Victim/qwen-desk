import React, { createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import { icon } from "./Icon";
const Check = icon("check"), Copy = icon("copy"), Download = icon("download"), PanelRight = icon("panel"), Maximize2 = icon("panel");
import { sendMessage, useStore, fsUrl } from "../store";
import { Boundary } from "./Boundary";

const OpenUIView = lazy(() => import("./OpenUIView"));
const Ctx = createContext<{ text: string; streaming: boolean }>({ text: "", streaming: false });
const RENDERED = ["svg", "html", "mermaid", "openui"];

function hastText(n: any): string {
  if (!n) return "";
  if (n.type === "text") return n.value;
  return (n.children || []).map(hastText).join("");
}

// "$5/month … $20" is money, not math: escape a $ that starts an amount (but not "$2x$" or "$5/2$"), outside code.
function protectCurrency(t: string) {
  return t.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g).map((part, i) =>
    i % 2 ? part : part.replace(/(^|[^\\$])\$(?=\d[\d,]*(?:\.\d+)?(?:[\s,.;:!?)]|\/[a-zA-Z]|[kKmMbB]\b|$))/g, "$1\\$")).join("");
}

export function Markdown({ text: raw, streaming = false }: { text: string; streaming?: boolean }) {
  const text = useMemo(() => protectCurrency(raw), [raw]);
  const ctx = useMemo(() => ({ text, streaming }), [text, streaming]);
  return (
    <Ctx.Provider value={ctx}>
      <div className="md">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
          rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }], [rehypeHighlight, { detect: false, plainText: RENDERED.concat(["xml", "text", "txt"]) }]]}
          components={{ pre: Pre as any, a: Link as any, table: ({ children }: any) => <div className="table-wrap"><table>{children}</table></div> }}
        >
          {text}
        </ReactMarkdown>
      </div>
    </Ctx.Provider>
  );
}

function Link({ href = "", children }: any) {
  const set = useStore((s) => s.set);
  if (href.startsWith("/") || href.startsWith("file://")) {
    const p = decodeURI(href.replace(/^file:\/\//, ""));
    return <a href="#" onClick={(e) => { e.preventDefault(); set({ preview: p, pane: "preview" }); }}>{children}</a>;
  }
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}

function Pre(props: any) {
  return <Boundary label="Couldn't render this block"><PreInner {...props} /></Boundary>;
}
function PreInner({ node, children }: any) {
  const { text, streaming } = useContext(Ctx);
  const code = node?.children?.[0];
  const cls: string[] = code?.properties?.className || [];
  const lang = (cls.find((c) => String(c).startsWith("language-")) || "").replace("language-", "").toLowerCase();
  const raw = hastText(code).replace(/\n$/, "");
  const end = node?.position?.end?.offset ?? 0;
  const fences = (text.match(/^\s*```/gm) || []).length;
  const open = streaming && fences % 2 === 1 && end >= text.trimEnd().length - 1;
  if (lang === "svg" || (lang === "xml" && raw.trim().startsWith("<svg"))) return open ? <Building what="Drawing figure" size={raw.length} /> : <SvgFigure code={raw} />;
  if (lang === "html") return open ? <Building what="Building widget" size={raw.length} /> : <HtmlWidget code={raw} />;
  if (lang === "mermaid") return open ? <Building what="Drawing diagram" size={raw.length} /> : <Mermaid code={raw} />;
  if (lang === "openui") return <Suspense fallback={<Building what="Loading UI" size={0} />}><OpenUIView code={raw} streaming={open} /></Suspense>;
  return <CodeBlock lang={lang} raw={raw}>{children}</CodeBlock>;
}

function Building({ what, size }: { what: string; size: number }) {
  return <div className="building"><span className="spark small" />{what}… <span className="muted">{size ? `${(size / 1024).toFixed(1)} KB` : ""}</span></div>;
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="icon-btn" title="Copy" onClick={() => { navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); }); }}>
      {ok ? <Check size={14} /> : <Copy size={14} />}{label && <span>{ok ? "Copied" : label}</span>}
    </button>
  );
}

function CodeBlock({ lang, raw, children }: any) {
  return (
    <div className="codeblock">
      <div className="codeblock-head"><span>{lang || "text"}</span><CopyButton text={raw} /></div>
      <pre><code className={`hljs ${lang ? "language-" + lang : ""}`}>{children?.props?.children ?? raw}</code></pre>
    </div>
  );
}

async function saveFile(name: string, content: string) {
  const r = await fetch("/api/save", { method: "POST", headers: { "x-token": useStore.getState().token, "content-type": "application/json" }, body: JSON.stringify({ name, content }) });
  const j = await r.json();
  useStore.getState().set({ preview: j.path, pane: "preview" });
}

export function SvgFigure({ code, inPane = false }: { code: string; inPane?: boolean }) {
  const clean = useMemo(() => DOMPurify.sanitize(code, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ["use", "foreignObject"], ADD_ATTR: ["xlink:href", "href", "dominant-baseline", "text-anchor", "marker-end", "marker-start"] }), [code]);
  const set = useStore((s) => s.set);
  return (
    <figure className={`figure ${inPane ? "in-pane" : ""}`}>
      <div className="figure-body" dangerouslySetInnerHTML={{ __html: clean }} />
      {!inPane && (
        <div className="figure-tools">
          <button className="icon-btn" title="Open in side pane" onClick={() => set({ preview: "inline:svg:" + code, pane: "preview" })}><PanelRight size={14} /></button>
          <button className="icon-btn" title="Save to ~/Qwen/figures" onClick={() => saveFile(`figure-${Date.now().toString(36)}.svg`, code)}><Download size={14} /></button>
          <CopyButton text={code} />
        </div>
      )}
    </figure>
  );
}

function themeVars() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return `:root{--bg:${v("--bg")};--fg:${v("--fg")};--muted:${v("--muted")};--line:${v("--line")};--panel:${v("--panel")};--accent:${v("--accent")};--font-sans:${v("--font-sans")};--font-serif:${v("--font-serif")};--font-mono:${v("--font-mono")};color-scheme:${v("--scheme") || "dark"}}`;
}
const BRIDGE = `<script>window.sendPrompt=function(t){parent.postMessage({__qd:1,type:'send',text:String(t)},'*')};(function(){function h(){parent.postMessage({__qd:1,type:'h',h:Math.ceil(document.documentElement.scrollHeight)},'*')}addEventListener('load',function(){h();new ResizeObserver(h).observe(document.body)});setTimeout(h,50)})();</script>`;
export function widgetDoc(code: string) {
  const head = `<meta charset="utf-8"><style>${themeVars()}html,body{margin:0;background:transparent;color:var(--fg);font:15px/1.5 var(--font-sans)}body{padding:14px}button{font:inherit}</style>${BRIDGE}`;
  if (/<html[\s>]/i.test(code)) return /<head[^>]*>/i.test(code) ? code.replace(/<head[^>]*>/i, (m) => m + head) : code.replace(/<html[^>]*>/i, (m) => `${m}<head>${head}</head>`);
  return `<!doctype html><html><head>${head}</head><body>${code}</body></html>`;
}

export function HtmlWidget({ code, inPane = false }: { code: string; inPane?: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(inPane ? 0 : 160);
  const theme = useStore((s) => s.theme);
  const set = useStore((s) => s.set);
  const doc = useMemo(() => widgetDoc(code), [code, theme]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || !e.data?.__qd) return;
      if (e.data.type === "h") setH(Math.min(1400, Math.max(60, e.data.h + 2)));
      if (e.data.type === "send" && e.data.text) sendMessage(e.data.text);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);
  return (
    <div className={`widget ${inPane ? "in-pane" : ""}`}>
      <iframe ref={ref} sandbox="allow-scripts allow-forms allow-popups allow-modals" srcDoc={doc} style={inPane ? undefined : { height: h }} title="widget" />
      {!inPane && (
        <div className="figure-tools">
          <button className="icon-btn" title="Open in side pane" onClick={() => set({ preview: "inline:html:" + code, pane: "preview" })}><Maximize2 size={14} /></button>
          <button className="icon-btn" title="Save to ~/Qwen/widgets" onClick={() => saveFile(`widget-${Date.now().toString(36)}.html`, widgetDoc(code))}><Download size={14} /></button>
          <CopyButton text={code} />
        </div>
      )}
    </div>
  );
}

let mermaidReady: Promise<any> | null = null;
let mermaidTheme = "";
export function Mermaid({ code }: { code: string }) {
  const [svg, setSvg] = useState("");
  const [err, setErr] = useState("");
  const theme = useStore((s) => s.theme);
  useEffect(() => {
    let dead = false;
    (async () => {
      const cs = getComputedStyle(document.documentElement);
      const v = (n: string) => cs.getPropertyValue(n).trim();
      mermaidReady ||= import("mermaid").then((m) => m.default);
      const mermaid = await mermaidReady;
      const key = v("--bg") + v("--fg");
      if (mermaidTheme !== key) {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", fontFamily: v("--font-sans"),
          themeVariables: { primaryColor: v("--panel2"), primaryTextColor: v("--fg"), primaryBorderColor: v("--accent"), lineColor: v("--muted"), secondaryColor: v("--panel"), tertiaryColor: v("--bg"), background: v("--bg"), mainBkg: v("--panel2"), textColor: v("--fg"), fontSize: "14px" } });
        mermaidTheme = key;
      }
      try {
        const { svg } = await mermaid.render("m" + Math.random().toString(36).slice(2), code);
        if (!dead) { setSvg(svg); setErr(""); }
      } catch (e: any) { if (!dead) setErr(String(e?.message || e)); }
    })();
    return () => { dead = true; };
  }, [code, theme]);
  if (err) return <div className="codeblock"><div className="codeblock-head"><span>mermaid · {err.split("\n")[0].slice(0, 80)}</span></div><pre><code>{code}</code></pre></div>;
  return <figure className="figure mermaid"><div className="figure-body" dangerouslySetInnerHTML={{ __html: svg }} /><div className="figure-tools"><CopyButton text={code} /></div></figure>;
}

export function FileImage({ path }: { path: string }) {
  return <img className="att-img" src={fsUrl(path)} alt={path.split("/").pop()} />;
}
