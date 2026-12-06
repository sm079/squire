/**
 * MCP server (stdio) for the tracker. Every tool calls the local REST API, so validation lives
 * in one place. Writes are sent as the agent, with the project it was launched from as source.
 *
 * Environment: TRACKER_URL (default http://127.0.0.1:4310), TRACKER_PROJECT (default: the
 * name of the folder the client started this server in).
 */
import { basename } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import type { Card, Tag } from "../shared/types.js";

const BASE = (process.env.TRACKER_URL ?? "http://127.0.0.1:4310").replace(/\/$/, "");
const PROJECT = process.env.TRACKER_PROJECT ?? basename(process.cwd());

type Shown = Card & { shownIn: string; late: boolean; history?: { at: string; actor: string; kind: string }[] };

class ApiError extends Error {}

async function call<T>(method: string, path: string, body?: Record<string, unknown>, source?: Source): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor": "agent" },
      body: body === undefined ? undefined : JSON.stringify({ ...body, source: { project: PROJECT, ...source } }),
    });
  } catch {
    throw new ApiError(`The tracker server isn't reachable at ${BASE}. Start it with "npm start" (or "npm run dev") in the tracker folder.`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `The tracker answered ${res.status}.`);
  return data as T;
}

/* ---------- formatting: short, readable text for the model ---------- */

let tagNames = new Map<string, string>();
async function loadTags() {
  tagNames = new Map((await call<Tag[]>("GET", "/tags")).map((t) => [t.id, t.name]));
}

const where = (c: Shown) => `${c.shownIn}${c.shownIn !== c.column && c.column !== "done" ? ` (own column: ${c.column})` : ""}`;

function line(c: Shown) {
  const bits = [where(c)];
  if (c.date) bits.push(`${c.late ? "LATE, " : ""}due ${c.date}`);
  if (c.tags.length) bits.push(c.tags.map((t) => tagNames.get(t) ?? t).join(" + "));
  if (c.steps.length) bits.push(`steps ${c.steps.filter((s) => s.done).length}/${c.steps.length}`);
  if (c.pinned) bits.push("pinned");
  if (c.owner === "agent") bits.push("owner: agent");
  return `- [${c.id}] ${c.title} · ${bits.join(" · ")}`;
}

function detail(c: Shown) {
  const out = [line(c).slice(2)];
  if (c.label) out.push(`label: ${c.label}`);
  if (c.notes) out.push(`notes:\n${c.notes}`);
  if (c.steps.length) out.push("steps:\n" + c.steps.map((s) => `  ${s.done ? "[x]" : "[ ]"} (${s.id}) ${s.title}`).join("\n"));
  if (c.dependsOn.length) out.push(`depends on: ${c.dependsOn.map((g) => g.join(" or ")).join(" AND ")}`);
  if (c.waitingOn.length) out.push("waiting on:\n" + c.waitingOn.map((w) => `  (${w.id}) ${w.text}${w.checkBack ? `, check back ${w.checkBack}` : ""}`).join("\n"));
  if (c.source) out.push(`added by ${c.source.actor}${c.source.project ? ` from ${c.source.project}` : ""}${c.source.label ? ` (${c.source.label})` : ""}`);
  if (c.doneAt) out.push(`done at ${c.doneAt}`);
  if (c.history?.length) out.push("history:\n" + c.history.slice(-8).map((h) => `  ${h.at.slice(0, 16).replace("T", " ")} ${h.actor} ${h.kind}`).join("\n"));
  return out.join("\n");
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: (e as Error).message }], isError: true });
/** Run a tool body; API errors become tool errors the model can read and act on. */
const run = (fn: () => Promise<string>) => fn().then(text, fail);

/* ---------- schemas ---------- */

const id = z.string().describe("Card id, as shown in [brackets] by list_cards.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A day, YYYY-MM-DD.");
const source = z
  .object({
    label: z.string().optional().describe("Short label for this conversation or task."),
    link: z.string().optional().describe("A link back to where this came from."),
  })
  .optional()
  .describe("Where this change comes from. The project is filled in automatically.");
type Source = z.infer<typeof source>;
const groups = z
  .array(z.array(z.string()).min(1))
  .describe('Requirements: all groups must be met; within a group any one card is enough. [["a"],["b","c"]] = a AND (b OR c).');

const INSTRUCTIONS = `This is the user's personal task board. You keep it up to date while you work; the user mostly looks and ticks things off.

- Before creating a card, look for an existing one (list_cards with q) and prefer updating it.
- Titles are short and imperative ("Renew the passport"). Put the detail in notes and steps: why it exists, links, file paths, the exact thing to send or check.
- When a card can't move because of something outside the board (a reply, a person, a portal opening), record it with set_waiting_on rather than leaving it in To do. If it's blocked by another card, use set_dependencies.
- Columns are state and priority, never time. Dates are optional; set one only when there is a real due day.
- Prefer completing a card, or moving it to the backlog, over deleting it. Delete duplicates and cards created by mistake, or when the user asks. A deleted card can be restored.
- You may complete cards when you have evidence they are done (for example, you sent the email). Say so in a note.
- Board columns: doing (started), todo (committed, in priority order), backlog (not committed), done. Waiting is automatic. A card whose date has passed is late, shown on the card, not a column.`;

/* ---------- server ---------- */

function build() {
  const server = new McpServer({ name: "tracker", version: "0.1.0" }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });

  server.registerTool(
    "list_tags",
    { title: "List tags", description: "List the tags (top-level areas such as projects) with their ids.", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    () =>
      run(async () => {
        const tags = await call<Tag[]>("GET", "/tags");
        tagNames = new Map(tags.map((t) => [t.id, t.name]));
        return tags.length ? tags.map((t) => `- [${t.id}] ${t.name}`).join("\n") : "No tags yet.";
      }),
  );

  server.registerTool(
    "create_tag",
    {
      title: "Create a tag",
      description: "Add a tag (a top-level area such as a project). Only when no existing tag fits: check list_tags first. The colour is picked automatically.",
      inputSchema: z.object({ name: z.string().describe('Short name, e.g. "Website launch".') }),
    },
    ({ name }) =>
      run(async () => {
        const t = await call<Tag>("POST", "/tags", { name });
        return `Created tag [${t.id}] ${t.name}`;
      }),
  );

  server.registerTool(
    "update_tag",
    {
      title: "Rename or recolour a tag",
      description: "Change a tag's name or colour (#rrggbb). Only when the user asks.",
      inputSchema: z.object({ id: z.string().describe("Tag id."), name: z.string().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }),
    },
    ({ id, ...patch }) =>
      run(async () => {
        const t = await call<Tag>("PATCH", `/tags/${encodeURIComponent(id)}`, patch);
        return `Tag [${t.id}] is now ${t.name} (${t.color})`;
      }),
  );

  server.registerTool(
    "list_cards",
    {
      title: "List cards",
      description: "Find cards. Without filters, lists every open card in priority order. Use q to look for an existing card before creating one.",
      inputSchema: z.object({
        q: z.string().optional().describe("Text to search in titles, notes, labels and steps."),
        tag: z.string().optional().describe("Tag id."),
        column: z.enum(["doing", "todo", "waiting", "backlog", "done"]).optional().describe("Where the card shows."),
        late: z.boolean().optional().describe("Only cards whose date has passed."),
        include_done: z.boolean().optional().describe("Include finished cards."),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ q, tag, column, late, include_done }) =>
      run(async () => {
        await loadTags();
        const p = new URLSearchParams();
        if (q) p.set("q", q);
        if (tag) p.set("tag", tag);
        if (column) p.set("column", column);
        if (late) p.set("late", "1");
        if (include_done) p.set("done", "1");
        const cards = await call<Shown[]>("GET", `/cards?${p}`);
        return cards.length ? `${cards.length} card${cards.length > 1 ? "s" : ""}:\n${cards.map(line).join("\n")}` : "No cards match.";
      }),
  );

  server.registerTool(
    "get_card",
    { title: "Get a card", description: "Everything about one card: notes, steps (with step ids), dependencies, waiting-on entries and recent history.", inputSchema: z.object({ id }), annotations: { readOnlyHint: true } },
    ({ id }) =>
      run(async () => {
        await loadTags();
        return detail(await call<Shown>("GET", `/cards/${encodeURIComponent(id)}`));
      }),
  );

  server.registerTool(
    "create_card",
    {
      title: "Create a card",
      description: "Add a card. Check with list_cards first that it doesn't exist. New cards go to the bottom of To do unless a column is given.",
      inputSchema: z.object({
        title: z.string().describe('Short and imperative, e.g. "Book the dentist".'),
        notes: z.string().optional().describe("Why it exists, links, file paths, the exact thing to send or check."),
        tags: z.array(z.string()).optional().describe("Tag ids (see list_tags)."),
        label: z.string().optional().describe('Finer category inside a tag, e.g. "Documents", "Deadline".'),
        date: day.optional().describe("Due day, only if there is a real one."),
        column: z.enum(["doing", "todo", "backlog"]).optional(),
        owner: z.enum(["user", "agent"]).optional().describe('Who is expected to do it. Default "user".'),
        steps: z.array(z.string()).optional().describe("Ordered subtasks."),
        depends_on: groups.optional(),
        waiting_on: z.string().optional().describe("Something outside the board it waits on."),
        source,
      }),
    },
    ({ depends_on, waiting_on, source, ...rest }) =>
      run(async () => {
        await loadTags();
        const c = await call<Shown>("POST", "/cards", { ...rest, ...(depends_on ? { dependsOn: depends_on } : {}), ...(waiting_on ? { waitingOn: waiting_on } : {}) }, source);
        return `Created:\n${line(c)}`;
      }),
  );

  server.registerTool(
    "update_card",
    {
      title: "Update a card",
      description: "Change a card's title, notes (replaces them; use add_note to append), date, tags, label or owner. Pass null to clear date or label.",
      inputSchema: z.object({
        id,
        title: z.string().optional(),
        notes: z.string().optional(),
        date: day.nullable().optional(),
        tags: z.array(z.string()).optional(),
        label: z.string().nullable().optional(),
        owner: z.enum(["user", "agent"]).optional(),
        source,
      }),
    },
    ({ id, source, ...patch }) =>
      run(async () => {
        await loadTags();
        return `Updated:\n${line(await call<Shown>("PATCH", `/cards/${encodeURIComponent(id)}`, patch, source))}`;
      }),
  );

  server.registerTool(
    "move_card",
    {
      title: "Move a card",
      description:
        "Start (doing), pause or commit (todo), park (backlog) a card, and/or change its priority by placing it after or before another card in the same column. Waiting is automatic and can't be moved into.",
      inputSchema: z.object({
        id,
        column: z.enum(["doing", "todo", "backlog"]).optional(),
        after: z.string().optional().describe("Place it just below this card."),
        before: z.string().optional().describe("Place it just above this card."),
        source,
      }),
    },
    ({ id, source, ...m }) =>
      run(async () => {
        await loadTags();
        const r = await call<{ card: Shown }>("POST", `/cards/${encodeURIComponent(id)}/move`, m, source);
        return `Moved:\n${line(r.card)}`;
      }),
  );

  server.registerTool(
    "complete_card",
    { title: "Complete a card", description: "Mark a card done when there is evidence it is finished. Add a note saying what the evidence was.", inputSchema: z.object({ id, note: z.string().optional().describe("Appended to the notes, e.g. how you know it's done."), source }) },
    ({ id, note, source }) =>
      run(async () => {
        if (note) await call("POST", `/cards/${encodeURIComponent(id)}/notes`, { note }, source);
        const c = await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/complete`, {}, source);
        return `Done: [${c.id}] ${c.title}`;
      }),
  );

  server.registerTool(
    "reopen_card",
    { title: "Reopen a card", description: "Put a done card back on the board, by default in the column it was in.", inputSchema: z.object({ id, column: z.enum(["doing", "todo", "backlog"]).optional(), source }) },
    ({ id, column, source }) =>
      run(async () => {
        await loadTags();
        return `Reopened:\n${line(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/reopen`, column ? { column } : {}, source))}`;
      }),
  );

  server.registerTool(
    "add_step",
    { title: "Add a step", description: "Add a subtask at the end of a card's steps.", inputSchema: z.object({ id, title: z.string(), source }) },
    ({ id, title, source }) =>
      run(async () => detail(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/steps`, { title }, source))),
  );

  server.registerTool(
    "set_step",
    {
      title: "Tick or rename a step",
      description: "Mark a step done or not done, or rename it. Step ids come from get_card. A card never completes itself when all steps are done.",
      inputSchema: z.object({ id, step: z.number().int().describe("Step id from get_card."), done: z.boolean().optional(), title: z.string().optional(), source }),
    },
    ({ id, step, source, ...patch }) =>
      run(async () => detail(await call<Shown>("PATCH", `/cards/${encodeURIComponent(id)}/steps/${step}`, patch, source))),
  );

  server.registerTool(
    "remove_step",
    { title: "Remove a step", description: "Delete one of a card's steps (step id from get_card).", inputSchema: z.object({ id, step: z.number().int().describe("Step id from get_card."), source }) },
    ({ id, step, source }) =>
      run(async () => detail(await call<Shown>("DELETE", `/cards/${encodeURIComponent(id)}/steps/${step}`, {}, source))),
  );

  server.registerTool(
    "delete_card",
    {
      title: "Delete a card",
      description:
        "Remove a card from the board: for duplicates, mistakes, or when the user asks. Prefer complete_card for finished work and move_card to the backlog for work not wanted now. The card is kept hidden with its history; restore_card brings it back.",
      inputSchema: z.object({ id, source }),
      annotations: { destructiveHint: true },
    },
    ({ id, source }) =>
      run(async () => {
        const c = await call<Shown>("GET", `/cards/${encodeURIComponent(id)}`);
        await call("DELETE", `/cards/${encodeURIComponent(id)}`, {}, source);
        return `Deleted: [${c.id}] ${c.title}. restore_card can bring it back.`;
      }),
  );

  server.registerTool(
    "restore_card",
    { title: "Restore a deleted card", description: "Bring back a card that was deleted, by id.", inputSchema: z.object({ id, source }) },
    ({ id, source }) =>
      run(async () => {
        await loadTags();
        return `Restored:\n${line(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/restore`, {}, source))}`;
      }),
  );

  server.registerTool(
    "set_dependencies",
    { title: "Set dependencies", description: "Replace what a card depends on (other cards). Pass [] to clear. Loops are refused.", inputSchema: z.object({ id, depends_on: groups, source }) },
    ({ id, depends_on, source }) =>
      run(async () => {
        await loadTags();
        return line(await call<Shown>("PUT", `/cards/${encodeURIComponent(id)}/dependencies`, { dependsOn: depends_on }, source));
      }),
  );

  server.registerTool(
    "set_waiting_on",
    {
      title: "Record what a card waits on",
      description: "Record something outside the board the card is waiting on: a reply, a person, an event, a portal opening. The card shows in Waiting until it's cleared.",
      inputSchema: z.object({ id, text: z.string().describe('What it waits on, e.g. "a reply from the landlord".'), check_back: day.optional().describe("When to check again."), source }),
    },
    ({ id, text: t, check_back, source }) =>
      run(async () => detail(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/waiting-on`, { text: t, checkBack: check_back ?? null }, source))),
  );

  server.registerTool(
    "clear_waiting_on",
    { title: "Clear waiting-on", description: "Mark what a card was waiting on as resolved: one entry by id (from get_card), or all of them.", inputSchema: z.object({ id, entry: z.number().int().optional().describe("Entry id; omit to clear all."), source }) },
    ({ id, entry, source }) =>
      run(async () => {
        await loadTags();
        return line(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/waiting-on/resolve`, entry === undefined ? {} : { id: entry }, source));
      }),
  );

  server.registerTool(
    "pin_card",
    { title: "Pin or unpin", description: "Pinned cards are kept in view in the Overview column.", inputSchema: z.object({ id, pinned: z.boolean().default(true), source }) },
    ({ id, pinned, source }) =>
      run(async () => {
        await loadTags();
        return line(await call<Shown>("PATCH", `/cards/${encodeURIComponent(id)}`, { pinned }, source));
      }),
  );

  server.registerTool(
    "add_note",
    { title: "Add a note", description: "Append to a card's notes, keeping what is there. Good for context, links and progress.", inputSchema: z.object({ id, note: z.string(), source }) },
    ({ id, note, source }) =>
      run(async () => {
        await loadTags();
        return line(await call<Shown>("POST", `/cards/${encodeURIComponent(id)}/notes`, { note }, source));
      }),
  );

  return server;
}

serveStdio(build);
