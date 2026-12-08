import type { MeetingCandidateResult, ParticipantInput } from '@lets-meet/shared';

export const AVATAR_PALETTE = [
  '#10B981',
  '#4F46E5',
  '#F59E0B',
  '#EC4899',
  '#0EA5E9',
  '#8B5CF6',
];

export interface MapMarkerCallout {
  content: string;
  color: string;
  fontSize: number;
  borderRadius: number;
  bgColor: string;
  padding: number;
  display: 'BYCLICK' | 'ALWAYS';
}

export interface MapMarkerItem {
  id: number;
  latitude: number;
  longitude: number;
  iconPath: string;
  width: number;
  height: number;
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
    const labelText = leg ? `${p.nickname} · ${leg.totalMinutes}分` : p.nickname;
    const bgColor = p.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length];

    markers.push({
      id: idx + 1,
      latitude: p.point.lat,
      longitude: p.point.lng,
      iconPath: '/assets/pin-origin.png',
      width: 24,
      height: 24,
      callout: {
        content: labelText,
        color: '#FFFFFF',
        fontSize: 12,
        borderRadius: 12,
        bgColor,
        padding: 6,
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
        color: bgColor,
        width: 3,
        dottedLine: true,
      });
    }
  });

  if (selectedCandidate) {
    markers.push({
      id: 999,
      latitude: selectedCandidate.lat,
      longitude: selectedCandidate.lng,
      iconPath: '/assets/pin-target.png',
      width: 30,
      height: 30,
      callout: {
        content: `推荐 · ${selectedCandidate.name}`,
        color: '#FFFFFF',
        fontSize: 13,
        borderRadius: 14,
        bgColor: '#0F172A',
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
