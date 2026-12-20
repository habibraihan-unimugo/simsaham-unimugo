import pg from 'pg';
import { clientConfig } from './db.js';
import type { Config } from './config.js';
import { log } from './log.js';

const LOCK_KEY = 7_468_242_601; // sembarang, khusus SIMSAHAM

/**
 * Menjamin hanya satu proses engine yang aktif, lewat advisory lock PostgreSQL yang
 * otomatis lepas saat proses mati. Koneksi yang sama mendengarkan notifikasi order.
 * Butuh koneksi langsung / session pooler; transaction pooler tidak mendukung keduanya.
 */
export class Leader {
  private client: pg.Client | null = null;
  private closed = false;
  active = false;

  constructor(
    private readonly config: Config,
    private readonly on: {
      acquired: () => Promise<void>;
      lost: () => Promise<void>;
      order: (payload: string) => void;
    },
  ) {}

  async run(): Promise<void> {
    let announcedStandby = false;
    while (!this.closed) {
      const client = new pg.Client(clientConfig(this.config));
      const dead = new Promise<void>((resolve) => {
        client.once('end', resolve);
        client.on('error', () => resolve()); // on, bukan once: error kedua tanpa listener mematikan proses
      });
      try {
        await client.connect();
        this.client = client;
        for (;;) {
          const { rows } = await client.query<{ ok: boolean }>('select pg_try_advisory_lock($1) as ok', [LOCK_KEY]);
          if (rows[0]?.ok) break;
          if (!announcedStandby) log.warn('engine lain sedang aktif, menunggu giliran (standby)');
          announcedStandby = true;
          await sleep(1_000);
          if (this.closed) return;
        }
        announcedStandby = false;
        client.on('notification', (n) => n.payload && this.on.order(n.payload));
        await client.query('listen simsaham_order');
        log.info('engine aktif');
        this.active = true;
        await this.on.acquired();
        await dead;
      } catch (err) {
        if (!this.closed) log.error('koneksi utama database bermasalah', { err });
      }
      const wasActive = this.active;
      this.active = false;
      this.client = null;
      client.end().catch(() => {});
      if (wasActive && !this.closed) await this.on.lost();
      if (!this.closed) await sleep(1_000);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.active = false;
    await this.client?.end().catch(() => {});
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
