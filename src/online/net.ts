// ============================================================
// The opt-in online services (place search, trails near here, weather)
// share this: a JSON request with a time limit, nothing sent but the
// URL, and an answer kept for a while so a screen opened twice asks once.
// ============================================================

import { online } from '../map/tilecache';

export class OfflineError extends Error {
  constructor() {
    super('offline');
    this.name = 'OfflineError';
  }
}

const kept = new Map<string, { at: number; data: unknown }>();

export async function getJson(url: string, opts: { signal?: AbortSignal; keepMs?: number; timeoutMs?: number } = {}): Promise<unknown> {
  const hit = kept.get(url);
  if (hit && Date.now() - hit.at < (opts.keepMs ?? 600_000)) return hit.data;
  if (!online()) throw new OfflineError();
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
  // No cookies, no referrer: the URL is all that goes.
  const res = await fetch(url, { signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data: unknown = await res.json();
  kept.set(url, { at: Date.now(), data });
  if (kept.size > 60) kept.delete(kept.keys().next().value!);
  return data;
}
