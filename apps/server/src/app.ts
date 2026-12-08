import { zValidator } from '@hono/zod-validator';
import { CITY_LIST, getCityDataset } from '@lets-meet/city-data';
import { calculateFairMeetingPoints, getTransitGraph, searchStations } from '@lets-meet/core';
import {
  CalculationRequestSchema,
  CityIdSchema,
  CreateRoomSchema,
  JoinParticipantSchema,
  UpdateRoomSettingsSchema,
  VoteCandidateSchema,
} from '@lets-meet/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createRoomStore, type RoomStore } from './db/store.js';
import { type AuthVariables, wechatAuthMiddleware } from './middleware/auth.js';

export function createApp(customStore?: RoomStore) {
  const store = customStore ?? createRoomStore(process.env.DATABASE_URL);
  const app = new Hono<{ Variables: AuthVariables }>();

  app.use('*', cors());
  app.use('/api/*', wechatAuthMiddleware);

  app.get('/health', (c) => {
    const beijingStats = getTransitGraph(getCityDataset('beijing')).stats;
    const shanghaiStats = getTransitGraph(getCityDataset('shanghai')).stats;
    return c.json({
      ok: true,
      service: 'lets-meet-server',
      version: '0.1.0',
      storeMode: store.mode,
      cities: {
        beijing: beijingStats,
        shanghai: shanghaiStats,
      },
    });
  });

  app.get('/api/cities', (c) => {
    return c.json({ cities: CITY_LIST });
  });

  app.get('/api/cities/:cityId/stations', (c) => {
    const parsedCity = CityIdSchema.safeParse(c.req.param('cityId'));
    if (!parsedCity.success) {
      return c.json({ error: 'Unsupported cityId' }, 400);
    }
    const dataset = getCityDataset(parsedCity.data);
    const q = c.req.query('q') ?? '';
    const hotspotsOnly = c.req.query('hotspotsOnly') === 'true';
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 20) || 20));
    const stations = searchStations(dataset, q, { limit, hotspotsOnly });
    return c.json({ cityId: dataset.cityId, stations });
  });

  app.post('/api/calculate', zValidator('json', CalculationRequestSchema), (c) => {
    const body = c.req.valid('json');
    const dataset = getCityDataset(body.cityId);
    const result = calculateFairMeetingPoints(dataset, body);
    return c.json(result);
  });

  app.post('/api/rooms', zValidator('json', CreateRoomSchema), async (c) => {
    const body = c.req.valid('json');
    const openId = c.get('openId');
    const room = await store.createRoom({
      ...body,
      creatorOpenId: openId,
    });
    return c.json(room, 201);
  });

  app.get('/api/rooms/:code', async (c) => {
    const code = c.req.param('code');
    const room = await store.getRoom(code);
    if (!room) {
      return c.json({ error: 'Room not found' }, 404);
    }
    return c.json(room);
  });

  app.post(
    '/api/rooms/:code/participants',
    zValidator('json', JoinParticipantSchema),
    async (c) => {
      const code = c.req.param('code');
      const body = c.req.valid('json');
      const openId = c.get('openId');
      const room = await store.upsertParticipant(code, body, openId);
      if (!room) {
        return c.json({ error: 'Room not found' }, 404);
      }
      return c.json(room);
    },
  );

  app.delete('/api/rooms/:code/participants/:participantId', async (c) => {
    const code = c.req.param('code');
    const participantId = c.req.param('participantId');
    const room = await store.removeParticipant(code, participantId);
    if (!room) {
      return c.json({ error: 'Room not found' }, 404);
    }
    return c.json(room);
  });

  app.patch(
    '/api/rooms/:code/settings',
    zValidator('json', UpdateRoomSettingsSchema),
    async (c) => {
      const code = c.req.param('code');
      const body = c.req.valid('json');
      const room = await store.updateSettings(code, body);
      if (!room) {
        return c.json({ error: 'Room not found' }, 404);
      }
      return c.json(room);
    },
  );

  app.post('/api/rooms/:code/votes', zValidator('json', VoteCandidateSchema), async (c) => {
    const code = c.req.param('code');
    const body = c.req.valid('json');
    const openId = c.get('openId');
    const voterId = body.voterId || openId;
    const room = await store.toggleVote(code, voterId, body.stationId);
    if (!room) {
      return c.json({ error: 'Room not found' }, 404);
    }
    return c.json(room);
  });

  return app;
}
