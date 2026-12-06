import { resolve } from "node:path";

export const PORT = Number(process.env.PORT ?? 4310);
export const DB_FILE = resolve(process.env.SQUIRE_DB ?? "data/squire.db");
