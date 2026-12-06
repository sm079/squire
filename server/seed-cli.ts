/**
 * npm run seed            add the sample data to an empty board
 * npm run seed -- --reset replace everything with the sample data
 * npm run clear           remove everything (cards, tags, history)
 */
import { DB_FILE } from "./config.js";
import { openDb } from "./db.js";
import { seed } from "./seed.js";
import { Store } from "./store.js";

const store = new Store(openDb(DB_FILE));
if (process.argv.includes("--clear")) {
  store.wipe();
  console.log(`Cleared ${DB_FILE}. The board is empty.`);
  process.exit(0);
}
if (process.argv.includes("--reset")) store.wipe();
else if (!store.isEmpty()) {
  console.error("The board already has cards. Use --reset to replace them with the sample data.");
  process.exit(1);
}
seed(store, store.today());
console.log(`Sample data written to ${DB_FILE}`);
