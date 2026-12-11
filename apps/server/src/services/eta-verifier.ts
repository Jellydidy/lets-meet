import type {
  CityId,
  EtaSource,
  EtaTimeBucket,
  EtaVerificationResult,
  RoomDetail,
  TravelMode,
  VerifiedLegEta,
} from '@lets-meet/shared';
import { getCityDataset } from '@lets-meet/city-data';
import { and, eq, gt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { resolveDatabaseConfig, type DatabaseConfig } from '../db/config.js';
import { MysqlEtaCacheStore } from '../db/mysql-store.js';
import { routeEtaCacheTable } from '../db/schema.js';

export interface EtaCacheEntry {
  cacheKey: string;
  cityId: CityId;
  originKey: string;
  destStationId: string;
  travelMode: TravelMode;
  timeBucket: EtaTimeBucket;
  etaMinutes: number;
  source: Exclude<EtaSource, 'cache'>;
  expiresAt: Date;
}

export interface EtaCacheStore {
  get(cacheKey: string): Promise<EtaCacheEntry | null>;
  set(entry: EtaCacheEntry): Promise<void>;
}

export class MemoryEtaCacheStore implements EtaCacheStore {
  private readonly map = new Map<string, EtaCacheEntry>();

  async get(cacheKey: string): Promise<EtaCacheEntry | null> {
    const hit = this.map.get(cacheKey);
    if (!hit) return null;
    if (hit.expiresAt.getTime() <= Date.now()) {
      this.map.delete(cacheKey);
      return null;
    }
    return hit;
  }

  async set(entry: EtaCacheEntry): Promise<void> {
    this.map.set(entry.cacheKey, entry);
  }
}

export class PostgresEtaCacheStore implements EtaCacheStore {
  private readonly db;

  constructor(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    this.db = drizzle(pool);
  }

  async get(cacheKey: string): Promise<EtaCacheEntry | null> {
    const [row] = await this.db
      .select()
      .from(routeEtaCacheTable)
      .where(
        and(
          eq(routeEtaCacheTable.cacheKey, cacheKey),
          gt(routeEtaCacheTable.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!row) return null;
    return {
      cacheKey: row.cacheKey,
      cityId: row.cityId as CityId,
      originKey: row.originKey,
      destStationId: row.destStationId,
      travelMode: row.travelMode as TravelMode,
      timeBucket: row.timeBucket as EtaTimeBucket,
      etaMinutes: row.etaMinutes,
      source: row.source as Exclude<EtaSource, 'cache'>,
      expiresAt: row.expiresAt,
    };
  }

  async set(entry: EtaCacheEntry): Promise<void> {
    await this.db
      .insert(routeEtaCacheTable)
      .values({
        cacheKey: entry.cacheKey,
        cityId: entry.cityId,
        originKey: entry.originKey,
        destStationId: entry.destStationId,
        travelMode: entry.travelMode,
        timeBucket: entry.timeBucket,
        etaMinutes: entry.etaMinutes,
        source: entry.source,
        expiresAt: entry.expiresAt,
      })
      .onConflictDoUpdate({
        target: routeEtaCacheTable.cacheKey,
        set: {
          etaMinutes: entry.etaMinutes,
          source: entry.source,
          expiresAt: entry.expiresAt,
        },
      });
  }
}

export function createEtaCacheStore(configOrUrl?: DatabaseConfig | string): EtaCacheStore {
  const config: DatabaseConfig =
    typeof configOrUrl === 'string'
      ? resolveDatabaseConfig({ DATABASE_URL: configOrUrl })
      : (configOrUrl ?? resolveDatabaseConfig());

  if (config.kind === 'mysql') {
    return new MysqlEtaCacheStore(config);
  }
  if (config.kind === 'postgres') {
    return new PostgresEtaCacheStore(config.url);
  }
  return new MemoryEtaCacheStore();
}

/**
 * Bucket Beijing time into weekday_peak / off_peak / weekend for high cache hit rates.
 */
export function resolveTimeBucket(date = new Date()): EtaTimeBucket {
  const bjOffsetMs = 8 * 60 * 60 * 1000;
  const bjDate = new Date(date.getTime() + bjOffsetMs);
  const day = bjDate.getUTCDay();
  if (day === 0 || day === 6) return 'weekend';
  const hour = bjDate.getUTCHours();
  if ((hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 20)) {
    return 'weekday_peak';
  }
  return 'off_peak';
}

function buildOriginKey(participant: {
  originType: 'station' | 'point';
  stationId?: string;
  point: { lat: number; lng: number };
}): string {
  if (participant.originType === 'station' && participant.stationId) {
    return `st:${participant.stationId}`;
  }
  // Quantize coordinate to ~250m grid cell to maximize cross-user cache reuse
  const latCell = Math.round(participant.point.lat * 400) / 400;
  const lngCell = Math.round(participant.point.lng * 400) / 400;
  return `g:${latCell.toFixed(3)},${lngCell.toFixed(3)}`;
}

async function fetchTencentMapEtaMinutes(params: {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  mode: TravelMode;
  apiKey: string;
}): Promise<number | null> {
  const endpoint =
    params.mode === 'taxi'
      ? 'driving'
      : params.mode === 'cycling'
        ? 'bicycling'
        : 'transit';

  const url =
    `https://apis.map.qq.com/ws/direction/v1/${endpoint}/` +
    `?from=${params.from.lat},${params.from.lng}` +
    `&to=${params.to.lat},${params.to.lng}` +
    `&key=${encodeURIComponent(params.apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      status?: number;
      result?: { routes?: Array<{ duration?: number }> };
    };
    const durationMin = json.result?.routes?.[0]?.duration;
    if (json.status === 0 && typeof durationMin === 'number' && durationMin > 0) {
      return Math.round(durationMin);
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyMeetingCandidateEta(
  room: RoomDetail,
  stationId: string,
  cacheStore: EtaCacheStore,
  options?: { tencentMapKey?: string; now?: Date },
): Promise<EtaVerificationResult | null> {
  const dataset = getCityDataset(room.cityId);
  const targetStation = dataset.stations.find((s) => s.id === stationId);
  if (!targetStation) return null;

  const candidate = room.calculation?.candidates.find((c) => c.stationId === stationId);
  const legByPid = new Map((candidate?.legs ?? []).map((l) => [l.participantId, l]));

  const now = options?.now ?? new Date();
  const timeBucket = resolveTimeBucket(now);
  const apiKey = options?.tencentMapKey ?? process.env.TENCENT_MAP_KEY?.trim() ?? '';

  let cacheHits = 0;
  let externalCalls = 0;
  const legs: VerifiedLegEta[] = [];

  for (const participant of room.participants) {
    const graphMinutes = legByPid.get(participant.id)?.totalMinutes ?? 30;
    const originKey = buildOriginKey(participant);
    const cacheKey = `${room.cityId}:${originKey}:${stationId}:${participant.travelMode}:${timeBucket}`;

    const cached = await cacheStore.get(cacheKey);
    if (cached) {
      cacheHits++;
      legs.push({
        participantId: participant.id,
        nickname: participant.nickname,
        graphMinutes,
        verifiedMinutes: cached.etaMinutes,
        deltaMinutes: cached.etaMinutes - graphMinutes,
        source: 'cache',
      });
      continue;
    }

    let verifiedMinutes = graphMinutes;
    let source: Exclude<EtaSource, 'cache'> = 'local_graph';

    if (apiKey) {
      externalCalls++;
      const remoteEta = await fetchTencentMapEtaMinutes({
        from: participant.point,
        to: { lat: targetStation.lat, lng: targetStation.lng },
        mode: participant.travelMode,
        apiKey,
      });
      if (remoteEta !== null) {
        verifiedMinutes = remoteEta;
        source = 'tencent_map';
      }
    }

    await cacheStore.set({
      cacheKey,
      cityId: room.cityId,
      originKey,
      destStationId: stationId,
      travelMode: participant.travelMode,
      timeBucket,
      etaMinutes: verifiedMinutes,
      source,
      expiresAt: new Date(now.getTime() + 24 * 3600 * 1000),
    });

    legs.push({
      participantId: participant.id,
      nickname: participant.nickname,
      graphMinutes,
      verifiedMinutes,
      deltaMinutes: verifiedMinutes - graphMinutes,
      source,
    });
  }

  return {
    roomCode: room.code,
    cityId: room.cityId,
    stationId: targetStation.id,
    stationName: targetStation.name,
    timeBucket,
    cacheHits,
    externalCalls,
    legs,
    verifiedAt: now.toISOString(),
  };
}
