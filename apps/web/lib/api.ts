'use client';

/** fetch + JSON that never throws on a non-JSON error page. The session cookie is sent automatically. */
export async function api<T = unknown>(
  url: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = (await res
    .json()
    .catch(() => ({ error: `unexpected response (${res.status})` }))) as T;
  return { ok: res.ok, status: res.status, data };
}
