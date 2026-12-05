// Builds web/public/icons/<style>.json: only the ~60 icons the app uses, per icon style (iconify data).
// Each semantic name lists candidates per family; the first that exists wins. Run: node scripts/build-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const OUT = path.join(ROOT, "web/public/icons");
const load = (pkg) => require(`@iconify-json/${pkg}/icons.json`);

// semantic name: { lucide, tabler, ph, solar, carbon, mingcute }  (strings or arrays of candidates)
const N = {
  "new-chat": { lucide: "square-pen", tabler: "edit", ph: "note-pencil", solar: "pen-new-square", carbon: "edit", mingcute: "edit-2" },
  search: { lucide: "search", tabler: "search", ph: "magnifying-glass", solar: "magnifer", carbon: "search", mingcute: "search" },
  projects: { lucide: "folder-kanban", tabler: "folders", ph: "folders", solar: "folder-with-files", carbon: "folders", mingcute: "folders" },
  artifacts: { lucide: "shapes", tabler: "category", ph: "shapes", solar: "widget-4", carbon: "category", mingcute: "shapes" },
  scheduled: { lucide: "clock", tabler: "clock", ph: "clock", solar: "clock-circle", carbon: "time", mingcute: "time" },
  plugins: { lucide: "puzzle", tabler: "puzzle", ph: "puzzle-piece", solar: "plug-circle", carbon: "plug", mingcute: "plugin-2" },
  settings: { lucide: "settings", tabler: "settings", ph: "gear-six", solar: "settings", carbon: "settings", mingcute: "settings-3" },
  sidebar: { lucide: "panel-left", tabler: "layout-sidebar", ph: "sidebar-simple", solar: "sidebar-minimalistic", carbon: "side-panel-open", mingcute: "layout-left" },
  panel: { lucide: "panel-right", tabler: "layout-sidebar-right", ph: "sidebar-simple", solar: "sidebar-minimalistic", carbon: "right-panel-open", mingcute: "layout-right" },
  share: { lucide: "share", tabler: "share-2", ph: "export", solar: "share", carbon: "share", mingcute: "share-forward" },
  more: { lucide: "ellipsis", tabler: "dots", ph: "dots-three", solar: "menu-dots", carbon: "overflow-menu-horizontal", mingcute: "more-1" },
  pin: { lucide: "pin", tabler: "pin", ph: "push-pin", solar: "pin", carbon: "pin", mingcute: "pin-2" },
  unpin: { lucide: "pin-off", tabler: "pinned-off", ph: "push-pin-slash", solar: "pin", carbon: "unpin", mingcute: "pin" },
  rename: { lucide: "pencil", tabler: "pencil", ph: "pencil-simple", solar: "pen", carbon: "pen", mingcute: "pencil" },
  trash: { lucide: "trash-2", tabler: "trash", ph: "trash", solar: "trash-bin-trash", carbon: "trash-can", mingcute: "delete-2" },
  send: { lucide: "arrow-up", tabler: "arrow-up", ph: "arrow-up", solar: "arrow-up", carbon: "arrow-up", mingcute: "arrow-up" },
  stop: { lucide: "square", tabler: "player-stop", ph: "stop", solar: "stop", carbon: "stop", mingcute: "stop" },
  plus: { lucide: "plus", tabler: "plus", ph: "plus", solar: "add-circle", carbon: "add", mingcute: "add" },
  attach: { lucide: "paperclip", tabler: "paperclip", ph: "paperclip", solar: "paperclip", carbon: "attachment", mingcute: "attachment" },
  mic: { lucide: "mic", tabler: "microphone", ph: "microphone", solar: "microphone", carbon: "microphone", mingcute: "mic" },
  folder: { lucide: "folder", tabler: "folder", ph: "folder", solar: "folder", carbon: "folder", mingcute: "folder" },
  "folder-open": { lucide: "folder-open", tabler: "folder-open", ph: "folder-open", solar: "folder-open", carbon: "folder-open", mingcute: "folder-open" },
  file: { lucide: "file-text", tabler: "file-text", ph: "file-text", solar: "document-text", carbon: "document", mingcute: "file" },
  image: { lucide: "image", tabler: "photo", ph: "image", solar: "gallery", carbon: "image", mingcute: "pic" },
  slides: { lucide: "presentation", tabler: "presentation", ph: "presentation", solar: "presentation-graph", carbon: "presentation-file", mingcute: "presentation-1" },
  page: { lucide: "app-window", tabler: "app-window", ph: "browser", solar: "window-frame", carbon: "application-web", mingcute: "browser" },
  sheet: { lucide: "table", tabler: "table", ph: "table", solar: "document-add", carbon: "data-table", mingcute: "table" },
  diagram: { lucide: "workflow", tabler: "sitemap", ph: "tree-structure", solar: "routing-2", carbon: "flow", mingcute: "flow-chart" },
  figure: { lucide: "pen-tool", tabler: "vector", ph: "pen-nib", solar: "pen-new-round", carbon: "pen-fountain", mingcute: "pen" },
  pdf: { lucide: "file-type", tabler: "file-type-pdf", ph: "file-pdf", solar: "file-text", carbon: "document-pdf", mingcute: "pdf" },
  video: { lucide: "film", tabler: "movie", ph: "film-strip", solar: "videocamera-record", carbon: "video", mingcute: "video" },
  "chev-down": { lucide: "chevron-down", tabler: "chevron-down", ph: "caret-down", solar: "alt-arrow-down", carbon: "chevron-down", mingcute: "down" },
  "chev-right": { lucide: "chevron-right", tabler: "chevron-right", ph: "caret-right", solar: "alt-arrow-right", carbon: "chevron-right", mingcute: "right" },
  "chev-left": { lucide: "chevron-left", tabler: "chevron-left", ph: "caret-left", solar: "alt-arrow-left", carbon: "chevron-left", mingcute: "left" },
  "chev-up": { lucide: "chevron-up", tabler: "chevron-up", ph: "caret-up", solar: "alt-arrow-up", carbon: "chevron-up", mingcute: "up" },
  close: { lucide: "x", tabler: "x", ph: "x", solar: "close-circle", carbon: "close", mingcute: "close" },
  check: { lucide: "check", tabler: "check", ph: "check", solar: "check-circle", carbon: "checkmark", mingcute: "check" },
  copy: { lucide: "copy", tabler: "copy", ph: "copy", solar: "copy", carbon: "copy", mingcute: "copy-2" },
  download: { lucide: "download", tabler: "download", ph: "download-simple", solar: "download-minimalistic", carbon: "download", mingcute: "download-2" },
  external: { lucide: "external-link", tabler: "external-link", ph: "arrow-square-out", solar: "square-share-line", carbon: "launch", mingcute: "external-link" },
  refresh: { lucide: "refresh-cw", tabler: "refresh", ph: "arrows-clockwise", solar: "refresh", carbon: "renew", mingcute: "refresh-2" },
  retry: { lucide: "rotate-ccw", tabler: "rotate", ph: "arrow-counter-clockwise", solar: "restart", carbon: "reset", mingcute: "back-2" },
  brain: { lucide: "brain", tabler: "brain", ph: "brain", solar: "lightbulb-bolt", carbon: "machine-learning", mingcute: "bulb" },
  shield: { lucide: "shield-check", tabler: "shield-check", ph: "shield-check", solar: "shield-check", carbon: "security", mingcute: "shield" },
  chip: { lucide: "cpu", tabler: "cpu", ph: "cpu", solar: "cpu", carbon: "chip", mingcute: "chip" },
  globe: { lucide: "globe", tabler: "world", ph: "globe", solar: "global", carbon: "earth", mingcute: "world-2" },
  sparkle: { lucide: "sparkles", tabler: "sparkles", ph: "sparkle", solar: "magic-stick-3", carbon: "ai-generate", mingcute: "sparkles" },
  play: { lucide: "play", tabler: "player-play", ph: "play", solar: "play", carbon: "play", mingcute: "play" },
  code: { lucide: "code", tabler: "code", ph: "code", solar: "code", carbon: "code", mingcute: "code" },
  activity: { lucide: "activity", tabler: "activity", ph: "pulse", solar: "graph-up", carbon: "activity", mingcute: "pulse" },
  gauge: { lucide: "gauge", tabler: "gauge", ph: "gauge", solar: "speedometer-middle", carbon: "dashboard", mingcute: "dashboard-2" },
  bolt: { lucide: "zap", tabler: "bolt", ph: "lightning", solar: "bolt", carbon: "flash", mingcute: "flash" },
  side: { lucide: "messages-square", tabler: "messages", ph: "chats-circle", solar: "chat-round-line", carbon: "chat", mingcute: "chat-3" },
  tasks: { lucide: "list-checks", tabler: "list-check", ph: "list-checks", solar: "checklist-minimalistic", carbon: "task", mingcute: "task-2" },
  changes: { lucide: "file-diff", tabler: "file-diff", ph: "git-diff", solar: "document-medicine", carbon: "compare", mingcute: "git-compare" },
  terminal: { lucide: "terminal", tabler: "terminal-2", ph: "terminal-window", solar: "programming", carbon: "terminal", mingcute: "terminal-box" },
  sun: { lucide: "sun", tabler: "sun", ph: "sun", solar: "sun", carbon: "sun", mingcute: "sun" },
  moon: { lucide: "moon", tabler: "moon", ph: "moon", solar: "moon", carbon: "moon", mingcute: "moon" },
  palette: { lucide: "palette", tabler: "palette", ph: "palette", solar: "pallete-2", carbon: "color-palette", mingcute: "palette" },
  link: { lucide: "link", tabler: "link", ph: "link", solar: "link", carbon: "link", mingcute: "link" },
  history: { lucide: "history", tabler: "history", ph: "clock-counter-clockwise", solar: "history", carbon: "recently-viewed", mingcute: "history" },
  user: { lucide: "user", tabler: "user", ph: "user", solar: "user", carbon: "user", mingcute: "user-3" },
  help: { lucide: "circle-help", tabler: "help-circle", ph: "question", solar: "question-circle", carbon: "help", mingcute: "question" },
  store: { lucide: "store", tabler: "building-store", ph: "storefront", solar: "shop", carbon: "shopping-catalog", mingcute: "store" },
  server: { lucide: "server", tabler: "server", ph: "hard-drives", solar: "server", carbon: "server-proxy", mingcute: "server" },
  memory: { lucide: "memory-stick", tabler: "device-sd-card", ph: "memory", solar: "ssd-square", carbon: "chip", mingcute: "chip" },
  layers: { lucide: "layers", tabler: "stack-2", ph: "stack", solar: "layers", carbon: "layers", mingcute: "layers" },
  grid: { lucide: "layout-grid", tabler: "layout-grid", ph: "squares-four", solar: "widget", carbon: "grid", mingcute: "grid" },
  list: { lucide: "list", tabler: "list", ph: "list", solar: "list", carbon: "list", mingcute: "list-check" },
  eye: { lucide: "eye", tabler: "eye", ph: "eye", solar: "eye", carbon: "view", mingcute: "eye-2" },
  thumbs: { lucide: "thumbs-up", tabler: "thumb-up", ph: "thumbs-up", solar: "like", carbon: "thumbs-up", mingcute: "thumb-up" },
  print: { lucide: "printer", tabler: "printer", ph: "printer", solar: "printer", carbon: "printer", mingcute: "print" },
  mail: { lucide: "mail", tabler: "mail", ph: "envelope", solar: "letter", carbon: "email", mingcute: "mail" },
  wand: { lucide: "wand-sparkles", tabler: "wand", ph: "magic-wand", solar: "magic-stick", carbon: "magic-wand", mingcute: "magic-2" },
  keyboard: { lucide: "keyboard", tabler: "keyboard", ph: "keyboard", solar: "keyboard", carbon: "keyboard", mingcute: "keyboard" },
  book: { lucide: "book-open", tabler: "book", ph: "book-open", solar: "book", carbon: "book", mingcute: "book-2" },
  calendar: { lucide: "calendar", tabler: "calendar", ph: "calendar-blank", solar: "calendar", carbon: "calendar", mingcute: "calendar" },
  toggle: { lucide: "toggle-right", tabler: "toggle-right", ph: "toggle-right", solar: "toggle", carbon: "toggle", mingcute: "toggle-right" },
};

// styles: family + suffix rule
const STYLES = {
  lucide: { fam: "lucide", name: (n) => n, line: true },
  tabler: { fam: "tabler", name: (n) => n, line: true },
  ph: { fam: "ph", name: (n) => n },
  "ph-bold": { fam: "ph", name: (n) => `${n}-bold` },
  "ph-fill": { fam: "ph", name: (n) => `${n}-fill` },
  "ph-duotone": { fam: "ph", name: (n) => `${n}-duotone` },
  "solar-linear": { fam: "solar", name: (n) => `${n}-linear` },
  "solar-bold": { fam: "solar", name: (n) => `${n}-bold` },
  "solar-duotone": { fam: "solar", name: (n) => `${n}-bold-duotone` },
  carbon: { fam: "carbon", name: (n) => n },
  "mingcute-line": { fam: "mingcute", name: (n) => `${n}-line` },
  "mingcute-fill": { fam: "mingcute", name: (n) => `${n}-fill` },
};

fs.mkdirSync(OUT, { recursive: true });
const families = {};
const missing = [];
for (const [style, def] of Object.entries(STYLES)) {
  const data = (families[def.fam] ||= load(def.fam));
  const W = data.width || 24, H = data.height || 24;
  const out = {};
  for (const [sem, m] of Object.entries(N)) {
    const cands = [].concat(m[def.fam] || []);
    let hit = null;
    for (const c of cands) {
      for (const nm of [def.name(c), c]) {
        const real = data.icons[nm] ? nm : data.aliases?.[nm]?.parent && data.icons[data.aliases[nm].parent] ? data.aliases[nm].parent : null;
        if (real) { hit = data.icons[real]; break; }
      }
      if (hit) break;
    }
    if (!hit) { missing.push(`${style}:${sem}`); continue; }
    let body = hit.body;
    if (def.line) body = body.replace(/ stroke-width="2"/g, ""); // stroke width comes from CSS (--icon-stroke)
    out[sem] = [body, hit.width || W, hit.height || H];
  }
  fs.writeFileSync(path.join(OUT, `${style}.json`), JSON.stringify(out));
}
console.log(`icons: ${Object.keys(STYLES).length} styles × ${Object.keys(N).length} names`);
if (missing.length) console.log("missing (falls back to lucide):", missing.join(" "));
