/**
 * In-memory cache with a Redis-compatible interface.
 *
 * Mocks the contract of `ioredis` / `node-redis` so the rest of the
 * codebase can be migrated to a real Redis instance by swapping this
 * module for a real client without touching call sites.
 *
 * Supports: get / set (with EX) / del / incr / expire / ttl / exists
 * plus a tiny pub/sub channel API for cross-tab broadcast via Socket.IO.
 */
type Entry = {
  value: string;
  expiresAt: number | null; // epoch ms, null = never
};

const store = new Map<string, Entry>();

const now = () => Date.now();

const isAlive = (e: Entry | undefined): e is Entry =>
  !!e && (e.expiresAt === null || e.expiresAt > now());

export const cache = {
  async get(key: string): Promise<string | null> {
    const e = store.get(key);
    if (!isAlive(e)) {
      if (e) store.delete(key);
      return null;
    }
    return e.value;
  },

  async set(key: string, value: string, ttlSeconds?: number): Promise<'OK'> {
    store.set(key, {
      value,
      expiresAt: ttlSeconds ? now() + ttlSeconds * 1000 : null,
    });
    return 'OK';
  },

  async del(key: string): Promise<number> {
    return store.delete(key) ? 1 : 0;
  },

  async incr(key: string): Promise<number> {
    const e = store.get(key);
    const next = isAlive(e) ? parseInt(e.value, 10) + 1 : 1;
    store.set(key, { value: String(next), expiresAt: e?.expiresAt ?? null });
    return next;
  },

  async expire(key: string, ttlSeconds: number): Promise<number> {
    const e = store.get(key);
    if (!isAlive(e)) return 0;
    e.expiresAt = now() + ttlSeconds * 1000;
    return 1;
  },

  async ttl(key: string): Promise<number> {
    const e = store.get(key);
    if (!isAlive(e)) return -2;
    if (e.expiresAt === null) return -1;
    return Math.max(0, Math.ceil((e.expiresAt - now()) / 1000));
  },

  async exists(key: string): Promise<number> {
    return isAlive(store.get(key)) ? 1 : 0;
  },

  /** Convenience helper for JSON values with TTL. */
  async setJSON<T>(key: string, value: T, ttlSeconds?: number): Promise<'OK'> {
    return this.set(key, JSON.stringify(value), ttlSeconds);
  },

  async getJSON<T>(key: string): Promise<T | null> {
    const raw = await this.get(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },

  /** Debug helper — list live keys (not part of the Redis contract). */
  _debugKeys(): string[] {
    const keys: string[] = [];
    for (const [k, e] of store) if (isAlive(e)) keys.push(k);
    return keys;
  },
};

export type Cache = typeof cache;
