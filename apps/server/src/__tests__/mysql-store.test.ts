import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BEIJING_DATASET } from '@lets-meet/city-data';
import { describe, expect, it } from 'vitest';
import { resolveDatabaseConfig } from '../db/config.js';
import {
  MysqlEtaCacheStore,
  MysqlRoomStore,
  type MysqlQueryExecutor,
  type SqlParam,
} from '../db/mysql-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Lightweight in-memory SQL executor tailored to MysqlRoomStore & MysqlEtaCacheStore queries
 * so we can verify real SQL routing, parameter positions, and row mapping without a MySQL daemon.
 */
function createFakeMysqlExecutor(): MysqlQueryExecutor {
  const rooms = new Map<string, Record<string, unknown>>();
  const participants = new Map<string, Record<string, unknown>>();
  const votes = new Map<string, { room_code: string; voter_id: string; station_id: string }>();
  const etaCache = new Map<string, Record<string, unknown>>();

  return {
    async execute<T>(sql: string, values: SqlParam[] = []): Promise<[T, unknown]> {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('INSERT INTO rooms')) {
        const [
          code,
          title,
          city_id,
          strategy,
          care_participant_id,
          scope,
          creator_open_id,
          created_at,
          updated_at,
          expires_at,
        ] = values;
        rooms.set(String(code), {
          code,
          title,
          city_id,
          strategy,
          care_participant_id,
          scope,
          creator_open_id,
          created_at,
          updated_at,
          expires_at,
        });
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('SELECT code, title, city_id')) {
        const [code, now] = values as [string, Date];
        const row = rooms.get(code);
        if (!row || (row.expires_at as Date).getTime() <= now.getTime()) {
          return [[] as unknown as T, []];
        }
        return [[row] as unknown as T, []];
      }

      if (normalized.startsWith('INSERT INTO room_participants')) {
        const [
          id,
          room_code,
          user_open_id,
          nickname,
          avatar_color,
          origin_type,
          station_id,
          origin_name,
          lat,
          lng,
          travel_mode,
          weight,
          fuzzy_privacy,
          updated_at,
        ] = values;
        participants.set(String(id), {
          id,
          room_code,
          user_open_id,
          nickname,
          avatar_color,
          origin_type,
          station_id,
          origin_name,
          lat,
          lng,
          travel_mode,
          weight,
          fuzzy_privacy,
          updated_at,
        });
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('SELECT id, room_code, user_open_id')) {
        const [code] = values as [string];
        const rows = Array.from(participants.values()).filter((p) => p.room_code === code);
        return [rows as unknown as T, []];
      }

      if (normalized.startsWith('DELETE FROM room_participants')) {
        const [code, id] = values as [string, string];
        const existing = participants.get(id);
        if (existing && existing.room_code === code) {
          participants.delete(id);
        }
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('UPDATE rooms SET')) {
        const code = String(values[values.length - 1]);
        const room = rooms.get(code);
        if (room) {
          const setClause = normalized.slice('UPDATE rooms SET '.length, normalized.indexOf(' WHERE '));
          const assignments = setClause.split(',').map((s) => s.trim());
          let paramIdx = 0;
          for (const assignment of assignments) {
            const [col, rhs] = assignment.split('=').map((s) => s.trim());
            if (rhs === 'NULL') {
              room[col] = null;
            } else {
              room[col] = values[paramIdx++];
            }
          }
        }
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('SELECT voter_id, station_id FROM room_votes WHERE room_code = ? AND voter_id = ?')) {
        const [room_code, voter_id, station_id] = values as [string, string, string];
        const key = `${room_code}:${voter_id}:${station_id}`;
        const hit = votes.get(key);
        return [(hit ? [hit] : []) as unknown as T, []];
      }

      if (normalized.startsWith('SELECT voter_id, station_id FROM room_votes WHERE room_code = ?')) {
        const [room_code] = values as [string];
        const rows = Array.from(votes.values()).filter((v) => v.room_code === room_code);
        return [rows as unknown as T, []];
      }

      if (normalized.startsWith('INSERT INTO room_votes')) {
        const [room_code, voter_id, station_id] = values as [string, string, string];
        votes.set(`${room_code}:${voter_id}:${station_id}`, { room_code, voter_id, station_id });
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('DELETE FROM room_votes')) {
        const [room_code, voter_id, station_id] = values as [string, string, string];
        votes.delete(`${room_code}:${voter_id}:${station_id}`);
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('INSERT INTO route_eta_cache')) {
        const [
          cache_key,
          city_id,
          origin_key,
          dest_station_id,
          travel_mode,
          time_bucket,
          eta_minutes,
          source,
          expires_at,
        ] = values;
        etaCache.set(String(cache_key), {
          cache_key,
          city_id,
          origin_key,
          dest_station_id,
          travel_mode,
          time_bucket,
          eta_minutes,
          source,
          expires_at,
        });
        return [[] as unknown as T, []];
      }

      if (normalized.startsWith('SELECT cache_key, city_id, origin_key')) {
        const [cache_key, now] = values as [string, Date];
        const row = etaCache.get(cache_key);
        if (!row || (row.expires_at as Date).getTime() <= now.getTime()) {
          return [[] as unknown as T, []];
        }
        return [[row] as unknown as T, []];
      }

      throw new Error(`Unhandled SQL in fake executor: ${normalized}`);
    },
  };
}

describe('Database config resolver', () => {
  it('resolves WeChat CloudRun MYSQL_ADDRESS environment variables', () => {
    const cfg = resolveDatabaseConfig({
      MYSQL_ADDRESS: '10.15.107.177:3306',
      MYSQL_USERNAME: 'root',
      MYSQL_PASSWORD: 'secret',
      MYSQL_DATABASE: 'lets_meet',
    });
    expect(cfg).toEqual({
      kind: 'mysql',
      host: '10.15.107.177',
      port: 3306,
      user: 'root',
      password: 'secret',
      database: 'lets_meet',
    });
  });

  it('defaults MYSQL_DATABASE to lets_meet when omitted on CloudRun', () => {
    const cfg = resolveDatabaseConfig({
      MYSQL_ADDRESS: '10.0.0.5:3307',
      MYSQL_USERNAME: 'cloudrun',
      MYSQL_PASSWORD: 'pw',
    });
    expect(cfg).toEqual({
      kind: 'mysql',
      host: '10.0.0.5',
      port: 3307,
      user: 'cloudrun',
      password: 'pw',
      database: 'lets_meet',
    });
  });

  it('resolves MYSQL_URL and mysql:// DATABASE_URL', () => {
    expect(resolveDatabaseConfig({ MYSQL_URL: 'mysql://u:p@db.local:3308/app_db' })).toEqual({
      kind: 'mysql',
      host: 'db.local',
      port: 3308,
      user: 'u',
      password: 'p',
      database: 'app_db',
    });

    expect(resolveDatabaseConfig({ DATABASE_URL: 'mysql://root:pass@127.0.0.1:3306/lm' })).toEqual({
      kind: 'mysql',
      host: '127.0.0.1',
      port: 3306,
      user: 'root',
      password: 'pass',
      database: 'lm',
    });
  });

  it('keeps PostgreSQL DATABASE_URL and memory fallback', () => {
    expect(resolveDatabaseConfig({ DATABASE_URL: 'postgres://u:p@localhost:5432/lets_meet' })).toEqual({
      kind: 'postgres',
      url: 'postgres://u:p@localhost:5432/lets_meet',
    });
    expect(resolveDatabaseConfig({})).toEqual({ kind: 'memory' });
  });

  it('rejects unsafe MySQL database identifiers', () => {
    expect(() =>
      resolveDatabaseConfig({
        MYSQL_ADDRESS: '127.0.0.1:3306',
        MYSQL_DATABASE: 'lets_meet; DROP TABLE rooms;',
      }),
    ).toThrow(/Invalid MySQL database name/);
  });
});

describe('MysqlRoomStore & MysqlEtaCacheStore', () => {
  it('executes full room lifecycle against MySQL executor', async () => {
    const executor = createFakeMysqlExecutor();
    const store = new MysqlRoomStore(executor);
    expect(store.mode).toBe('mysql');

    const created = await store.createRoom({
      title: '周末北京聚餐',
      cityId: 'beijing',
      strategy: 'fair',
      scope: 'hotspots',
      creatorOpenId: 'wx_u1',
      initialParticipants: [BEIJING_DATASET.defaultParticipants[0]],
    });
    expect(created.code).toMatch(/^BJ[A-Z0-9]{4}$/);
    expect(created.participants).toHaveLength(1);

    const joined = await store.upsertParticipant(
      created.code,
      BEIJING_DATASET.defaultParticipants[1],
      'wx_u2',
    );
    expect(joined?.participants).toHaveLength(2);
    expect(joined?.calculation?.candidates.length).toBeGreaterThan(0);

    const topStationId = joined!.calculation!.candidates[0].stationId;

    const updated = await store.updateSettings(created.code, {
      strategy: 'care_someone',
      careParticipantId: BEIJING_DATASET.defaultParticipants[1].id,
    });
    expect(updated?.strategy).toBe('care_someone');
    expect(updated?.careParticipantId).toBe(BEIJING_DATASET.defaultParticipants[1].id);

    const voted = await store.toggleVote(created.code, 'wx_u1', topStationId);
    expect(voted?.votes[0]).toMatchObject({ stationId: topStationId, count: 1 });

    const unvoted = await store.toggleVote(created.code, 'wx_u1', topStationId);
    expect(unvoted?.votes).toHaveLength(0);

    const afterRemove = await store.removeParticipant(
      created.code,
      BEIJING_DATASET.defaultParticipants[1].id,
    );
    expect(afterRemove?.participants).toHaveLength(1);
    expect(afterRemove?.careParticipantId).toBeUndefined();
  });

  it('stores and expires ETA cache rows in MySQL', async () => {
    const executor = createFakeMysqlExecutor();
    const cache = new MysqlEtaCacheStore(executor);

    await cache.set({
      cacheKey: 'beijing:st:bj_guomao:bj_xidan:transit:off_peak',
      cityId: 'beijing',
      originKey: 'st:bj_guomao',
      destStationId: 'bj_xidan',
      travelMode: 'transit',
      timeBucket: 'off_peak',
      etaMinutes: 24,
      source: 'local_graph',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const hit = await cache.get('beijing:st:bj_guomao:bj_xidan:transit:off_peak');
    expect(hit?.etaMinutes).toBe(24);
    expect(hit?.source).toBe('local_graph');

    await cache.set({
      cacheKey: 'expired_key',
      cityId: 'beijing',
      originKey: 'st:bj_guomao',
      destStationId: 'bj_xidan',
      travelMode: 'transit',
      timeBucket: 'off_peak',
      etaMinutes: 24,
      source: 'local_graph',
      expiresAt: new Date(Date.now() - 1_000),
    });
    expect(await cache.get('expired_key')).toBeNull();
  });

  it('includes complete Chinese-commented MySQL 8.0 DDL for all 4 tables', () => {
    const ddlPath = path.resolve(__dirname, '../../sql/001_init_mysql.sql');
    const ddl = fs.readFileSync(ddlPath, 'utf8');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS rooms');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS room_participants');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS room_votes');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS route_eta_cache');
    expect(ddl).toContain("COMMENT='多人约局公平中间点房间主表'");
    expect(ddl).toContain("COMMENT '用于定期扫描并清理已过期聚会房间'");
  });
});
