// Launcher for MCP clients: `node <path-to-squire-repo>/mcp/run.mjs` works from any folder.
// Registers the TypeScript loader from this repository, then starts the server.
import { register } from "tsx/esm/api";

register();
await import("./index.ts");
