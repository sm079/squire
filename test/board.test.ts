import { describe, expect, it } from "vitest";
import { BoardRules, addDays, daysUntil, isValidDay } from "../shared/board.js";
import type { Card } from "../shared/types.js";

const T = "2026-12-09";
let n = 0;
const mk = (p: Partial<Card>): Card => ({
  id: `c${++n}`, title: "t", short: null, notes: "", date: null, column: "todo", prevColumn: null, rank: n,
  tags: [], label: null, owner: "user", steps: [], dependsOn: [], waitingOn: [], pinned: false, source: null,
  createdAt: "", updatedAt: "", doneAt: null, ...p,
});

describe("days", () => {
  it("counts days and validates keys", () => {
    expect(daysUntil("2026-12-08", T)).toBe(-1);
    expect(addDays(T, 23)).toBe("2027-01-01");
    expect(isValidDay("2026-02-30")).toBe(false);
    expect(isValidDay("2026-02-28")).toBe(true);
  });
});

describe("where a card shows", () => {
  it("follows done > doing > waiting > own column; late is only a property", () => {
    const dep = mk({ id: "dep" });
    const cards = [
      dep,
      mk({ id: "done", column: "done", date: "2026-12-01" }),
      mk({ id: "doingLate", column: "doing", date: "2026-12-01", dependsOn: [["dep"]] }),
      mk({ id: "late", date: "2026-12-08", dependsOn: [["dep"]] }),
      mk({ id: "blocked", dependsOn: [["dep"]] }),
      mk({ id: "waits", column: "backlog", waitingOn: [{ id: 1, text: "a reply", checkBack: null }] }),
      mk({ id: "later", column: "backlog", date: "2026-12-20" }),
    ];
    const r = new BoardRules(cards, T);
    const at = (id: string) => r.shownIn(r.byId.get(id)!);
    expect(at("done")).toBe("done");
    expect(at("doingLate")).toBe("doing");
    expect(at("late")).toBe("waiting");
    expect(r.isLate(r.byId.get("late")!)).toBe(true);
    expect(r.isLate(r.byId.get("done")!)).toBe(false);
    expect(at("blocked")).toBe("waiting");
    expect(at("waits")).toBe("waiting");
    expect(at("later")).toBe("backlog");
    expect(r.dependents("dep").map((c) => c.id)).toEqual(["doingLate", "late", "blocked"]);
  });

  it("treats a group as met when any alternative is done", () => {
    const a = mk({ id: "a" }), b = mk({ id: "b", column: "done" }), c = mk({ id: "x" });
    const r = new BoardRules([a, b, c, mk({ id: "or", dependsOn: [["a", "b"]] }), mk({ id: "and", dependsOn: [["a"], ["b"]] }), mk({ id: "gone", dependsOn: [["deleted"]] })], T);
    expect(r.shownIn(r.byId.get("or")!)).toBe("todo");
    expect(r.shownIn(r.byId.get("and")!)).toBe("waiting");
    expect(r.openGroups(r.byId.get("and")!)).toEqual([["a"]]);
    expect(r.shownIn(r.byId.get("gone")!)).toBe("todo");
  });

  it("accepts a drop only where the card would end up showing", () => {
    const blocker = mk({ id: "blocker" });
    const lateStarted = mk({ column: "doing", prevColumn: "backlog", date: "2026-12-08" });
    const lateTodo = mk({ column: "todo", date: "2026-12-01" });
    const blockedStarted = mk({ column: "doing", prevColumn: "todo", dependsOn: [["blocker"]] });
    const plain = mk({ column: "todo" });
    const r = new BoardRules([blocker, lateStarted, blockedStarted, plain], T);
    // being late changes nothing about where a card can go
    expect(r.dropColumn(lateStarted, "backlog")).toBe("backlog");
    expect(r.dropColumn(lateTodo, "backlog")).toBe("backlog");
    expect(r.accepts(lateStarted, "waiting")).toBe(false);
    expect(r.dropColumn(blockedStarted, "waiting")).toBe("todo");
    // nothing else can be put in the automatic column
    expect(r.accepts(plain, "waiting")).toBe(false);
    expect(r.dropColumn(plain, "backlog")).toBe("backlog");
    expect(r.dropColumn(plain, "done")).toBe("done");
    expect(r.pauseColumn(mk({ column: "doing" }))).toBe("todo");
  });

  it("says which columns would accept a card", () => {
    const blocked = mk({ dependsOn: [["nope-open"]] });
    const r = new BoardRules([mk({ id: "nope-open" }), blocked], T);
    expect(r.wouldShowIn(blocked, "doing")).toBe(true);
    expect(r.wouldShowIn(blocked, "todo")).toBe(false);
  });
});
