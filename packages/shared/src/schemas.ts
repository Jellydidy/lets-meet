import { z } from 'zod';

export const CityIdSchema = z.enum(['beijing', 'shanghai']);

export const TravelModeSchema = z.enum(['transit', 'taxi', 'cycling']);

export const FairnessStrategySchema = z.enum(['fair', 'min_total', 'care_someone']);

export const CandidateScopeSchema = z.enum(['hotspots', 'all_stations']);

export const GeoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const ParticipantInputSchema = z.object({
  id: z.string().min(1).max(64),
  nickname: z.string().trim().min(1).max(24),
  avatarColor: z.string().max(32).optional(),
  originType: z.enum(['station', 'point']),
  stationId: z.string().min(1).max(64).optional(),
  originName: z.string().trim().min(1).max(64),
  point: GeoPointSchema,
  travelMode: TravelModeSchema.default('transit'),
  weight: z.number().min(0.5).max(5).optional(),
  fuzzyPrivacy: z.boolean().optional(),
});

export const CalculationRequestSchema = z.object({
  cityId: CityIdSchema,
  participants: z.array(ParticipantInputSchema).min(1).max(12),
  strategy: FairnessStrategySchema.default('fair'),
  careParticipantId: z.string().min(1).max(64).optional(),
  scope: CandidateScopeSchema.default('hotspots'),
  topK: z.number().int().min(1).max(20).optional(),
});

export const CreateRoomSchema = z.object({
  title: z.string().trim().min(1).max(48).optional(),
  cityId: CityIdSchema,
  strategy: FairnessStrategySchema.default('fair'),
  careParticipantId: z.string().min(1).max(64).optional(),
  scope: CandidateScopeSchema.default('hotspots'),
  initialParticipants: z.array(ParticipantInputSchema).max(12).optional(),
});

export const JoinParticipantSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  nickname: z.string().trim().min(1).max(24),
  avatarColor: z.string().max(32).optional(),
  originType: z.enum(['station', 'point']),
  stationId: z.string().min(1).max(64).optional(),
  originName: z.string().trim().min(1).max(64),
  point: GeoPointSchema,
  travelMode: TravelModeSchema.default('transit'),
  weight: z.number().min(0.5).max(5).optional(),
  fuzzyPrivacy: z.boolean().optional(),
});

export const UpdateRoomSettingsSchema = z.object({
  title: z.string().trim().min(1).max(48).optional(),
  strategy: FairnessStrategySchema.optional(),
  careParticipantId: z.string().min(1).max(64).nullable().optional(),
  scope: CandidateScopeSchema.optional(),
});

export const VoteCandidateSchema = z.object({
  stationId: z.string().min(1).max(64),
  voterId: z.string().min(1).max(64).optional(),
});

export const VerifyCandidateEtaRequestSchema = z.object({
  stationId: z.string().min(1).max(64),
});
