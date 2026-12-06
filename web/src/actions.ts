/**
 * What the user can do to cards. Each action changes the local state first, renders, and then
 * saves in the background; the server's copy is merged back in once nothing else is pending.
 */
import { rankBetween } from "../../shared/board.js";
import type { Card, Column, Shown } from "../../shared/types.js";
import { api } from "./api.js";
import { S, card, changed, history, inScope, isDone, load, merge, nm, setSel } from "./state.js";
import { board, burst, cardEl, fade, reduced, render, showCol, toast } from "./ui.js";
import { cardHTML, esc, fx } from "./view.js";

const clone = (c: Card): Card => structuredClone(c);

/* ---------- saving ---------- */
type Saved = Card | { card: Card; renumbered: boolean };
const inflight = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();

/** Fetch the whole board again; render if asked. */
export async function reload(andRender = true) {
  load(await api.board());
  if (andRender) render();
}

/** Save in order. Merge the result only if no later change to the same card is waiting. */
export function send(id: string, call: () => Promise<Saved>) {
  inflight.set(id, (inflight.get(id) ?? 0) + 1);
  queue = queue
    .then(call)
    .then((r) => {
      const left = (inflight.get(id) ?? 1) - 1;
      left ? inflight.set(id, left) : inflight.delete(id);
      if ("renumbered" in r && r.renumbered) return reload(false);
      if (!left) merge("card" in r ? r.card : r);
    })
    .catch((err: Error) => {
      inflight.clear();
      toast(`<b>Couldn't save.</b> ${esc(err.message)}`);
      return reload().catch(() => {});
    });
}

/** Put a card back the way it was, on the server, with the ordinary endpoints. */
async function restoreOnServer(b: Card, now: Card): Promise<Card> {
  let last = now;
  if (b.column !== "done" && now.column === "done") last = await api.reopen(b.id, b.column);
  else if (b.column === "done" && now.column !== "done") last = await api.complete(b.id, b.doneAt);
  else if (b.column !== now.column) last = (await api.move(b.id, { column: b.column })).card;
  if (b.rank !== now.rank) last = (await api.move(b.id, { rank: b.rank })).card;
  if (b.pinned !== now.pinned) last = await api.patch(b.id, { pinned: b.pinned });
  return last;
}

/** An Undo button that restores the given snapshots. */
function undoTo(...befores: Card[]) {
  return {
    label: "Undo",
    fn: () => {
      for (const b of befores) {
        const cur = card(b.id);
        if (!cur) continue;
        const now = clone(cur);
        Object.assign(cur, clone(b));
        send(b.id, () => restoreOnServer(b, now));
      }
      changed();
      render(true);
    },
  };
}

const waitLine = (c: Card) => {
  const groups = S.rules.openGroups(c).map((g) => g.map((x) => esc(nm(x))).join(" or "));
  const all = [...groups, ...c.waitingOn.map((w) => esc(w.text))];
  return all.length ? `<span class="r" style="color:var(--blue)">Still waiting on ${all.join(", ")}.</span>` : "";
};

/* ---------- completing ---------- */
const pending = new Map<string, { stage: 1 | 2; t: number }>();
/** A completion is mid-animation. */
export const completing = () => pending.size > 0;

/** Tick a card. A second click within about a second cancels. */
export function complete(id: string, origin?: Element | null) {
  const c = card(id);
  if (!c || isDone(c)) return;
  const p = pending.get(id),
    rows = () => board.querySelectorAll(`.pr[data-id="${CSS.escape(id)}"]`);
  if (p) {
    if (p.stage === 1) {
      clearTimeout(p.t);
      pending.delete(id);
      cardEl(id)?.classList.remove("completing");
      rows().forEach((r) => r.classList.remove("completing"));
    }
    return;
  }
  const el = cardEl(id),
    before = clone(c);
  let focusNext: string | null = null;
  if (el && el.contains(document.activeElement)) {
    const sib = [...el.parentElement!.querySelectorAll<HTMLElement>(".card")],
      i = sib.indexOf(el);
    focusNext = (sib[i + 1] ?? sib[i - 1])?.dataset.id ?? null;
  }
  burst(origin ?? el?.querySelector(".chk"));
  rows().forEach((r) => r.classList.add("completing"));
  if (!el || reduced) {
    pending.set(id, { stage: 2, t: window.setTimeout(() => finish(id, before, focusNext), reduced ? 0 : 700) });
    return;
  }
  el.classList.add("completing");
  const st: { stage: 1 | 2; t: number } = {
    stage: 1,
    t: window.setTimeout(() => {
      st.stage = 2;
      collapse(el, () => finish(id, before, focusNext));
    }, 950),
  };
  pending.set(id, st);
}

function collapse(el: HTMLElement, done: () => void) {
  el.style.height = el.offsetHeight + "px";
  el.style.overflow = "hidden";
  void el.offsetHeight;
  el.classList.add("leaving");
  Object.assign(el.style, { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "-6px", opacity: "0" });
  setTimeout(done, 310);
}

/** The card is done: move it, celebrate, offer undo. */
export function finish(id: string, before?: Card, focusNext?: string | null) {
  pending.delete(id);
  const c = card(id);
  if (!c || isDone(c)) return;
  before ??= clone(c);
  const waitingBefore = S.cards.filter(S.rules.isWaiting).map((x) => x.id),
    streak0 = history().streak;
  c.prevColumn = c.column;
  c.column = "done";
  c.doneAt = new Date().toISOString();
  S.expanded.delete(id);
  changed();
  const ready = waitingBefore.filter((x) => !S.rules.isWaiting(card(x)!));
  fx.ready = new Set(ready);
  fx.done = id;
  render(true);
  if (focusNext) cardEl(focusNext)?.focus({ preventScroll: true });
  const hiddenReady = ready.filter((x) => !inScope(card(x)!)).length,
    streak1 = history().streak;
  const streakLine = streak1 > streak0 ? `<span class="r" style="color:var(--yel)">${streak1}-day streak. Keep it going.</span>` : "";
  const readyLine = ready.length
    ? `<span class="r">Now ready: ${ready.map((x) => esc(card(x)!.title)).join(", ")}${hiddenReady ? ` (${hiddenReady} in a hidden tag)` : ""}</span>`
    : "";
  toast(`<b>Done.</b> ${esc(c.title)}${readyLine}${streakLine}`, undoTo(before));
  send(id, () => api.complete(id));
}

/** Put a done card back on the board. */
export function restore(id: string) {
  const c = card(id);
  if (!c || !isDone(c)) return;
  const before = clone(c);
  c.column = c.prevColumn && c.prevColumn !== "done" ? c.prevColumn : "todo";
  c.doneAt = null;
  changed();
  fx.entered.add(id);
  render(true);
  toast(`Back on the board: ${esc(c.title)}`, undoTo(before));
  send(id, () => api.reopen(id));
}

/* ---------- start, pause, pin ---------- */
function setColumn(id: string, column: Column, verb: string) {
  const c = card(id)!,
    before = clone(c);
  if (column === "doing") c.prevColumn = c.column;
  c.column = column;
  changed();
  render(true);
  toast(`<b>${verb}.</b> ${esc(c.title)}${column === "doing" ? waitLine(c) : ""}`, undoTo(before));
  send(id, () => api.move(id, { column }));
}
export const start = (id: string) => setColumn(id, "doing", "Started");
export const pause = (id: string) => setColumn(id, S.rules.pauseColumn(card(id)!), "Paused");

export function togglePin(id: string) {
  const c = card(id)!,
    before = clone(c);
  c.pinned = !c.pinned;
  if (c.pinned) fx.pin = id;
  changed();
  render(true);
  toast(`<b>${c.pinned ? "Pinned" : "Unpinned"}.</b> ${esc(c.title)}`, undoTo(before));
  send(id, () => api.patch(id, { pinned: c.pinned }));
}

/* ---------- steps ---------- */
function replaceCard(id: string) {
  const el = cardEl(id)!,
    t = document.createElement("div");
  t.innerHTML = cardHTML(card(id)!);
  const nu = t.firstElementChild as HTMLElement;
  el.replaceWith(nu);
  return nu;
}

export function toggleStep(id: string, i: number) {
  const c = card(id)!,
    s = c.steps[i];
  s.done = !s.done;
  fx.sub = { id, i };
  const nu = replaceCard(id);
  fx.sub = null;
  nu.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus();
  if (s.done) burst(nu.querySelector(`[data-i="${i}"]`), 7, 18);
  if (c.steps.every((x) => x.done)) burst(nu.querySelector(".alldone"), 16, 40);
  send(id, () => api.setStep(id, s.id, s.done));
}

export async function addStep(id: string, title: string) {
  try {
    merge(await api.addStep(id, title));
  } catch (err) {
    toast(`<b>Couldn't add the step.</b> ${esc((err as Error).message)}`);
    return;
  }
  if (cardEl(id)) replaceCard(id).querySelector<HTMLInputElement>("[data-add]")?.focus();
}

/* ---------- moving ---------- */
const LANE_NAME: Record<string, string> = { doing: "Doing", todo: "To do", waiting: "Waiting", backlog: "Backlog" };

/**
 * Drop a card into a lane between two neighbours (ids of the visible cards above and below).
 * Within its own lane this only reorders. Elsewhere the lane must accept it (see
 * BoardRules.dropColumn): dropping a started, blocked card on Waiting pauses it.
 */
export function move(id: string, lane: Shown, prevId: string | null, nextId: string | null) {
  const c = card(id)!,
    before = clone(c),
    from = S.rules.shownIn(c);
  const target = lane === from ? null : S.rules.dropColumn(c, lane);
  if (lane !== from && !target) return;
  const prevRank = prevId ? card(prevId)!.rank : null,
    nextRank = nextId ? card(nextId)!.rank : null;
  c.rank = rankBetween(prevRank, nextRank, c.rank);
  const body: { column?: Column; rank: number } = { rank: c.rank };
  let msg = "<b>Priority changed.</b>";
  if (target && target !== c.column) {
    const verb = target === "doing" ? "Started" : c.column === "doing" ? "Paused" : "Moved";
    if (target === "doing") c.prevColumn = c.column;
    c.column = target;
    body.column = target;
    msg = verb === "Moved" ? `<b>Moved to ${LANE_NAME[lane]}.</b>` : `<b>${verb}.</b>${verb === "Paused" ? ` Back in ${LANE_NAME[lane]}.` : ""}`;
  }
  changed();
  if (body.column === "doing") msg += waitLine(c);
  render(true);
  toast(msg, undoTo(before));
  send(id, () => api.move(id, body));
}

/* ---------- viewing ---------- */
export function toggleOpen(id: string) {
  const el = cardEl(id);
  if (!el) return;
  const o = !S.expanded.has(id);
  o ? S.expanded.add(id) : S.expanded.delete(id);
  el.classList.toggle("open", o);
  el.querySelector(".chev")!.setAttribute("aria-expanded", String(o));
  setTimeout(() => fade(el.parentElement!), 300);
}

export function goto(id: string) {
  const c = card(id);
  if (!c) return;
  if (!inScope(c)) {
    const t = S.tagById.get(c.tags[0]);
    if (!t) return;
    toast(`"${esc(c.title)}" is in <b style="color:${t.color}">${esc(t.name)}</b>, which isn't shown.`, {
      label: `Show ${esc(t.name)}`,
      fn: () => {
        setSel(new Set([...S.sel, t.id]));
        render();
        goto(id);
      },
    });
    return;
  }
  const el = cardEl(id);
  if (!el) {
    toast("That card is hidden by the filter.");
    return;
  }
  showCol(el.closest<HTMLElement>(".lane")!.dataset.lane!);
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest", inline: "nearest" });
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
  el.focus({ preventScroll: true });
}
