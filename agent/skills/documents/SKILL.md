---
name: documents
description: Write and convert documents - reports, essays, study guides, lab write-ups as Word .docx, PDF (with math), or Google Docs; read PDFs/Word files. Load before producing or converting a document.
---

# Documents

Draft in markdown first (`~/Qwen/docs/<name>.md`), then convert:
- Word: `pandoc doc.md -o doc.docx` (add `--toc` for long docs; citations stay as links).
- PDF with good typography and math: `pandoc doc.md -o doc.pdf --pdf-engine=typst -V mainfont="New York" -V fontsize=11pt -V margin-x=2.2cm`.
- Math-heavy handouts or problem sets: write Typst directly (`doc.typ`, `$ integral_0^1 x^2 dif x $`) and `typst compile doc.typ`.
- Check: `look_at doc.pdf` (first page) and fix layout before sharing; `open_preview` the PDF.

Reading:
- PDF text: `pdftotext -layout file.pdf - | head -400` (page ranges: `-f 3 -l 5`); scanned PDFs: render pages with `pdftoppm -png -r 80` and `look_at` them.
- Word: `pandoc file.docx -t gfm | head -400`. PowerPoint: `unzip -p file.pptx 'ppt/slides/slide*.xml' | sed 's/<[^>]*>/ /g' | tr -s ' '`.

Google Docs (needs `gws auth status` to be logged in): upload converts automatically with
`gws drive files create --json '{"name":"Title","mimeType":"application/vnd.google-apps.document"}' --upload doc.docx`;
append text to an existing doc with `gws docs +write`; export one to markdown with
`gws drive files export --params '{"fileId":"<id>","mimeType":"text/markdown"}' --output doc.md`.

Writing rules: answer the assignment's actual prompt, clear headings, short paragraphs, define terms, cite sources you used as links or a reference list. Don't pad.
