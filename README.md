# Tracker

A personal task board that an AI agent keeps up to date. The agent adds and updates cards
as you work; you open the board to see what matters and tick things off.

![The board in dark and light themes, with a card being completed](docs/screenshot.png)

Status: milestones 1–4 of the [spec](docs/spec.md#9-milestones) are built: the board,
interactions, editing (including deleting with undo), MCP for agents, and live updates.

## Run it

Needs Node 22.13 or newer.

```sh
npm install
npm run dev        # API on :4310, UI with hot reload on http://localhost:5173
```

The database (`data/tracker.db`) is created on first start, empty. To look around first,
`npm run seed` fills an empty board with generic sample data; `npm run clear` empties it
again (cards, tags and history).

For a single server without hot reload: `npm run build && npm start`, then open
http://localhost:4310.

| Script | |
|---|---|
| `npm test` | Column rules, API and MCP tests |
| `npm run typecheck` | TypeScript, no output |

## Connect an agent (MCP)

The MCP server runs over stdio and talks to the tracker's API, so start the tracker first
(`npm start` or `npm run dev`). Register it with your MCP client using the absolute path of
this folder, for example in Claude Code:

```sh
claude mcp add tracker -- node /path/to/tracker/mcp/run.mjs
```

Tools: `list_tags`, `create_tag`, `update_tag`, `list_cards`, `get_card`, `create_card`, `update_card`, `move_card`,
`complete_card`, `reopen_card`, `delete_card`, `restore_card`, `add_step`, `set_step`,
`remove_step`, `set_dependencies`,
`set_waiting_on`, `clear_waiting_on`, `pin_card`, `add_note`. Their descriptions tell the
agent how to keep the board tidy (look before creating, short titles, detail in notes,
record what a card waits on, prefer completing over deleting). The agent can do everything
the board's UI can.

Changes are attributed to the agent, with the folder the client started the server in as
the source project. Optional environment: `TRACKER_URL` (default `http://127.0.0.1:4310`),
`TRACKER_PROJECT` (overrides the source project).

## API

| Endpoint | |
|---|---|
| `GET /api/board` | Tags and all cards, as the UI uses them |
| `GET /api/events` | Server-sent events: one `change` event per write (`{ kind, card, actor }`) |
| `GET /api/tags`, `POST /api/tags`, `PATCH /api/tags/:id` | Tags; create or change with `{ name, color? }` |
| `GET /api/cards` | Open cards. Filters: `tag`, `column` (doing, todo, waiting, backlog, done), `late=1`, `q`, `done=1` |
| `GET /api/cards/:id` | One card with its history |
| `POST /api/cards` | Create: `title`, plus optional `notes`, `date`, `column`, `tags`, `label`, `owner`, `steps`, `dependsOn`, `waitingOn` |
| `PATCH /api/cards/:id` | Edit `title`, `short`, `notes`, `date`, `label`, `owner`, `tags`, `pinned` |
| `POST /api/cards/:id/move` | `column` and/or a place: `rank`, or `after` / `before` (neighbouring card ids) |
| `POST /api/cards/:id/complete`, `/reopen` | Finish, or put back (to its previous column unless `column` is given) |
| `POST /api/cards/:id/steps`, `PATCH`/`DELETE .../steps/:step` | Add, tick or rename, remove a step |
| `PUT /api/cards/:id/dependencies` | `dependsOn`: groups of alternatives, e.g. `[["a"],["b","c"]]` = a and (b or c) |
| `POST /api/cards/:id/waiting-on`, `.../waiting-on/resolve` | Add `{ text, checkBack? }`; resolve one (`id`) or all |
| `POST /api/cards/:id/notes` | Append `note` to the notes |
| `DELETE /api/cards/:id`, `POST /api/cards/:id/restore` | Hide a card (kept with its history), or bring it back |

Writes record who made them: send `X-Actor: agent` from an agent (default `user`), and
optionally a `source` object in the body (`project`, `label`, `link`). Errors come back as
`{ "error": "..." }` with status 400 or 404.

## Layout

- `shared/`: types and the column rules, used by both server and UI
- `server/`: HTTP API, SQLite storage, sample data
- `mcp/`: the MCP server for agents
- `web/`: the board UI (Vite, TypeScript, no framework)
- `docs/spec.md`: what it is and how it behaves; `docs/prototype.html`: the design reference
