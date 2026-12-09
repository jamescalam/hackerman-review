#!/usr/bin/env node
// Fill page.html from a review.json, as page.md describes. Node's standard library only.
//
//   node assets/fill.mjs review.json -o <folder>/index.html
import { readFileSync, writeFileSync } from "node:fs";

// Every match, as text: never a regex, never `$&`-style replacement patterns.
const rep = (s, a, b) => s.split(a).join(b);
const repOnce = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? s : s.slice(0, i) + b + s.slice(i + a.length); };
const sub = (s, re, b) => s.replace(re, () => b);
// { too, so text holding "{{" is never taken for a slot
const E = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#x27;").replace(/{/g, "&#123;");
const N = (n) => Number(n).toLocaleString("en-US");
const ORDER = { issue: 1, question: 2, suggestion: 3, nit: 4, praise: 5 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const some = (x) => (Array.isArray(x) ? x.length > 0 : !!x && (typeof x !== "object" || Object.keys(x).length > 0));
const by = (key) => (a, b) => { const [x, y] = [key(a), key(b)]; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };
const stripNum = (s) => s.replace(/^\s*\d+[.)]?\s+/, "");
const die = (msg) => { process.stderr.write(msg + "\n"); process.exit(1); };
// A COPY block of `text`: { at, end, tpl }. A list fills it, one copy per item.
const block = (text, name) => {
  const m = text.match(new RegExp(`<!-- COPY ${name}:.*?-->\\n(.*?)\\s*<!-- END ${name} -->`, "s"));
  if (!m) die(`page.html has no COPY ${name} block`);
  return { at: m.index, end: m.index + m[0].length, tpl: m[1] };
};
const fillIn = (text, name, items, render) => {
  const b = block(text, name);
  return text.slice(0, b.at) + items.map((it, i) => render(b.tpl, it, i)).join("\n") + text.slice(b.end);
};

const args = process.argv.slice(2);
let reviewPath, out;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "-o" || args[i] === "--out") out = args[++i];
  else if (args[i].startsWith("--out=")) out = args[i].slice(6);
  else if (args[i] === "-h" || args[i] === "--help") { console.log("usage: fill.mjs review.json -o OUT"); process.exit(0); }
  else reviewPath = args[i];
}
if (!reviewPath || !out) die("usage: fill.mjs review.json -o OUT");

const r = JSON.parse(readFileSync(reviewPath, "utf8"));
const links = [r.pr.url, r.github_review_url, ...r.findings.map((f) => f.github_url)];
const bad = links.filter((u) => u && !String(u).startsWith("https://github.com/"));
if (bad.length) die(`fill.mjs: links must start with https://github.com/ (validate review.json first): ${JSON.stringify(bad)}`);
let page = readFileSync(new URL("../page.html", import.meta.url), "utf8");
// The choice block, written once in the finding card; each item that needs you gets one where page.html says CHOICE.
const cb = block(page, "choice"), CHOICE = cb.tpl;
page = page.slice(0, cb.at) + "<!-- CHOICE -->" + page.slice(cb.end);
const decisions = r.decisions || {};
// A call settled by a comment counts as a tap on it (rule 8): an answer's settles goes into decisions.
for (const a of r.answers || []) if (a.settles && !decisions[a.settles.item]) decisions[a.settles.item] = a.settles.decision;
const byComment = new Set([...(r.decided_by_comment || []), ...(r.answers || []).filter((a) => a.settles).map((a) => a.settles.item)]);
const choice = (c, id) => {
  if (!c) return "";
  if (c.does.length !== c.options.length) die(`choices of ${id}: does needs one line per option`);
  const d = decisions[id];
  let t = fillIn(CHOICE, "option", c.options, (x, o, i) => rep(rep(i === c.pick ? x : rep(x, 'class="opt pick"', 'class="opt"'), "{{text}}", E(o)), "{{does}}", E(c.does[i])));
  t = rep(rep(rep(t, "{{cid}}", E(id)), "{{question}}", E(c.question)), "{{why}}", E(c.why));
  if (!d) return sub(t, /\s*<!-- decisions\[cid\] set: -->.*?<\/p>/, "");
  const m = `aria-pressed="false">${E(d)}<small>`;
  t = t.includes(m) ? rep(t, m, `aria-pressed="true">${E(d)}<small>`) : rep(t, 'aria-pressed="false">Your own…', 'aria-pressed="true">Your own…');
  t = rep(t, "{{by comment}}", byComment.has(id) ? " by comment" : "");
  return rep(rep(t, "<!-- decisions[cid] set: -->", ""), "{{decision}}", E(d));
};
const { pr, run, numbers: num } = r;
const head7 = pr.head_sha.slice(0, 7);
const build = r.kind === "build";
if (build && !r.build_map) die("kind build needs build_map (rule 6)");
if (!build && !pr.number) die("kind pr needs pr.number");
// What the page and every say line call the change: org/app#881 at 3f9c2ab, or org/app at 1a2b3c4..3f9c2ab for a build.
// A build's hashes stay out of the first screen (code names): they live in the say lines, the link's title and How it ran.
const subject = build ? `${pr.repo}, a build` : `${pr.repo}#${pr.number}`;
const ref = build ? `${pr.repo} at ${pr.base_sha.slice(0, 7)}..${head7}` : `${pr.repo}#${pr.number} at ${head7}`;
// The day as written in run.at, in its own offset, as "7 Dec 2026".
const [, yy, mm, dd] = run.at.match(/^(\d{4})-(\d{2})-(\d{2})/);
const when = `${Number(dd)} ${MONTHS[Number(mm) - 1]} ${yy}`;

const diffs = [...r.key_diffs].sort(by((d) => [!d.needs_you]));
const parts = [...new Set(diffs.map((d) => d.part))];
const grouped = diffs.length >= 5 && parts.length >= 2;
const fs = [...r.findings].sort(by((f) => [!f.blocking, ORDER[f.label] ?? 9]));

// The lines a patch shows, by side: a finding on one of them sits inside that key diff.
const shown = (patch) => {
  const right = new Set(), left = new Set();
  let o = 0, n = 0, hunk = false;
  for (const line of patch.split("\n")) {
    const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (m) { o = +m[1]; n = +m[2]; hunk = true; continue; }
    if (!hunk || line.startsWith("\\")) continue;
    if (line[0] === "+") right.add(n++);
    else if (line[0] === "-") left.add(o++);
    else { right.add(n++); left.add(o++); }
  }
  return { RIGHT: right, LEFT: left };
};
const inlineOf = new Map(); // finding id → key diff id, the first diff on the page that shows its line
const inDiff = new Map(diffs.map((d) => [d.id, []]));
for (const d of diffs) {
  const lines = shown(d.patch);
  for (const f of fs) {
    if (inlineOf.has(f.id) || f.path !== d.path || !f.line || !lines[f.side === "LEFT" ? "LEFT" : "RIGHT"].has(f.line)) continue;
    inlineOf.set(f.id, d.id);
    inDiff.get(d.id).push(f);
  }
}

// One finding, as a card in the list or a review comment inside its diff (the same words either way).
const fnd = (tpl, f) => {
  let t = rep(rep(tpl, "find-{{id}}", "find-" + E(f.id)), "find-{{fid}}", "find-" + E(f.id));
  if (!f.blocking) {
    t = rep(rep(t, ' is-block"', '"'), '<span class="tag you">Needs you</span>', "");
  }
  t = rep(t, "<!-- CHOICE -->", f.blocking ? choice(f.choices, f.id) : "");
  t = rep(t, "{{label}}", E(f.label));
  t = rep(t, "{{path}}:{{line}}", f.path ? E(f.path) + (f.line ? `:${f.line}` : "") : "Whole PR");
  if (f.side === "LEFT") t = rep(t, 'data-line="', 'data-side="LEFT" data-line="');
  t = rep(t, "{{line}}", E(f.line));
  t = rep(t, "{{body}}", E(f.body));
  t = f.rule ? rep(t, "{{rule}}", E(f.rule)) : rep(t, "{{rule}} · ", "");
  t = rep(t, "{{found_by}}", E((some(f.found_by) ? f.found_by : [f.source]).join(" and ")));
  const gh = '<a href="{{github_url}}">Comment on GitHub ↗</a>';
  if (f.github_url) t = rep(t, "{{github_url}}", E(f.github_url));
  else if (!f.in_diff && r.github_review_url) t = rep(t, gh, `<a href="${E(r.github_review_url)}">In the review's summary ↗</a>`);
  else t = rep(t, gh, "<span>Not on GitHub yet</span>");
  if (f.blocking) return t;
  // A finding that doesn't need you shows its first sentence; a tap opens the rest, who found it and its link.
  const [, first, more] = f.body.match(/^(.+?[.?!])\s+([A-Z0-9"“(`].*)$/s) || [, f.body, ""];
  const meta = t.match(/\s*<div class="f-meta">.*?<\/div>/s)[0];
  t = rep(t, meta, "");
  return rep(t, `<p class="f-body">${E(f.body)}</p>`, `<details class="f-more"><summary class="f-body">${E(first)} <span>more ›</span></summary>` +
    (more ? `<p class="f-body">${E(more)}</p>` : "") + meta + "</details>");
};

// The file map: the files this review points at (a key diff or a finding), else the biggest.
const files = r.files.map((f) => ({ ...f, size: f.added + f.removed }));
const pointed = files.filter((f) => diffs.some((d) => d.path === f.path) || fs.some((x) => x.path === f.path))
  .sort(by((f) => [f.path]));
const bySize = by((f) => [-f.size, f.path]);
const mapShown = pointed.length ? pointed : [...files].sort(bySize).slice(0, 8);
const mapRest = files.filter((f) => !mapShown.includes(f)).sort(bySize);
const mapRow = (tpl, f) => {
  const cut = f.path.lastIndexOf("/");
  let t = cut < 0 ? rep(tpl, '<span class="dir">{{dir}}/</span>', "") : rep(tpl, "{{dir}}", E(f.path.slice(0, cut)));
  t = rep(t, "{{name}}", E(f.path.slice(cut + 1)));
  const blk = fs.filter((x) => x.path === f.path && x.blocking), oth = fs.filter((x) => x.path === f.path && !x.blocking);
  const kd = diffs.find((d) => d.path === f.path);
  t = blk.length ? rep(rep(t, "{{first blocking id}}", E(blk[0].id)), "{{n}} need you", `${blk.length} need${blk.length > 1 ? "" : "s"} you`)
    : rep(t, '<a class="mk you" href="#find-{{first blocking id}}">{{n}} need you</a>', "");
  t = oth.length ? rep(rep(t, "{{first other id}}", E(oth[0].id)), "{{n}} findings", `${oth.length} finding${oth.length > 1 ? "s" : ""}`)
    : rep(t, '<a class="mk" href="#find-{{first other id}}">{{n}} findings</a>', "");
  t = kd ? rep(t, "{{first key diff id}}", E(kd.id)) : rep(t, '<a class="mk kd" href="#diff-{{first key diff id}}">Change ↓</a>', "");
  t = rep(rep(t, "{{added, 1,234}}", N(f.added)), "{{removed, 1,234}}", N(f.removed));
  return rep(rep(t, "{{added}}", String(f.added)), "{{removed}}", String(f.removed));
};
{
  const b = block(page, "map-file");
  const row = b.tpl;
  page = page.slice(0, b.at) + mapShown.map((f) => mapRow(row, f)).join("\n") + page.slice(b.end);
  if (mapRest.length) {
    page = rep(page, '{{n}} more files</summary>\n      <ul class="files"></ul>',
      `${mapRest.length} more files</summary>\n      <ul class="files">\n` + mapRest.map((f) => mapRow(row, f)).join("\n") + "\n      </ul>");
  } else {
    page = sub(page, /\s*<!-- More files than shown.*?<\/details>/s, "");
  }
  const caption = pointed.length ? `the ${pointed.length} file${pointed.length > 1 ? "s" : ""} this review points at, of ${files.length}`
    : files.length > mapShown.length ? `the ${mapShown.length} with the most lines changed, of ${files.length}` : `all ${files.length} file${files.length > 1 ? "s" : ""}`;
  page = rep(page, "{{map caption}}", E(caption));
}

// Key diffs: title, context, the patch, its findings under their lines, its notes pinned to theirs.
const kd = (tpl, d) => {
  let t = fillIn(tpl, "inline-finding", inDiff.get(d.id), (x, f) => fnd(x, f));
  t = fillIn(t, "note", d.notes, (x, note, i) => {
    let li = rep(rep(x, "note-{{id}}-{{n}}", `note-${E(d.id)}-${i + 1}`), "{{text}}", E(stripNum(note.text)));
    if (note.line == null) return rep(li, ' data-line="{{line}}"', "");
    if (note.side === "LEFT") li = rep(li, 'data-line="', 'data-side="LEFT" data-line="');
    return rep(li, "{{line}}", E(note.line));
  });
  t = some(d.notes) ? rep(t, "{{notes, count}}", d.notes.length > 1 ? `${d.notes.length} notes` : "A note")
    : sub(t, /\s*<details class="kd-nf">.*?<\/details>/s, "");
  t = rep(t, "diff-{{id}}", "diff-" + E(d.id));
  t = d.needs_you ? rep(t, "{{title}}", E(d.title))
    : rep(rep(rep(t, '<article class="kd-a"', '<details class="kd-a"'), "</article>", "</details>"),
      '<h3>{{title}} <span class="tag you">Needs you</span></h3>', `<summary><h3>${E(d.title)}</h3><small>the problem and the code ›</small></summary>`);
  t = sub(t, /<!-- CHOICE:.*?-->/s, d.needs_you ? choice(d.choices, d.id) : "");
  // a line back to each choice made in this code (rule 4)
  t = sub(t, /<!-- WHY:.*?-->/s, (r.tradeoffs || []).filter((x) => x.diff === d.id)
    .map((x) => `<p class="kd-why"><a href="#why-${E(x.id)}">Why not ${E(x.not_that)}? ↑</a></p>`).join(""));
  t = rep(t, "{{context}}", E(d.context));
  t = rep(t, "{{path}}", E(d.path));
  t = rep(t, "{{patch}}", E(d.patch.replace(/^\n+|\n+$/g, "")));
  return sub(t, /\s*<!--.*?-->/gs, "");
};

{
  const ph = block(page, "part-heading");
  page = page.slice(0, ph.at) + page.slice(ph.end);
  const ordered = grouped
    ? [...parts].sort(by((p) => [!diffs.some((d) => d.needs_you && d.part === p)]))
      .flatMap((p) => [["h", p], ...diffs.filter((d) => d.part === p).map((d) => ["d", d])])
    : diffs.map((d) => ["d", d]);
  const b = block(page, "key-diff");
  page = page.slice(0, b.at) + ordered.map(([k, x]) => (k === "d" ? kd(b.tpl, x) : rep(ph.tpl, "{{part}}", E(x)))).join("\n") + page.slice(b.end);
}

// End to end: lanes, then each step with the arrow in from the one before it.
{
  const { lanes, steps, links } = r.flow;
  const L = (s) => { const i = lanes.indexOf(s.lane); if (i < 0) die(`flow: step "${s.name}" has lane "${s.lane}", not one of flow.lanes`); return i + 1; };
  for (const k of links) if (k.to !== k.from + 1 || k.to > steps.length) die(`flow: link ${k.from}→${k.to} must join a step to the next`);
  page = fillIn(page, "flow-lane", lanes, (t, s, i) => rep(rep(t, "{{l}}", String(i + 1)), "{{lane}}", E(s)));
  page = rep(rep(page, "--lanes:{{lanes}}", `--lanes:${lanes.length}`), "--rows:{{rows}}", `--rows:${2 * steps.length - 1}`);
  page = fillIn(page, "flow-step", steps, (tpl, s, i) => {
    const [hop, step] = tpl.split(/\n\s*(?=<li class="step)/);
    const n = i + 1, l = L(s), p = i && L(steps[i - 1]);
    let h = "";
    if (i) {
      const label = links.find((k) => k.to === n)?.label;
      h = rep(rep(rep(rep(hop, "--s:{{s}}", `--s:${Math.min(p, l)}`), "--e:{{e}}", `--e:${Math.max(p, l) + 1}`), "--n:{{m}}", `--n:${Math.abs(p - l) + 1}`), "--r:{{r-1}}", `--r:${2 * n - 1}`);
      h = rep(h, "hop ltr", `hop ${p === l ? "down" : p < l ? "ltr" : "rtl"}`);
      h = label ? rep(h, "{{label}}", E(label)) : rep(rep(h, "<b>{{label}}</b>", ""), 'class="hop', 'aria-hidden="true" class="hop');
      h = rep(h, "{{l}}", String(l)) + "\n    ";
    }
    let t = rep(rep(rep(step, "--r:{{r}}", `--r:${2 * n}`), "{{l}}", String(l)), "{{n}}", String(n));
    t = rep(rep(rep(t, "{{lane}}", E(s.lane)), "{{name}}", E(s.name)), "{{does}}", E(s.does));
    t = s.stops ? rep(t, "{{stops}}", E(s.stops)) : sub(t, /\s*<span class="stop">.*?<\/span>/, "");
    if (!s.where.length) return h + sub(rep(t, "step chg", "step"), /\s*<span class="where">.*?<!-- END flow-pill -->\s*<\/span>/s, "");
    return h + fillIn(t, "flow-pill", s.where, (x, w) => {
      const d = diffs.find((k) => k.path === w), f = E(w.slice(w.lastIndexOf("/") + 1));
      return d ? rep(rep(rep(x, "{{id}}", E(d.id)), "{{path}}", E(w)), "{{file}}", f) : `<span class="pill" title="${E(w)}">${f}</span>`;
    });
  });
  page = rep(page, "{{flow.title}}", E(r.flow.title));
}

const stds = [...r.standards].sort(by((s) => [s.result !== "flag"]));
page = fillIn(page, "standard", stds, (tpl, s, i) => {
  let t = rep(rep(rep(tpl, "{{n}}", String(i + 1)), "{{rule}}", E(s.rule)), "{{note}}", E(s.note));
  if (s.result === "pass") t = rep(t, '<span class="tag flag">⚑ flag</span>', '<span class="tag pass">✓ pass</span>');
  const where = s.path && s.line ? `<code>${E(s.path)}:${E(s.line)}</code>` : s.path ? `<code>${E(s.path)}</code>` : "Whole PR";
  return rep(t, "<code>{{path}}:{{line}}</code>", where);
});

// Findings: those inside a key diff as jump links, the rest as cards.
const inline = fs.filter((f) => inlineOf.has(f.id));
const rest = fs.filter((f) => !inlineOf.has(f.id));
if (inline.length) {
  page = fillIn(page, "jump", inline, (tpl, f) => {
    let t = rep(tpl, "find-{{id}}", "find-" + E(f.id));
    if (!f.blocking) t = rep(t, '<span class="tag you">Needs you</span>', "");
    return rep(rep(t, "{{label}}", E(f.label)), "{{path}}:{{line}}", E(f.path) + `:${f.line}`);
  });
  page = rep(page, "{{inline count}} of them", `${inline.length} of them`);
  page = sub(page, /\s*<!-- OPTIONAL: only when findings sit inside.*?-->/s, "");
  page = sub(page, /\s*<!-- END inline-list -->/, "");
} else {
  page = sub(page, /\s*<!-- OPTIONAL: only when findings sit inside.*?<!-- END inline-list -->/s, "");
}
const small = rest.filter((f) => ["suggestion", "nit", "praise"].includes(f.label) && !f.blocking);
const fold = small.length > 5;
const fb = block(page, "finding");
page = page.slice(0, fb.at) + rest.filter((f) => !(fold && small.includes(f))).map((f) => fnd(fb.tpl, f)).join("\n") + page.slice(fb.end);
if (fold) {
  page = rep(page, "{{n}} suggestions, nits and praise</summary>\n    <div class=\"findings\" role=\"list\"></div>",
    `${small.length} suggestions, nits and praise</summary>\n    <div class="findings" role="list">\n` + small.map((f) => fnd(fb.tpl, f)).join("\n") + "\n    </div>");
} else {
  page = sub(page, /\s*<!-- More than 5 suggestions.*?<\/details>/gs, "");
}

// where the two models differed
const dis = r.disagreements || [];
if (some(dis)) {
  page = fillIn(page, "disagreement", dis, (t, d) => rep(rep(rep(t, "{{finding}}", d.finding ? "Finding " + E(d.finding) : "A dropped finding"),
    "{{said}}", E(d.said)), "{{outcome}}", E(d.outcome)));
  page = rep(page, "{{disagreements, count}}", String(dis.length));
} else {
  page = sub(page, /\s*<!-- OPTIONAL: only when review.json has disagreements.*?<\/details>/gs, "");
}

// a proposed split
const sp = r.split;
if (some(sp)) {
  page = fillIn(page, "split-part", sp.parts, (t, s) => rep(rep(t, "{{title}}", E(s.title)), "{{paths}}", s.paths.map((x) => `<code>${E(x)}</code>`).join(", ")));
  page = rep(rep(page, "{{split.parts, count}}", String(sp.parts.length)), "{{split.why}}", E(sp.why));
  page = sub(page, /\s*<!-- OPTIONAL: only when review.json has split.*?-->/g, "");
} else {
  page = sub(page, /\s*<!-- OPTIONAL: only when review.json has split.*?<!-- END split -->/gs, "");
}

page = rep(page, "{{not_checked, count}}", some(r.not_checked) ? `${r.not_checked.length} thing${r.not_checked.length > 1 ? "s" : ""} it didn't check` : "Nothing left out");
page = fillIn(page, "not-checked", some(r.not_checked) ? r.not_checked : ["Nothing left out."], (t, s) => rep(t, "{{not_checked[i]}}", E(s)));

// ---- Hackerman's sections: answers, why this not that, pictures, the build map, words, the self-check ----
const pct = (x, max) => (max > 0 ? Math.round((1000 * x) / max) / 10 : 0);
const fmt = (x) => (Number.isInteger(x) ? N(x) : String(x));
// An OPTIONAL section, from "has <lead>;" to "END <end>": filled when keep, else deleted.
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const optional = (lead, end, keep, fill) => {
  const open = `\\s*<!-- OPTIONAL: only when review.json has ${rx(lead)};`;
  if (!keep) { page = sub(page, new RegExp(`${open}.*?<!-- END ${rx(end)} -->`, "s"), ""); return; }
  page = sub(page, new RegExp(`${open}.*?-->`, "s"), "");
  fill();
  page = sub(page, new RegExp(`\\s*<!-- END ${rx(end)} -->`), "");
};
const pics = new Map((r.pictures || []).map((p) => [p.id, p]));
const shownIn = new Map(); // picture id → answer id
for (const a of r.answers || []) for (const p of a.show || []) {
  if (!pics.has(p)) die(`answer ${a.id} shows ${p}, which is not in pictures`);
  shownIn.set(p, a.id);
}
const PB = block(page, "picture-bars"), PS = block(page, "picture-split");
const drawPic = (p) => {
  const head = (t) => rep(rep(rep(rep(rep(t, "{{id}}", E(p.id)), "{{title}}", E(p.title)), "{{why}}", E(p.why)), "{{scope}}", E(p.scope)), "{{source}}", E(p.source));
  if (p.kind === "bars") {
    if (!some(p.rows)) die(`picture ${p.id}: bars needs rows`);
    const max = Math.max(...p.rows.flatMap((x) => [x.before ?? 0, x.after]));
    const alt = p.rows.map((x) => `${x.label}: ${x.before != null ? `${fmt(x.before)} to ` : ""}${fmt(x.after)} ${p.unit}`).join("; ");
    let t = fillIn(head(PB.tpl), "brow", p.rows, (x, row) => {
      let y = rep(rep(x, "{{label}}", E(row.label)), "{{after w}}", String(pct(row.after, max)));
      y = row.before == null ? rep(rep(y, '<i class="before" style="--w:{{before w}}%"></i>', ""), "{{before}} → ", "")
        : rep(rep(y, "{{before w}}", String(pct(row.before, max))), "{{before}}", E(fmt(row.before)));
      return rep(rep(y, "{{after}}", E(fmt(row.after))), "{{unit}}", E(p.unit));
    });
    t = rep(rep(t, "{{before_label}}", E(p.before_label || "before")), "{{after_label}}", E(p.after_label || "after"));
    return rep(t, "{{alt}}", E(`${p.title}. ${alt}.`));
  }
  if (!some(p.tracks)) die(`picture ${p.id}: split needs tracks`);
  const totals = p.tracks.map((k) => k.parts.reduce((s, x) => s + x.value, 0)), max = Math.max(...totals);
  const alt = p.tracks.map((k, i) => `${k.label}: ${fmt(totals[i])} ${p.unit} (${k.parts.map((x) => `${x.label} ${fmt(x.value)}`).join(", ")})`).join("; ");
  let t = fillIn(head(PS.tpl), "key", p.tracks[0].parts, (x, part, k) => rep(rep(x, "{{k}}", String(k + 1)), "{{part}}", E(part.label)));
  t = fillIn(t, "trow", p.tracks, (x, k, i) => rep(rep(rep(rep(x, "{{label}}", E(k.label)), "{{total}}", E(fmt(totals[i]))), "{{unit}}", E(p.unit)),
    "{{segments}}", k.parts.map((part, j) => `<i style="--w:${pct(part.value, max)}%;--k:var(--c${j + 1})" title="${E(`${part.label}: ${fmt(part.value)} ${p.unit}`)}"></i>`).join("")));
  return rep(t, "{{alt}}", E(`${p.title}. ${alt}.`));
};
page = page.slice(0, PS.at) + page.slice(PS.end);
{
  const b = block(page, "picture-bars");
  const here = (r.pictures || []).filter((p) => !shownIn.has(p.id));
  page = page.slice(0, b.at) + here.map(drawPic).join("\n") + page.slice(b.end);
  optional("pictures not drawn in an answer", "pictures", here.length > 0, () => {});
}
const items = new Map([...r.key_diffs.map((d) => [d.id, "diff-" + d.id]), ...r.findings.map((f) => [f.id, "find-" + f.id]), ...(r.answers || []).map((a) => [a.id, "ans-" + a.id])]);
optional("answers", "answers", some(r.answers), () => {
  const ans = [...r.answers].sort(by((a) => [a.at])).reverse();
  page = fillIn(page, "answer", ans, (t, a) => {
    t = rep(rep(rep(t, "{{id}}", E(a.id)), "{{asked}}", E(a.asked)), "{{answer}}", E(a.answer));
    const [, y, m, dd] = a.at.match(/^(\d{4})-(\d{2})-(\d{2})/) || [];
    t = rep(rep(t, "{{at}}", E(a.at)), "{{at as 7 Dec}}", y ? `${Number(dd)} ${MONTHS[Number(m) - 1]}` : "");
    t = rep(t, "<!-- SHOW -->", (a.show || []).map((p) => drawPic(pics.get(p))).join("\n"));
    if (a.settles) {
      if (!items.has(a.settles.item)) die(`answer ${a.id} settles ${a.settles.item}, which is not on the page`);
      t = rep(rep(t, "{{settles.decision}}", E(a.settles.decision)), "{{settles.anchor}}", E(items.get(a.settles.item)));
    } else t = sub(t, /\s*<p class="settled">.*?<\/p>/, "");
    return rep(t, "<!-- CHOICE -->", a.choices ? choice(a.choices, a.id) : "");
  });
  page = rep(page, "{{answers, count}} of your questions", `${r.answers.length} of your question${r.answers.length > 1 ? "s" : ""}`);
});
optional("tradeoffs", "tradeoffs", some(r.tradeoffs), () => {
  page = fillIn(page, "tradeoff", r.tradeoffs, (t, x) => {
    t = rep(rep(rep(rep(t, "{{id}}", E(x.id)), "{{this}}", E(x.this)), "{{not_that}}", E(x.not_that)), "{{why_not}}", E(x.why_not));
    if (x.diff && !r.key_diffs.some((d) => d.id === x.diff)) die(`tradeoff ${x.id}: diff ${x.diff} is not a key diff`);
    return x.diff ? rep(t, "{{diff}}", E(x.diff)) : sub(t, /\s*<a class="see" href="#diff-\{\{diff\}\}">.*?<\/a>/, "");
  });
  page = rep(page, "{{tradeoffs, count}} choices", `${r.tradeoffs.length} choice${r.tradeoffs.length > 1 ? "s" : ""}`);
});
optional("build_map (kind build)", "build", !!r.build_map, () => {
  const bm = r.build_map;
  const areas = [...bm.areas].sort(by((a) => [-a.lines]));
  const max = Math.max(...areas.flatMap((a) => [a.lines, a.lines_before ?? 0]));
  page = fillIn(page, "area", areas, (t, a, i) => {
    t = rep(rep(rep(rep(t, "{{n}}", String(i + 1)), "{{name}}", E(a.name)), "{{means}}", E(a.means)), "{{could_shrink}}", E(a.could_shrink));
    t = rep(rep(t, "{{after w}}", String(pct(a.lines, max))), "{{lines, 1,234}}", N(a.lines));
    t = a.lines_before == null ? rep(rep(t, '<i class="before" style="--w:{{before w}}%"></i>', ""), "{{lines_before, 1,234}} → ", "")
      : rep(rep(t, "{{before w}}", String(pct(a.lines_before, max))), "{{lines_before, 1,234}}", N(a.lines_before));
    const tt = a.unit_tests + a.integration_tests;
    t = rep(rep(t, "{{unit}}", N(a.unit_tests)), "{{integration}}", N(a.integration_tests));
    return tt ? rep(rep(t, "{{u}}", String(pct(a.unit_tests, tt))), "{{g}}", String(pct(a.integration_tests, tt)))
      : sub(t, /<p class="tests">.*?<\/p>/, '<p class="tests"><span>Tests: none.</span></p>');
  });
  page = rep(rep(page, "{{build_map.title}}", E(bm.title)), "{{build_map.homes_title}}", E(bm.homes_title));
  const names = bm.homes.map((h) => new Set(h.layers.map((l) => l.name)));
  page = fillIn(page, "home", bm.homes, (t, h, i) => {
    // the layers first: their {{name}} isn't the home's
    t = fillIn(t, "layer", h.layers, (x, l) => {
      const same = names.some((s, j) => j !== i && s.has(l.name));
      return rep(rep(same ? rep(x, "<li>", '<li class="same">') : x, "{{name}}", E(l.name)), "{{does}}", E(l.does));
    });
    return rep(rep(t, "{{name}}", E(h.name)), "{{where}}", E(h.where));
  });
});
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
optional("terms", "words", some(r.terms), () => {
  page = fillIn(page, "term", r.terms, (t, x) => rep(rep(rep(rep(rep(t, "{{slug}}", slug(x.term)), "{{term}}", E(x.term)), "{{aka}}", E((x.aka || []).join("|"))),
    "{{means}}", E(x.means)), "{{basics}}", E(x.basics)));
  page = rep(page, "{{terms, count}} words", `${r.terms.length} word${r.terms.length > 1 ? "s" : ""}`);
  page = rep(page, "All {{terms, count}} words", `All ${r.terms.length} word${r.terms.length > 1 ? "s" : ""}`);
});
// The self-check (step 7): every item must point at something the page has.
{
  const has = (a) => a === "flow" || a === "story" || (a === "build" && !!r.build_map) || (a.startsWith("term:") && (r.terms || []).some((x) => x.term === a.slice(5)))
    || (r.tradeoffs || []).some((x) => x.id === a) || pics.has(a) || items.has(a);
  const anchor = (a) => a.startsWith("term:") ? "term-" + slug(a.slice(5)) : a === "flow" ? "flow" : a === "story" ? "story-h" : a === "build" ? "build"
    : a.startsWith("t") ? "why-" + a : a.startsWith("p") ? "pic-" + a : items.get(a);
  const what = (a) => a.startsWith("term:") ? `${a.slice(5)}, in words` : a.startsWith("t") ? "why this, not that" : a.startsWith("p") ? "a picture"
    : a.startsWith("a") ? "your answer" : a.startsWith("d") ? "the change" : a.startsWith("f") ? "the finding" : a;
  const bad = r.self_check.filter((c) => !has(c.answered_by));
  if (bad.length) die(`self_check: nothing on the page answers ${bad.map((c) => `${c.item} (${c.answered_by})`).join(", ")}`);
  for (const k of ["term", "number", "choice"]) {
    const kinds = { term: r.terms, number: r.pictures, choice: r.tradeoffs }[k];
    if (some(kinds) && !r.self_check.some((c) => c.kind === k)) die(`self_check has no ${k} item, but the page has ${k}s`);
  }
  page = fillIn(page, "check", r.self_check, (t, c) => rep(rep(rep(rep(t, "{{item}}", E(c.item)), "{{would_ask}}", E(c.would_ask)), "{{anchor}}", E(anchor(c.answered_by))), "{{answered_by}}", E(what(c.answered_by))));
}

// the verdict
const v = r.verdict;
const mergeWord = build ? "Accept" : "Merge";
// A PR that is already merged or closed can't be merged or held: its two buttons are a follow-up or fine as is.
const done = !build && r.pr.state !== "open";
if (done) {
  if (v === "hold") die(`verdict hold, but the pull request is ${r.pr.state}: say fix (a follow-up) or merge (fine as is)`);
  const btn = (say, text, pick) => `<button type="button"${pick ? ' class="pick"' : ""} data-ss-say="${say}" title="${say}">${text}</button>`;
  page = sub(page, /<div class="btns">.*?<\/div>/s, `<div class="btns">\n      ${btn("Follow up on {{ref}}", "Fix in a follow-up", v === "fix")}\n      ${btn("Fine as is: {{ref}}", "Fine as is", v === "merge")}\n    </div>`);
  page = rep(page, "Nothing is merged or sent until you tap.", `It's ${r.pr.state} already; nothing is opened or sent until you tap.`);
  page = rep(page, 'aria-label="Your decision on this pull request"', `aria-label="Your decision on this ${r.pr.state} pull request"`);
}
const label = done ? { merge: "✓ Fine as is", fix: "✎ Follow up" }[v] : { merge: `✓ ${mergeWord}`, fix: "✎ Send fixes", hold: "⏸ Hold" }[v];
page = rep(rep(page, 'class="decide v-merge"', `class="decide v-${v}"`), '<span class="verdict">✓ {{merge word}}</span>', `<span class="verdict">${label}</span>`);
page = rep(page, '<button type="button" class="pick" data-ss-say="Merge', '<button type="button" data-ss-say="Merge');
page = rep(page, 'data-ss-say="Merge {{ref}}" title="Merge {{ref}}">{{merge word}}', `data-ss-say="${mergeWord} {{ref}}" title="${mergeWord} {{ref}}">${mergeWord}`);
page = rep(page, '<button type="button" data-ss-say="Merge', `<button type="button" data-ss-say="${mergeWord}`);
const word = { merge: mergeWord, fix: "Send fixes", hold: "Hold" }[v];
if (!done) page = repOnce(page, `<button type="button" data-ss-say="${word} `, `<button type="button" class="pick" data-ss-say="${word} `);
// What needs a decision, in page order: decided ones count, the first open one is the link.
const asks = [...diffs.filter((d) => d.needs_you && d.choices).map((d) => ["diff-" + d.id, d.id]),
  ...fs.filter((f) => f.blocking && f.choices).map((f) => ["find-" + f.id, f.id]),
  ...(r.answers || []).filter((a) => a.choices).map((a) => ["ans-" + a.id, a.id])];
const open = asks.filter(([, id]) => !decisions[id]);
if (asks.length) {
  page = rep(rep(page, "{{decided}} of {{count}} decided", `${asks.length - open.length} of ${asks.length} decided`), "{{first open}}", E((open[0] || asks[0])[0]));
  page = sub(page, /\s*<!-- OPTIONAL: only when an item needs you.*?-->/s, "");
} else page = sub(rep(page, "{{first open}}", "findings"), /\s*<!-- OPTIONAL: only when an item needs you.*?<\/p>/s, "");
page = rep(page, "{{open}}", String(open.length));
if (open.length) page = rep(page, '<a class="kpi good"', '<a class="kpi bad"');

page = r.shout[1] ? rep(page, "{{shout.1}}", E(r.shout[1])) : rep(page, '<span class="sub">{{shout.1}}</span>', "");
if (!some(r.diagram)) page = sub(page, /\s*<!-- OPTIONAL: only when review.json has diagram.*?data-ss-id="diagram">.*?<\/div>\n  <\/div>/gs, "");
if (!run.since_sha) page = sub(page, /\s*<!-- since_sha set: -->.*?<\/li>/g, "");
if (!r.github_review_url) page = sub(page, /\s*<!-- github_review_url set: -->.*?<\/li>/g, "");
if (!run.posted_as) page = sub(page, /\s*<!-- posted_as set: -->.*?<\/li>/g, "");

const flags = stds.filter((s) => s.result === "flag").length;
const blocking = fs.filter((f) => f.blocking).length;
const simple = {
  "{{pr.repo}}": pr.repo, "{{pr.number}}": pr.number, "{{pr.url}}": pr.url, "{{pr.title}}": pr.title,
  "{{pr.base}}": pr.base, "{{pr.author}}": pr.author, "{{head7}}": head7, "{{headline}}": r.headline,
  "{{run.at}}": run.at, "{{run.at as 7 Dec 2026}}": when, "{{run.reviewer}}": run.reviewer,
  "{{run.models, joined}}": run.models.join(" and "), "{{run.since_sha, 7 characters}}": (run.since_sha || "").slice(0, 7),
  "{{github_review_url}}": r.github_review_url || "", "{{story}}": r.story, "{{run.posted_as}}": run.posted_as || "",
  "{{numbers.added, 1,234}}": N(num.added),
  "{{ref}}": ref, "{{subject}}": subject, "{{repo name}}": pr.repo.split("/").pop(), "{{ask}}": r.ask,
  "{{shout.0}}": r.shout[0], "{{change link}}": build ? "The commits on GitHub" : `The pull request, #${pr.number}`,
  "{{checks url}}": build ? pr.url : `${pr.url}/checks`, "{{change noun}}": build ? "Commits" : "Pull request", "{{range line}}": build ? `Commits ${pr.base_sha.slice(0, 7)}..${head7} on ${pr.base}` : `Head ${head7} on ${pr.base}`, "{{numbers.removed, 1,234}}": N(num.removed),
  "{{numbers.added}}": num.added, "{{numbers.removed}}": num.removed, "{{numbers.files}}": num.files,
"{{numbers.tests}}": num.tests || "not run", "{{numbers.ci}}": num.ci || "not run",
};
if (some(r.diagram)) {
  const { before, after } = r.diagram;
  Object.assign(simple, { "{{diagram.before}}": before, "{{diagram.after}}": after,
    "{{one sentence: before to after}}": `Before: ${rep(before, "\n", " ")}. After: ${rep(after, "\n", " ")}.` });
}
page = rep(page, "{{count}} changes to read", `${diffs.length} changes to read`);
page = rep(page, "{{flags}} of {{count}} standards", `${flags} of ${stds.length} standards`);
page = rep(page, "{{count}} findings, {{blocking}} need you", `${fs.length} findings, ${blocking} need you`);
for (const [k, val] of Object.entries(simple)) page = rep(page, k, E(val));
// The prompt's nav: only the sections the page has.
page = sub(page, /(<nav aria-label="Parts of this review">)(.*?)(<\/nav>)/s,
  page.match(/(<nav aria-label="Parts of this review">)(.*?)(<\/nav>)/s)[1] +
  [...page.match(/<nav aria-label="Parts of this review">(.*?)<\/nav>/s)[1].matchAll(/<a href="#([\w-]+)">[^<]*<\/a>/g)]
    .filter((m) => page.includes(`id="${m[1]}"`)).map((m) => m[0]).join(" ") + "</nav>");
// Rule 3: every word in terms shows in the prose, so the page can explain it where it first appears.
{
  const prose = page.replace(/<!--.*?-->/gs, "").replace(/<section data-ss-section="words".*?<\/section>/s, "")
    .replace(/<(h1|h2|h3|pre|script|style)[^>]*>.*?<\/\1>/gs, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
  const missing = (r.terms || []).filter((x) => ![x.term, ...(x.aka || [])].some((t) => new RegExp(`(^|[^\\w-])${rx(t)}(?![\\w-])`, "i").test(prose)));
  if (missing.length) die(`terms never used in the page's prose (use them, or drop them): ${missing.map((x) => x.term).join(", ")}`);
}
// A build has no pull request and posts nothing on GitHub: say so wherever the page would name one.
if (build) {
  for (const [a, b] of [['aria-label="Your decision on this pull request"', 'aria-label="Your decision on these commits"'],
    ["A pill names the file this pull request changes there", "A pill names the file these commits change there"],
    [", each on GitHub</h2>", ", on this page only</h2>"], ["Each links its comment on the pull request.", "A build posts nothing on GitHub."],
    ["<span>Not on GitHub yet</span>", "<span>On this page only</span>"], ['<div class="l">Checks on GitHub</div>', '<div class="l">Checks</div>']]) page = rep(page, a, b);
}
const left = page.replace(/<!--.*?-->/gs, "").match(/\{\{[^}]*\}\}/g);
if (left) die(`unfilled: ${JSON.stringify(left)}`);
writeFileSync(out, page);
console.log(`wrote ${out}: ${diffs.length} diffs (${inline.length} findings inside them), ${fs.length} findings (${blocking} need you), ${asks.length - open.length} of ${asks.length} decided, ${files.length} files (${mapShown.length} on the map), ${stds.length} standards`);
