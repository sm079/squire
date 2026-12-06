import { resolve } from "node:path";

export const PORT = Number(process.env.PORT ?? 4310);
export const DB_FILE = resolve(process.env.TRACKER_DB ?? "data/tracker.db");
