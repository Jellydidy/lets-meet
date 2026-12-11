import type {
  CandidateScope,
  CityId,
  EtaSource,
  EtaTimeBucket,
  FairnessStrategy,
  ParticipantInput,
  RoomDetail,
  RoomParticipant,
  TravelMode,
} from '@lets-meet/shared';
import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import type { EtaCacheEntry, EtaCacheStore } from '../services/eta-verifier.js';
import type { MysqlDatabaseConfig } from './config.js';
import { aggregateVotes, attachCalculation, generateId, generateRoomCode } from './helpers.js';
import type { CreateRoomInput, RoomStore, UpdateSettingsInput } from './store.js';

export type SqlParam = string | number | boolean | Date | null;

export interface MysqlQueryExecutor {
  execute<T extends RowDataPacket[] = RowDataPacket[]>(
    sql: string,
    values?: SqlParam[],
  ): Promise<[T, unknown]>;
}

const sharedPools = new Map<string, Pool>();

export function getSharedMysqlPool(config: MysqlDatabaseConfig): Pool {
  const key = `${config.host}:${config.port}/${config.database}:${config.user}`;
  const existing = sharedPools.get(key);
  if (existing) return existing;

  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 5,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
  });
  sharedPools.set(key, pool);
  return pool;
}

interface RoomRow extends RowDataPacket {
  code: string;
  title: string;
  city_id: string;
  strategy: string;
  care_participant_id: string | null;
  scope: string;
  creator_open_id: string;
  created_at: Date | string;
  updated_at: Date | string;
  expires_at: Date | string;
}

interface ParticipantRow extends RowDataPacket {
  id: string;
  room_code: string;
  user_open_id: string | null;
  nickname: string;
  avatar_color: string | null;
  origin_type: string;
  station_id: string | null;
  origin_name: string;
  lat: number;
  lng: number;
  travel_mode: string;
  weight: number | null;
  fuzzy_privacy: number | boolean;
  updated_at: Date | string;
}

interface VoteRow extends RowDataPacket {
  voter_id: string;
  station_id: string;
}

interface EtaCacheRow extends RowDataPacket {
  cache_key: string;
  city_id: string;
  origin_key: string;
  dest_station_id: string;
  travel_mode: string;
  time_bucket: string;
  eta_minutes: number;
  source: string;
  expires_at: Date | string;
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toDate(val: Date | string): Date {
  return val instanceof Date ? val : new Date(val);
}

export class MysqlRoomStore implements RoomStore {
  readonly mode = 'mysql' as const;
  private readonly executor: MysqlQueryExecutor;

  constructor(configOrExecutor: MysqlDatabaseConfig | MysqlQueryExecutor) {
    this.executor =
      'execute' in configOrExecutor ? configOrExecutor : getSharedMysqlPool(configOrExecutor);
  }

  async createRoom(input: CreateRoomInput): Promise<RoomDetail> {
    const cityName = input.cityId === 'beijing' ? '北京' : '上海';
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

    let code = generateRoomCode(input.cityId);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await this.executor.execute(
          `INSERT INTO rooms
            (code, title, city_id, strategy, care_participant_id, scope, creator_open_id, created_at, updated_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code,
            input.title ?? `${cityName}约局 · ${code}`,
            input.cityId,
            input.strategy,
            input.careParticipantId ?? null,
            input.scope,
            input.creatorOpenId,
            now,
            now,
            expiresAt,
          ],
        );
        break;
      } catch (err) {
        const mysqlErr = err as { code?: string };
        if (mysqlErr.code === 'ER_DUP_ENTRY' && attempt < 4) {
          code = generateRoomCode(input.cityId);
          continue;
        }
        throw err;
      }
    }

    if (input.initialParticipants && input.initialParticipants.length > 0) {
      for (const p of input.initialParticipants) {
        await this.executor.execute(
          `INSERT INTO room_participants
            (id, room_code, user_open_id, nickname, avatar_color, origin_type, station_id, origin_name, lat, lng, travel_mode, weight, fuzzy_privacy, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.id || generateId('p'),
            code,
            input.creatorOpenId,
            p.nickname,
            p.avatarColor ?? null,
            p.originType,
            p.stationId ?? null,
            p.originName,
            p.point.lat,
            p.point.lng,
            p.travelMode,
            p.weight ?? null,
            p.fuzzyPrivacy ?? true ? 1 : 0,
            now,
          ],
        );
      }
    }

    const detail = await this.getRoom(code);
    if (!detail) {
      throw new Error(`Failed to reload room ${code}`);
    }
    return detail;
  }

  async getRoom(code: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const [roomRows] = await this.executor.execute<RoomRow[]>(
      `SELECT code, title, city_id, strategy, care_participant_id, scope, creator_open_id, created_at, updated_at, expires_at
       FROM rooms
       WHERE code = ? AND expires_at > ?
       LIMIT 1`,
      [normalized, new Date()],
    );

    const roomRow = roomRows[0];
    if (!roomRow) return null;

    const [participantRows] = await this.executor.execute<ParticipantRow[]>(
      `SELECT id, room_code, user_open_id, nickname, avatar_color, origin_type, station_id, origin_name, lat, lng, travel_mode, weight, fuzzy_privacy, updated_at
       FROM room_participants
       WHERE room_code = ?
       ORDER BY updated_at ASC`,
      [normalized],
    );

    const [voteRows] = await this.executor.execute<VoteRow[]>(
      `SELECT voter_id, station_id
       FROM room_votes
       WHERE room_code = ?`,
      [normalized],
    );

    const participants: RoomParticipant[] = participantRows.map((row) => ({
      id: row.id,
      userOpenId: row.user_open_id ?? undefined,
      nickname: row.nickname,
      avatarColor: row.avatar_color ?? undefined,
      originType: row.origin_type as 'station' | 'point',
      stationId: row.station_id ?? undefined,
      originName: row.origin_name,
      point: { lat: Number(row.lat), lng: Number(row.lng) },
      travelMode: row.travel_mode as TravelMode,
      weight: row.weight !== null && row.weight !== undefined ? Number(row.weight) : undefined,
      fuzzyPrivacy: Boolean(row.fuzzy_privacy),
      updatedAt: toIsoString(row.updated_at),
    }));

    const votes = aggregateVotes(
      voteRows.map((v) => ({ voterId: v.voter_id, stationId: v.station_id })),
    );

    return attachCalculation({
      code: roomRow.code,
      title: roomRow.title,
      cityId: roomRow.city_id as CityId,
      strategy: roomRow.strategy as FairnessStrategy,
      careParticipantId: roomRow.care_participant_id ?? undefined,
      scope: roomRow.scope as CandidateScope,
      creatorOpenId: roomRow.creator_open_id,
      createdAt: toIsoString(roomRow.created_at),
      updatedAt: toIsoString(roomRow.updated_at),
      participants,
      votes,
    });
  }

  async upsertParticipant(
    code: string,
    participant: Omit<ParticipantInput, 'id'> & { id?: string },
    userOpenId?: string,
  ): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    const id = participant.id || generateId('p');
    const now = new Date();

    await this.executor.execute(
      `INSERT INTO room_participants
        (id, room_code, user_open_id, nickname, avatar_color, origin_type, station_id, origin_name, lat, lng, travel_mode, weight, fuzzy_privacy, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        nickname = VALUES(nickname),
        avatar_color = VALUES(avatar_color),
        origin_type = VALUES(origin_type),
        station_id = VALUES(station_id),
        origin_name = VALUES(origin_name),
        lat = VALUES(lat),
        lng = VALUES(lng),
        travel_mode = VALUES(travel_mode),
        weight = VALUES(weight),
        fuzzy_privacy = VALUES(fuzzy_privacy),
        updated_at = VALUES(updated_at)`,
      [
        id,
        normalized,
        userOpenId ?? null,
        participant.nickname,
        participant.avatarColor ?? null,
        participant.originType,
        participant.stationId ?? null,
        participant.originName,
        participant.point.lat,
        participant.point.lng,
        participant.travelMode,
        participant.weight ?? null,
        participant.fuzzyPrivacy ?? true ? 1 : 0,
        now,
      ],
    );

    await this.executor.execute(`UPDATE rooms SET updated_at = ? WHERE code = ?`, [
      now,
      normalized,
    ]);

    return this.getRoom(normalized);
  }

  async removeParticipant(code: string, participantId: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    const now = new Date();
    await this.executor.execute(
      `DELETE FROM room_participants WHERE room_code = ? AND id = ?`,
      [normalized, participantId],
    );

    if (existing.careParticipantId === participantId) {
      await this.executor.execute(
        `UPDATE rooms SET care_participant_id = NULL, updated_at = ? WHERE code = ?`,
        [now, normalized],
      );
    } else {
      await this.executor.execute(`UPDATE rooms SET updated_at = ? WHERE code = ?`, [
        now,
        normalized,
      ]);
    }

    return this.getRoom(normalized);
  }

  async updateSettings(code: string, settings: UpdateSettingsInput): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    const fields: string[] = [];
    const params: SqlParam[] = [];

    if (settings.title !== undefined) {
      fields.push('title = ?');
      params.push(settings.title);
    }
    if (settings.strategy !== undefined) {
      fields.push('strategy = ?');
      params.push(settings.strategy);
    }
    if (settings.scope !== undefined) {
      fields.push('scope = ?');
      params.push(settings.scope);
    }
    if (settings.careParticipantId !== undefined) {
      fields.push('care_participant_id = ?');
      params.push(settings.careParticipantId);
    }

    fields.push('updated_at = ?');
    params.push(new Date());
    params.push(normalized);

    await this.executor.execute(`UPDATE rooms SET ${fields.join(', ')} WHERE code = ?`, params);
    return this.getRoom(normalized);
  }

  async toggleVote(code: string, voterId: string, stationId: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    const [rows] = await this.executor.execute<VoteRow[]>(
      `SELECT voter_id, station_id
       FROM room_votes
       WHERE room_code = ? AND voter_id = ? AND station_id = ?
       LIMIT 1`,
      [normalized, voterId, stationId],
    );

    if (rows.length > 0) {
      await this.executor.execute(
        `DELETE FROM room_votes WHERE room_code = ? AND voter_id = ? AND station_id = ?`,
        [normalized, voterId, stationId],
      );
    } else {
      await this.executor.execute(
        `INSERT INTO room_votes (room_code, voter_id, station_id, created_at) VALUES (?, ?, ?, ?)`,
        [normalized, voterId, stationId, new Date()],
      );
    }

    await this.executor.execute(`UPDATE rooms SET updated_at = ? WHERE code = ?`, [
      new Date(),
      normalized,
    ]);

    return this.getRoom(normalized);
  }
}

export class MysqlEtaCacheStore implements EtaCacheStore {
  private readonly executor: MysqlQueryExecutor;

  constructor(configOrExecutor: MysqlDatabaseConfig | MysqlQueryExecutor) {
    this.executor =
      'execute' in configOrExecutor ? configOrExecutor : getSharedMysqlPool(configOrExecutor);
  }

  async get(cacheKey: string): Promise<EtaCacheEntry | null> {
    const [rows] = await this.executor.execute<EtaCacheRow[]>(
      `SELECT cache_key, city_id, origin_key, dest_station_id, travel_mode, time_bucket, eta_minutes, source, expires_at
       FROM route_eta_cache
       WHERE cache_key = ? AND expires_at > ?
       LIMIT 1`,
      [cacheKey, new Date()],
    );

    const row = rows[0];
    if (!row) return null;

    return {
      cacheKey: row.cache_key,
      cityId: row.city_id as CityId,
      originKey: row.origin_key,
      destStationId: row.dest_station_id,
      travelMode: row.travel_mode as TravelMode,
      timeBucket: row.time_bucket as EtaTimeBucket,
      etaMinutes: Number(row.eta_minutes),
      source: row.source as Exclude<EtaSource, 'cache'>,
      expiresAt: toDate(row.expires_at),
    };
  }

  async set(entry: EtaCacheEntry): Promise<void> {
    await this.executor.execute(
      `INSERT INTO route_eta_cache
        (cache_key, city_id, origin_key, dest_station_id, travel_mode, time_bucket, eta_minutes, source, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        eta_minutes = VALUES(eta_minutes),
        source = VALUES(source),
        expires_at = VALUES(expires_at)`,
      [
        entry.cacheKey,
        entry.cityId,
        entry.originKey,
        entry.destStationId,
        entry.travelMode,
        entry.timeBucket,
        entry.etaMinutes,
        entry.source,
        entry.expiresAt,
      ],
    );
  }
}
