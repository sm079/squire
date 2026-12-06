# Squire

**A personal task board that your AI agent keeps up to date.**

While you work or chat with an agent, it adds cards, splits them into steps, records what
they're waiting on and keeps the notes current. You open the board to see what matters and
tick things off. Squire runs locally: one Node process, one SQLite file, nothing in the cloud.

![Squire in dark and light themes, with a card being completed](docs/screenshot.png)

## Why

To-do apps assume you do the bookkeeping. If an agent is already doing the work beside you
(drafting the email, finding the form, noticing the deadline), it can also keep the list.
Squire is built around that split:

- **The agent fills it.** Through MCP, any agent session can find, create, update, complete
  and reorganise cards, with every change attributed to it and the project it came from.
- **You look and tick.** The board is calm to read and rewarding to finish things on.
- **State and priority, never time.** Columns say where work stands. A date is just a
  property of a card that drives its countdown label.

## Features

- **Columns that mean something:** Doing, To do, Backlog and Done are yours. Waiting fills
  itself with cards blocked by other cards or by something outside the board (a reply, a
  person, a portal opening), and they return on their own once unblocked.
- **Dependencies** between cards, including alternatives ("waits on Sam *or* Priya").
- **Steps** with a progress bar and the next step on the card.
- **Late is a label, not a column:** red countdowns, plus a Late list in the Overview.
- **Overview column:** cleared-today ring, last 14 days and streak, counts, pinned cards,
  upcoming deadlines, and the cards that unblock the most.
- **Completion that feels like something:** pop, sparks, strike-through, fold away, Undo,
  and a glow on anything it unblocked.
- **Live updates:** cards the agent adds or changes slide in with a small dot until you've
  seen them.
- **Tags** (several per card), search, an owner filter, and dark and light themes.
- **Keyboard first:** everything works without a mouse (see below).

## Getting started

Requires Node.js 22.13 or newer.

```sh
git clone <repository-url> squire
cd squire
npm install
npm run build
npm start          # http://localhost:4310
```

The board starts empty. To look around first, `npm run seed` fills it with generic sample
data, and `npm run clear` empties it again. Data lives in `data/squire.db`.

The server listens on `127.0.0.1` only.

## Connect an agent

Squire includes an MCP server (stdio) that talks to the running board. With Squire running,
register it with your MCP client using the absolute path to this folder.

Claude Code:

```sh
claude mcp add squire -- node /path/to/squire/mcp/run.mjs
```

Other clients that take a JSON config:

```json
{
  "mcpServers": {
    "squire": { "command": "node", "args": ["/path/to/squire/mcp/run.mjs"] }
  }
}
```

The agent can do everything the board's UI can:

| Area | Tools |
|---|---|
| Cards | `list_cards`, `get_card`, `create_card`, `update_card`, `move_card`, `pin_card`, `add_note` |
| Finishing | `complete_card`, `reopen_card`, `delete_card`, `restore_card` |
| Steps | `add_step`, `set_step`, `remove_step` |
| Blockers | `set_dependencies`, `set_waiting_on`, `clear_waiting_on` |
| Tags | `list_tags`, `create_tag`, `update_tag` |

The server's instructions and tool descriptions tell the agent how to keep the board tidy:
look for an existing card before creating one, keep titles short and imperative, put detail
in notes and steps, record what a card is waiting on, and prefer completing over deleting.

Changes are credited to the agent, with the folder the client started the server in as
the source project. Optional environment variables: `SQUIRE_URL` (default
`http://127.0.0.1:4310`) and `SQUIRE_PROJECT` (overrides the source project).

## Using the board

| Key | Action |
|---|---|
| `N` | New card (added to the top of To do) |
| `↑` `↓` / `←` `→` | Move between cards / columns |
| `Enter` | Open or close a card |
| `E` | Edit the card |
| `X` | Complete |
| `S` | Start / pause |
| `P` | Pin / unpin |
| `Alt` + `↑` `↓` | Change priority |
| `Alt` + `←` `→` | Move the card to the next column that accepts it |
| `[` `]` | Previous / next column |
| `/` | Search |

Cards can also be dragged between and within columns; columns that won't accept the card
dim while you drag. One rule decides that: a column accepts a card if the card would end up
showing there.

<details>
<summary><b>HTTP API</b></summary>

The UI and the MCP server use the same local API, so it's also there for scripts.

| Endpoint | |
|---|---|
| `GET /api/board` | Tags and all cards |
| `GET /api/events` | Server-sent events: one `change` event per write (`{ kind, card, actor }`) |
| `GET /api/tags`, `POST /api/tags`, `PATCH /api/tags/:id` | Tags; create or change with `{ name, color? }` |
| `GET /api/cards` | Open cards. Filters: `tag`, `column` (doing, todo, waiting, backlog, done), `late=1`, `q`, `done=1` |
| `GET /api/cards/:id` | One card with its history |
| `POST /api/cards` | Create: `title`, plus optional `notes`, `date`, `column`, `tags`, `label`, `owner`, `steps`, `dependsOn`, `waitingOn` |
| `PATCH /api/cards/:id` | Edit `title`, `short`, `notes`, `date`, `label`, `owner`, `tags`, `pinned` |
| `POST /api/cards/:id/move` | `column` and/or a place: `rank`, or `after` / `before` (neighbouring card ids) |
| `POST /api/cards/:id/complete`, `/reopen` | Finish, or put back (to its previous column unless `column` is given) |
| `POST /api/cards/:id/steps`, `PATCH` / `DELETE .../steps/:step` | Add, tick or rename, remove a step |
| `PUT /api/cards/:id/dependencies` | `dependsOn`: groups of alternatives, e.g. `[["a"],["b","c"]]` = a and (b or c) |
| `POST /api/cards/:id/waiting-on`, `.../waiting-on/resolve` | Add `{ text, checkBack? }`; resolve one (`id`) or all |
| `POST /api/cards/:id/notes` | Append `note` to the notes |
| `DELETE /api/cards/:id`, `POST /api/cards/:id/restore` | Hide a card (kept with its history), or bring it back |

Writes record who made them: send `X-Actor: agent` from an agent (default `user`), and
optionally a `source` object in the body (`project`, `label`, `link`). Errors come back as
`{ "error": "..." }` with status 400, 404 or 409.

</details>

## Development

```sh
npm run dev        # API on :4310 with restart on change, UI with hot reload on :5173
npm test           # column rules, API and MCP (end to end) tests
npm run typecheck
```

| Folder | |
|---|---|
| `shared/` | Types and the column rules, used by the server, the UI and the MCP server |
| `server/` | HTTP API ([Hono](https://hono.dev)), SQLite storage (`node:sqlite`), sample data |
| `mcp/` | The MCP server ([official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)) |
| `web/` | The board: Vite and TypeScript, no framework |
| `docs/` | [Product spec](docs/spec.md) and the [interactive prototype](docs/prototype.html) the design came from |

The spec is the source of truth for behaviour, including the decisions behind it and what
is deliberately left out (calendar view, sync, notifications, phone access).

## License

Squire is free software under the [GNU Affero General Public License v3.0](LICENSE) or
later. You can use, change and share it, but anything you build on it must be released
under the same licence, with its source, including when you run a modified version as a
service for others.
