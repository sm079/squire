/** npm run seed [-- --reset]: add the sample data; --reset clears the database first. */
import { DB_FILE } from "./config.js";
import { openDb } from "./db.js";
import { seed } from "./seed.js";
import { Store } from "./store.js";

const store = new Store(openDb(DB_FILE));
if (process.argv.includes("--reset")) store.wipe();
else if (!store.isEmpty()) {
  console.error("The database already has cards. Use --reset to replace them with the sample data.");
  process.exit(1);
}
seed(store, store.today());
console.log(`Sample data written to ${DB_FILE}`);
