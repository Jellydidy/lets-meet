import crypto from 'node:crypto';
import type { CityId, RoomDetail, RoomVoteSummary } from '@lets-meet/shared';
import { getCityDataset } from '@lets-meet/city-data';
import { calculateFairMeetingPoints } from '@lets-meet/core';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(cityId: CityId): string {
  const prefix = cityId === 'beijing' ? 'BJ' : 'SH';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `${prefix}${suffix}`;
}

export function generateId(prefix = 'p'): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function attachCalculation(room: Omit<RoomDetail, 'calculation'>): RoomDetail {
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

export function aggregateVotes(
  rawVotes: Array<{ voterId: string; stationId: string }>,
): RoomVoteSummary[] {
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
