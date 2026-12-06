import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { DB_FILE, PORT } from "./config.js";
import { openDb } from "./db.js";
import { Store } from "./store.js";

const store = new Store(openDb(DB_FILE));
// a new board starts empty; `npm run seed` adds sample data for a look around
if (store.isEmpty()) console.log("The board is empty. Add cards in the UI or through an agent, or run `npm run seed` for sample data.");

const app = new Hono();
app.route("/", createApp(store));
// the built UI, when present (npm run build); in development Vite serves it instead
if (existsSync("dist/web")) {
  app.use("/*", serveStatic({ root: "dist/web" }));
  app.get("*", serveStatic({ path: "dist/web/index.html" }));
}

serve({ fetch: app.fetch, port: PORT, hostname: "127.0.0.1" }, ({ port }) =>
  console.log(`Tracker API on http://localhost:${port}  (database: ${DB_FILE})`),
);
