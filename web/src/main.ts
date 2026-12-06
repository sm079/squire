import "@fontsource-variable/space-grotesk";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./style.css";
import { dayKey } from "../../shared/board.js";
import type { BoardData } from "../../shared/types.js";
import { S, card, history, inScope, load, setSel, todayStats, type OwnerFilter } from "./state.js";
import { CIRC, COLS, MO, WD, boardHTML, dockHTML, esc, fx, pad2, prev, tagsHTML, titleHTML } from "./view.js";

const $ = (id: string) => document.getElementById(id)!;
const board = $("board");
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const cardEl = (id: string) => board.querySelector<HTMLElement>(`.card[data-id="${CSS.escape(id)}"]`);

/* ---------- data ---------- */
async function fetchBoard() {
  const res = await fetch("/api/board");
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  load((await res.json()) as BoardData);
}

/* ---------- layout: whole columns only ---------- */
let LANE = 364,
  NCOL = 4;
const GAP = 12;
const step = () => LANE + GAP;
const maxFirst = () => Math.max(0, COLS.length - NCOL);

function fit() {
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
const firstCol = () => headingTo ?? Math.round(board.scrollLeft / step());
function goCol(i: number, instant = false) {
  i = Math.max(0, Math.min(maxFirst(), i));
  headingTo = reduced || instant ? null : i;
  board.scrollTo({ left: i * step(), behavior: reduced || instant ? "auto" : "smooth" });
}
board.addEventListener("scrollend", () => {
  headingTo = null;
});
function showCol(id: string) {
  const i = COLS.findIndex((c) => c.id === id),
    f = firstCol();
  if (i < f) goCol(i);
  else if (i > f + NCOL - 1) goCol(i - NCOL + 1);
}

function updateDock() {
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
function snap() {
  const m = new Map<string, [number, number]>();
  board.querySelectorAll<HTMLElement>(".card").forEach((el) => {
    const r = el.getBoundingClientRect();
    m.set(el.dataset.id!, [r.left, r.top]);
  });
  return m;
}
function flip(m: Map<string, [number, number]>) {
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

function render(animate = false) {
  const m = animate ? snap() : null,
    sl = board.scrollLeft;
  const keep = Object.fromEntries([...board.querySelectorAll<HTMLElement>(".ll")].map((l) => [l.dataset.lane, l.scrollTop]));
  $("title").innerHTML = titleHTML();
  $("tags").innerHTML = tagsHTML();
  board.innerHTML = boardHTML();
  $("dock").innerHTML = dockHTML();
  board.scrollLeft = sl;
  board.querySelectorAll<HTMLElement>(".ll").forEach((l) => {
    if (keep[l.dataset.lane!]) l.scrollTop = keep[l.dataset.lane!];
  });
  const t = todayStats(),
    fg = document.getElementById("ringfg");
  if (fg && prev.p != null && t.p !== prev.p) {
    fg.getBoundingClientRect();
    fg.style.strokeDashoffset = String(CIRC * (1 - t.p));
  }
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
  fx.entered = fx.done = fx.pin = null;
  fx.sub = null;
}

function fade(el: HTMLElement) {
  const pos = el.scrollTop,
    max = el.scrollHeight - el.clientHeight;
  el.style.setProperty("--fa", pos > 2 ? "30px" : "0px");
  el.style.setProperty("--fb", pos < max - 2 ? "30px" : "0px");
}
const fadeAll = () => board.querySelectorAll<HTMLElement>(".ll").forEach(fade);

/* ---------- feedback ---------- */
function toast(html: string, action?: { label?: string; fn: () => void }) {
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
const readOnly = () => toast("The board is read-only for now. Editing comes next.");

/* ---------- view actions ---------- */
function toggleOpen(id: string) {
  const el = cardEl(id);
  if (!el) return;
  const o = !S.expanded.has(id);
  o ? S.expanded.add(id) : S.expanded.delete(id);
  el.classList.toggle("open", o);
  el.querySelector(".chev")!.setAttribute("aria-expanded", String(o));
  setTimeout(() => fade(el.parentElement!), 300);
}

function goto(id: string) {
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

function setTags(next: Set<string>) {
  setSel(next);
  render();
}

/* ---------- clicks ---------- */
let justPanned = false;
document.addEventListener("click", (e) => {
  if (justPanned) {
    e.preventDefault();
    return;
  }
  const target = e.target as HTMLElement;
  const a = target.closest<HTMLElement>("[data-act]");
  if (a) {
    const id = a.dataset.id ?? a.closest<HTMLElement>("[data-id]")?.dataset.id ?? "";
    switch (a.dataset.act) {
      case "open":
        toggleOpen(id);
        break;
      case "goto":
        e.preventDefault();
        goto(a.dataset.to!);
        break;
      case "owner":
        S.owner = a.dataset.f as OwnerFilter;
        document.querySelectorAll("[data-act=owner]").forEach((b) => b.classList.toggle("on", b === a));
        render();
        break;
      case "tag-all":
        setTags(new Set());
        break;
      case "tag": {
        const n = new Set(S.sel),
          g = a.dataset.tag!;
        n.has(g) ? n.delete(g) : n.add(g);
        setTags(n);
        break;
      }
      case "tag-only":
        setTags(new Set([a.dataset.tag!]));
        break;
      case "col":
        showCol(a.dataset.col!);
        break;
      case "col-prev":
        goCol(firstCol() - 1);
        break;
      case "col-next":
        goCol(firstCol() + 1);
        break;
      default:
        readOnly();
    }
    return;
  }
  const c = target.closest<HTMLElement>("#board .card");
  if (c && !target.closest(".more,input")) toggleOpen(c.dataset.id!);
});

/* ---------- keyboard ---------- */
document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest?.("input")) {
    if (e.key === "Escape") target.blur();
    return;
  }
  if (e.key === "/") {
    e.preventDefault();
    $("q").focus();
    return;
  }
  if (e.key === "[") return goCol(firstCol() - 1);
  if (e.key === "]") return goCol(firstCol() + 1);
  const el = target.closest?.<HTMLElement>("#board .card");
  if (!el || target !== el) return;
  const id = el.dataset.id!,
    k = e.key,
    inLane = [...el.parentElement!.querySelectorAll<HTMLElement>(".card")],
    i = inLane.indexOf(el);
  const lanes = [...board.querySelectorAll<HTMLElement>(".lane")],
    li = lanes.indexOf(el.closest(".lane")!);
  if ((k === "ArrowDown" || k === "ArrowUp") && !e.altKey) {
    e.preventDefault();
    inLane[i + (k === "ArrowDown" ? 1 : -1)]?.focus();
  } else if ((k === "ArrowLeft" || k === "ArrowRight") && !e.altKey) {
    e.preventDefault();
    const dir = k === "ArrowRight" ? 1 : -1;
    for (let j = li + dir; j >= 0 && j < lanes.length; j += dir) {
      const cs = [...lanes[j].querySelectorAll<HTMLElement>(".card")];
      if (cs.length) {
        const t = cs[Math.min(i, cs.length - 1)];
        showCol(lanes[j].dataset.lane!);
        t.focus({ preventScroll: true });
        t.scrollIntoView({ block: "nearest", inline: "nearest" });
        break;
      }
    }
  } else if (k === "Enter" || k === " ") {
    e.preventDefault();
    toggleOpen(id);
  } else if (e.altKey || "xXsSpP".includes(k)) {
    if (k.startsWith("Arrow") || k.length === 1) {
      e.preventDefault();
      readOnly();
    }
  }
});
$("q").addEventListener("input", (e) => {
  S.q = (e.target as HTMLInputElement).value.trim().toLowerCase();
  render();
});

/* ---------- history tooltip ---------- */
const tip = $("tip");
board.addEventListener("mouseover", (e) => {
  const d = (e.target as HTMLElement).closest<HTMLElement>(".hb");
  if (!d) return tip.classList.remove("on");
  const r = d.getBoundingClientRect();
  tip.textContent = d.dataset.tip!;
  tip.style.left = r.left + r.width / 2 + "px";
  tip.style.top = r.top - 6 + "px";
  tip.classList.add("on");
});
board.addEventListener("mouseleave", () => tip.classList.remove("on"));

/* ---------- horizontal movement: always lands on a whole column ----------
   trackpad / shift+wheel: native scrolling, CSS snap settles it on a column
   plain mouse wheel over anything that can't scroll vertically: one column per notch */
let wheelAcc = 0,
  wheelLock = 0;
board.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const ll = (e.target as HTMLElement).closest(".ll");
    if (ll && ll.scrollHeight > ll.clientHeight + 1) return;
    e.preventDefault();
    if (performance.now() < wheelLock) return;
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) >= 40) {
      goCol(firstCol() + Math.sign(wheelAcc));
      wheelAcc = 0;
      wheelLock = performance.now() + 420;
    }
  },
  { passive: false },
);
let dockRaf = 0;
board.addEventListener(
  "scroll",
  (e) => {
    const el = e.target as HTMLElement;
    if (el === board) {
      if (!dockRaf)
        dockRaf = requestAnimationFrame(() => {
          dockRaf = 0;
          updateDock();
        });
    } else if (el.classList?.contains("ll")) fade(el);
  },
  true,
);
addEventListener("resize", fit);

/* ---------- pan by dragging the board background ---------- */
let pan: { x: number; left: number; on: boolean } | null = null;
board.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.pointerType !== "mouse") return;
  const t = e.target as HTMLElement;
  if (!t.closest(".card,button,a,input,.drow,.pr,.dlr,.ubr,.panel")) pan = { x: e.clientX, left: board.scrollLeft, on: false };
});
addEventListener("pointermove", (e) => {
  if (!pan) return;
  const dx = e.clientX - pan.x;
  if (!pan.on && Math.abs(dx) > 4) {
    pan.on = true;
    board.classList.add("free");
    document.body.classList.add("panning");
  }
  if (pan.on) board.scrollLeft = pan.left - dx;
});
function endPan() {
  if (!pan) return;
  const p = pan;
  pan = null;
  if (!p.on) return;
  document.body.classList.remove("panning");
  justPanned = true;
  setTimeout(() => (justPanned = false), 60);
  const moved = board.scrollLeft - p.left,
    f = board.scrollLeft / step();
  goCol(moved > 40 ? Math.ceil(f) : moved < -40 ? Math.floor(f) : Math.round(f));
  const done = () => board.classList.remove("free");
  board.addEventListener("scrollend", done, { once: true });
  setTimeout(done, 900);
}
addEventListener("pointerup", endPan);
addEventListener("pointercancel", endPan);

/* ---------- start ---------- */
function dateline() {
  const d = new Date();
  return `TRACKER · ${WD[d.getDay()].toUpperCase()} ${pad2(d.getDate())} ${MO[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
}

/** Re-render when the day changes, so countdowns and Overdue stay honest. */
function watchDay() {
  let day = dayKey();
  setInterval(() => {
    if (dayKey() !== day) {
      day = dayKey();
      $("dateline").textContent = dateline();
      fetchBoard().then(() => render());
    }
  }, 60_000);
}

async function start() {
  $("dateline").textContent = dateline();
  try {
    await fetchBoard();
  } catch (err) {
    board.innerHTML = `<p class="failed">COULD NOT LOAD THE BOARD. ${esc((err as Error).message).toUpperCase()}</p>`;
    return;
  }
  render();
  fit();
  watchDay();
}
start();

