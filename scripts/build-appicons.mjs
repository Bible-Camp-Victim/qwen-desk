// Builds the 12 app icons (one per design set) from the traced Qwen mark: web/public/appicons/<id>.svg + .png (512 px).
// Run: node scripts/build-appicons.mjs   (needs rsvg-convert for the PNGs)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const OUT = path.join(ROOT, "web/public/appicons");
fs.mkdirSync(OUT, { recursive: true });
const markSrc = fs.readFileSync(path.join(ROOT, "web/public/qwen-mark.svg"), "utf8");
const d = markSrc.match(/ d="([^"]+)"/)[1];
const SYMBOL = `<symbol id="q" viewBox="0 0 1624 1624"><g transform="translate(0,1624) scale(0.1,-0.1)"><path fill-rule="evenodd" d="${d}"/></g></symbol>`;
const SQ = `x="100" y="100" width="824" height="824" rx="185"`;
const lin = (id, a, b, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const lin3 = (id, a, b, c, x2 = 1, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
const SHEEN = `<linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="sq"><rect ${SQ}/></clipPath>`;
const sheen = (o = 1) => `<g clip-path="url(#sq)" opacity="${o}"><ellipse cx="512" cy="150" rx="620" ry="330" fill="url(#sheen)"/></g>`;
const rim = (c = "#fff", o = 0.35) => `<rect x="101.5" y="101.5" width="821" height="821" rx="183.5" fill="none" stroke="${c}" stroke-opacity="${o}" stroke-width="3"/>`;
const shadow = (c, o, dy = 12, sd = 18) => `<filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${sd}" flood-color="${c}" flood-opacity="${o}"/></filter>`;
const glow = (c, o, r = 230) => `<radialGradient id="glow"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
const mark = (fill, filter = true, size = 540) => { const o = (1024 - size) / 2; return `<use href="#q" x="${o}" y="${o - 6}" width="${size}" height="${size}" fill="${fill}"${filter ? ' filter="url(#sh)"' : ""}/>`; };
const outerShadow = `<filter id="os" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#000" flood-opacity=".22"/></filter>`;
const base = (fill) => `<rect ${SQ} fill="${fill}" filter="url(#os)"/>`;

const ICONS = {
  paper: null, // the original Paper icon (app/icon.svg)
  "clay-glass": `${lin("bg", "#ea946f", "#b54e2c")}${lin("m", "#ffffff", "#ffe9dc")}${shadow("#6d250f", 0.32)}
    ${base("url(#bg)")}${sheen()}${mark("url(#m)")}${rim("#fff", 0.4)}`,
  graphite: `${lin("bg", "#55555b", "#1b1b1e")}${lin("m", "#ffffff", "#c9d1e2")}${glow("#0a84ff", 0.35)}${shadow("#000", 0.45)}
    ${base("url(#bg)")}<circle cx="512" cy="512" r="300" fill="url(#glow)"/>${sheen(0.8)}${mark("url(#m)")}${rim("#fff", 0.18)}`,
  noir: `${lin("bg", "#0c0c14", "#000000")}${lin("m", "#9aa0ff", "#3b44f6", 1, 1)}${glow("#4f5bff", 0.55)}${shadow("#2a31c9", 0.6, 0, 26)}
    ${base("url(#bg)")}<circle cx="512" cy="520" r="330" fill="url(#glow)"/>${mark("url(#m)")}${sheen(0.25)}${rim("#fff", 0.14)}`,
  aurora: `<radialGradient id="a1" cx=".15" cy=".15" r=".7"><stop offset="0" stop-color="#b9c6ff"/><stop offset="1" stop-color="#b9c6ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="a2" cx=".9" cy=".1" r=".6"><stop offset="0" stop-color="#f7c6e6"/><stop offset="1" stop-color="#f7c6e6" stop-opacity="0"/></radialGradient>
    <radialGradient id="a3" cx=".85" cy=".95" r=".7"><stop offset="0" stop-color="#b6efe1"/><stop offset="1" stop-color="#b6efe1" stop-opacity="0"/></radialGradient>
    <radialGradient id="a4" cx=".1" cy="1" r=".6"><stop offset="0" stop-color="#ffdcb5"/><stop offset="1" stop-color="#ffdcb5" stop-opacity="0"/></radialGradient>
    ${lin("m", "#ffffff", "#eef0ff")}${shadow("#3c468c", 0.28)}
    ${base("#eef0f8")}<g clip-path="url(#sq)"><rect ${SQ} fill="url(#a1)"/><rect ${SQ} fill="url(#a2)"/><rect ${SQ} fill="url(#a3)"/><rect ${SQ} fill="url(#a4)"/></g>${sheen(0.7)}${mark("url(#m)")}${rim("#fff", 0.7)}`,
  studio: `<radialGradient id="bg" cx=".25" cy=".15" r="1"><stop offset="0" stop-color="#34343a"/><stop offset="1" stop-color="#141416"/></radialGradient>
    ${lin("m", "#ffb340", "#f2630c", 1, 1)}${shadow("#000", 0.5)}
    ${base("url(#bg)")}${mark("url(#m)")}${sheen(0.3)}${rim("#fff", 0.12)}`,
  midnight: `${lin("bg", "#12275a", "#050914")}${lin("m", "#9fd6ff", "#0a84ff", 1, 1)}${glow("#33b5ff", 0.45)}${shadow("#0a4fbf", 0.5, 0, 24)}
    ${base("url(#bg)")}<circle cx="512" cy="512" r="320" fill="url(#glow)"/>${mark("url(#m)")}${sheen(0.35)}${rim("#9fd6ff", 0.22)}`,
  blossom: `${lin("bg", "#ffd9ea", "#f29cc2")}${lin("m", "#ffffff", "#fff0f6")}${shadow("#b23a6d", 0.3)}
    ${base("url(#bg)")}${sheen(0.9)}${mark("url(#m)")}${rim("#fff", 0.55)}`,
  grove: `${lin("bg", "#3b7a56", "#163a28")}${lin("m", "#f7f2e3", "#dfe8c6")}${shadow("#0b2116", 0.45)}
    ${base("url(#bg)")}${sheen(0.5)}${mark("url(#m)")}${rim("#fff", 0.16)}`,
  tide: `${lin3("bg", "#2fd0d6", "#1795d8", "#0a4fd1")}${lin("m", "#ffffff", "#e3f4ff")}${shadow("#063a8a", 0.35)}
    ${base("url(#bg)")}${sheen()}${mark("url(#m)")}${rim("#fff", 0.4)}`,
  ink: `${shadow("#000", 0.12, 6, 10)}${base("#fbfbf8")}${mark("#111111")}<rect x="100.5" y="100.5" width="823" height="823" rx="184.5" fill="none" stroke="#dcdcd6" stroke-width="3"/>`,
  sunset: `${lin3("bg", "#ffc04d", "#ff5e62", "#b8338a")}${lin("m", "#ffffff", "#fff1e6")}${shadow("#7a1440", 0.35)}
    ${base("url(#bg)")}${sheen()}${mark("url(#m)")}${rim("#fff", 0.4)}`,
};

for (const [id, body] of Object.entries(ICONS)) {
  const svg = body == null ? fs.readFileSync(path.join(ROOT, "app/icon.svg"), "utf8")
    : `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 1024"><defs>${SYMBOL}${SHEEN}${outerShadow}</defs>${body}</svg>`;
  const f = path.join(OUT, `${id}.svg`);
  fs.writeFileSync(f, svg);
  execFileSync("rsvg-convert", ["-w", "512", "-h", "512", f, "-o", f.replace(/\.svg$/, ".png")]);
}
console.log(`app icons: ${Object.keys(ICONS).length} → ${OUT}`);
