import type { MeetingCandidateResult, ParticipantInput } from '@lets-meet/shared';

export const AVATAR_PALETTE = [
  '#FF6B4A',
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
];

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
    const leg = selectedCandidate?.legs.find((l) => l.participantId === p.id);
    const shortName = p.nickname.length > 5 ? `${p.nickname.slice(0, 5)}` : p.nickname;
    const labelText = leg ? `${shortName} ${leg.totalMinutes}分` : shortName;
    const lineColor = p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

    markers.push({
      id: idx + 1,
      latitude: p.point.lat,
      longitude: p.point.lng,
      iconPath: '/assets/pin-origin.png',
      width: 24,
      height: 24,
      anchor: { x: 0.5, y: 0.5 },
      callout: {
        content: labelText,
        color: '#18181B',
        fontSize: 11,
        borderRadius: 14,
        bgColor: '#FFFFFF',
        padding: 6,
        borderWidth: 1,
        borderColor: '#E4E4E7',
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
      selectedCandidate.name.length > 10
        ? `${selectedCandidate.name.slice(0, 10)}…`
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
        content: `★ ${shortTarget}`,
        color: '#FFFFFF',
        fontSize: 12,
        borderRadius: 16,
        bgColor: '#FF5A36',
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
 * Fit all map points cleanly with generous top/side padding so markers & callouts are never clipped.
 */
export function fitMapToPoints(
  mapId: string,
  points: Array<{ latitude: number; longitude: number }>,
  topPadding = 115,
): void {
  if (!points || points.length === 0) return;
  try {
    const ctx = wx.createMapContext(mapId);
    ctx.includePoints({
      points,
      padding: [topPadding, 56, 72, 56],
    });
  } catch {
    // ignore if map context is not ready yet
  }
}
