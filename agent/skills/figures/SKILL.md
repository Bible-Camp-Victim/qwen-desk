---
name: figures
description: How to make professional figures - labeled anatomy/biology diagrams, science and process diagrams, math plots and geometry, charts - as SVG (default), interactive HTML, or mermaid. Load before any non-trivial figure.
---

# Making figures that look like a textbook, not clip art

## 1. Pick the format
| Need | Use |
|---|---|
| Labeled structure (organ, cell, neuron, apparatus), process, cycle, geometry | ```svg (inline) or an .svg file |
| Function graphs, data plots | Python (matplotlib) → .svg file, or ```svg with computed coordinates |
| Something to explore (sliders, hover, drag, step-through) | ```html widget (JSXGraph / plotly from cdn.jsdelivr.net, or plain SVG + JS) |
| Flowchart, sequence, timeline, mind map | ```mermaid |
| Data table / dashboard with stock charts | ```openui (load the openui skill) |

## 2. Start from real material for anything organic
Drawing organs, cells or anatomy from rectangles and circles looks wrong. Instead:
1. `commons_search` (e.g. "neuron diagram svg", "heart anatomy svg", "nephron") with `svg_only: true`. Prefer files by known diagram authors (LadyofHats, Mariana Ruiz, OpenStax, Servier Medical Art) — they are public domain or CC-BY/CC-BY-SA.
2. Download: `curl -sL -A 'QwenDesk/0.1' -o ~/Qwen/figures/src-heart.svg "<file url>"`.
3. Inspect it (`grep -c '<path' file`, `head -c 3000 file`), then reuse its shapes: keep the drawing groups, delete its text labels (`<text>` / `<tspan>` elements), and add your own clean labels. For a quiz, replace labels with numbered markers.
4. `icon_search` for small elements: healthicons (organs, medical), bioicons (cells, organelles, neurons, lab gear), lucide/tabler (UI and concept icons). Embed returned SVG as a nested `<svg x y width height viewBox>`.
5. Credit under the figure: "Based on <author>, <license>, Wikimedia Commons".

## 3. If you draw it yourself
- Canvas: `viewBox="0 0 800 500"` (wide) or `0 0 600 600`; no fixed width/height on the root so it scales.
- Shapes: `<path>` with cubic Béziers (`C`) for anything organic; taper membranes and processes; overlap parts the way they overlap in reality.
- Depth: one `linearGradient`/`radialGradient` per material (light top-left → darker bottom-right) and a soft shadow filter (`feDropShadow dx=0 dy=1 stdDeviation=1.5 flood-opacity=0.18`).
- Stroke: 1.5–2 px, a darker shade of the fill (not black). Line joins round.
- Palette: neutral background, 2–4 hues max. Conventional colors — artery #c0392b, vein #2e5c8a, nerve #e0b84a, muscle #c46a5a, bone #e8dcc4, fat #f2d68a, myelin #f4ecd8, cytoplasm #f6e3d1, nucleus #8e6bbf, water/blood plasma #a8d4e6. Outside anatomy, choose colors for the subject (chemistry: CPK colors; physics/math: a calm blue/teal family with one warm highlight; maps and data: color-blind-safe sequential or diverging scales; history/humanities: warm earth tones) instead of reusing the app's accent. Keep text contrast ≥ 4.5:1 and check the render with look_at.
- Labels: `font-family="-apple-system, Helvetica, sans-serif"`, 14 px (12 px minimum), dark gray #333 (or currentColor). Put labels OUTSIDE the drawing in tidy left/right columns, aligned, evenly spaced. Leader lines 1 px #666 from label to part, ending in a 2.5 px dot ON the part. Lines never cross each other or other labels.
- Title above (16–18 px, semibold), optional caption below in muted gray.
- Leave 24 px margins; nothing touches the edge.

### Pattern: labeled diagram skeleton
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 460" font-family="-apple-system, Helvetica, sans-serif">
  <defs>
    <radialGradient id="soma" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fbe3cf"/><stop offset="1" stop-color="#e9b896"/></radialGradient>
    <filter id="sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-opacity="0.18"/></filter>
  </defs>
  <text x="400" y="34" text-anchor="middle" font-size="18" font-weight="600" fill="#222">Multipolar neuron</text>
  <g filter="url(#sh)" stroke="#b9805e" stroke-width="1.6" stroke-linejoin="round">
    <!-- dendrites: tapered Bézier branches -->
    <path d="M300 230 C260 200 230 190 190 150 M300 230 C255 235 220 250 175 262 M300 230 C270 270 250 300 225 340" fill="none" stroke-width="5" stroke-linecap="round"/>
    <!-- soma -->
    <path d="M300 230 C300 190 345 175 372 195 C400 215 405 255 380 272 C352 292 300 275 300 230 Z" fill="url(#soma)"/>
    <!-- axon with myelin segments -->
    <path d="M400 238 L700 238" stroke-width="4" fill="none"/>
    <rect x="430" y="228" width="50" height="20" rx="10" fill="#f4ecd8" stroke="#c9b48a"/>
    <rect x="490" y="228" width="50" height="20" rx="10" fill="#f4ecd8" stroke="#c9b48a"/>
  </g>
  <!-- nucleus -->
  <circle cx="350" cy="232" r="14" fill="#8e6bbf" stroke="#6d4f99"/>
  <!-- label + leader line ending in a dot on the part -->
  <g font-size="14" fill="#333">
    <line x1="350" y1="232" x2="350" y2="390" stroke="#666" stroke-width="1"/><circle cx="350" cy="232" r="2.5" fill="#333"/>
    <text x="350" y="408" text-anchor="middle">Nucleus</text>
    <line x1="485" y1="238" x2="485" y2="120" stroke="#666" stroke-width="1"/><circle cx="485" cy="238" r="2.5" fill="#333"/>
    <text x="485" y="110" text-anchor="middle">Myelin sheath</text>
  </g>
</svg>
```
Grow this into the full structure: every part the user must know gets a label.

## 4. Math
- Plots must be exact: compute points with Python and write the path, or let matplotlib draw it:
  `python3 - <<'PY'` … `plt.savefig('/Users/<you>/Qwen/figures/f.svg', bbox_inches='tight', transparent=True)` (use `uv run --with matplotlib --with numpy python3 …` if numpy/matplotlib are missing).
- Style plots: thin light grid, axes through the origin when it helps, labeled curves (text near the curve, same color), key points marked and annotated (intercepts, extrema, asymptotes as dashed lines).
- Geometry/calculus intuition → interactive ```html with JSXGraph:
  `<script src="https://cdn.jsdelivr.net/npm/jsxgraph/distrib/jsxgraphcore.js"></script>` plus a `<div id="box" style="width:100%;height:380px">`, sliders for parameters, tangent lines, shaded areas (Riemann sums), unit circle animations.
- Equations in the explanation use KaTeX (`$...$`, `$$...$$`), not images.

## 5. Work fast: draft → look → fix
Don't plan every coordinate in your head. Pick a layout in a few lines, write the whole SVG to a file right away, `look_at` it, then fix what looks wrong (usually 1–2 rounds). Seeing the render beats long planning and is much faster.

## 6. Check before you show
Save larger figures to `~/Qwen/figures/<name>.svg`, then `look_at` the file. Fix: overlapping text, labels pointing at the wrong part, clipped edges, unreadable contrast, lopsided spacing. Then show it (```svg inline, or `open_preview` for big ones).

Outside Qwen Desk (Pi, Claude Code) there is no look_at/icon_search/commons_search tool: render with `rsvg-convert -w 1200 -b white f.svg -o /tmp/f.png` and read the PNG, find icons with `grep -ril <word> ~/.qwen-desk/assets/bioicons | head`, and search Commons with `curl -s 'https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srsearch=<words>'`.
