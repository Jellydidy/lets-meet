import { describe, expect, it } from 'vitest';
import { BEIJING_DATASET, SHANGHAI_DATASET } from '@lets-meet/city-data';
import { createApp } from '../app.js';
import { MemoryRoomStore } from '../db/store.js';

describe('@lets-meet/server API', () => {
  it('returns health check with graph metrics', async () => {
    const app = createApp(new MemoryRoomStore());
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.storeMode).toBe('memory');
    expect(body.cities.beijing.stationCount).toBe(BEIJING_DATASET.stations.length);
    expect(body.cities.shanghai.stationCount).toBe(SHANGHAI_DATASET.stations.length);
  });

  it('calculates fair meeting points via POST /api/calculate', async () => {
    const app = createApp(new MemoryRoomStore());
    const res = await app.request('/api/calculate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cityId: 'beijing',
        participants: BEIJING_DATASET.defaultParticipants,
        strategy: 'fair',
        scope: 'hotspots',
        topK: 5,
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.candidates).toHaveLength(5);
    expect(body.candidates[0].legs).toHaveLength(3);
  });

  it('handles full multi-user room collaboration lifecycle', async () => {
    const app = createApp(new MemoryRoomStore());

    // 1. Create room with 1 initial participant
    const createRes = await app.request('/api/rooms', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-wx-openid': 'wx_creator_001',
      },
      body: JSON.stringify({
        title: '周五聚餐',
        cityId: 'shanghai',
        strategy: 'fair',
        scope: 'hotspots',
        initialParticipants: [SHANGHAI_DATASET.defaultParticipants[0]],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.code).toMatch(/^SH[A-Z0-9]{4}$/);
    expect(created.participants).toHaveLength(1);

    const code = created.code as string;

    // 2. Two friends join
    for (const p of SHANGHAI_DATASET.defaultParticipants.slice(1)) {
      const joinRes = await app.request(`/api/rooms/${code}/participants`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wx-openid': `wx_friend_${p.id}`,
        },
        body: JSON.stringify(p),
      });
      expect(joinRes.status).toBe(200);
    }

    // 3. Fetch room with live calculation
    const getRes = await app.request(`/api/rooms/${code}`);
    expect(getRes.status).toBe(200);
    const room = await getRes.json();
    expect(room.participants).toHaveLength(3);
    expect(room.calculation.candidates).toHaveLength(5);

    const topStationId = room.calculation.candidates[0].stationId as string;

    // 4. Switch strategy via PUT (WeChat CloudRun / iOS compatible)
    const putRes = await app.request(`/api/rooms/${code}/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        strategy: 'care_someone',
        careParticipantId: SHANGHAI_DATASET.defaultParticipants[1].id,
      }),
    });
    expect(putRes.status).toBe(200);
    const patched = await putRes.json();
    expect(patched.strategy).toBe('care_someone');

    // 5. Layered ETA verification (1st call populates cache, 2nd call hits cache 100%)
    const verify1Res = await app.request(`/api/rooms/${code}/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stationId: topStationId }),
    });
    expect(verify1Res.status).toBe(200);
    const verify1 = await verify1Res.json();
    expect(verify1.legs).toHaveLength(3);
    expect(verify1.cacheHits).toBe(0);

    const verify2Res = await app.request(`/api/rooms/${code}/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stationId: topStationId }),
    });
    expect(verify2Res.status).toBe(200);
    const verify2 = await verify2Res.json();
    expect(verify2.cacheHits).toBe(3);
    expect(verify2.legs.every((l: { source: string }) => l.source === 'cache')).toBe(true);

    // 6. Vote & toggle vote
    const voteRes = await app.request(`/api/rooms/${code}/votes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-wx-openid': 'wx_creator_001',
      },
      body: JSON.stringify({ stationId: topStationId }),
    });
    expect(voteRes.status).toBe(200);
    const voted = await voteRes.json();
    expect(voted.votes[0]).toMatchObject({ stationId: topStationId, count: 1 });

    // 7. Remove a participant
    const delRes = await app.request(
      `/api/rooms/${code}/participants/${SHANGHAI_DATASET.defaultParticipants[2].id}`,
      { method: 'DELETE' },
    );
    expect(delRes.status).toBe(200);
    const afterDel = await delRes.json();
    expect(afterDel.participants).toHaveLength(2);
  });

  it('returns structured 404 JSON and enforces rate limiting when exceeded', async () => {
    const app = createApp({
      store: new MemoryRoomStore(),
      rateLimit: { maxRequests: 2, windowMs: 60_000 },
    });

    const r1 = await app.request('/api/rooms/NOTEXIST', {
      headers: { 'x-wx-openid': 'rate_test_user' },
    });
    expect(r1.status).toBe(404);

    const r2 = await app.request('/api/cities', {
      headers: { 'x-wx-openid': 'rate_test_user' },
    });
    expect(r2.status).toBe(200);

    const r3 = await app.request('/api/cities', {
      headers: { 'x-wx-openid': 'rate_test_user' },
    });
    expect(r3.status).toBe(429);
  });
});
