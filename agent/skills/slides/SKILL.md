---
name: slides
description: Make slide decks (Marp markdown → HTML preview, PDF, PowerPoint .pptx, or Google Slides). Load before making any presentation.
---

# Slides with Marp

1. Write `~/Qwen/slides/<name>/deck.md`:
```markdown
---
marp: true
theme: qwen
class: ocean
paginate: true
---
<!-- _class: title ocean -->
# Title of the talk
Subtitle · Name · Date

---
# One idea per slide
- 3–5 short bullets, no paragraphs
- Figures beat text: ![w:520](figure.svg)

<!-- Speaker notes go in HTML comments like this one. -->

---
<!-- _class: split -->
# Left text, right figure
<div>

- Point one
- Point two
</div>
<div>

![](diagram.svg)
</div>
```
2. Figures: make SVGs next to the deck (load the `figures` skill). Math works: `$E=mc^2$`.
3. Render (the theme file ships with this skill):
   - Preview: `marp --theme-set ~/.qwen-desk/claude/skills/slides/qwen.css --html --allow-local-files deck.md -o deck.html` then `open_preview` deck.html
   - PDF: same with `--pdf -o deck.pdf`; PowerPoint: `--pptx -o deck.pptx` (add `--pptx-editable` for editable text boxes; needs LibreOffice, so usually skip)
4. Check: render the PDF and `look_at` it (first page), or `pdftoppm -png -r 50 deck.pdf /tmp/p` and look at a few pages. Fix overflowing text (split slides) before sharing.
5. Google Slides (only if asked, needs `gws auth`): `gws drive +upload deck.pptx` then convert, or `gws drive files create --json '{"name":"Deck","mimeType":"application/vnd.google-apps.presentation"}' --upload deck.pptx`.

Palette: pick the `class:` that fits the topic and audience, not the app's colors: paper (warm neutral, default), ocean (science, geography, water), forest (biology, ecology), slate (tech, math, business), sunset (history, arts, energy), plum (literature, psychology), midnight (dark, for dramatic or space topics), clinical (anatomy and medicine: arteries red, veins blue). Repeat it on title slides (`<!-- _class: title ocean -->`). Make figures inside the deck use the same palette, then check the rendered slides with look_at.

Design rules: ≤ 6 bullets and ≤ 40 words per slide, big figures, consistent titles, one accent color, section-divider slides (`<!-- _class: title -->`) for long decks.
