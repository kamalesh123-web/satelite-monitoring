import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

type MissionId = 'Kepler-Array' | 'Helios-4' | 'Europa-Clip';

interface MissionParams {
  orbit: string;
  alt: string;
  inclination: number;
  velocity: number;
  cryo: number;
  gain: number;
  yawTrim: number;
  pitchTrim: number;
  rollTrim: number;
}

type MissionParamMap = Record<MissionId, MissionParams>;

interface SyncLogEntry {
  id: string;
  timestamp: string;
  mission: MissionId;
  summary: string;
  endpoint: string;
  snapshot: MissionParams;
}

interface LocalDbFile {
  missions: MissionParamMap;
  syncLog: SyncLogEntry[];
}

const VALID_MISSIONS: readonly MissionId[] = ['Kepler-Array', 'Helios-4', 'Europa-Clip'];

const DEFAULT_MISSIONS: MissionParamMap = {
  'Kepler-Array': {
    orbit: 'Sun-Earth L2',
    alt: '1,500,000 km',
    inclination: 23.4,
    velocity: 1.4,
    cryo: 3.4,
    gain: 41.2,
    yawTrim: 0.0,
    pitchTrim: 0.0,
    rollTrim: 0.0,
  },
  'Helios-4': {
    orbit: 'Sun-Earth L1',
    alt: '1,480,000 km',
    inclination: 12.0,
    velocity: 1.8,
    cryo: 4.1,
    gain: 38.6,
    yawTrim: 0.4,
    pitchTrim: -0.2,
    rollTrim: 0.0,
  },
  'Europa-Clip': {
    orbit: 'Jovian Elliptical',
    alt: '670,900 km',
    inclination: 44.5,
    velocity: 2.3,
    cryo: 2.9,
    gain: 44.8,
    yawTrim: -0.6,
    pitchTrim: 0.5,
    rollTrim: 0.1,
  },
};

const DEFAULT_SYNC_LOG: SyncLogEntry[] = [
  {
    id: 'init-kepler',
    timestamp: 'Initial Baseline',
    mission: 'Kepler-Array',
    summary: 'INC 23.4° · VEL 1.4 km/s · CRYO 3.4 K · GAIN 41.2 dBi',
    endpoint: 'Baseline Configuration Loaded',
    snapshot: { ...DEFAULT_MISSIONS['Kepler-Array'] },
  },
];

function isValidMissionId(value: string): value is MissionId {
  return (VALID_MISSIONS as readonly string[]).includes(value);
}

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeMissionPayload(body: unknown, base: MissionParams): MissionParams {
  const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  return {
    orbit: base.orbit,
    alt: base.alt,
    inclination: Number(clampNumber(obj.inclination, base.inclination, 0, 90).toFixed(2)),
    velocity: Number(clampNumber(obj.velocity, base.velocity, 0.4, 3.0).toFixed(2)),
    cryo: Number(clampNumber(obj.cryo, base.cryo, 1.8, 6.0).toFixed(2)),
    gain: Number(clampNumber(obj.gain, base.gain, 32, 48).toFixed(2)),
    yawTrim: Number(clampNumber(obj.yawTrim, base.yawTrim, -15, 15).toFixed(2)),
    pitchTrim: Number(clampNumber(obj.pitchTrim, base.pitchTrim, -15, 15).toFixed(2)),
    rollTrim: Number(clampNumber(obj.rollTrim, base.rollTrim, -15, 15).toFixed(2)),
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LOCAL_DB_PATH = path.resolve(DATA_DIR, 'kamx-db.json');

async function readLocalDb(): Promise<LocalDbFile> {
  if (!LOCAL_DB_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid local database path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(LOCAL_DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbFile>;
    const missions = JSON.parse(JSON.stringify(DEFAULT_MISSIONS)) as MissionParamMap;
    for (const id of VALID_MISSIONS) {
      if (parsed.missions?.[id]) {
        missions[id] = sanitizeMissionPayload(parsed.missions[id], missions[id]);
      }
    }
    const syncLog = Array.isArray(parsed.syncLog) ? parsed.syncLog.slice(0, 50) : [...DEFAULT_SYNC_LOG];
    return { missions, syncLog };
  } catch {
    const initial: LocalDbFile = {
      missions: JSON.parse(JSON.stringify(DEFAULT_MISSIONS)) as MissionParamMap,
      syncLog: [...DEFAULT_SYNC_LOG],
    };
    await fs.writeFile(LOCAL_DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

async function writeLocalDb(data: LocalDbFile): Promise<void> {
  if (!LOCAL_DB_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid local database path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(LOCAL_DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

class MissionStore {
  private pool: Pool | null = null;
  private storageMode: 'postgresql' | 'local-file' = 'local-file';
  private postgresConfigured = false;
  private lastDbError: string | null = null;

  async init(): Promise<void> {
    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (!dbUrl) {
      this.storageMode = 'local-file';
      this.postgresConfigured = false;
      await readLocalDb();
      return;
    }

    this.postgresConfigured = true;
    try {
      const pool = new Pool({
        connectionString: dbUrl,
        connectionTimeoutMillis: 4000,
      });

      await pool.query(`
        CREATE TABLE IF NOT EXISTS missions (
          id TEXT PRIMARY KEY,
          orbit TEXT NOT NULL,
          alt TEXT NOT NULL,
          inclination DOUBLE PRECISION NOT NULL,
          velocity DOUBLE PRECISION NOT NULL,
          cryo DOUBLE PRECISION NOT NULL,
          gain DOUBLE PRECISION NOT NULL,
          yaw_trim DOUBLE PRECISION NOT NULL,
          pitch_trim DOUBLE PRECISION NOT NULL,
          roll_trim DOUBLE PRECISION NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sync_logs (
          id TEXT PRIMARY KEY,
          timestamp_label TEXT NOT NULL,
          mission_id TEXT NOT NULL,
          summary TEXT NOT NULL,
          endpoint TEXT NOT NULL,
          snapshot JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      for (const id of VALID_MISSIONS) {
        const m = DEFAULT_MISSIONS[id];
        await pool.query(
          `INSERT INTO missions (id, orbit, alt, inclination, velocity, cryo, gain, yaw_trim, pitch_trim, roll_trim)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (id) DO NOTHING`,
          [id, m.orbit, m.alt, m.inclination, m.velocity, m.cryo, m.gain, m.yawTrim, m.pitchTrim, m.rollTrim]
        );
      }

      const logCount = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM sync_logs');
      if (Number(logCount.rows[0]?.count ?? '0') === 0) {
        const seed = DEFAULT_SYNC_LOG[0];
        await pool.query(
          `INSERT INTO sync_logs (id, timestamp_label, mission_id, summary, endpoint, snapshot)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [seed.id, seed.timestamp, seed.mission, seed.summary, seed.endpoint, JSON.stringify(seed.snapshot)]
        );
      }

      this.pool = pool;
      this.storageMode = 'postgresql';
      this.lastDbError = null;
    } catch (err) {
      this.pool = null;
      this.storageMode = 'local-file';
      this.lastDbError = err instanceof Error ? err.message : 'PostgreSQL connection unavailable';
      await readLocalDb();
    }
  }

  getStatus() {
    return {
      storageMode: this.storageMode,
      postgresConfigured: this.postgresConfigured,
      lastDbError: this.lastDbError,
    };
  }

  async getAll(): Promise<{ missions: MissionParamMap; syncLog: SyncLogEntry[] }> {
    if (this.pool && this.storageMode === 'postgresql') {
      const mRes = await this.pool.query<{
        id: string;
        orbit: string;
        alt: string;
        inclination: number;
        velocity: number;
        cryo: number;
        gain: number;
        yaw_trim: number;
        pitch_trim: number;
        roll_trim: number;
      }>(
        'SELECT id, orbit, alt, inclination, velocity, cryo, gain, yaw_trim, pitch_trim, roll_trim FROM missions'
      );

      const missions = JSON.parse(JSON.stringify(DEFAULT_MISSIONS)) as MissionParamMap;
      for (const row of mRes.rows) {
        if (isValidMissionId(row.id)) {
          missions[row.id] = {
            orbit: row.orbit,
            alt: row.alt,
            inclination: Number(row.inclination),
            velocity: Number(row.velocity),
            cryo: Number(row.cryo),
            gain: Number(row.gain),
            yawTrim: Number(row.yaw_trim),
            pitchTrim: Number(row.pitch_trim),
            rollTrim: Number(row.roll_trim),
          };
        }
      }

      const lRes = await this.pool.query<{
        id: string;
        timestamp_label: string;
        mission_id: string;
        summary: string;
        endpoint: string;
        snapshot: MissionParams;
      }>(
        'SELECT id, timestamp_label, mission_id, summary, endpoint, snapshot FROM sync_logs ORDER BY created_at DESC LIMIT 50'
      );

      const syncLog: SyncLogEntry[] = lRes.rows
        .filter((r) => isValidMissionId(r.mission_id))
        .map((r) => ({
          id: r.id,
          timestamp: r.timestamp_label,
          mission: r.mission_id as MissionId,
          summary: r.summary,
          endpoint: r.endpoint,
          snapshot: r.snapshot,
        }));

      return { missions, syncLog };
    }

    const db = await readLocalDb();
    return { missions: db.missions, syncLog: db.syncLog };
  }

  async updateMission(
    id: MissionId,
    payload: unknown,
    operationLabel?: string
  ): Promise<{ mission: MissionParams; entry: SyncLogEntry }> {
    const currentAll = await this.getAll();
    const sanitized = sanitizeMissionPayload(payload, currentAll.missions[id]);
    const now = new Date();
    const timestampLabel = now.toISOString().slice(11, 19) + ' UTC';
    const entry: SyncLogEntry = {
      id: `${Date.now()}-${id}`,
      timestamp: timestampLabel,
      mission: id,
      summary: `INC ${sanitized.inclination.toFixed(1)}° · VEL ${sanitized.velocity.toFixed(
        1
      )} km/s · CRYO ${sanitized.cryo.toFixed(1)} K · GAIN ${sanitized.gain.toFixed(1)} dBi`,
      endpoint: operationLabel ?? `PATCH /api/v1/missions/${id} -> 200 OK`,
      snapshot: { ...sanitized },
    };

    if (this.pool && this.storageMode === 'postgresql') {
      await this.pool.query(
        `UPDATE missions
         SET inclination = $2, velocity = $3, cryo = $4, gain = $5, yaw_trim = $6, pitch_trim = $7, roll_trim = $8, updated_at = NOW()
         WHERE id = $1`,
        [
          id,
          sanitized.inclination,
          sanitized.velocity,
          sanitized.cryo,
          sanitized.gain,
          sanitized.yawTrim,
          sanitized.pitchTrim,
          sanitized.rollTrim,
        ]
      );

      await this.pool.query(
        `INSERT INTO sync_logs (id, timestamp_label, mission_id, summary, endpoint, snapshot)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [entry.id, entry.timestamp, entry.mission, entry.summary, entry.endpoint, JSON.stringify(entry.snapshot)]
      );

      return { mission: sanitized, entry };
    }

    const db = await readLocalDb();
    db.missions[id] = sanitized;
    db.syncLog = [entry, ...db.syncLog].slice(0, 50);
    await writeLocalDb(db);
    return { mission: sanitized, entry };
  }

  async clearSyncLog(): Promise<void> {
    if (this.pool && this.storageMode === 'postgresql') {
      await this.pool.query('DELETE FROM sync_logs');
      return;
    }
    const db = await readLocalDb();
    db.syncLog = [];
    await writeLocalDb(db);
  }
}

async function startServer() {
  const store = new MissionStore();
  await store.init();

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    const status = store.getStatus();
    res.json({
      ok: true,
      storageMode: status.storageMode,
      postgresConfigured: status.postgresConfigured,
      dbMessage: status.lastDbError ? 'Fallback active (PostgreSQL unreachable)' : 'Connected',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/missions', async (_req: Request, res: Response) => {
    try {
      const data = await store.getAll();
      const status = store.getStatus();
      res.json({
        missions: data.missions,
        syncLog: data.syncLog,
        storageMode: status.storageMode,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load mission parameters' });
    }
  });

  app.patch('/api/v1/missions/:id', async (req: Request, res: Response) => {
    const rawId = String(req.params.id ?? '');
    if (!isValidMissionId(rawId)) {
      res.status(400).json({ error: 'Invalid spacecraft mission identifier' });
      return;
    }

    try {
      const { mission, entry } = await store.updateMission(rawId, req.body);
      const status = store.getStatus();
      res.json({
        ok: true,
        mission,
        entry,
        storageMode: status.storageMode,
      });
    } catch {
      res.status(500).json({ error: 'Failed to persist mission parameters' });
    }
  });

  app.post('/api/v1/missions/:id/restore', async (req: Request, res: Response) => {
    const rawId = String(req.params.id ?? '');
    if (!isValidMissionId(rawId)) {
      res.status(400).json({ error: 'Invalid spacecraft mission identifier' });
      return;
    }

    try {
      const { mission, entry } = await store.updateMission(
        rawId,
        req.body,
        `POST /api/v1/missions/${rawId}/restore -> 200 OK`
      );
      const status = store.getStatus();
      res.json({
        ok: true,
        mission,
        entry,
        storageMode: status.storageMode,
      });
    } catch {
      res.status(500).json({ error: 'Failed to restore mission snapshot' });
    }
  });

  app.delete('/api/v1/sync-log', async (_req: Request, res: Response) => {
    try {
      await store.clearSyncLog();
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to clear sync log' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    const status = store.getStatus();
    console.log(
      `[kamx-server] listening on http://0.0.0.0:${port} (storage=${status.storageMode})`
    );
  });
}

startServer().catch((err) => {
  console.error('[kamx-server] fatal startup error:', err);
  process.exit(1);
});
