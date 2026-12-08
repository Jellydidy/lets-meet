import type {
  CalculationRequest,
  CalculationResponse,
  CityTransitDataset,
  FairnessGrade,
  MeetingCandidateResult,
  ParticipantLegResult,
  Station,
} from '@lets-meet/shared';
import { getTransitGraph } from './graph.js';

function nowMs(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') {
    return perf.now();
  }
  return Date.now();
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function resolveFairnessGrade(spreadMinutes: number, maxMinutes: number): FairnessGrade {
  if (spreadMinutes <= 6 && maxMinutes <= 35) return 'S';
  if (spreadMinutes <= 10 && maxMinutes <= 45) return 'A';
  if (spreadMinutes <= 16 && maxMinutes <= 60) return 'B';
  return 'C';
}

function buildReasonText(
  station: Station,
  legs: ParticipantLegResult[],
  spreadMinutes: number,
  maxMinutes: number,
  strategy: CalculationRequest['strategy'],
  careNickname?: string,
): string {
  const count = legs.length;
  const hotspotSuffix = station.hotspot ? ' · 热门商圈' : '';
  if (strategy === 'care_someone' && careNickname) {
    const caredLeg = legs.find((l) => l.nickname === careNickname);
    if (caredLeg) {
      return `照顾「${careNickname}」仅需 ${caredLeg.totalMinutes} 分钟，全员最长 ${maxMinutes} 分钟${hotspotSuffix}`;
    }
  }
  if (strategy === 'min_total') {
    const total = legs.reduce((acc, l) => acc + l.totalMinutes, 0);
    return `${count} 人总耗时仅 ${total} 分钟，最长 ${maxMinutes} 分钟可达${hotspotSuffix}`;
  }
  if (spreadMinutes <= 5) {
    return `耗时差仅 ${spreadMinutes} 分钟，${count} 人均在 ${maxMinutes} 分钟内可达${hotspotSuffix}`;
  }
  return `耗时差 ${spreadMinutes} 分钟，最久 ${maxMinutes} 分钟可达${hotspotSuffix}`;
}

export function calculateFairMeetingPoints(
  dataset: CityTransitDataset,
  request: CalculationRequest,
): CalculationResponse {
  const startedAt = nowMs();
  if (!request.participants || request.participants.length === 0) {
    throw new Error('At least one participant is required');
  }

  const graph = getTransitGraph(dataset);
  const participantLegMaps = request.participants.map((p) => graph.computeLegsForParticipant(p));

  const candidateStations =
    request.scope === 'hotspots'
      ? dataset.stations.filter((s) => Boolean(s.hotspot))
      : dataset.stations;

  const careTargetId =
    request.strategy === 'care_someone'
      ? request.careParticipantId ?? request.participants[0].id
      : undefined;
  const careNickname = careTargetId
    ? request.participants.find((p) => p.id === careTargetId)?.nickname
    : undefined;

  const results: MeetingCandidateResult[] = [];

  for (const station of candidateStations) {
    const legs: ParticipantLegResult[] = [];
    let reachable = true;

    for (let i = 0; i < request.participants.length; i++) {
      const leg = participantLegMaps[i].get(station.id);
      if (!leg) {
        reachable = false;
        break;
      }
      legs.push(leg);
    }
    if (!reachable) continue;

    const times = legs.map((l) => l.totalMinutes);
    const totalMinutes = times.reduce((sum, t) => sum + t, 0);
    const avgMinutes = totalMinutes / times.length;
    const maxMinutes = Math.max(...times);
    const minMinutes = Math.min(...times);
    const spreadMinutes = maxMinutes - minMinutes;

    const hotspotBonus = station.hotspot ? station.hotspot.scoreBonusMin : 0;

    let objectiveScore: number;
    if (request.strategy === 'min_total') {
      objectiveScore = avgMinutes - hotspotBonus;
    } else if (request.strategy === 'care_someone') {
      let weightedSum = 0;
      let weightTotal = 0;
      for (let i = 0; i < legs.length; i++) {
        const p = request.participants[i];
        const w = p.id === careTargetId ? (p.weight ?? 2.2) : (p.weight ?? 1.0);
        weightedSum += w * legs[i].totalMinutes;
        weightTotal += w;
      }
      const weightedMean = weightedSum / weightTotal;
      objectiveScore = weightedMean + 0.25 * spreadMinutes - hotspotBonus;
    } else {
      // 'fair' default: balance low average travel time, low spread, and avoid high outlier
      objectiveScore = avgMinutes + 0.65 * spreadMinutes + 0.25 * maxMinutes - hotspotBonus;
    }

    results.push({
      stationId: station.id,
      name: station.hotspot ? station.hotspot.name : `${station.name}站`,
      stationName: station.name,
      lat: station.lat,
      lng: station.lng,
      lines: station.lines,
      isHotspot: Boolean(station.hotspot),
      hotspotTags: station.hotspot ? station.hotspot.tags : ['地铁站'],
      objectiveScore: round1(objectiveScore),
      avgMinutes: round1(avgMinutes),
      maxMinutes,
      minMinutes,
      spreadMinutes,
      totalMinutes,
      fairnessGrade: resolveFairnessGrade(spreadMinutes, maxMinutes),
      reason: buildReasonText(station, legs, spreadMinutes, maxMinutes, request.strategy, careNickname),
      legs,
    });
  }

  results.sort((a, b) => a.objectiveScore - b.objectiveScore || a.avgMinutes - b.avgMinutes);

  const topK = request.topK ?? 5;
  const computeTimeMs = round1(Math.max(0.1, nowMs() - startedAt));

  return {
    cityId: dataset.cityId,
    strategy: request.strategy,
    scope: request.scope,
    computeTimeMs,
    graphStats: graph.stats,
    candidates: results.slice(0, topK),
  };
}
