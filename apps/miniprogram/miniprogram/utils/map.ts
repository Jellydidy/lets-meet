import type { CityTransitDataset, MeetingCandidateResult, ParticipantInput } from '@lets-meet/shared';

export const AVATAR_PALETTE = [
  '#FF5A36', // 0: Coral
  '#2563EB', // 1: Cobalt Blue
  '#059669', // 2: Emerald
  '#7C3AED', // 3: Violet
  '#D97706', // 4: Amber
  '#DB2777', // 5: Rose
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

export function buildMapVisuals(
  participants: ParticipantInput[],
  selectedCandidate: MeetingCandidateResult | null,
): MapVisualData {
  const markers: MapMarkerItem[] = [];
  const polyline: MapPolylineItem[] = [];
  const includePoints: Array<{ latitude: number; longitude: number }> = [];

  participants.forEach((p, idx) => {
    const paletteIdx = resolvePaletteIndex(p.avatarColor, idx);
    const lineColor = AVATAR_PALETTE[paletteIdx];
    const leg = selectedCandidate?.legs.find((l) => l.participantId === p.id);
    const shortOrigin = p.originName.replace(/站$/, '');
    const labelName = shortOrigin.length > 5 ? shortOrigin.slice(0, 5) : shortOrigin;
    const labelText = leg ? `${labelName} · ${leg.totalMinutes}分` : labelName;

    markers.push({
      id: idx + 1,
      latitude: p.point.lat,
      longitude: p.point.lng,
      iconPath: `/assets/pin-${paletteIdx}.png`,
      width: 28,
      height: 28,
      anchor: { x: 0.5, y: 0.5 },
      callout: {
        content: labelText,
        color: '#18181B',
        fontSize: 11,
        borderRadius: 14,
        bgColor: '#FFFFFF',
        padding: 6,
        borderWidth: 1,
        borderColor: 'rgba(24,24,27,0.10)',
        display: 'ALWAYS',
      },
    });

    includePoints.push({ latitude: p.point.lat, longitude: p.point.lng });

    if (selectedCandidate) {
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

  if (selectedCandidate) {
    const shortTarget =
      selectedCandidate.name.length > 11
        ? `${selectedCandidate.name.slice(0, 11)}…`
        : selectedCandidate.name;

    markers.push({
      id: 999,
      latitude: selectedCandidate.lat,
      longitude: selectedCandidate.lng,
      iconPath: '/assets/pin-target.png',
      width: 36,
      height: 36,
      anchor: { x: 0.5, y: 0.5 },
      callout: {
        content: `碰头 · ${shortTarget}`,
        color: '#FFFFFF',
        fontSize: 12,
        borderRadius: 16,
        bgColor: '#18181B',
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

export function fitMapToPoints(
  mapId: string,
  points: Array<{ latitude: number; longitude: number }>,
  topPadding = 120,
  bottomPadding = 76,
): void {
  if (!points || points.length === 0) return;
  try {
    const ctx = wx.createMapContext(mapId);
    ctx.includePoints({
      points,
      padding: [topPadding, 54, bottomPadding, 54],
    });
  } catch {
    // ignore if map context is not ready yet
  }
}
