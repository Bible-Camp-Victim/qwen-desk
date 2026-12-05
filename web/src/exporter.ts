// Share / export a chat: Markdown, a self-contained HTML page (figures and math as rendered), PDF and the macOS share sheet.
import { api, nativeCall, useStore } from "./store";

const S = () => useStore.getState();

export function chatMarkdown(sid: string) {
  const c = S().chats[sid];
  const title = S().sessions.find((x) => x.id === sid)?.title || "Chat";
  const out = [`# ${title}`, ""];
  for (const it of c?.items || []) {
    if (it.kind === "user") out.push(`**You:** ${it.text}`, "");
    else if (it.kind === "assistant") {
      const t = it.blocks.filter((b) => b.type === "text").map((b: any) => b.text).join("\n\n").trim();
      const files = it.blocks.filter((b: any) => b.type === "tool" && /attach_files$/.test(b.name)).flatMap((b: any) => b.input?.paths || []);
      if (t) out.push(`**Qwen:** ${t}`, "");
      if (files.length) out.push(files.map((f: string) => `- [${f.split("/").pop()}](file://${encodeURI(f)})`).join("\n"), "");
    }
  }
  return out.join("\n");
}

function styles() {
  let css = "";
  for (const sh of Array.from(document.styleSheets)) { try { for (const r of Array.from(sh.cssRules)) css += r.cssText + "\n"; } catch {} }
  return css;
}

export function chatHtml(sid: string) {
  const title = S().sessions.find((x) => x.id === sid)?.title || "Chat";
  const node = document.querySelector(".transcript-inner")?.cloneNode(true) as HTMLElement | null;
  if (!node) throw new Error("Open the chat first");
  node.querySelectorAll(".figure-tools, .msg-actions, .perm, .statusline, .tool-head .link-btn, .file-actions, button.icon-btn").forEach((e) => e.remove());
  const root = document.documentElement;
  const esc = (t: string) => t.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]!));
  return `<!doctype html><html data-look="${root.dataset.look}" data-theme="${root.dataset.theme}" data-accent="${root.dataset.accent}" style="${root.getAttribute("style") || ""}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${styles()}
html,body{height:auto;overflow:auto;background:var(--bg-solid)!important}.transcript-inner{padding-top:40px}.share-head{max-width:768px;margin:0 auto;padding:32px 28px 0;font:600 26px/1.3 var(--font-display);color:var(--fg)}.share-foot{max-width:768px;margin:24px auto 60px;padding:0 28px;color:var(--muted);font:12px var(--font-sans)}</style></head>
<body><div class="share-head">${esc(title)}</div>${node.outerHTML}<div class="share-foot">Exported from Qwen Desk · ${new Date().toLocaleString()}</div></body></html>`;
}

const fileName = (sid: string) => (S().sessions.find((x) => x.id === sid)?.title || "chat").replace(/[\/:*?"<>|]/g, "-").slice(0, 60);

export async function exportHtml(sid: string) {
  const r = await fetch("/api/save", { method: "POST", headers: { "x-token": S().token, "content-type": "application/json" }, body: JSON.stringify({ folder: "exports", name: `${fileName(sid)}.html`, content: chatHtml(sid) }) });
  return (await r.json()).path as string;
}
export async function exportMarkdown(sid: string) {
  const r = await fetch("/api/save", { method: "POST", headers: { "x-token": S().token, "content-type": "application/json" }, body: JSON.stringify({ folder: "exports", name: `${fileName(sid)}.md`, content: chatMarkdown(sid) }) });
  return (await r.json()).path as string;
}
export async function exportPdf(sid: string) {
  const html = await exportHtml(sid);
  if (S().native) { const r = await nativeCall("pdf", { path: html }); if (r?.path) return r.path as string; }
  const r = await api<{ path: string }>("/api/convert", { path: html, to: "pdf" });
  return r.path;
}
export async function shareFiles(paths: string[], anchor?: HTMLElement | null) {
  const b = anchor?.getBoundingClientRect();
  return nativeCall("share", { paths, rect: b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null });
}
export const reveal = (path: string) => fetch("/api/open", { method: "POST", headers: { "x-token": S().token, "content-type": "application/json" }, body: JSON.stringify({ path, reveal: true }) });
export const openExternal = (path: string) => fetch("/api/open", { method: "POST", headers: { "x-token": S().token, "content-type": "application/json" }, body: JSON.stringify({ path }) });
