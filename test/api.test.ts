import { describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { seed } from "../server/seed.js";
import { Store } from "../server/store.js";

const clock = () => new Date("2026-12-09T10:00:00");
const setup = () => {
  const store = new Store(openDb(":memory:"), clock);
  seed(store, store.today());
  return createApp(store);
};

describe("REST API", () => {
  it("serves the whole board", async () => {
    const res = await setup().request("/api/board");
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.today).toBe("2026-12-09");
    expect(b.tags).toHaveLength(4);
    const beta = b.cards.find((c: { id: string }) => c.id === "beta");
    expect(beta.dependsOn).toEqual([["sam", "priya"]]);
    expect(beta.steps.map((s: { title: string }) => s.title)).toEqual(["Send the test link", "Collect notes", "Summarise"]);
    expect(b.cards.find((c: { id: string }) => c.id === "backup").tags).toEqual(["home", "launch"]);
  });

  it("filters cards by where they show", async () => {
    const app = setup();
    const ids = async (q: string) => ((await (await app.request(`/api/cards?${q}`)).json()) as { id: string }[]).map((c) => c.id);
    expect(await ids("late=1")).toEqual(["copy", "passport", "domain", "design", "meta"]);
    expect(await ids("column=todo&late=1")).toEqual(["copy", "passport", "domain"]);
    expect(await ids("column=waiting&tag=travel")).toEqual(["flights", "insurance", "visa"]);
    expect(await ids("q=privacy")).toEqual(["analytics", "privacy"]);
    expect(await ids("column=done")).not.toHaveLength(0);
    expect(await ids("")).not.toContain("hosting");
  });

  it("returns one card with its history, or 404", async () => {
    const app = setup();
    const c = await (await app.request("/api/cards/insurance")).json();
    expect(c.shownIn).toBe("waiting");
    expect(c.waitingOn[0]).toMatchObject({ text: "a quote from the insurer", checkBack: "2026-12-12" });
    expect(c.history[0].kind).toBe("created");
    expect((await app.request("/api/cards/nope")).status).toBe(404);
  });
});
