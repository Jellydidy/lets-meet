import type { CityId } from '@lets-meet/shared';

const RECENT_ROOMS_KEY = 'lets_meet_recent_rooms_v1';
const MAX_RECENT_ROOMS = 5;

export interface RecentRoomItem {
  code: string;
  title: string;
  cityId: CityId;
  updatedAt: string;
}

export function getRecentRooms(): RecentRoomItem[] {
  try {
    const raw = wx.getStorageSync(RECENT_ROOMS_KEY) as RecentRoomItem[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveRecentRoom(item: RecentRoomItem): RecentRoomItem[] {
  const list = getRecentRooms().filter((r) => r.code !== item.code);
  const next = [item, ...list].slice(0, MAX_RECENT_ROOMS);
  try {
    wx.setStorageSync(RECENT_ROOMS_KEY, next);
  } catch {
    // ignore storage quota errors
  }
  return next;
}
