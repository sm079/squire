/** End to end: the MCP server, started as a child process, driving a real API on a spare port. */
import { serve, type ServerType } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { seed } from "../server/seed.js";
import { Store } from "../server/store.js";

let http: ServerType;
let client: Client;
let store: Store;

beforeAll(async () => {
  store = new Store(openDb(":memory:"));
  seed(store, store.today());
  const port = await new Promise<number>((ok) => {
    http = serve({ fetch: createApp(store).fetch, port: 0, hostname: "127.0.0.1" }, (info) => ok(info.port));
  });
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--disable-warning=ExperimentalWarning", "mcp/run.mjs"],
      env: { ...getDefaultEnvironment(), TRACKER_URL: `http://127.0.0.1:${port}`, TRACKER_PROJECT: "errands" },
      stderr: "pipe",
    }),
  );
}, 30_000);

afterAll(async () => {
  await client?.close();
  http?.close();
});

const tool = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { text: (r.content as { type: string; text: string }[]).map((c) => c.text).join("\n"), error: !!r.isError };
};

describe("MCP server", () => {
  it("offers the tools from the spec", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_note", "add_step", "clear_waiting_on", "complete_card", "create_card", "create_tag", "update_tag", "delete_card", "restore_card", "remove_step", "get_card", "list_cards", "list_tags", "move_card", "pin_card", "reopen_card", "set_dependencies", "set_step", "set_waiting_on", "update_card"].sort(),
    );
  });

  it("finds, creates and completes cards as the agent", async () => {
    expect((await tool("list_cards", { q: "passport" })).text).toContain("[passport] Renew the passport");
    const created = await tool("create_card", { title: "Renew the library card", tags: ["home"], steps: ["Find the old card"], source: { label: "errands chat" } });
    expect(created.text).toMatch(/Created:\n- \[(\w+)\] Renew the library card · todo · Home · steps 0\/1/);
    const newId = created.text.match(/\[(\w+)\]/)![1];
    await tool("set_waiting_on", { id: newId, text: "the old card to turn up", check_back: "2030-01-02" });
    expect((await tool("list_cards", { column: "waiting", q: "library" })).text).toContain(newId);
    await tool("clear_waiting_on", { id: newId });
    expect((await tool("complete_card", { id: newId, note: "Renewed at the desk." })).text).toBe(`Done: [${newId}] Renew the library card`);
    const card = store.card(newId)!;
    expect(card).toMatchObject({ column: "done", source: { actor: "agent", project: "errands", label: "errands chat" } });
    expect(card.notes).toContain("Renewed at the desk.");
    expect(store.history(newId).every((e) => e.actor === "agent")).toBe(true);
  });

  it("deletes and restores cards", async () => {
    expect((await tool("delete_card", { id: "lamp" })).text).toBe("Deleted: [lamp] Fix the desk lamp. restore_card can bring it back.");
    expect(store.card("lamp")).toBeNull();
    expect((await tool("restore_card", { id: "lamp" })).text).toContain("[lamp] Fix the desk lamp");
    expect(store.history("lamp").slice(-2).map((e) => `${e.kind}:${e.actor}`)).toEqual(["deleted:agent", "restored:agent"]);
  });

  it("reports problems as readable tool errors", async () => {
    const r = await tool("set_dependencies", { id: "copy", depends_on: [["announce"]] });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/loop/);
    expect((await tool("get_card", { id: "nope" })).text).toMatch(/No card with id/);
  });
});
