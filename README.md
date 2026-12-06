# Tracker

A personal task board that an AI agent keeps up to date. The agent adds and updates cards
as you work; you open the board to see what matters and tick things off.

Status: milestone 1 of the [spec](docs/spec.md#9-milestones). The server, database and
read API work, and the board renders read-only with the real column rules. Editing comes next.

## Run it

Needs Node 22.13 or newer.

```sh
npm install
npm run dev        # API on :4310, UI with hot reload on http://localhost:5173
```

On first start the database (`data/tracker.db`) is created and filled with generic sample
data. `npm run seed -- --reset` replaces whatever is there with the sample data again.

For a single server without hot reload: `npm run build && npm start`, then open
http://localhost:4310.

| Script | |
|---|---|
| `npm test` | Column rules and API tests |
| `npm run typecheck` | TypeScript, no output |

## API

| Endpoint | |
|---|---|
| `GET /api/board` | Tags and all cards, as the UI uses them |
| `GET /api/tags` | Tags |
| `GET /api/cards` | Open cards. Filters: `tag`, `column` (overdue, doing, todo, waiting, backlog, done), `q`, `done=1` |
| `GET /api/cards/:id` | One card with its history |

## Layout

- `shared/`: types and the column rules, used by both server and UI
- `server/`: HTTP API, SQLite storage, sample data
- `web/`: the board UI (Vite, TypeScript, no framework)
- `docs/spec.md`: what it is and how it behaves; `docs/prototype.html`: the design reference
