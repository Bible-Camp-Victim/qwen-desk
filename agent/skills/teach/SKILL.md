---
name: teach
description: Teaching and quizzing - lesson structure, interactive quiz cards (free response, multiple choice, label-the-diagram), grading and adapting. Load when the user wants to learn, study, review or be tested.
---

# Teach first, then quiz

## Lesson
1. Ask nothing up front unless the topic is unclear; use the user's files (slides, study guide, notes) when they gave any, and say when something goes beyond them ("general knowledge").
2. Teach in short sections: the idea in one or two sentences → a concrete example or worked problem → a figure (load the `figures` skill) → one-line takeaway. Math uses KaTeX.
3. Keep it organized and simple; build each section on the last. End with a 5–8 bullet summary.

## Quiz (after teaching, unless the user asks to skip ahead)
- One question per message, as a ```html card. Mostly application/scenario free-response; some multiple choice; label-the-diagram for structures.
- Never show the answer before they try. Validate non-empty input.
- After each answer: say right/partly/wrong, explain the miss in 1–3 sentences, then the next card. Track weak topics and revisit them. Finish with a score and the weak list.

### Free-response card
```html
<div class="card">
  <div class="meta">Question 2 of 6 · Synaptic transmission</div>
  <p class="q">A drug blocks voltage-gated Ca²⁺ channels in the axon terminal. What happens to neurotransmitter release, and why?</p>
  <textarea id="a" rows="4" placeholder="Your answer…"></textarea>
  <div class="row"><button id="s" class="primary">Submit</button><button id="idk">I don't know</button></div>
</div>
<style>
.card{border:1px solid var(--line);border-radius:14px;padding:16px;background:var(--panel)}
.meta{font-size:12px;color:var(--muted);margin-bottom:6px}.q{font:17px/1.5 var(--font-serif);margin:0 0 12px}
textarea{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--bg);color:var(--fg);font:15px var(--font-sans)}
.row{display:flex;gap:8px;margin-top:10px}button{border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:9px;padding:7px 14px;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
</style>
<script>
const a=document.getElementById('a');
document.getElementById('s').onclick=()=>{const v=a.value.trim();if(!v){a.focus();a.style.borderColor='var(--accent)';return}sendPrompt('Q2 answer: '+v)};
document.getElementById('idk').onclick=()=>sendPrompt("Q2: I don't know");
</script>
```

### Multiple choice card
Same shell; render options as buttons; clicking one calls `sendPrompt('Q3 answer: B — <option text>')`. Don't mark correctness in the widget; you grade in chat.

### Label-the-diagram card
Show the study figure first (labeled). For the test, reuse the same SVG with labels replaced by numbered markers, plus one input per number:
```html
<div class="card">
  <div class="meta">Label the neuron · 5 parts</div>
  <svg viewBox="0 0 800 420"><!-- same drawing; at each part: --><g><circle cx="350" cy="232" r="11" fill="var(--accent)"/><text x="350" y="237" text-anchor="middle" font-size="13" fill="#fff" font-weight="700">1</text></g></svg>
  <div class="grid"><label>1 <input data-n="1"></label><label>2 <input data-n="2"></label><!-- … --></div>
  <div class="row"><button id="s" class="primary">Check labels</button><button id="idk">Show me</button></div>
</div>
<style>.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin-top:10px}.grid label{display:flex;gap:6px;align-items:center;font-weight:600}.grid input{flex:1;border:1px solid var(--line);border-radius:8px;padding:6px 8px;background:var(--bg);color:var(--fg)}</style>
<script>
document.getElementById('s').onclick=()=>{const v=[...document.querySelectorAll('input[data-n]')].map(i=>i.dataset.n+'='+(i.value.trim()||'?')).join(', ');sendPrompt('Diagram labels: '+v)};
document.getElementById('idk').onclick=()=>sendPrompt('Show me the labeled diagram again');
</script>
```
(The CSS variables come from the app, so cards match light and dark mode. Keep the same `.card` styles in every card.)

## Flashcards for review
For quick drills, one ```html widget can hold a whole deck (flip on click, "Got it / Again" buttons that keep a local count), and send a summary with `sendPrompt` at the end.
