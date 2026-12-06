/**
 * Dragging cards (mouse: anywhere on the card; touch: by the grip) and panning the board by
 * dragging its background. Columns that won't accept the card dim while dragging.
 */
import type { Column } from "../../shared/types.js";
import { finish, move, togglePin } from "./actions.js";
import { S, card } from "./state.js";
import { board, burst, firstCol, flip, goCol, maxFirst, snap, step, toast } from "./ui.js";
import { AUTO } from "./view.js";

interface Drag {
  id: string;
  card: HTMLElement;
  sx: number;
  sy: number;
  x: number;
  y: number;
  on: boolean;
  lastStep: number;
  ox?: number;
  oy?: number;
  from?: string;
  prev0?: string | null;
  next0?: string | null;
  g?: HTMLElement;
  ph?: HTMLElement;
  raf?: number;
  special?: "done" | "ov" | null;
}
let drag: Drag | null = null;
let pan: { x: number; left: number; on: boolean } | null = null;

/** True for a moment after a drag or pan ends, so the click that follows is ignored. */
export let justDragged = false;
const quietClicks = () => {
  justDragged = true;
  setTimeout(() => (justDragged = false), 60);
};
export const dragging = () => !!drag?.on;

const sib = (el: Element, dir: -1 | 1) => {
  let s: Element | null = el;
  do s = dir < 0 ? s.previousElementSibling : s.nextElementSibling;
  while (s && !(s.classList.contains("card") && !s.classList.contains("lifted")));
  return (s as HTMLElement | null)?.dataset.id ?? null;
};

board.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const t = e.target as HTMLElement;
  const el = t.closest<HTMLElement>(".card");
  if (!el) {
    if (e.pointerType === "mouse" && !t.closest("button,a,input,.drow,.pr,.dlr,.ubr,.panel")) pan = { x: e.clientX, left: board.scrollLeft, on: false };
    return;
  }
  const grip = t.closest(".grip");
  if (!grip && (e.pointerType !== "mouse" || t.closest("button,a,input,label,.more"))) return;
  if (grip) e.preventDefault();
  drag = { id: el.dataset.id!, card: el, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, on: false, lastStep: 0 };
});

function startDrag(d: Drag) {
  const r = d.card.getBoundingClientRect();
  d.ox = d.sx - r.left;
  d.oy = d.sy - r.top;
  d.from = d.card.closest<HTMLElement>(".ll")!.dataset.lane;
  d.prev0 = sib(d.card, -1);
  d.next0 = sib(d.card, 1);
  const g = d.card.cloneNode(true) as HTMLElement;
  g.classList.add("ghost");
  g.classList.remove("open", "flash", "unlocked");
  g.querySelector(".more")?.remove();
  g.style.width = r.width + "px";
  document.body.append(g);
  d.g = g;
  const ph = document.createElement("div");
  ph.className = "ph";
  ph.style.height = Math.min(r.height, g.offsetHeight) + "px";
  d.card.after(ph);
  d.card.classList.add("lifted");
  d.ph = ph;
  document.body.classList.add("dragging");
  const c = card(d.id)!;
  board.querySelectorAll<HTMLElement>(".lane").forEach((l) => {
    const id = l.dataset.lane!;
    const ok = id === "ov" || id === "done" || id === d.from || (!AUTO.has(id) && S.rules.wouldShowIn(c, id as Column));
    l.classList.toggle("no", !ok);
  });
  d.on = true;
  d.raf = requestAnimationFrame(autoScroll);
}

function place() {
  const d = drag!;
  d.g!.style.left = d.x - d.ox! + "px";
  d.g!.style.top = d.y - d.oy! + "px";
  const lane = document.elementFromPoint(d.x, d.y)?.closest<HTMLElement>(".lane") ?? null;
  board.querySelectorAll(".lane.over").forEach((l) => {
    if (l !== lane) l.classList.remove("over");
  });
  d.special = null;
  if (!lane || lane.classList.contains("no")) return;
  lane.classList.add("over");
  if (lane.dataset.lane === "done" || lane.dataset.lane === "ov") {
    d.special = lane.dataset.lane;
    return;
  }
  const list = lane.querySelector<HTMLElement>(".ll")!;
  const before =
    [...list.querySelectorAll<HTMLElement>(".card:not(.lifted)")].find((c) => {
      const r = c.getBoundingClientRect();
      return d.y < r.top + r.height / 2;
    }) ?? null;
  const ph = d.ph!;
  if (ph.parentElement === list && (before ? ph.nextElementSibling === before : !ph.nextElementSibling)) return;
  const m = snap();
  before ? list.insertBefore(ph, before) : list.appendChild(ph);
  flip(m);
}

function autoScroll(t: number) {
  const d = drag;
  if (!d?.on) return;
  const br = board.getBoundingClientRect(),
    E = 56;
  let moved = false;
  if (t - d.lastStep > 700) {
    if (d.x < br.left + E && firstCol() > 0) {
      goCol(firstCol() - 1);
      d.lastStep = t;
      setTimeout(() => drag && place(), 380);
    } else if (d.x > br.right - E && firstCol() < maxFirst()) {
      goCol(firstCol() + 1);
      d.lastStep = t;
      setTimeout(() => drag && place(), 380);
    }
  }
  const ll = document.elementFromPoint(d.x, d.y)?.closest<HTMLElement>(".ll");
  if (ll && ll.scrollHeight > ll.clientHeight) {
    const r = ll.getBoundingClientRect();
    if (d.y < r.top + 50) {
      ll.scrollTop -= 12;
      moved = true;
    } else if (d.y > r.bottom - 50) {
      ll.scrollTop += 12;
      moved = true;
    }
  }
  if (moved) place();
  d.raf = requestAnimationFrame(autoScroll);
}

addEventListener("pointermove", (e) => {
  if (pan) {
    const dx = e.clientX - pan.x;
    if (!pan.on && Math.abs(dx) > 4) {
      pan.on = true;
      board.classList.add("free");
      document.body.classList.add("panning");
    }
    if (pan.on) board.scrollLeft = pan.left - dx;
    return;
  }
  if (!drag) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.on) {
    if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) < 6) return;
    startDrag(drag);
  }
  e.preventDefault();
  place();
});

export function endDrag(ok: boolean) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.on) return;
  cancelAnimationFrame(d.raf!);
  d.g!.remove();
  document.body.classList.remove("dragging");
  board.querySelectorAll(".lane").forEach((l) => l.classList.remove("over", "no"));
  quietClicks();
  const put = () => {
    d.ph!.remove();
    d.card.classList.remove("lifted");
  };
  if (!ok) return put();
  if (d.special === "done") {
    put();
    burst({ x: d.x, y: d.y }, 18, 46);
    return finish(d.id);
  }
  if (d.special === "ov") {
    put();
    if (!card(d.id)!.pinned) togglePin(d.id);
    else toast("Already pinned.");
    return;
  }
  const lane = d.ph!.closest<HTMLElement>(".ll")?.dataset.lane,
    prev = sib(d.ph!, -1),
    next = sib(d.ph!, 1);
  if (!lane || (lane === d.from && prev === d.prev0 && next === d.next0)) return put();
  if (lane !== d.from && AUTO.has(lane)) return put();
  move(d.id, lane, prev, next);
}

function endPan() {
  if (!pan) return;
  const p = pan;
  pan = null;
  if (!p.on) return;
  document.body.classList.remove("panning");
  quietClicks();
  const moved = board.scrollLeft - p.left,
    f = board.scrollLeft / step();
  goCol(moved > 40 ? Math.ceil(f) : moved < -40 ? Math.floor(f) : Math.round(f));
  const done = () => board.classList.remove("free");
  board.addEventListener("scrollend", done, { once: true });
  setTimeout(done, 900);
}

addEventListener("pointerup", () => {
  endPan();
  endDrag(true);
});
addEventListener("pointercancel", () => {
  endPan();
  endDrag(false);
});
