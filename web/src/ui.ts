/** Layout (whole columns), rendering with FLIP, and feedback (toasts, sparks). */
import { history, todayStats } from "./state.js";
import { CIRC, COLS, boardHTML, dockHTML, fx, prev, tagsHTML, titleHTML } from "./view.js";

export const $ = (id: string) => document.getElementById(id)!;
export const board = $("board");
const root = document.documentElement;
export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const cardEl = (id: string) => board.querySelector<HTMLElement>(`.card[data-id="${CSS.escape(id)}"]`);

/* ---------- layout: whole columns only ---------- */
let LANE = 364,
  NCOL = 4;
const GAP = 12;
export const step = () => LANE + GAP;
export const maxFirst = () => Math.max(0, COLS.length - NCOL);

export function fit() {
  const w = innerWidth,
    mobile = w <= 700,
    pad = mobile ? 16 : 20;
  LANE = mobile ? w - 2 * pad : 364;
  NCOL = mobile ? 1 : Math.max(1, Math.min(COLS.length, Math.floor((w - 2 * pad + GAP) / (LANE + GAP))));
  root.style.setProperty("--lane", LANE + "px");
  root.style.setProperty("--appw", NCOL * LANE + (NCOL - 1) * GAP + "px");
  const i = Math.round(board.scrollLeft / step());
  board.scrollLeft = Math.min(i, maxFirst()) * step();
  updateDock();
}

/* while a smooth scroll is still travelling, count from where it is heading, so quick repeats add up */
let headingTo: number | null = null;
export const firstCol = () => headingTo ?? Math.round(board.scrollLeft / step());
export function goCol(i: number, instant = false) {
  i = Math.max(0, Math.min(maxFirst(), i));
  headingTo = reduced || instant ? null : i;
  board.scrollTo({ left: i * step(), behavior: reduced || instant ? "auto" : "smooth" });
}
board.addEventListener("scrollend", () => {
  headingTo = null;
});
export function showCol(id: string) {
  const i = COLS.findIndex((c) => c.id === id),
    f = firstCol();
  if (i < f) goCol(i);
  else if (i > f + NCOL - 1) goCol(i - NCOL + 1);
}

export function updateDock() {
  const items = [...document.querySelectorAll<HTMLElement>("#dock .dk")],
    th = document.getElementById("thumb");
  if (!items.length || !th) return;
  const f = board.scrollLeft / step();
  const pos = (k: number) => {
    if (k >= items.length) {
      const l = items[items.length - 1];
      return l.offsetLeft + l.offsetWidth;
    }
    const i = Math.floor(k),
      fr = k - i,
      a = items[i].offsetLeft,
      b = i + 1 < items.length ? items[i + 1].offsetLeft : a + items[i].offsetWidth;
    return a + (b - a) * fr;
  };
  const L = pos(f),
    R = pos(Math.min(f + NCOL, items.length));
  th.style.left = L + "px";
  th.style.width = Math.max(0, R - L - (f + NCOL < items.length ? 2 : 0)) + "px";
  const r = Math.round(f);
  items.forEach((it, i) => it.classList.toggle("on", i >= r && i < r + NCOL));
  const [p, n] = document.querySelectorAll<HTMLButtonElement>("#dock .arr");
  p.disabled = r <= 0;
  n.disabled = r >= maxFirst();
}

/* ---------- render + FLIP ---------- */
export function snap() {
  const m = new Map<string, [number, number]>();
  board.querySelectorAll<HTMLElement>(".card").forEach((el) => {
    const r = el.getBoundingClientRect();
    m.set(el.dataset.id!, [r.left, r.top]);
  });
  return m;
}
export function flip(m: Map<string, [number, number]>) {
  if (reduced) return;
  board.querySelectorAll<HTMLElement>(".card").forEach((el) => {
    const o = m.get(el.dataset.id!);
    if (!o) return;
    const r = el.getBoundingClientRect(),
      dx = o[0] - r.left,
      dy = o[1] - r.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1)
      el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
  });
}

/** Run after every render (used by live updates to watch the cards marked new). */
export const afterRender: (() => void)[] = [];

export function render(animate = false) {
  const m = animate ? snap() : null,
    sl = board.scrollLeft;
  const keep = Object.fromEntries([...board.querySelectorAll<HTMLElement>(".ll")].map((l) => [l.dataset.lane, l.scrollTop]));
  const focused = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>("#board .card")?.dataset.id;
  $("title").innerHTML = titleHTML();
  $("tags").innerHTML = tagsHTML();
  board.innerHTML = boardHTML();
  $("dock").innerHTML = dockHTML();
  board.scrollLeft = sl;
  board.querySelectorAll<HTMLElement>(".ll").forEach((l) => {
    if (keep[l.dataset.lane!]) l.scrollTop = keep[l.dataset.lane!];
  });
  if (focused) cardEl(focused)?.focus({ preventScroll: true });
  const t = todayStats(),
    fg = document.getElementById("ringfg");
  if (fg && prev.p != null && t.p !== prev.p) {
    fg.getBoundingClientRect();
    fg.style.strokeDashoffset = String(CIRC * (1 - t.p));
  }
  if (prev.p != null && prev.p < 1 && t.p >= 1 && animate) setTimeout(() => burst(fg, 34, 70), 500);
  prev.p = t.p;
  const hb = board.querySelector<HTMLElement>(".hb.today i");
  if (hb && hb.style.height !== hb.dataset.h + "px") {
    hb.getBoundingClientRect();
    hb.style.height = hb.dataset.h + "px";
  }
  const h = history();
  prev.streak = h.streak;
  prev.todayN = h.days[h.days.length - 1].count;
  if (m) flip(m);
  fadeAll();
  updateDock();
  fx.ready = new Set();
  fx.entered = new Set();
  fx.done = fx.pin = null;
  afterRender.forEach((f) => f());
  fx.sub = null;
}

export function fade(el: HTMLElement) {
  const pos = el.scrollTop,
    max = el.scrollHeight - el.clientHeight;
  el.style.setProperty("--fa", pos > 2 ? "30px" : "0px");
  el.style.setProperty("--fb", pos < max - 2 ? "30px" : "0px");
}
export const fadeAll = () => board.querySelectorAll<HTMLElement>(".ll").forEach(fade);

/* ---------- feedback ---------- */
export function toast(html: string, action?: { label?: string; fn: () => void }) {
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = `<div>${html}</div>${action ? `<button>${action.label ?? "Undo"}</button>` : ""}`;
  if (action)
    t.querySelector("button")!.onclick = () => {
      action.fn();
      t.remove();
    };
  $("toasts").replaceChildren(t);
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => t.remove(), 260);
  }, action ? 6500 : 4000);
}

/** A few sparks from an element or a point. */
export function burst(src: Element | { x: number; y: number } | null | undefined, n = 12, dist = 34) {
  if (reduced || !src) return;
  let x: number, y: number;
  if (src instanceof Element) {
    const r = src.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  } else ({ x, y } = src);
  const css = getComputedStyle(document.documentElement),
    v = (name: string) => css.getPropertyValue(name).trim();
  const cols = [v("--green"), v("--yelbg"), v("--ink"), v("--blue"), v("--green")];
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "spark";
    p.style.left = x + "px";
    p.style.top = y + "px";
    p.style.background = cols[i % cols.length];
    if (i % 3 === 0) p.style.borderRadius = "50%";
    document.body.append(p);
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5,
      d = dist * (0.6 + Math.random() * 0.6);
    p.animate(
      [
        { transform: "translate(-50%,-50%) scale(1) rotate(0deg)", opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(.2) rotate(${180 + Math.random() * 180}deg)`, opacity: 0 },
      ],
      { duration: 560 + Math.random() * 260, easing: "cubic-bezier(.15,.75,.3,1)" },
    ).onfinish = () => p.remove();
  }
}

