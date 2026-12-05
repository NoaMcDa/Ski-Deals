/** Party storage in Cloudflare D1: one row per Party, its data as JSON, with a version for safe concurrent saves. */
import type { PartyRow, PartyStore } from './api';
import type { CacheRow, OfferCache } from './deals';

/** The parts of the D1 binding this store uses, so it type-checks without the Workers types. */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<{ meta: { changes?: number } }>;
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
    };
  };
  exec(sql: string): Promise<unknown>;
}

export const SCHEMA = `CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, version INTEGER NOT NULL, party TEXT NOT NULL, access TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;

/** Answers from the deal sources, shared by every Party: one row per search (site, resort, week). */
export const CACHE_SCHEMA = `CREATE TABLE IF NOT EXISTS source_cache (key TEXT PRIMARY KEY, fetched_at TEXT NOT NULL, data TEXT, error TEXT)`;

let schemaReady = false;

export class D1Store implements PartyStore {
  constructor(private db: D1Like) {}

  /** Creates the table on first use, so a fresh database works without a manual migration. */
  async ready() {
    if (!schemaReady) {
      await this.db.exec(SCHEMA);
      await this.db.exec(CACHE_SCHEMA);
      schemaReady = true;
    }
  }

  async get(id: string): Promise<PartyRow | null> {
    const r = await this.db.prepare('SELECT id, version, party, access FROM parties WHERE id = ?')
      .bind(id).first<{ id: string; version: number; party: string; access: string }>();
    return r ? { id: r.id, version: r.version, party: JSON.parse(r.party), access: JSON.parse(r.access) } : null;
  }

  async insert(row: PartyRow): Promise<void> {
    const now = new Date().toISOString();
    await this.db.prepare('INSERT INTO parties (id, version, party, access, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(row.id, row.version, JSON.stringify(row.party), JSON.stringify(row.access), now, now).run();
  }

  async update(row: PartyRow, expectedVersion: number): Promise<boolean> {
    const res = await this.db.prepare('UPDATE parties SET version = ?, party = ?, access = ?, updated_at = ? WHERE id = ? AND version = ?')
      .bind(row.version, JSON.stringify(row.party), JSON.stringify(row.access), new Date().toISOString(), row.id, expectedVersion).run();
    return (res.meta.changes ?? 0) === 1;
  }
}

/** The deal sources' answers in D1. */
export class D1Cache implements OfferCache {
  constructor(private db: D1Like) {}

  async getMany(keys: string[]): Promise<CacheRow[]> {
    const out: CacheRow[] = [];
    // D1 allows about 100 bound values per statement.
    for (let i = 0; i < keys.length; i += 90) {
      const chunk = keys.slice(i, i + 90);
      const res = await this.db.prepare(`SELECT key, fetched_at, data, error FROM source_cache WHERE key IN (${chunk.map(() => '?').join(',')})`)
        .bind(...chunk).all<{ key: string; fetched_at: string; data: string | null; error: string | null }>();
      for (const r of res.results) out.push({ key: r.key, fetchedAt: r.fetched_at, data: r.data ? JSON.parse(r.data) : null, error: r.error });
    }
    return out;
  }

  async list(prefix: string, limit: number): Promise<CacheRow[]> {
    const esc = prefix.replace(/[\\%_]/g, (c) => `\\${c}`);
    const res = await this.db.prepare("SELECT key, fetched_at, data, error FROM source_cache WHERE key LIKE ? ESCAPE '\\' ORDER BY fetched_at LIMIT ?")
      .bind(`${esc}%`, limit).all<{ key: string; fetched_at: string; data: string | null; error: string | null }>();
    return res.results.map((r) => ({ key: r.key, fetchedAt: r.fetched_at, data: r.data ? JSON.parse(r.data) : null, error: r.error }));
  }

  async remove(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM source_cache WHERE key = ?').bind(key).run();
  }

  async put(row: CacheRow): Promise<void> {
    await this.db.prepare('INSERT INTO source_cache (key, fetched_at, data, error) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, data = excluded.data, error = excluded.error')
      .bind(row.key, row.fetchedAt, row.data === null ? null : JSON.stringify(row.data), row.error).run();
  }
}
