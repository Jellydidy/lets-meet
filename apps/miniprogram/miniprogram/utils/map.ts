import type { CityTransitDataset, MeetingCandidateResult, ParticipantInput } from '@lets-meet/shared';

export const AVATAR_PALETTE = [
  '#10B981', // 0: Emerald
  '#3B82F6', // 1: Blue
  '#F59E0B', // 2: Amber
  '#8B5CF6', // 3: Violet
  '#EC4899', // 4: Pink
  '#0EA5E9', // 5: Sky
];

export interface LineBadgeItem {
  id: string;
  label: string;
  color: string;
}

export function buildLineBadges(dataset: CityTransitDataset, lineIds: string[]): LineBadgeItem[] {
  const lineMap = new Map(dataset.lines.map((l) => [l.id, l]));
  return lineIds.map((id) => {
    const info = lineMap.get(id);
    return {
      id,
      label: `${id}号线`,
      color: info?.color || '#52525B',
    };
  });
}

export function resolvePaletteIndex(color?: string, fallbackIdx = 0): number {
  if (!color) return fallbackIdx % AVATAR_PALETTE.length;
  const idx = AVATAR_PALETTE.findIndex((c) => c.toLowerCase() === color.toLowerCase());
  return idx >= 0 ? idx : fallbackIdx % AVATAR_PALETTE.length;
}

export interface MapMarkerCallout {
  content: string;
  color: string;
  fontSize: number;
  borderRadius: number;
  bgColor: string;
  padding: number;
  display: 'BYCLICK' | 'ALWAYS';
  borderWidth?: number;
  borderColor?: string;
}

export interface MapMarkerItem {
  id: number;
  latitude: number;
  longitude: number;
  iconPath: string;
  width: number;
  height: number;
  anchor?: { x: number; y: number };
  callout?: MapMarkerCallout;
}

export interface MapPolylineItem {
  points: Array<{ latitude: number; longitude: number }>;
  color: string;
  width: number;
  dottedLine?: boolean;
}

export interface MapVisualData {
  markers: MapMarkerItem[];
  polyline: MapPolylineItem[];
  includePoints: Array<{ latitude: number; longitude: number }>;
}

/**
 * Plan A Map Visuals:
 * - Origins show clean colored tokens WITHOUT always-on text bubbles (`BYCLICK`), eliminating bubble overlap.
 * - ONLY the active destination displays a crisp obsidian floating landmark pill (`ALWAYS`).
 */
export function buildMapVisuals(
  participants: ParticipantInput[],
  selectedCandidate: MeetingCandidateResult | null,
  showRoutes = true,
): MapVisualData {
  const markers: MapMarkerItem[] = [];
  const polyline: MapPolylineItem[] = [];
  const includePoints: Array<{ latitude: number; longitude: number }> = [];

  participants.forEach((p, idx) => {
    const paletteIdx = resolvePaletteIndex(p.avatarColor, idx);
    const lineColor = AVATAR_PALETTE[paletteIdx];
    const leg = selectedCandidate?.legs.find((l) => l.participantId === p.id);
    const shortOrigin = p.originName.replace(/站$/, '');
    const clickLabel = leg ? `${p.nickname}（${shortOrigin} · ${leg.totalMinutes}分）` : `${p.nickname} · ${shortOrigin}`;

    markers.push({
      id: idx + 1,
      latitude: p.point.lat,
      longitude: p.point.lng,
      iconPath: `/assets/pin-${paletteIdx}.png`,
      width: 28,
      height: 28,
      anchor: { x: 0.5, y: 0.5 },
      callout: {
        content: clickLabel,
        color: '#111827',
        fontSize: 11,
        borderRadius: 12,
        bgColor: '#FFFFFF',
        padding: 6,
        borderWidth: 1,
        borderColor: 'rgba(17,24,39,0.08)',
        display: 'BYCLICK',
      },
    });

    includePoints.push({ latitude: p.point.lat, longitude: p.point.lng });

    if (showRoutes && selectedCandidate) {
      polyline.push({
        points: [
          { latitude: p.point.lat, longitude: p.point.lng },
          { latitude: selectedCandidate.lat, longitude: selectedCandidate.lng },
        ],
        color: lineColor,
        width: 3,
        dottedLine: true,
      });
    }
  });

  if (showRoutes && selectedCandidate) {
    const shortTarget =
      selectedCandidate.name.length > 12
        ? `${selectedCandidate.name.slice(0, 12)}…`
        : selectedCandidate.name;

    markers.push({
      id: 999,
      latitude: selectedCandidate.lat,
      longitude: selectedCandidate.lng,
      iconPath: '/assets/pin-target.png',
      width: 34,
      height: 34,
      anchor: { x: 0.5, y: 0.5 },
      callout: {
        content: shortTarget,
        color: '#FFFFFF',
        fontSize: 12,
        borderRadius: 14,
        bgColor: '#111827',
        padding: 8,
        display: 'ALWAYS',
      },
    });
    includePoints.push({
      latitude: selectedCandidate.lat,
      longitude: selectedCandidate.lng,
    });
  }

  return { markers, polyline, includePoints };
}

/**
 * Center points cleanly in the upper open sky above the bottom floating island.
 */
export function fitMapToPoints(
  mapId: string,
  points: Array<{ latitude: number; longitude: number }>,
  topPaddingPx = 110,
  bottomIslandPx = 330,
): void {
  if (!points || points.length === 0) return;
  try {
    const ctx = wx.createMapContext(mapId);
    ctx.includePoints({
      points,
      padding: [topPaddingPx, 52, bottomIslandPx, 52],
    });
  } catch {
    // ignore when map is mounting
  }
}
