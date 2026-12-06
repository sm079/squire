/** Editing from the board: the edit form on a card, the new-card input, and adding tags. */
import { addDays } from "../../shared/board.js";
import type { Card } from "../../shared/types.js";
import { send } from "./actions.js";
import { api } from "./api.js";
import { S, card, changed, isDone, load, merge, type Draft } from "./state.js";
import { board, cardEl, fade, render, showCol, toast } from "./ui.js";
import { cardHTML, esc, fx } from "./view.js";

/* ---------- the edit form ---------- */

/** Re-draw one card from the state, then put the cursor back where it belongs. */
function redraw(id: string, focus?: string) {
  const el = cardEl(id);
  if (!el) return render();
  const t = document.createElement("div");
  t.innerHTML = cardHTML(card(id)!);
  const nu = t.firstElementChild as HTMLElement;
  el.replaceWith(nu);
  if (focus) {
    const f = nu.querySelector<HTMLInputElement | HTMLTextAreaElement>(focus);
    if (f) {
      f.focus({ preventScroll: true });
      if (f.type !== "date") f.setSelectionRange(f.value.length, f.value.length);
    }
  }
  fade(nu.parentElement!);
}

export function startEdit(id: string, focus: "title" | "date" = "title") {
  const c = card(id);
  if (!c || isDone(c)) return;
  if (S.draft && S.draft.id !== id) saveEdit();
  S.draft = {
    id,
    title: c.title,
    notes: c.notes,
    date: c.date ?? "",
    tags: [...c.tags],
    label: c.label ?? "",
    deps: c.dependsOn.map((g) => [...g]),
    q: "",
    waitText: "",
    waitDate: "",
    resolve: [],
  };
  S.expanded.add(id);
  showCol(cardEl(id)?.closest<HTMLElement>(".lane")?.dataset.lane ?? "todo");
  redraw(id, `[data-f="${focus}"]`);
  if (focus === "date") {
    // open the date picker too; browsers only allow it straight after a real click or key
    try {
      board.querySelector<HTMLInputElement>(`.card[data-id="${CSS.escape(id)}"] [data-f="date"]`)?.showPicker?.();
    } catch {
      /* the field is focused, which is enough */
    }
  }
}

export function cancelEdit() {
  const d = S.draft;
  if (!d) return;
  S.draft = null;
  redraw(d.id);
  cardEl(d.id)?.focus({ preventScroll: true });
}

/** Typing in a field: keep the draft current. Only the card search needs a redraw. */
export function onDraftInput(el: HTMLInputElement | HTMLTextAreaElement) {
  const d = S.draft;
  const f = el.dataset.f as keyof Draft | undefined;
  if (!d || !f || !(f in d)) return;
  (d as unknown as Record<string, string>)[f] = el.value;
  if (f === "q") redraw(d.id, '[data-f="q"]');
}

/** Buttons inside the form. Returns true if it handled the action. */
export function onDraftAction(act: string, a: HTMLElement): boolean {
  const d = S.draft;
  if (!d) return false;
  switch (act) {
    case "e-date":
      d.date = a.dataset.d === "" ? "" : addDays(S.today, Number(a.dataset.d));
      redraw(d.id);
      return true;
    case "e-tag": {
      const t = a.dataset.tag!;
      d.tags = d.tags.includes(t) ? d.tags.filter((x) => x !== t) : [...d.tags, t];
      redraw(d.id);
      return true;
    }
    case "e-dep":
      d.deps.push([a.dataset.to!]);
      d.q = "";
      redraw(d.id, '[data-f="q"]');
      return true;
    case "e-undep":
      d.deps.splice(Number(a.dataset.g), 1);
      redraw(d.id);
      return true;
    case "e-resolve": {
      const w = Number(a.dataset.w);
      d.resolve = d.resolve.includes(w) ? d.resolve.filter((x) => x !== w) : [...d.resolve, w];
      redraw(d.id);
      return true;
    }
    case "e-cancel":
      cancelEdit();
      return true;
  }
  return false;
}

/** Keys inside the form: Enter saves (in the card search it picks the first match), Esc cancels. */
export function onDraftKey(e: KeyboardEvent, el: HTMLElement): boolean {
  if (!S.draft) return false;
  if (e.key === "Escape") {
    e.preventDefault();
    cancelEdit();
    return true;
  }
  if (e.key !== "Enter" || e.shiftKey) return false;
  const inNotes = el.tagName === "TEXTAREA";
  if (inNotes && !(e.ctrlKey || e.metaKey)) return false;
  e.preventDefault();
  if (el.dataset.f === "q" && S.draft.q.trim()) {
    const first = el.closest(".e-search")?.querySelector<HTMLElement>("[data-act=e-dep]");
    if (first) onDraftAction("e-dep", first);
    return true;
  }
  saveEdit();
  return true;
}

export function saveEdit() {
  const d = S.draft;
  if (!d) return;
  const c = card(d.id);
  if (!c) {
    S.draft = null;
    return;
  }
  const title = d.title.trim();
  if (!title) {
    toast("A card needs a title.");
    cardEl(d.id)?.querySelector<HTMLInputElement>('[data-f="title"]')?.focus();
    return;
  }
  const patch: Partial<Pick<Card, "title" | "notes" | "date" | "tags" | "label">> = {};
  if (title !== c.title) patch.title = title;
  if (d.notes !== c.notes) patch.notes = d.notes;
  if ((d.date || null) !== c.date) patch.date = d.date || null;
  if (d.tags.join() !== c.tags.join()) patch.tags = d.tags;
  if ((d.label.trim() || null) !== c.label) patch.label = d.label.trim() || null;
  const depsChanged = JSON.stringify(d.deps) !== JSON.stringify(c.dependsOn);
  const wait = d.waitText.trim(),
    waitDate = d.waitDate || null,
    resolves = d.resolve.filter((w) => c.waitingOn.some((x) => x.id === w));

  // show it at once
  const id = c.id,
    shownBefore = S.rules.shownIn(c);
  Object.assign(c, patch);
  if (depsChanged) c.dependsOn = d.deps;
  c.waitingOn = c.waitingOn.filter((w) => !resolves.includes(w.id));
  if (wait) c.waitingOn.push({ id: -Date.now(), text: wait, checkBack: waitDate });
  S.draft = null;
  changed();
  render(true);
  cardEl(id)?.focus({ preventScroll: true });

  if (!Object.keys(patch).length && !depsChanged && !wait && !resolves.length) return;
  const shownAfter = S.rules.shownIn(c);
  const moved =
    shownAfter !== shownBefore ? `<span class="r" style="color:var(--blue)">Now in ${shownAfter === "waiting" ? "Waiting" : shownAfter === "todo" ? "To do" : shownAfter === "backlog" ? "Backlog" : "Doing"}.</span>` : "";
  toast(`<b>Saved.</b> ${esc(title)}${moved}`);
  send(id, async () => {
    let last: Card = c;
    if (Object.keys(patch).length) last = await api.patch(id, patch);
    if (depsChanged) last = await api.setDeps(id, d.deps);
    for (const r of resolves) last = await api.resolveWaiting(id, r);
    if (wait) last = await api.addWaiting(id, wait, waitDate);
    return last;
  });
}

/* ---------- new card ---------- */

const composer = () => board.querySelector<HTMLInputElement>("[data-compose]");

export function openComposer() {
  if (!S.composing) {
    S.composing = true;
    render();
  }
  showCol("todo");
  const el = composer();
  el?.focus({ preventScroll: true });
  el?.closest(".ll")?.scrollTo({ top: 0, behavior: "smooth" });
}

export function closeComposer() {
  if (!S.composing) return;
  S.composing = false;
  render();
}

/** Add a card at the top of To do, in the tags being viewed, and keep the input open for the next. */
export async function createFromComposer(title: string) {
  const ranks = S.cards.filter((c) => c.column === "todo").map((c) => c.rank);
  const rank = ranks.length ? Math.min(...ranks) - 1 : undefined;
  const input = composer();
  if (input) input.disabled = true;
  try {
    const c = await api.create({ title, tags: [...S.sel], rank });
    merge(c);
    fx.entered.add(c.id);
    render(true);
    composer()?.focus({ preventScroll: true });
  } catch (err) {
    if (input) input.disabled = false;
    toast(`<b>Couldn't add the card.</b> ${esc((err as Error).message)}`);
  }
}

/* ---------- new tag ---------- */

export function openTagInput() {
  S.addingTag = true;
  render();
  document.querySelector<HTMLInputElement>("[data-newtag]")?.focus();
}

export function closeTagInput() {
  if (!S.addingTag) return;
  S.addingTag = false;
  render();
}

export async function createTag(name: string) {
  try {
    const t = await api.createTag(name);
    load(await api.board());
    S.addingTag = false;
    render();
    toast(`<b>Tag added.</b> <span style="color:${t.color}">${esc(t.name)}</span>`);
  } catch (err) {
    toast(`<b>Couldn't add the tag.</b> ${esc((err as Error).message)}`);
  }
}
