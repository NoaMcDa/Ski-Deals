/** Party storage in Cloudflare D1: one row per Party, its data as JSON, with a version for safe concurrent saves. */
import type { PartyRow, PartyStore } from './api';

/** The parts of the D1 binding this store uses, so it type-checks without the Workers types. */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<{ meta: { changes?: number } }>;
    };
  };
  exec(sql: string): Promise<unknown>;
}

export const SCHEMA = `CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, version INTEGER NOT NULL, party TEXT NOT NULL, access TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;

let schemaReady = false;

export class D1Store implements PartyStore {
  constructor(private db: D1Like) {}

  /** Creates the table on first use, so a fresh database works without a manual migration. */
  async ready() {
    if (!schemaReady) {
      await this.db.exec(SCHEMA);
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
