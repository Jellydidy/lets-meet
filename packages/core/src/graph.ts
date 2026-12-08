import type {
  CityTransitDataset,
  GraphStats,
  ParticipantInput,
  ParticipantLegResult,
  Station,
} from '@lets-meet/shared';
import { estimateAccessMinutes, estimateDirectTravelMinutes, haversineDistanceKm } from './geo.js';
import { MinHeap } from './heap.js';

const DEFAULT_TRANSFER_PENALTY_MIN = 3.5;
const PERCEIVED_TRANSFER_COST_MIN = 1.5;
const INITIAL_METRO_WAIT_MIN = 3;
const EGRESS_STATION_EXIT_MIN = 2;

interface StateEdge {
  toNode: number;
  minutes: number;
  cost: number;
  isTransfer: boolean;
}

interface HeapEntry {
  node: number;
  cost: number;
  actualMinutes: number;
  accessMinutes: number;
  transfers: number;
  entryStationId: string;
}

export class TransitGraph {
  readonly dataset: CityTransitDataset;
  readonly stationById: Map<string, Station>;
  readonly stats: GraphStats;

  private readonly stateKeyToId = new Map<string, number>();
  private readonly nodeToStationId: string[] = [];
  private readonly stationToNodes = new Map<string, number[]>();
  private readonly adj: StateEdge[][] = [];

  constructor(dataset: CityTransitDataset) {
    this.dataset = dataset;
    this.stationById = new Map(dataset.stations.map((s) => [s.id, s]));

    let totalDirectedEdges = 0;

    // 1. Create (stationId, lineId) state nodes
    for (const station of dataset.stations) {
      const nodes: number[] = [];
      for (const lineId of station.lines) {
        const nodeId = this.getOrCreateNode(station.id, lineId);
        nodes.push(nodeId);
      }
      this.stationToNodes.set(station.id, nodes);

      // Intra-station transfer edges between distinct lines
      if (nodes.length > 1) {
        const transferMin = station.transferPenaltyMin ?? DEFAULT_TRANSFER_PENALTY_MIN;
        for (let i = 0; i < nodes.length; i++) {
          for (let j = 0; j < nodes.length; j++) {
            if (i === j) continue;
            this.adj[nodes[i]].push({
              toNode: nodes[j],
              minutes: transferMin,
              cost: transferMin + PERCEIVED_TRANSFER_COST_MIN,
              isTransfer: true,
            });
            totalDirectedEdges++;
          }
        }
      }
    }

    // 2. Add bidirectional in-vehicle edges
    for (const edge of dataset.edges) {
      const u = this.getOrCreateNode(edge.from, edge.lineId);
      const v = this.getOrCreateNode(edge.to, edge.lineId);
      this.adj[u].push({ toNode: v, minutes: edge.minutes, cost: edge.minutes, isTransfer: false });
      this.adj[v].push({ toNode: u, minutes: edge.minutes, cost: edge.minutes, isTransfer: false });
      totalDirectedEdges += 2;
    }

    this.stats = {
      stationCount: dataset.stations.length,
      stateNodeCount: this.nodeToStationId.length,
      edgeCount: totalDirectedEdges,
      hotspotCount: dataset.stations.filter((s) => Boolean(s.hotspot)).length,
    };
  }

  private getOrCreateNode(stationId: string, lineId: string): number {
    const key = `${stationId}::${lineId}`;
    const existing = this.stateKeyToId.get(key);
    if (existing !== undefined) return existing;
    const id = this.nodeToStationId.length;
    this.stateKeyToId.set(key, id);
    this.nodeToStationId.push(stationId);
    this.adj.push([]);
    return id;
  }

  findNearestStations(lat: number, lng: number, count = 3): Array<{ station: Station; distKm: number }> {
    const scored = this.dataset.stations.map((station) => ({
      station,
      distKm: haversineDistanceKm({ lat, lng }, { lat: station.lat, lng: station.lng }),
    }));
    scored.sort((a, b) => a.distKm - b.distKm);
    return scored.slice(0, count);
  }

  computeLegsForParticipant(participant: ParticipantInput): Map<string, ParticipantLegResult> {
    if (participant.travelMode !== 'transit') {
      return this.computeDirectLegs(participant, participant.travelMode);
    }
    return this.computeTransitLegs(participant);
  }

  private computeDirectLegs(
    participant: ParticipantInput,
    mode: 'taxi' | 'cycling',
  ): Map<string, ParticipantLegResult> {
    const result = new Map<string, ParticipantLegResult>();
    for (const station of this.dataset.stations) {
      const total = estimateDirectTravelMinutes(participant.point, { lat: station.lat, lng: station.lng }, mode);
      result.set(station.id, {
        participantId: participant.id,
        nickname: participant.nickname,
        originName: participant.originName,
        travelMode: mode,
        totalMinutes: total,
        accessMinutes: 0,
        transitMinutes: total,
        transfers: 0,
      });
    }
    return result;
  }

  private computeTransitLegs(participant: ParticipantInput): Map<string, ParticipantLegResult> {
    const nodeCount = this.nodeToStationId.length;
    const bestCost = new Float64Array(nodeCount).fill(Infinity);
    const parentNode = new Int32Array(nodeCount).fill(-1);
    const heap = new MinHeap<HeapEntry>((a, b) => a.cost - b.cost);

    const bestByStation = new Map<
      string,
      {
        cost: number;
        actualMinutes: number;
        accessMinutes: number;
        transfers: number;
        entryStationId: string;
        endNode: number;
      }
    >();

    // Seed Dijkstra origins
    if (participant.originType === 'station' && participant.stationId && this.stationById.has(participant.stationId)) {
      const seedNodes = this.stationToNodes.get(participant.stationId) ?? [];
      for (const node of seedNodes) {
        bestCost[node] = INITIAL_METRO_WAIT_MIN;
        heap.push({
          node,
          cost: INITIAL_METRO_WAIT_MIN,
          actualMinutes: INITIAL_METRO_WAIT_MIN,
          accessMinutes: 0,
          transfers: 0,
          entryStationId: participant.stationId,
        });
      }
    } else {
      const nearest = this.findNearestStations(participant.point.lat, participant.point.lng, 3);
      for (const { station, distKm } of nearest) {
        const accessMin = estimateAccessMinutes(distKm);
        const startMin = accessMin + INITIAL_METRO_WAIT_MIN;
        const seedNodes = this.stationToNodes.get(station.id) ?? [];
        for (const node of seedNodes) {
          if (startMin < bestCost[node]) {
            bestCost[node] = startMin;
            heap.push({
              node,
              cost: startMin,
              actualMinutes: startMin,
              accessMinutes: accessMin,
              transfers: 0,
              entryStationId: station.id,
            });
          }
        }
      }
    }

    while (heap.size > 0) {
      const curr = heap.pop()!;
      if (curr.cost > bestCost[curr.node]) continue;

      const stationId = this.nodeToStationId[curr.node];
      const existingBest = bestByStation.get(stationId);
      if (!existingBest || curr.cost < existingBest.cost) {
        bestByStation.set(stationId, {
          cost: curr.cost,
          actualMinutes: curr.actualMinutes,
          accessMinutes: curr.accessMinutes,
          transfers: curr.transfers,
          entryStationId: curr.entryStationId,
          endNode: curr.node,
        });
      }

      for (const edge of this.adj[curr.node]) {
        const nextCost = curr.cost + edge.cost;
        if (nextCost < bestCost[edge.toNode]) {
          bestCost[edge.toNode] = nextCost;
          parentNode[edge.toNode] = curr.node;
          heap.push({
            node: edge.toNode,
            cost: nextCost,
            actualMinutes: curr.actualMinutes + edge.minutes,
            accessMinutes: curr.accessMinutes,
            transfers: curr.transfers + (edge.isTransfer ? 1 : 0),
            entryStationId: curr.entryStationId,
          });
        }
      }
    }

    const result = new Map<string, ParticipantLegResult>();
    for (const [stationId, best] of bestByStation.entries()) {
      const isSameOriginStation =
        participant.originType === 'station' && participant.stationId === stationId;
      const totalMinutes = isSameOriginStation
        ? 3
        : Math.round(best.actualMinutes + EGRESS_STATION_EXIT_MIN);
      const transitMinutes = isSameOriginStation
        ? 0
        : Math.max(0, Math.round(best.actualMinutes - best.accessMinutes));

      const pathStationNames = this.reconstructStationPath(best.endNode, parentNode);
      const entryStation = this.stationById.get(best.entryStationId);

      result.set(stationId, {
        participantId: participant.id,
        nickname: participant.nickname,
        originName: participant.originName,
        travelMode: 'transit',
        totalMinutes,
        accessMinutes: Math.round(best.accessMinutes),
        transitMinutes,
        transfers: isSameOriginStation ? 0 : best.transfers,
        entryStationName: entryStation?.name,
        pathStationNames,
      });
    }

    return result;
  }

  private reconstructStationPath(endNode: number, parentNode: Int32Array): string[] {
    const names: string[] = [];
    let curr = endNode;
    let guard = 0;
    while (curr !== -1 && guard < 200) {
      const stationId = this.nodeToStationId[curr];
      const name = this.stationById.get(stationId)?.name ?? stationId;
      if (names.length === 0 || names[names.length - 1] !== name) {
        names.push(name);
      }
      curr = parentNode[curr];
      guard++;
    }
    names.reverse();
    return names;
  }
}

const graphCache = new Map<string, TransitGraph>();

export function getTransitGraph(dataset: CityTransitDataset): TransitGraph {
  let graph = graphCache.get(dataset.cityId);
  if (!graph || graph.dataset !== dataset) {
    graph = new TransitGraph(dataset);
    graphCache.set(dataset.cityId, graph);
  }
  return graph;
}
