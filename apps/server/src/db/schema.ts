import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const roomsTable = pgTable('rooms', {
  code: varchar('code', { length: 12 }).primaryKey(),
  title: varchar('title', { length: 64 }).notNull(),
  cityId: varchar('city_id', { length: 24 }).notNull(),
  strategy: varchar('strategy', { length: 24 }).notNull().default('fair'),
  careParticipantId: varchar('care_participant_id', { length: 64 }),
  scope: varchar('scope', { length: 24 }).notNull().default('hotspots'),
  creatorOpenId: varchar('creator_open_id', { length: 128 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const roomParticipantsTable = pgTable('room_participants', {
  id: varchar('id', { length: 64 }).primaryKey(),
  roomCode: varchar('room_code', { length: 12 })
    .notNull()
    .references(() => roomsTable.code, { onDelete: 'cascade' }),
  userOpenId: varchar('user_open_id', { length: 128 }),
  nickname: varchar('nickname', { length: 32 }).notNull(),
  avatarColor: varchar('avatar_color', { length: 32 }),
  originType: varchar('origin_type', { length: 16 }).notNull(),
  stationId: varchar('station_id', { length: 64 }),
  originName: varchar('origin_name', { length: 64 }).notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  travelMode: varchar('travel_mode', { length: 16 }).notNull().default('transit'),
  weight: doublePrecision('weight'),
  fuzzyPrivacy: boolean('fuzzy_privacy').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const roomVotesTable = pgTable(
  'room_votes',
  {
    roomCode: varchar('room_code', { length: 12 })
      .notNull()
      .references(() => roomsTable.code, { onDelete: 'cascade' }),
    voterId: varchar('voter_id', { length: 128 }).notNull(),
    stationId: varchar('station_id', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.roomCode, table.voterId, table.stationId] })],
);

export const routeEtaCacheTable = pgTable('route_eta_cache', {
  cacheKey: varchar('cache_key', { length: 128 }).primaryKey(),
  cityId: varchar('city_id', { length: 24 }).notNull(),
  originKey: varchar('origin_key', { length: 64 }).notNull(),
  destStationId: varchar('dest_station_id', { length: 64 }).notNull(),
  travelMode: varchar('travel_mode', { length: 16 }).notNull(),
  timeBucket: varchar('time_bucket', { length: 16 }).notNull(),
  etaMinutes: integer('eta_minutes').notNull(),
  source: varchar('source', { length: 24 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
