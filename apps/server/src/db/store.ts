import crypto from 'node:crypto';
import type {
  CandidateScope,
  CityId,
  FairnessStrategy,
  ParticipantInput,
  RoomDetail,
  RoomParticipant,
  RoomVoteSummary,
  TravelMode,
} from '@lets-meet/shared';
import { getCityDataset } from '@lets-meet/city-data';
import { calculateFairMeetingPoints } from '@lets-meet/core';
import { and, eq, gt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { roomParticipantsTable, roomsTable, roomVotesTable } from './schema.js';

export interface CreateRoomInput {
  title?: string;
  cityId: CityId;
  strategy: FairnessStrategy;
  careParticipantId?: string;
  scope: CandidateScope;
  creatorOpenId: string;
  initialParticipants?: ParticipantInput[];
}

export interface UpdateSettingsInput {
  title?: string;
  strategy?: FairnessStrategy;
  careParticipantId?: string | null;
  scope?: CandidateScope;
}

export interface RoomStore {
  readonly mode: 'memory' | 'postgres';
  createRoom(input: CreateRoomInput): Promise<RoomDetail>;
  getRoom(code: string): Promise<RoomDetail | null>;
  upsertParticipant(
    code: string,
    participant: Omit<ParticipantInput, 'id'> & { id?: string },
    userOpenId?: string,
  ): Promise<RoomDetail | null>;
  removeParticipant(code: string, participantId: string): Promise<RoomDetail | null>;
  updateSettings(code: string, settings: UpdateSettingsInput): Promise<RoomDetail | null>;
  toggleVote(code: string, voterId: string, stationId: string): Promise<RoomDetail | null>;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(cityId: CityId): string {
  const prefix = cityId === 'beijing' ? 'BJ' : 'SH';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `${prefix}${suffix}`;
}

function generateId(prefix = 'p'): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function attachCalculation(room: Omit<RoomDetail, 'calculation'>): RoomDetail {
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

function aggregateVotes(rawVotes: Array<{ voterId: string; stationId: string }>): RoomVoteSummary[] {
  const map = new Map<string, string[]>();
  for (const v of rawVotes) {
    const list = map.get(v.stationId) ?? [];
    if (!list.includes(v.voterId)) {
      list.push(v.voterId);
    }
    map.set(v.stationId, list);
  }
  return Array.from(map.entries())
    .map(([stationId, voterIds]) => ({
      stationId,
      count: voterIds.length,
      voterIds,
    }))
    .sort((a, b) => b.count - a.count);
}

interface InternalMemoryRoom {
  code: string;
  title: string;
  cityId: CityId;
  strategy: FairnessStrategy;
  careParticipantId?: string;
  scope: CandidateScope;
  creatorOpenId: string;
  createdAt: string;
  updatedAt: string;
  expiresAtMs: number;
  participants: RoomParticipant[];
  votes: Array<{ voterId: string; stationId: string }>;
}

export class MemoryRoomStore implements RoomStore {
  readonly mode = 'memory' as const;
  private readonly rooms = new Map<string, InternalMemoryRoom>();

  async createRoom(input: CreateRoomInput): Promise<RoomDetail> {
    let code = generateRoomCode(input.cityId);
    while (this.rooms.has(code)) {
      code = generateRoomCode(input.cityId);
    }
    const now = new Date().toISOString();
    const cityName = input.cityId === 'beijing' ? '北京' : '上海';
    const participants: RoomParticipant[] = (input.initialParticipants ?? []).map((p) => ({
      ...p,
      id: p.id || generateId('p'),
      userOpenId: input.creatorOpenId,
      updatedAt: now,
    }));

    const room: InternalMemoryRoom = {
      code,
      title: input.title ?? `${cityName}约局 · ${code}`,
      cityId: input.cityId,
      strategy: input.strategy,
      careParticipantId: input.careParticipantId,
      scope: input.scope,
      creatorOpenId: input.creatorOpenId,
      createdAt: now,
      updatedAt: now,
      expiresAtMs: Date.now() + 7 * 24 * 3600 * 1000,
      participants,
      votes: [],
    };
    this.rooms.set(code, room);
    this.purgeExpired();
    return this.toRoomDetail(room);
  }

  private purgeExpired(): void {
    if (this.rooms.size < 200) return;
    const now = Date.now();
    for (const [k, r] of this.rooms.entries()) {
      if (r.expiresAtMs <= now) {
        this.rooms.delete(k);
      }
    }
  }

  async getRoom(code: string): Promise<RoomDetail | null> {
    const key = code.toUpperCase();
    const room = this.rooms.get(key);
    if (!room) return null;
    if (room.expiresAtMs <= Date.now()) {
      this.rooms.delete(key);
      return null;
    }
    return this.toRoomDetail(room);
  }

  async upsertParticipant(
    code: string,
    participant: Omit<ParticipantInput, 'id'> & { id?: string },
    userOpenId?: string,
  ): Promise<RoomDetail | null> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    const now = new Date().toISOString();
    const id = participant.id || generateId('p');
    const record: RoomParticipant = {
      ...participant,
      id,
      userOpenId,
      updatedAt: now,
    };
    const idx = room.participants.findIndex((p) => p.id === id);
    if (idx >= 0) {
      room.participants[idx] = record;
    } else {
      room.participants.push(record);
    }
    room.updatedAt = now;
    return this.toRoomDetail(room);
  }

  async removeParticipant(code: string, participantId: string): Promise<RoomDetail | null> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    room.participants = room.participants.filter((p) => p.id !== participantId);
    if (room.careParticipantId === participantId) {
      room.careParticipantId = undefined;
    }
    room.updatedAt = new Date().toISOString();
    return this.toRoomDetail(room);
  }

  async updateSettings(code: string, settings: UpdateSettingsInput): Promise<RoomDetail | null> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    if (settings.title !== undefined) room.title = settings.title;
    if (settings.strategy !== undefined) room.strategy = settings.strategy;
    if (settings.scope !== undefined) room.scope = settings.scope;
    if (settings.careParticipantId !== undefined) {
      room.careParticipantId = settings.careParticipantId ?? undefined;
    }
    room.updatedAt = new Date().toISOString();
    return this.toRoomDetail(room);
  }

  async toggleVote(code: string, voterId: string, stationId: string): Promise<RoomDetail | null> {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    const existingIdx = room.votes.findIndex(
      (v) => v.voterId === voterId && v.stationId === stationId,
    );
    if (existingIdx >= 0) {
      room.votes.splice(existingIdx, 1);
    } else {
      room.votes.push({ voterId, stationId });
    }
    room.updatedAt = new Date().toISOString();
    return this.toRoomDetail(room);
  }

  private toRoomDetail(room: InternalMemoryRoom): RoomDetail {
    return attachCalculation({
      code: room.code,
      title: room.title,
      cityId: room.cityId,
      strategy: room.strategy,
      careParticipantId: room.careParticipantId,
      scope: room.scope,
      creatorOpenId: room.creatorOpenId,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      participants: [...room.participants],
      votes: aggregateVotes(room.votes),
    });
  }
}

export class PostgresRoomStore implements RoomStore {
  readonly mode = 'postgres' as const;
  private readonly db;

  constructor(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    this.db = drizzle(pool);
  }

  async createRoom(input: CreateRoomInput): Promise<RoomDetail> {
    const code = generateRoomCode(input.cityId);
    const cityName = input.cityId === 'beijing' ? '北京' : '上海';
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

    await this.db.insert(roomsTable).values({
      code,
      title: input.title ?? `${cityName}约局 · ${code}`,
      cityId: input.cityId,
      strategy: input.strategy,
      careParticipantId: input.careParticipantId ?? null,
      scope: input.scope,
      creatorOpenId: input.creatorOpenId,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    });

    if (input.initialParticipants && input.initialParticipants.length > 0) {
      await this.db.insert(roomParticipantsTable).values(
        input.initialParticipants.map((p) => ({
          id: p.id || generateId('p'),
          roomCode: code,
          userOpenId: input.creatorOpenId,
          nickname: p.nickname,
          avatarColor: p.avatarColor ?? null,
          originType: p.originType,
          stationId: p.stationId ?? null,
          originName: p.originName,
          lat: p.point.lat,
          lng: p.point.lng,
          travelMode: p.travelMode,
          weight: p.weight ?? null,
          fuzzyPrivacy: p.fuzzyPrivacy ?? true,
          updatedAt: now,
        })),
      );
    }

    const detail = await this.getRoom(code);
    if (!detail) {
      throw new Error(`Failed to reload room ${code}`);
    }
    return detail;
  }

  async getRoom(code: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const [roomRow] = await this.db
      .select()
      .from(roomsTable)
      .where(and(eq(roomsTable.code, normalized), gt(roomsTable.expiresAt, new Date())))
      .limit(1);

    if (!roomRow) return null;

    const participantRows = await this.db
      .select()
      .from(roomParticipantsTable)
      .where(eq(roomParticipantsTable.roomCode, normalized));

    const voteRows = await this.db
      .select()
      .from(roomVotesTable)
      .where(eq(roomVotesTable.roomCode, normalized));

    const participants: RoomParticipant[] = participantRows.map((row) => ({
      id: row.id,
      userOpenId: row.userOpenId ?? undefined,
      nickname: row.nickname,
      avatarColor: row.avatarColor ?? undefined,
      originType: row.originType as 'station' | 'point',
      stationId: row.stationId ?? undefined,
      originName: row.originName,
      point: { lat: row.lat, lng: row.lng },
      travelMode: row.travelMode as TravelMode,
      weight: row.weight ?? undefined,
      fuzzyPrivacy: row.fuzzyPrivacy,
      updatedAt: row.updatedAt.toISOString(),
    }));

    return attachCalculation({
      code: roomRow.code,
      title: roomRow.title,
      cityId: roomRow.cityId as CityId,
      strategy: roomRow.strategy as FairnessStrategy,
      careParticipantId: roomRow.careParticipantId ?? undefined,
      scope: roomRow.scope as CandidateScope,
      creatorOpenId: roomRow.creatorOpenId,
      createdAt: roomRow.createdAt.toISOString(),
      updatedAt: roomRow.updatedAt.toISOString(),
      participants,
      votes: aggregateVotes(voteRows),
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

    await this.db
      .insert(roomParticipantsTable)
      .values({
        id,
        roomCode: normalized,
        userOpenId: userOpenId ?? null,
        nickname: participant.nickname,
        avatarColor: participant.avatarColor ?? null,
        originType: participant.originType,
        stationId: participant.stationId ?? null,
        originName: participant.originName,
        lat: participant.point.lat,
        lng: participant.point.lng,
        travelMode: participant.travelMode,
        weight: participant.weight ?? null,
        fuzzyPrivacy: participant.fuzzyPrivacy ?? true,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: roomParticipantsTable.id,
        set: {
          nickname: participant.nickname,
          avatarColor: participant.avatarColor ?? null,
          originType: participant.originType,
          stationId: participant.stationId ?? null,
          originName: participant.originName,
          lat: participant.point.lat,
          lng: participant.point.lng,
          travelMode: participant.travelMode,
          weight: participant.weight ?? null,
          fuzzyPrivacy: participant.fuzzyPrivacy ?? true,
          updatedAt: now,
        },
      });

    await this.db
      .update(roomsTable)
      .set({ updatedAt: now })
      .where(eq(roomsTable.code, normalized));

    return this.getRoom(normalized);
  }

  async removeParticipant(code: string, participantId: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    await this.db
      .delete(roomParticipantsTable)
      .where(
        and(
          eq(roomParticipantsTable.roomCode, normalized),
          eq(roomParticipantsTable.id, participantId),
        ),
      );

    await this.db
      .update(roomsTable)
      .set({ updatedAt: new Date() })
      .where(eq(roomsTable.code, normalized));

    return this.getRoom(normalized);
  }

  async updateSettings(code: string, settings: UpdateSettingsInput): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    await this.db
      .update(roomsTable)
      .set({
        ...(settings.title !== undefined ? { title: settings.title } : {}),
        ...(settings.strategy !== undefined ? { strategy: settings.strategy } : {}),
        ...(settings.scope !== undefined ? { scope: settings.scope } : {}),
        ...(settings.careParticipantId !== undefined
          ? { careParticipantId: settings.careParticipantId }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(roomsTable.code, normalized));

    return this.getRoom(normalized);
  }

  async toggleVote(code: string, voterId: string, stationId: string): Promise<RoomDetail | null> {
    const normalized = code.toUpperCase();
    const existing = await this.getRoom(normalized);
    if (!existing) return null;

    const existingVote = await this.db
      .select()
      .from(roomVotesTable)
      .where(
        and(
          eq(roomVotesTable.roomCode, normalized),
          eq(roomVotesTable.voterId, voterId),
          eq(roomVotesTable.stationId, stationId),
        ),
      )
      .limit(1);

    if (existingVote.length > 0) {
      await this.db
        .delete(roomVotesTable)
        .where(
          and(
            eq(roomVotesTable.roomCode, normalized),
            eq(roomVotesTable.voterId, voterId),
            eq(roomVotesTable.stationId, stationId),
          ),
        );
    } else {
      await this.db.insert(roomVotesTable).values({
        roomCode: normalized,
        voterId,
        stationId,
      });
    }

    return this.getRoom(normalized);
  }
}

export function createRoomStore(databaseUrl?: string): RoomStore {
  if (databaseUrl && databaseUrl.trim().length > 0) {
    return new PostgresRoomStore(databaseUrl.trim());
  }
  return new MemoryRoomStore();
}
