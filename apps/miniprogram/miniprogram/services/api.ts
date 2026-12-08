import type {
  CalculationRequest,
  CalculationResponse,
  CandidateScope,
  CityId,
  EtaVerificationResult,
  FairnessStrategy,
  ParticipantInput,
  RoomDetail,
  RoomParticipant,
  RoomVoteSummary,
} from '@lets-meet/shared';
import { APP_CONFIG } from '../config';
import { calculateFairMeetingPoints, getCityDataset } from '../lib/engine';

const LOCAL_ROOMS_STORAGE_KEY = 'lets_meet_local_rooms_v1';

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  data?: Record<string, unknown>;
}

function getLocalUserId(): string {
  let uid = wx.getStorageSync('lets_meet_dev_uid') as string;
  if (!uid) {
    uid = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    wx.setStorageSync('lets_meet_dev_uid', uid);
  }
  return uid;
}

function requestRemote<T>(options: RequestOptions): Promise<T> {
  const devUid = getLocalUserId();

  if (APP_CONFIG.API_MODE === 'cloudrun') {
    return new Promise<T>((resolve, reject) => {
      wx.cloud.callContainer({
        config: { env: APP_CONFIG.CLOUD_ENV },
        path: options.path,
        method: options.method,
        header: {
          'X-WX-SERVICE': APP_CONFIG.CLOUD_SERVICE,
          'content-type': 'application/json',
        },
        data: options.data,
        success(res) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(res.data as T);
          } else {
            reject(new Error(`CloudRun HTTP ${res.statusCode}`));
          }
        },
        fail(err) {
          reject(err);
        },
      });
    });
  }

  return new Promise<T>((resolve, reject) => {
    wx.request({
      url: `${APP_CONFIG.HTTP_BASE_URL}${options.path}`,
      method: options.method,
      header: {
        'content-type': 'application/json',
        'x-dev-user-id': devUid,
      },
      data: options.data,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data as T);
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      },
      fail(err) {
        reject(err);
      },
    });
  });
}

// -------- Local offline fallback store for instant DevTools preview --------

function readLocalRooms(): Record<string, RoomDetail> {
  try {
    return (wx.getStorageSync(LOCAL_ROOMS_STORAGE_KEY) as Record<string, RoomDetail>) || {};
  } catch {
    return {};
  }
}

function writeLocalRooms(rooms: Record<string, RoomDetail>): void {
  wx.setStorageSync(LOCAL_ROOMS_STORAGE_KEY, rooms);
}

function recomputeLocalRoom(room: RoomDetail): RoomDetail {
  const dataset = getCityDataset(room.cityId);
  const calculation =
    room.participants.length > 0
      ? calculateFairMeetingPoints(dataset, {
          cityId: room.cityId,
          participants: room.participants,
          strategy: room.strategy,
          careParticipantId: room.careParticipantId,
          scope: room.scope,
          topK: 5,
        })
      : null;
  return { ...room, calculation };
}

function generateLocalCode(cityId: CityId): string {
  const prefix = cityId === 'beijing' ? 'BJ' : 'SH';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}${suffix}`;
}

export async function calculateRemoteOrLocal(
  request: CalculationRequest,
): Promise<CalculationResponse> {
  if (APP_CONFIG.API_MODE === 'local') {
    const dataset = getCityDataset(request.cityId);
    return calculateFairMeetingPoints(dataset, request);
  }
  return requestRemote<CalculationResponse>({
    method: 'POST',
    path: '/api/calculate',
    data: request as unknown as Record<string, unknown>,
  });
}

export async function createRoom(input: {
  title?: string;
  cityId: CityId;
  strategy: FairnessStrategy;
  careParticipantId?: string;
  scope: CandidateScope;
  initialParticipants?: ParticipantInput[];
}): Promise<RoomDetail> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'POST',
      path: '/api/rooms',
      data: input as unknown as Record<string, unknown>,
    });
  }

  const rooms = readLocalRooms();
  const code = generateLocalCode(input.cityId);
  const now = new Date().toISOString();
  const uid = getLocalUserId();
  const cityName = input.cityId === 'beijing' ? '北京' : '上海';

  const participants: RoomParticipant[] = (input.initialParticipants ?? []).map((p) => ({
    ...p,
    userOpenId: uid,
    updatedAt: now,
  }));

  const room = recomputeLocalRoom({
    code,
    title: input.title ?? `${cityName}约局 · ${code}`,
    cityId: input.cityId,
    strategy: input.strategy,
    careParticipantId: input.careParticipantId,
    scope: input.scope,
    creatorOpenId: uid,
    createdAt: now,
    updatedAt: now,
    participants,
    votes: [],
    calculation: null,
  });

  rooms[code] = room;
  writeLocalRooms(rooms);
  return room;
}

export async function getRoom(code: string): Promise<RoomDetail | null> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'GET',
      path: `/api/rooms/${encodeURIComponent(code)}`,
    });
  }
  const rooms = readLocalRooms();
  const room = rooms[code.toUpperCase()];
  return room ? recomputeLocalRoom(room) : null;
}

export async function upsertRoomParticipant(
  code: string,
  participant: ParticipantInput,
): Promise<RoomDetail> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'POST',
      path: `/api/rooms/${encodeURIComponent(code)}/participants`,
      data: participant as unknown as Record<string, unknown>,
    });
  }

  const rooms = readLocalRooms();
  const key = code.toUpperCase();
  const room = rooms[key];
  if (!room) throw new Error('房间不存在');

  const now = new Date().toISOString();
  const record: RoomParticipant = {
    ...participant,
    userOpenId: getLocalUserId(),
    updatedAt: now,
  };
  const idx = room.participants.findIndex((p) => p.id === record.id);
  if (idx >= 0) {
    room.participants[idx] = record;
  } else {
    room.participants.push(record);
  }
  room.updatedAt = now;
  const updated = recomputeLocalRoom(room);
  rooms[key] = updated;
  writeLocalRooms(rooms);
  return updated;
}

export async function removeRoomParticipant(
  code: string,
  participantId: string,
): Promise<RoomDetail> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'DELETE',
      path: `/api/rooms/${encodeURIComponent(code)}/participants/${encodeURIComponent(participantId)}`,
    });
  }

  const rooms = readLocalRooms();
  const key = code.toUpperCase();
  const room = rooms[key];
  if (!room) throw new Error('房间不存在');

  room.participants = room.participants.filter((p) => p.id !== participantId);
  if (room.careParticipantId === participantId) {
    room.careParticipantId = undefined;
  }
  room.updatedAt = new Date().toISOString();
  const updated = recomputeLocalRoom(room);
  rooms[key] = updated;
  writeLocalRooms(rooms);
  return updated;
}

export async function updateRoomSettings(
  code: string,
  settings: {
    strategy?: FairnessStrategy;
    careParticipantId?: string | null;
    scope?: CandidateScope;
  },
): Promise<RoomDetail> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'PUT',
      path: `/api/rooms/${encodeURIComponent(code)}/settings`,
      data: settings as unknown as Record<string, unknown>,
    });
  }

  const rooms = readLocalRooms();
  const key = code.toUpperCase();
  const room = rooms[key];
  if (!room) throw new Error('房间不存在');

  if (settings.strategy) room.strategy = settings.strategy;
  if (settings.scope) room.scope = settings.scope;
  if (settings.careParticipantId !== undefined) {
    room.careParticipantId = settings.careParticipantId ?? undefined;
  }
  room.updatedAt = new Date().toISOString();
  const updated = recomputeLocalRoom(room);
  rooms[key] = updated;
  writeLocalRooms(rooms);
  return updated;
}

export async function toggleRoomVote(code: string, stationId: string): Promise<RoomDetail> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<RoomDetail>({
      method: 'POST',
      path: `/api/rooms/${encodeURIComponent(code)}/votes`,
      data: { stationId },
    });
  }

  const rooms = readLocalRooms();
  const key = code.toUpperCase();
  const room = rooms[key];
  if (!room) throw new Error('房间不存在');

  const uid = getLocalUserId();
  const existingSummary = room.votes.find((v) => v.stationId === stationId);
  if (existingSummary) {
    if (existingSummary.voterIds.includes(uid)) {
      existingSummary.voterIds = existingSummary.voterIds.filter((id) => id !== uid);
      existingSummary.count = existingSummary.voterIds.length;
    } else {
      existingSummary.voterIds.push(uid);
      existingSummary.count = existingSummary.voterIds.length;
    }
    room.votes = room.votes.filter((v) => v.count > 0);
  } else {
    const summary: RoomVoteSummary = { stationId, count: 1, voterIds: [uid] };
    room.votes.push(summary);
  }
  room.votes.sort((a, b) => b.count - a.count);
  room.updatedAt = new Date().toISOString();

  const updated = recomputeLocalRoom(room);
  rooms[key] = updated;
  writeLocalRooms(rooms);
  return updated;
}

export async function verifyRoomCandidateEta(
  code: string,
  stationId: string,
): Promise<EtaVerificationResult> {
  if (APP_CONFIG.API_MODE !== 'local') {
    return requestRemote<EtaVerificationResult>({
      method: 'POST',
      path: `/api/rooms/${encodeURIComponent(code)}/verify`,
      data: { stationId },
    });
  }

  const room = await getRoom(code);
  if (!room) throw new Error('房间不存在');
  const candidate = room.calculation?.candidates.find((c) => c.stationId === stationId);
  return {
    roomCode: room.code,
    cityId: room.cityId,
    stationId,
    stationName: candidate?.stationName ?? stationId,
    timeBucket: 'off_peak',
    cacheHits: 0,
    externalCalls: 0,
    legs: (candidate?.legs ?? []).map((l) => ({
      participantId: l.participantId,
      nickname: l.nickname,
      graphMinutes: l.totalMinutes,
      verifiedMinutes: l.totalMinutes,
      deltaMinutes: 0,
      source: 'local_graph',
    })),
    verifiedAt: new Date().toISOString(),
  };
}

export function getCurrentUserId(): string {
  return getLocalUserId();
}
