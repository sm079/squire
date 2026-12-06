/** Thin client for the REST API. Every write is sent as the user. */
import type { BoardData, Card, Column, Tag } from "../../shared/types.js";

/** Identifies this tab, so it can ignore its own changes when they come back on the event stream. */
export const CLIENT = crypto.randomUUID();

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-actor": "user", "x-client": CLIENT },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `The server answered ${res.status}.`);
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  board: () => req<BoardData>("GET", "/board"),
  complete: (id: string, doneAt?: string | null) => req<Card>("POST", `/cards/${enc(id)}/complete`, doneAt ? { doneAt } : {}),
  reopen: (id: string, column?: Column) => req<Card>("POST", `/cards/${enc(id)}/reopen`, column ? { column } : {}),
  move: (id: string, m: { column?: Column; rank?: number }) =>
    req<{ card: Card; renumbered: boolean }>("POST", `/cards/${enc(id)}/move`, m),
  patch: (id: string, p: Partial<Pick<Card, "title" | "notes" | "date" | "pinned" | "tags" | "label">>) =>
    req<Card>("PATCH", `/cards/${enc(id)}`, p),
  create: (c: { title: string; tags?: string[]; rank?: number; column?: Column }) => req<Card>("POST", "/cards", c),
  createTag: (name: string) => req<Tag>("POST", "/tags", { name }),
  setDeps: (id: string, dependsOn: string[][]) => req<Card>("PUT", `/cards/${enc(id)}/dependencies`, { dependsOn }),
  addWaiting: (id: string, text: string, checkBack: string | null) => req<Card>("POST", `/cards/${enc(id)}/waiting-on`, { text, checkBack }),
  del: (id: string) => req<{ deleted: string }>("DELETE", `/cards/${enc(id)}`, {}),
  restore: (id: string) => req<Card>("POST", `/cards/${enc(id)}/restore`, {}),
  renameStep: (id: string, step: number, title: string) => req<Card>("PATCH", `/cards/${enc(id)}/steps/${step}`, { title }),
  removeStep: (id: string, step: number) => req<Card>("DELETE", `/cards/${enc(id)}/steps/${step}`, {}),
  updateTag: (id: string, p: { name?: string; color?: string }) => req<Tag>("PATCH", `/tags/${enc(id)}`, p),
  resolveWaiting: (id: string, entry: number) => req<Card>("POST", `/cards/${enc(id)}/waiting-on/resolve`, { id: entry }),
  addStep: (id: string, title: string) => req<Card>("POST", `/cards/${enc(id)}/steps`, { title }),
  setStep: (id: string, step: number, done: boolean) => req<Card>("PATCH", `/cards/${enc(id)}/steps/${step}`, { done }),
};
