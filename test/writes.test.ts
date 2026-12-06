import { describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { seed } from "../server/seed.js";
import { Store } from "../server/store.js";

const clock = () => new Date("2026-12-09T10:00:00");
const setup = () => {
  const store = new Store(openDb(":memory:"), clock);
  seed(store, store.today());
  const app = createApp(store);
  const call = async (method: string, path: string, body?: unknown, actor = "user") => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { "content-type": "application/json", "x-actor": actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { store, call };
};

describe("writes", () => {
  it("completes a card, unblocks its dependents and reopens it where it was", async () => {
    const { call } = setup();
    expect((await call("GET", "/cards/metareview")).body.shownIn).toBe("waiting");
    const done = await call("POST", "/cards/meta/complete", {}, "agent");
    expect(done.body).toMatchObject({ column: "done", prevColumn: "doing", shownIn: "done" });
    expect((await call("GET", "/cards/metareview")).body.shownIn).toBe("todo");
    const back = await call("POST", "/cards/meta/reopen");
    expect(back.body).toMatchObject({ column: "doing", doneAt: null });
    const kinds = (await call("GET", "/cards/meta")).body.history.map((e: { kind: string; actor: string }) => `${e.kind}:${e.actor}`);
    expect(kinds).toEqual(["created:agent", "completed:agent", "reopened:user"]);
  });

  it("moves between columns and reorders by neighbours", async () => {
    const { call } = setup();
    const r = await call("POST", "/cards/pricing/move", { column: "backlog", before: "roadmap" });
    expect(r.body.card.column).toBe("backlog");
    const backlog = (await call("GET", "/cards?column=backlog")).body.map((c: { id: string }) => c.id);
    expect(backlog.indexOf("pricing")).toBe(backlog.indexOf("roadmap") - 1);
    const s = await call("POST", "/cards/pricing/move", { column: "doing" });
    expect(s.body.card.column).toBe("doing");
    const hist = (await call("GET", "/cards/pricing")).body.history.map((e: { kind: string }) => e.kind);
    expect(hist).toEqual(["created", "moved", "started"]);
    expect(s.body.card.prevColumn).toBe("backlog");
    expect((await call("POST", "/cards/pricing/move", { column: "done" })).body.card.column).toBe("done");
  });

  it("renumbers ranks when they get too close", async () => {
    const { call, store } = setup();
    // alternately drop two cards just below the same card, halving the gap each time
    for (let i = 0; i < 60; i++) {
      const [mover, below] = i % 2 ? ["internet", "sam"] : ["sam", "internet"];
      await call("POST", `/cards/${mover}/move`, { after: "analytics", before: below });
    }
    const ranks = store.cards().map((c) => c.rank);
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it("edits fields and refuses bad input", async () => {
    const { call } = setup();
    const e = await call("PATCH", "/cards/lamp", { date: "2026-12-08", tags: ["home", "learn"], pinned: true });
    expect(e.body).toMatchObject({ date: "2026-12-08", tags: ["home", "learn"], pinned: true, shownIn: "waiting", late: true });
    expect((await call("PATCH", "/cards/lamp", { date: "tomorrow" })).status).toBe(400);
    expect((await call("PATCH", "/cards/lamp", { colour: "red" })).body.error).toMatch(/Unknown field: colour/);
    expect((await call("PATCH", "/cards/lamp", { tags: ["nope"] })).status).toBe(400);
    expect((await call("PATCH", "/cards/nope", { title: "x" })).status).toBe(404);
  });

  it("adds and ticks steps", async () => {
    const { call } = setup();
    const a = await call("POST", "/cards/internet/steps", { title: "Find the account number" });
    const step = a.body.steps[0];
    const t = await call("PATCH", `/cards/internet/steps/${step.id}`, { done: true });
    expect(t.body.steps[0].done).toBe(true);
    expect((await call("DELETE", `/cards/internet/steps/${step.id}`)).body.steps).toEqual([]);
  });

  it("sets dependencies without loops, and waiting-on entries", async () => {
    const { call } = setup();
    expect((await call("PUT", "/cards/copy/dependencies", { dependsOn: [["announce"]] })).body.error).toMatch(/loop/);
    const d = await call("PUT", "/cards/internet/dependencies", { dependsOn: [["stay", "lamp"]] });
    expect(d.body).toMatchObject({ dependsOn: [["stay", "lamp"]], shownIn: "waiting" });
    const w = await call("POST", "/cards/stay/waiting-on", { text: "a reply from Sam", checkBack: "2026-12-11" });
    expect(w.body).toMatchObject({ shownIn: "waiting", waitingOn: [{ text: "a reply from Sam", checkBack: "2026-12-11" }] });
    expect((await call("POST", "/cards/stay/waiting-on/resolve", {})).body).toMatchObject({ waitingOn: [], shownIn: "todo" });
  });

  it("creates cards with attribution", async () => {
    const { call } = setup();
    const r = await call("POST", "/cards", { title: "Renew the library card", tags: ["home"], steps: ["Find the old card"], source: { project: "errands" } }, "agent");
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ column: "todo", owner: "user", source: { actor: "agent", project: "errands" }, steps: [{ title: "Find the old card", done: false }] });
    expect((await call("POST", "/cards", { notes: "no title" })).status).toBe(400);
  });
});

describe("tags", () => {
  it("creates tags with a derived id and a free colour", async () => {
    const { call } = setup();
    const t = await call("POST", "/tags", { name: "Side Project!" });
    expect(t.status).toBe(201);
    expect(t.body).toMatchObject({ id: "side-project", name: "Side Project!" });
    expect(["#7aa2ff", "#ffb547", "#4fd1b8", "#c3a6ff"]).not.toContain(t.body.color);
    expect((await call("POST", "/tags", { name: "side project!" })).status).toBe(409);
    expect((await call("POST", "/tags", { name: "" })).status).toBe(400);
    const c = await call("POST", "/cards", { title: "Sketch the idea", tags: ["side-project"], rank: -5 });
    expect(c.body.rank).toBe(-5);
  });
});

describe("deleting and tag edits", () => {
  it("hides a deleted card, unblocks its dependents, and restores it", async () => {
    const { call } = setup();
    expect((await call("GET", "/cards/metareview")).body.shownIn).toBe("waiting");
    expect((await call("DELETE", "/cards/meta")).body).toEqual({ deleted: "meta" });
    expect((await call("GET", "/cards/meta")).status).toBe(404);
    expect((await call("GET", "/cards/metareview")).body.shownIn).toBe("todo");
    const r = await call("POST", "/cards/meta/restore");
    expect(r.body).toMatchObject({ id: "meta", column: "doing" });
    const kinds = (await call("GET", "/cards/meta")).body.history.map((e: { kind: string }) => e.kind);
    expect(kinds.slice(-2)).toEqual(["deleted", "restored"]);
  });

  it("renames and recolours tags", async () => {
    const { call } = setup();
    expect((await call("PATCH", "/tags/home", { name: "Flat", color: "#ff7eb6" })).body).toEqual({ id: "home", name: "Flat", color: "#ff7eb6" });
    expect((await call("PATCH", "/tags/home", { name: "travel" })).status).toBe(409);
    expect((await call("PATCH", "/tags/home", { color: "pink" })).status).toBe(400);
  });
});
