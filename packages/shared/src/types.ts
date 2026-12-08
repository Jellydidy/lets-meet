export type CityId = 'beijing' | 'shanghai';

export type TravelMode = 'transit' | 'taxi' | 'cycling';

export type FairnessStrategy = 'fair' | 'min_total' | 'care_someone';

export type CandidateScope = 'hotspots' | 'all_stations';

export type FairnessGrade = 'S' | 'A' | 'B' | 'C';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface HotspotMeta {
  name: string;
  tier: 1 | 2;
  tags: string[];
  scoreBonusMin: number;
  aliases?: string[];
}

export interface Station {
  id: string;
  cityId: CityId;
  name: string;
  pinyin: string;
  lat: number;
  lng: number;
  lines: string[];
  transferPenaltyMin?: number;
  hotspot?: HotspotMeta;
}

export interface LineInfo {
  id: string;
  name: string;
  color: string;
}

export interface LineEdge {
  lineId: string;
  from: string;
  to: string;
  minutes: number;
}

export interface ParticipantInput {
  id: string;
  nickname: string;
  avatarColor?: string;
  originType: 'station' | 'point';
  stationId?: string;
  originName: string;
  point: GeoPoint;
  travelMode: TravelMode;
  weight?: number;
  fuzzyPrivacy?: boolean;
}

export interface CityTransitDataset {
  cityId: CityId;
  cityName: string;
  center: GeoPoint;
  defaultDemoName: string;
  defaultParticipants: ParticipantInput[];
  lines: LineInfo[];
  stations: Station[];
  edges: LineEdge[];
}

export interface CalculationRequest {
  cityId: CityId;
  participants: ParticipantInput[];
  strategy: FairnessStrategy;
  careParticipantId?: string;
  scope: CandidateScope;
  topK?: number;
}

export interface ParticipantLegResult {
  participantId: string;
  nickname: string;
  originName: string;
  travelMode: TravelMode;
  totalMinutes: number;
  accessMinutes: number;
  transitMinutes: number;
  transfers: number;
  entryStationName?: string;
  pathStationNames?: string[];
}

export interface MeetingCandidateResult {
  stationId: string;
  name: string;
  stationName: string;
  lat: number;
  lng: number;
  lines: string[];
  isHotspot: boolean;
  hotspotTags: string[];
  objectiveScore: number;
  avgMinutes: number;
  maxMinutes: number;
  minMinutes: number;
  spreadMinutes: number;
  totalMinutes: number;
  fairnessGrade: FairnessGrade;
  reason: string;
  legs: ParticipantLegResult[];
}

export interface GraphStats {
  stationCount: number;
  stateNodeCount: number;
  edgeCount: number;
  hotspotCount: number;
}

export interface CalculationResponse {
  cityId: CityId;
  strategy: FairnessStrategy;
  scope: CandidateScope;
  computeTimeMs: number;
  graphStats: GraphStats;
  candidates: MeetingCandidateResult[];
}

export interface RoomParticipant extends ParticipantInput {
  userOpenId?: string;
  updatedAt: string;
}

export interface RoomVoteSummary {
  stationId: string;
  count: number;
  voterIds: string[];
}

export interface RoomDetail {
  code: string;
  title: string;
  cityId: CityId;
  strategy: FairnessStrategy;
  careParticipantId?: string;
  scope: CandidateScope;
  creatorOpenId: string;
  createdAt: string;
  updatedAt: string;
  participants: RoomParticipant[];
  votes: RoomVoteSummary[];
  calculation: CalculationResponse | null;
}

export type EtaTimeBucket = 'weekday_peak' | 'off_peak' | 'weekend';

export type EtaSource = 'cache' | 'tencent_map' | 'local_graph';

export interface VerifiedLegEta {
  participantId: string;
  nickname: string;
  graphMinutes: number;
  verifiedMinutes: number;
  deltaMinutes: number;
  source: EtaSource;
}

export interface EtaVerificationResult {
  roomCode: string;
  cityId: CityId;
  stationId: string;
  stationName: string;
  timeBucket: EtaTimeBucket;
  cacheHits: number;
  externalCalls: number;
  legs: VerifiedLegEta[];
  verifiedAt: string;
}

export interface CitySummary {
  cityId: CityId;
  cityName: string;
  center: GeoPoint;
  defaultDemoName: string;
  stationCount: number;
  hotspotCount: number;
  lineCount: number;
}
