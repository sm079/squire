/** HTML templates, ported from the prototype. Pure functions of the state. */
import { dayNum, daysUntil, keyOfDayNum } from "../../shared/board.js";
import { TAG_COLORS, type Card, type Shown } from "../../shared/types.js";
import { CHECK, CHEV, GRIP, LOCK, PIN, UNLOCK, ARL, ARR } from "./icons.js";
import { S, doneDay, history, inScope, isDone, multi, nm, todayStats, vis, type Draft } from "./state.js";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const pad2 = (n: number) => String(n).padStart(2, "0");

export const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dd = (k: string) => new Date(dayNum(k) * 864e5);
export const fmt = (k: string | null) => {
  if (!k) return "";
  const d = dd(k);
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`;
};
const diff = (k: string) => daysUntil(k, S.today);
const cd = (c: Card) => {
  if (!c.date) return "";
  const n = diff(c.date);
  return n < 0 ? `${-n}D LATE` : n === 0 ? "TODAY" : `D-${n}`;
};

export interface Lane {
  id: Exclude<Shown, "done">;
  name: string;
  hint: string;
  c: string;
  auto?: boolean;
  empty: string;
}
export const LANES: Lane[] = [
  { id: "doing", name: "Doing", hint: "started", c: "var(--yel)", empty: "Nothing started. Press S on a card, or drag it here." },
  { id: "todo", name: "To do", hint: "in priority order", c: "var(--ink)", empty: "Nothing queued. Drag cards in from the backlog." },
  { id: "waiting", name: "Waiting", hint: "automatic · blocked or waiting", c: "var(--blue)", auto: true, empty: "Nothing is blocked." },
  { id: "backlog", name: "Backlog", hint: "not committed yet", c: "var(--soft)", empty: "Backlog is empty." },
];
export const AUTO = new Set<string>(LANES.filter((l) => l.auto).map((l) => l.id));
export const COLS = [{ id: "ov", name: "Overview" }, ...LANES.map((l) => ({ id: l.id, name: l.name })), { id: "done", name: "Done" }];

/** One-shot animation markers, cleared after each render. */
export const fx = {
  ready: new Set<string>(),
  entered: new Set<string>(),
  done: null as string | null,
  pin: null as string | null,
  sub: null as { id: string; i: number } | null,
};

/* ---------- tag markers ---------- */
const tagColor = (t: string) => S.tagById.get(t)?.color ?? "#5f646d";
/** Tags worth naming on a card: all of them with several tags in view, otherwise those other than the one shown. */
const shownTags = (c: Card) => (multi() ? c.tags : c.tags.filter((t) => !S.sel.has(t)));
const tagMarks = (c: Card) =>
  shownTags(c)
    .map((t) => `<span class="tg" style="--t:${tagColor(t)}"><i></i>${esc(S.tagById.get(t)?.name ?? t)}</span>`)
    .join("");
const dots = (c: Card) =>
  multi() && c.tags.length
    ? `<span class="minis">${c.tags.map((t) => `<i class="mini" style="--t:${tagColor(t)}"></i>`).join("")}</span>`
    : "";

/* ---------- card ---------- */
function waitParts(c: Card, joinOr: string) {
  const link = (x: string) => `<a data-act="goto" data-to="${esc(x)}">${esc(nm(x))}</a>`;
  return [
    ...S.rules.openGroups(c).map((g) => g.map(link).join(joinOr)),
    ...c.waitingOn.map((w) => `<span class="waitext">${esc(w.text)}</span>`),
  ];
}

function origin(c: Card) {
  const s = c.source;
  if (!s) return "";
  const bits = [`added by ${s.actor === "agent" ? "agent" : "you"}`];
  if (s.project) bits.push(`from ${esc(s.project)}`);
  if (s.label) bits.push(esc(s.label));
  return `<p class="origin">${bits.join(" · ")}</p>`;
}

export function cardHTML(c: Card) {
  const R = S.rules;
  const lt = R.isLate(c),
    nr = R.isNear(c),
    w = R.isWaiting(c),
    sub = c.steps,
    sd = sub.filter((s) => s.done).length,
    unb = R.dependents(c.id).length,
    nxt = sub.find((s) => !s.done),
    editing = S.draft?.id === c.id ? S.draft : null,
    open = S.expanded.has(c.id) || !!editing;
  const cls = ["card", lt && "late", open && "open", editing && "editing", fx.ready.has(c.id) && "unlocked", fx.entered.has(c.id) && "enter", S.fresh.has(c.id) && "fresh"]
    .filter(Boolean)
    .join(" ");
  const checkBacks = c.waitingOn.filter((x) => x.checkBack);
  const id = esc(c.id);
  return `<article class="${cls}" data-id="${id}" tabindex="0">
  <span class="grip" aria-hidden="true">${GRIP}</span>
  <button class="chk" data-act="done" aria-label="Complete: ${esc(c.title)}">${CHECK}</button>
  <h4 class="ttl"><span>${esc(c.title)}</span></h4>
  <div class="when">${c.date ? `<b class="${lt ? "late" : nr ? "near" : ""}">${cd(c)}</b><span>${fmt(c.date)}</span>` : '<span class="nodate">No date</span>'}<em>DONE</em></div>
  <div class="meta">${tagMarks(c)}${c.label ? `<span class="lbl">${esc(c.label)}</span>` : ""}${c.pinned ? `<span class="pin" title="Pinned">${PIN}</span>` : ""}${c.owner === "agent" ? '<span class="agent">Agent</span>' : ""}${sub.length ? `<span class="subp"><span class="segs">${sub.map((s) => `<i class="${s.done ? "on" : ""}"></i>`).join("")}</span>${sd}/${sub.length}</span>` : ""}${w ? `<span class="wait">${LOCK}<span>waiting on ${waitParts(c, " or ").join(", ")}</span></span>` : c.dependsOn.length ? `<span class="ready">${UNLOCK}ready</span>` : ""}${unb ? `<span class="unb">↳ unblocks ${unb}</span>` : ""}<button class="chev" data-act="open" aria-label="Details" aria-expanded="${open}">${CHEV}</button></div>
  ${nxt ? `<div class="nextstep">Next step: <b>${esc(nxt.title)}</b></div>` : ""}
  <div class="more"><div><div class="more-in">
    ${editing ? editHTML(c, editing) : `${c.notes ? `<p class="note">${esc(c.notes)}</p>` : ""}
    ${w ? `<p class="waitfull">${LOCK}<span>Waiting on ${waitParts(c, " <i>or</i> ").join(" <i>and</i> ")}${checkBacks.length ? ` <span class="cb">· check back ${checkBacks.map((x) => fmt(x.checkBack)).join(", ")}</span>` : ""}</span></p>` : ""}
    ${sub.length ? `<ul class="subs">${sub.map((s, i) => `<li class="${s.done ? "on" : ""}${fx.sub && fx.sub.id === c.id && fx.sub.i === i ? " just" : ""}"><button class="schk" data-act="sub" data-i="${i}" aria-pressed="${s.done}" aria-label="${esc(s.title)}">${CHECK}</button><span>${esc(s.title)}</span></li>`).join("")}</ul>` : ""}
    <label class="addsub"><span>+</span><input data-add placeholder="${sub.length ? "Add a step" : "Break it into steps (optional)"}"></label>
    ${sub.length && sd === sub.length ? `<div class="alldone">All steps done<button data-act="done">Complete card</button></div>` : ""}
    <div class="facts">${c.column === "doing" ? '<button data-act="pause">Pause</button>' : '<button data-act="start">Start</button>'}<button data-act="pin">${c.pinned ? "Unpin" : "Pin"}</button><button data-act="edit" data-focus="date">${c.date ? "Change date" : "Add date"}</button><button data-act="edit">Edit</button></div>
    ${origin(c)}`}
  </div></div></div>
</article>`;
}

/* ---------- overview ---------- */
export const RR = 26,
  CIRC = 2 * Math.PI * RR;

/** Values from the previous render, so changes can animate from where they were. */
export const prev = {
  stats: {} as Record<string, number>,
  streak: null as number | null,
  todayN: null as number | null,
  p: null as number | null,
  done: null as number | null,
};

function histHTML() {
  const h = history(),
    bump = prev.streak != null && h.streak > prev.streak,
    todayN = h.days[h.days.length - 1].count;
  const px = (n: number) => (n ? Math.max(5, Math.round((n / h.max) * 42)) : 3);
  return `<section class="panel hist"><h3>LAST 14 DAYS<span class="streak${bump ? " bump" : ""}${h.streak ? "" : " zero"}"><b>${h.streak}</b>day streak</span></h3>
    <div class="hbars">${h.days
      .map((d) => {
        const k = keyOfDayNum(d.n);
        const start = d.today && prev.todayN != null ? px(prev.todayN) : px(d.count);
        return `<div class="hb${d.today ? " today" : ""}${d.count ? "" : " none"}" data-tip="${d.today ? "Today" : fmt(k)} · ${d.count ? d.count + " done" : "nothing done"}"><i style="height:${start}px" data-h="${px(d.count)}"></i><span>${d.today ? "T" : WD[dd(k).getUTCDay()][0]}</span></div>`;
      })
      .join("")}</div>
    <p class="hsum"><b>${h.total}</b> done in two weeks${todayN ? "" : h.streak ? " · finish one today to keep the streak going" : ""}</p></section>`;
}

function ovLane() {
  const R = S.rules;
  const sc = S.cards.filter((c) => inScope(c) && !isDone(c)),
    t = todayStats();
  const v: Record<string, number> = {
    late: sc.filter((c) => R.isLate(c)).length,
    doing: sc.filter((c) => R.shownIn(c) === "doing").length,
    waiting: sc.filter((c) => R.shownIn(c) === "waiting").length,
  };
  const stat = (k: string, label: string, cls: string, act: string) =>
    `<button class="stat ${cls}${prev.stats[k] != null && prev.stats[k] !== v[k] ? " bump" : ""}" ${act}><small>${label}</small><b>${pad2(v[k])}</b></button>`;
  const firstLate = sc.find((c) => R.isLate(c));
  const stats =
    stat("late", "LATE", "red", firstLate ? `data-act="goto" data-to="${esc(firstLate.id)}"` : "") +
    stat("doing", "DOING", "yel", 'data-act="col" data-col="doing"') +
    stat("waiting", "WAITING", "", 'data-act="col" data-col="waiting"');
  prev.stats = v;
  const far = 1e9;
  const pins = sc.filter((c) => c.pinned).sort((a, b) => (a.date ? dayNum(a.date) : far) - (b.date ? dayNum(b.date) : far));
  const dl = sc
    .filter((c) => c.label === "Deadline" && c.date)
    .sort((a, b) => dayNum(a.date!) - dayNum(b.date!))
    .slice(0, 5);
  const ub = sc
    .map((c) => [c, R.dependents(c.id).length] as const)
    .filter(([, n]) => n)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  // late cards, most overdue first: the reminder that used to be a column
  const lates = sc.filter((c) => R.isLate(c)).sort((a, b) => dayNum(a.date!) - dayNum(b.date!));
  const lrow = (c: Card) =>
    `<div class="pr" data-id="${esc(c.id)}" data-act="goto" data-to="${esc(c.id)}"><button class="chk" data-act="done" aria-label="Complete: ${esc(c.title)}">${CHECK}</button><span class="t">${dots(c)}<span>${esc(c.title)}</span></span><b class="late">${cd(c)}</b><span></span></div>`;
  const prow = (c: Card) =>
    `<div class="pr${fx.pin === c.id ? " enter" : ""}" data-id="${esc(c.id)}" data-act="goto" data-to="${esc(c.id)}"><button class="chk" data-act="done" aria-label="Complete: ${esc(c.title)}">${CHECK}</button><span class="t">${dots(c)}<span>${esc(c.title)}</span></span><b class="${R.isLate(c) ? "late" : R.isNear(c) ? "near" : ""}">${cd(c)}</b><button class="unpin" data-act="pin" title="Unpin" aria-label="Unpin ${esc(c.title)}">${PIN}</button></div>`;
  const dlLabel = (c: Card) => {
    const n = diff(c.date!);
    return n < 0 ? `${-n}D LATE` : n === 0 ? "TODAY" : `D-${n}`;
  };
  return `<section class="lane lane-ov" data-lane="ov" aria-label="Overview"><header class="lh"><h2 style="--c:var(--ink)">Overview</h2><span>drop a card here to pin it</span></header>
  <div class="ll" data-lane="ov">
    <section class="panel today${t.p >= 1 ? " full" : ""}"><svg class="ring" viewBox="0 0 62 62"><circle class="bg" cx="31" cy="31" r="${RR}"/><circle class="fg" id="ringfg" cx="31" cy="31" r="${RR}" style="stroke-dasharray:${CIRC};stroke-dashoffset:${CIRC * (1 - (prev.p ?? t.p))}"/></svg><div><b>${t.doneToday}/${t.goal}</b><span>${t.p >= 1 ? "Today's list is clear" : "cleared today"}</span><small>late + due today</small></div></section>
    ${histHTML()}
    <div class="stats">${stats}</div>
    ${lates.length ? `<section class="panel late"><h3>LATE <b>${pad2(lates.length)}</b></h3>${lates.map(lrow).join("")}</section>` : ""}
    <section class="panel"><h3>PINNED <b>${pad2(pins.length)}</b></h3>${pins.length ? pins.map(prow).join("") : '<p class="pempty">Press P on a card, or drag it here, to keep it in view.</p>'}</section>
    ${dl.length ? `<section class="panel"><h3>DEADLINES</h3>${dl.map((c) => `<div class="dlr${diff(c.date!) <= 7 ? " hot" : ""}" data-act="goto" data-to="${esc(c.id)}"><b>${dlLabel(c)}</b><span>${dots(c)}${esc(c.title)}</span><em>${fmt(c.date)}</em></div>`).join("")}</section>` : ""}
    ${ub.length ? `<section class="panel"><h3>UNBLOCKS THE MOST</h3>${ub.map(([c, n]) => `<div class="ubr" data-act="goto" data-to="${esc(c.id)}"><b>${n}</b><span>${dots(c)}${esc(c.title)}</span></div>`).join("")}</section>` : ""}
    <p class="keys"><kbd>↑↓</kbd> <kbd>←→</kbd> move · <kbd>X</kbd> done · <kbd>S</kbd> start · <kbd>P</kbd> pin · <kbd>Enter</kbd> open · <kbd>E</kbd> edit · <kbd>N</kbd> new card · <kbd>Alt</kbd>+arrows move the card · <kbd>[</kbd> <kbd>]</kbd> columns</p>
  </div></section>`;
}

/* ---------- board ---------- */
export function boardHTML() {
  const R = S.rules;
  const lanes = LANES.map((s) => {
    const all = S.cards.filter((c) => R.shownIn(c) === s.id && inScope(c)),
      cs = all.filter(vis);
    return `<section class="lane" data-lane="${s.id}" aria-label="${s.name}"><header class="lh"><h2 style="--c:${s.c}"${s.auto ? ' title="Cards arrive and leave by themselves"' : ""}>${s.auto ? LOCK : ""}${s.name}</h2><b>${pad2(cs.length)}</b><span>${s.hint}</span></header>
    <div class="ll" data-lane="${s.id}">${s.id === "todo" && S.composing ? composerHTML() : ""}${cs.length ? cs.map(cardHTML).join("") : S.composing && s.id === "todo" ? "" : `<p class="empty">${all.length ? "Hidden by the filter." : s.id === "todo" && !S.cards.length ? "No cards yet. Press N to add one, or ask an agent to." : s.empty}</p>`}</div></section>`;
  }).join("");
  const ds = S.cards.filter((c) => isDone(c) && vis(c)).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")),
    td = ds.filter((c) => doneDay(c) === S.today),
    ea = ds.filter((c) => doneDay(c) !== S.today);
  const bump = prev.done != null && ds.length > prev.done;
  prev.done = ds.length;
  const row = (c: Card) =>
    `<div class="drow${fx.done === c.id ? " enter" : ""}" data-id="${esc(c.id)}"><button class="chk" data-act="undone" aria-label="Mark not done: ${esc(c.title)}">${CHECK}</button><span class="t">${dots(c)}${esc(c.title)}</span><time>${doneDay(c) === S.today ? "today" : fmt(doneDay(c))}</time></div>`;
  return (
    ovLane() +
    lanes +
    `<section class="lane lane-done" data-lane="done" aria-label="Done"><header class="lh"><h2 style="--c:var(--green)">Done</h2><b class="${bump ? "bump" : ""}">${pad2(ds.length)}</b><span>drop here to complete</span></header>
    <div class="ll" data-lane="done">${td.length ? `<div class="dsub">TODAY</div>${td.map(row).join("")}` : '<p class="empty">Nothing finished yet today.</p>'}${ea.length ? `<div class="dsub">EARLIER</div>${ea.map(row).join("")}` : ""}</div></section>`
  );
}

export function titleHTML() {
  const ts = S.tags.filter((t) => S.sel.has(t.id));
  const dot = (c: string) => `<i class="tdot" style="--t:${c}"></i>`;
  if (ts.length === 1) return `${dot(ts[0].color)}${esc(ts[0].name)}`;
  if (!ts.length) return "Everything";
  if (ts.length === 2) return ts.map((t) => `${dot(t.color)}${esc(t.name)}`).join('<span class="plus">+</span>');
  return `${ts.map((t) => dot(t.color)).join("")}${ts.length} tags`;
}

export function tagsHTML() {
  const open = S.cards.filter((c) => !isDone(c));
  const openN = (g?: string) => (g ? open.filter((c) => c.tags.includes(g)).length : open.length);
  return (
    `<button class="chip${S.sel.size === 0 ? " on" : ""}" data-act="tag-all">All<b>${openN()}</b></button>` +
    S.tags
      .map((t) => {
        const on = S.sel.has(t.id),
          lateN = open.filter((c) => c.tags.includes(t.id) && S.rules.isLate(c)).length;
        if (S.tagDraft?.id === t.id) return tagEditHTML();
        return `<span class="chip tagc${on ? " on" : ""}" style="--t:${t.color}"><button class="tedit" data-act="tag-edit" data-tag="${esc(t.id)}" aria-label="Rename or recolour ${esc(t.name)}">EDIT</button><button class="tb" data-act="tag" data-tag="${esc(t.id)}" aria-pressed="${on}" title="Click to add or remove"><i></i>${esc(t.name)}<b>${openN(t.id)}</b>${lateN ? `<em title="${lateN} late"></em>` : ""}</button><button class="only" data-act="tag-only" data-tag="${esc(t.id)}">ONLY</button></span>`;
      })
      .join("") +
    (S.addingTag
      ? `<span class="chip addtag"><input data-newtag maxlength="40" placeholder="Tag name, Enter to add" aria-label="New tag name"></span>`
      : `<button class="chip add" data-act="add-tag">+ Tag</button>`)
  );
}

export function dockHTML() {
  const R = S.rules;
  const cnt = (id: string) =>
    id === "ov" ? "" : id === "done" ? S.cards.filter((c) => isDone(c) && vis(c)).length : S.cards.filter((c) => R.shownIn(c) === id && vis(c)).length;
  return `<button class="arr" data-act="col-prev" aria-label="Previous column">${ARL}</button><div class="dk-in"><span class="thumb" id="thumb"></span>${COLS.map((c) => {
    const n = cnt(c.id);
    return `<button class="dk" data-act="col" data-col="${c.id}"><span>${c.name}</span>${n !== "" ? `<b>${n}</b>` : ""}</button>`;
  }).join("")}</div><button class="arr" data-act="col-next" aria-label="Next column">${ARR}</button>`;
}

/* ---------- editing ---------- */
function composerHTML() {
  const ts = S.tags.filter((t) => S.sel.has(t.id));
  return `<div class="composer"><input data-compose maxlength="200" placeholder="What needs doing?" aria-label="New card title"><p>${ts.length ? `Goes in ${ts.map((t) => `<span class="tg" style="--t:${t.color}"><i></i>${esc(t.name)}</span>`).join(" ")} · ` : ""}Enter to add · Esc to close</p></div>`;
}

const DAY_PICKS: [string, string][] = [["0", "Today"], ["1", "Tomorrow"], ["7", "In a week"]];

function editHTML(c: Card, d: Draft) {
  const labels = [...new Set(S.cards.map((x) => x.label).filter(Boolean))].sort() as string[];
  const taken = new Set([c.id, ...d.deps.flat()]);
  const q = d.q.trim().toLowerCase();
  const found = q
    ? S.cards.filter((x) => !isDone(x) && !taken.has(x.id) && `${x.title} ${x.short ?? ""}`.toLowerCase().includes(q)).slice(0, 6)
    : [];
  const depChip = (g: string[], i: number) =>
    `<span class="e-chip${d.orGroup === i ? " target" : ""}">${g.map((x) => esc(nm(x))).join(" <i>or</i> ")}<button type="button" data-act="e-or" data-g="${i}" title="Add a card that would do instead">+ or</button><button type="button" data-act="e-undep" data-g="${i}" aria-label="Remove">×</button></span>`;
  const orName = d.orGroup != null && d.deps[d.orGroup] ? d.deps[d.orGroup].map((x) => nm(x)).join(" or ") : null;
  const waitChip = (w: Card["waitingOn"][number]) => {
    const off = d.resolve.includes(w.id);
    return `<span class="e-chip${off ? " off" : ""}">${esc(w.text)}${w.checkBack ? ` <i>· ${fmt(w.checkBack)}</i>` : ""}<button type="button" data-act="e-resolve" data-w="${w.id}">${off ? "Keep" : "Resolved"}</button></span>`;
  };
  return `<form class="edit" data-edit="${esc(c.id)}" autocomplete="off">
    <input class="e-title" data-f="title" value="${esc(d.title)}" maxlength="200" aria-label="Title" placeholder="Title">
    <textarea class="e-notes" data-f="notes" rows="3" aria-label="Notes" placeholder="Notes: why it matters, links, the exact thing to check">${esc(d.notes)}</textarea>
    <div class="e-row"><span class="e-k">Steps</span><div class="e-v e-steps">${d.steps
      .map(
        (s, i) =>
          `<div class="e-step${s.remove ? " off" : ""}"><input data-f="step" data-i="${i}" value="${esc(s.title)}" maxlength="200" aria-label="Step ${i + 1}"${s.remove ? " disabled" : ""}><button type="button" data-act="e-unstep" data-i="${i}" aria-label="${s.remove ? "Keep step" : "Remove step"}">${s.remove ? "Keep" : "×"}</button></div>`,
      )
      .join("")}<input data-f="newStep" value="${esc(d.newStep)}" maxlength="200" placeholder="Add a step, Enter to add" aria-label="Add a step"></div></div>
    <div class="e-row"><span class="e-k">Date</span><div class="e-v"><input type="date" data-f="date" value="${esc(d.date)}" aria-label="Date">${DAY_PICKS.map(([n, l]) => `<button type="button" class="e-q" data-act="e-date" data-d="${n}">${l}</button>`).join("")}<button type="button" class="e-q" data-act="e-date" data-d=""${d.date ? "" : " disabled"}>No date</button></div></div>
    <div class="e-row"><span class="e-k">Tags</span><div class="e-v">${S.tags.map((t) => `<button type="button" class="e-tag${d.tags.includes(t.id) ? " on" : ""}" style="--t:${t.color}" data-act="e-tag" data-tag="${esc(t.id)}" aria-pressed="${d.tags.includes(t.id)}"><i></i>${esc(t.name)}</button>`).join("")}</div></div>
    <div class="e-row"><span class="e-k">Label</span><div class="e-v"><input data-f="label" value="${esc(d.label)}" list="e-labels" maxlength="40" placeholder="e.g. Documents" aria-label="Label"><datalist id="e-labels">${labels.map((l) => `<option value="${esc(l)}">`).join("")}</datalist></div></div>
    <div class="e-row"><span class="e-k">Waits on</span><div class="e-v">${d.deps.map(depChip).join("")}<div class="e-search"><input data-f="q" value="${esc(d.q)}" placeholder="${orName ? `Instead of ${esc(orName)}…` : "Add a card it waits on"}" aria-label="Find a card it waits on">${found.length ? `<div class="e-found">${found.map((x) => `<button type="button" data-act="e-dep" data-to="${esc(x.id)}">${dots(x)}${esc(x.title)}</button>`).join("")}</div>` : q ? '<div class="e-found"><span>No open card matches.</span></div>' : ""}</div></div></div>
    <div class="e-row"><span class="e-k">Waiting for</span><div class="e-v">${c.waitingOn.map(waitChip).join("")}<input data-f="waitText" value="${esc(d.waitText)}" maxlength="200" placeholder="A reply, a person, an event" aria-label="Waiting for"><input type="date" data-f="waitDate" value="${esc(d.waitDate)}" aria-label="Check back on" title="Check back on"></div></div>
    <div class="e-actions"><button type="submit" class="e-save">Save</button><button type="button" data-act="e-cancel">Cancel</button><span>Enter to save · Esc to cancel</span><button type="button" class="e-del" data-act="e-delete">Delete</button></div>
  </form>`;
}

function tagEditHTML() {
  const d = S.tagDraft!;
  return `<span class="chip tagedit" style="--t:${d.color}"><i></i><input data-tagname value="${esc(d.name)}" maxlength="40" aria-label="Tag name"><span class="swatches">${TAG_COLORS.map((c) => `<button type="button" class="sw${c === d.color ? " on" : ""}" style="--t:${c}" data-act="tag-color" data-color="${c}" aria-label="Colour ${c}"></button>`).join("")}</span><button type="button" class="tsave" data-act="tag-save">Save</button></span>`;
}
