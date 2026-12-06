import "@fontsource-variable/space-grotesk";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./style.css";
import { dayKey } from "../../shared/board.js";
import type { Shown } from "../../shared/types.js";
import { addStep, complete, goto, move, pause, reload, restore, start, toggleOpen, togglePin, toggleStep } from "./actions.js";
import { dragging, endDrag, justDragged } from "./drag.js";
import { S, card, setSel, vis, type OwnerFilter } from "./state.js";
import { $, board, cardEl, fade, firstCol, fit, goCol, render, showCol, toast, updateDock } from "./ui.js";
import {
  cancelTagEdit,
  saveTagEdit,
  setTagColor,
  startTagEdit,
  closeComposer,
  closeTagInput,
  createFromComposer,
  createTag,
  onDraftAction,
  onDraftInput,
  onDraftKey,
  openComposer,
  openTagInput,
  saveEdit,
  startEdit,
} from "./edit.js";
import { connectLive } from "./live.js";
import { initTheme } from "./theme.js";
import { MO, WD, esc, pad2 } from "./view.js";



/* ---------- clicks ---------- */
document.addEventListener("click", (e) => {
  if (justDragged) {
    e.preventDefault();
    return;
  }
  const target = e.target as HTMLElement;
  const a = target.closest<HTMLElement>("[data-act]");
  if (a) {
    const id = a.dataset.id ?? a.closest<HTMLElement>("[data-id]")?.dataset.id ?? "";
    if (a.closest("form.edit") && onDraftAction(a.dataset.act!, a)) return;
    switch (a.dataset.act) {
      case "edit":
        startEdit(id, a.dataset.focus === "date" ? "date" : "title");
        break;
      case "new":
        openComposer();
        break;
      case "add-tag":
        openTagInput();
        break;
      case "tag-edit":
        startTagEdit(a.dataset.tag!);
        break;
      case "tag-color":
        setTagColor(a.dataset.color!);
        break;
      case "tag-save":
        saveTagEdit();
        break;
      case "done":
        complete(id, a);
        break;
      case "sub":
        toggleStep(id, Number(a.dataset.i));
        break;
      case "open":
        toggleOpen(id);
        break;
      case "start":
        start(id);
        break;
      case "pause":
        pause(id);
        break;
      case "pin":
        togglePin(id);
        break;
      case "goto":
        e.preventDefault();
        goto(a.dataset.to!);
        break;
      case "undone":
        restore(id);
        break;
      case "owner":
        S.owner = a.dataset.f as OwnerFilter;
        document.querySelectorAll("[data-act=owner]").forEach((b) => b.classList.toggle("on", b === a));
        render();
        break;
      case "tag-all":
        setSel(new Set());
        render();
        break;
      case "tag": {
        const n = new Set(S.sel),
          g = a.dataset.tag!;
        n.has(g) ? n.delete(g) : n.add(g);
        setSel(n);
        render();
        break;
      }
      case "tag-only":
        setSel(new Set([a.dataset.tag!]));
        render();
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
    }
    return;
  }
  const c = target.closest<HTMLElement>("#board .card");
  if (c && !target.closest(".more,input") && S.draft?.id !== c.dataset.id) toggleOpen(c.dataset.id!);
});

/* ---------- keyboard ---------- */
document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  if (target.matches?.("[data-add]")) {
    const input = target as HTMLInputElement;
    if (e.key === "Enter" && input.value.trim()) addStep(input.closest<HTMLElement>(".card")!.dataset.id!, input.value.trim());
    if (e.key === "Escape") input.closest<HTMLElement>(".card")?.focus();
    return;
  }
  if (target.closest?.("form.edit") && onDraftKey(e, target)) return;
  if (target.matches?.("[data-compose]")) {
    const v = (target as HTMLInputElement).value.trim();
    if (e.key === "Enter" && v) createFromComposer(v);
    if (e.key === "Escape") closeComposer();
    return;
  }
  if (target.matches?.("[data-tagname]")) {
    if (e.key === "Enter") saveTagEdit();
    if (e.key === "Escape") cancelTagEdit();
    return;
  }
  if (target.matches?.("[data-newtag]")) {
    const v = (target as HTMLInputElement).value.trim();
    if (e.key === "Enter" && v) createTag(v);
    if (e.key === "Escape") closeTagInput();
    return;
  }
  if (target.closest?.("input,textarea,select")) {
    if (e.key === "Escape") target.blur();
    return;
  }
  if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    return openComposer();
  }
  if (e.key === "Escape" && dragging()) return endDrag(false);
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
    c = card(id)!,
    k = e.key,
    inLane = [...el.parentElement!.querySelectorAll<HTMLElement>(".card")],
    i = inLane.indexOf(el);
  const lanes = [...board.querySelectorAll<HTMLElement>(".lane")],
    li = lanes.indexOf(el.closest(".lane")!);
  const refocus = () =>
    requestAnimationFrame(() => {
      const n = cardEl(id);
      if (n) {
        showCol(n.closest<HTMLElement>(".lane")!.dataset.lane!);
        n.focus({ preventScroll: true });
        n.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });

  if (k === "ArrowDown" || k === "ArrowUp") {
    e.preventDefault();
    const dir = k === "ArrowDown" ? 1 : -1;
    if (!e.altKey) return inLane[i + dir]?.focus();
    // change priority: swap places with the neighbour in the same column
    const lane = el.closest<HTMLElement>(".ll")!.dataset.lane!;
    const same = S.cards.filter((x) => S.rules.shownIn(x) === lane && vis(x)),
      j = same.indexOf(c);
    if (!same[j + dir]) return;
    const [prev, next] = dir < 0 ? [same[j - 2], same[j - 1]] : [same[j + 1], same[j + 2]];
    move(id, lane as Shown, prev?.id ?? null, next?.id ?? null);
    refocus();
  } else if (k === "ArrowLeft" || k === "ArrowRight") {
    e.preventDefault();
    const dir = k === "ArrowRight" ? 1 : -1;
    if (e.altKey) {
      let to: string | null = null;
      for (let j = li + dir; j >= 0 && j < lanes.length; j += dir) {
        const t = lanes[j].dataset.lane!;
        if (t === "ov") break;
        if (S.rules.accepts(c, t as Shown)) {
          to = t;
          break;
        }
      }
      if (!to) return toast("Nowhere to move it that way. Waiting fills itself: finish or resolve what it waits on.");
      if (to === "done") return complete(id);
      const top = S.cards.find((x) => S.rules.shownIn(x) === to && vis(x) && x.id !== id);
      move(id, to as Shown, null, top?.id ?? null);
      refocus();
    } else {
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
    }
  } else if (k === "e" || k === "E") {
    e.preventDefault();
    startEdit(id);
  } else if (k === "x" || k === "X") {
    e.preventDefault();
    complete(id);
  } else if (k === "Enter" || k === " ") {
    e.preventDefault();
    toggleOpen(id);
  } else if (k === "p" || k === "P") {
    e.preventDefault();
    togglePin(id);
    refocus();
  } else if (k === "s" || k === "S") {
    e.preventDefault();
    c.column === "doing" ? pause(id) : start(id);
    refocus();
  }
});
/* ---------- typing in the edit form; closing empty inputs when they lose focus ---------- */
board.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement;
  if (el.closest("form.edit")) onDraftInput(el);
});
board.addEventListener("submit", (e) => {
  e.preventDefault();
  saveEdit();
});
document.addEventListener("focusout", (e) => {
  const el = e.target as HTMLInputElement;
  // let a click inside finish first (it may re-render and refocus)
  setTimeout(() => {
    if (el.matches("[data-compose]") && !el.value.trim() && !board.querySelector("[data-compose]:focus")) closeComposer();
    if (el.matches("[data-newtag]") && !el.value.trim() && !document.querySelector("[data-newtag]:focus")) closeTagInput();
  }, 120);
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

/* ---------- start ---------- */
function dateline() {
  const d = new Date();
  return `TRACKER · ${WD[d.getDay()].toUpperCase()} ${pad2(d.getDate())} ${MO[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
}

/** Re-render when the day changes, so countdowns and late labels stay honest. */
function watchDay() {
  let day = dayKey();
  setInterval(() => {
    if (dayKey() !== day) {
      day = dayKey();
      $("dateline").textContent = dateline();
      reload().catch(() => {});
    }
  }, 60_000);
}

async function boot() {
  initTheme();
  $("dateline").textContent = dateline();
  try {
    await reload(false);
  } catch (err) {
    board.innerHTML = `<p class="failed">COULD NOT LOAD THE BOARD. ${esc((err as Error).message).toUpperCase()}</p>`;
    return;
  }
  render();
  fit();
  watchDay();
  connectLive();
}
boot();
