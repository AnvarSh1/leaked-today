import type { Env, Store } from "./types";

const KEY = "store:v1";

export function emptyStore(): Store {
  return { version: 1, updatedAt: new Date(0).toISOString(), incidents: [], lastFetched: {} };
}

export async function loadStore(env: Env): Promise<Store | null> {
  const s = await env.LEAKS.get<Store>(KEY, "json");
  return s && s.version === 1 ? s : null;
}

export async function saveStore(env: Env, store: Store): Promise<void> {
  await env.LEAKS.put(KEY, JSON.stringify(store));
}
