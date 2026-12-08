import type { CityId, CityTransitDataset } from '@lets-meet/shared';

interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

const CITY_BOUNDS: Record<CityId, BoundingBox> = {
  beijing: { minLat: 39.75, maxLat: 40.15, minLng: 116.15, maxLng: 116.65 },
  shanghai: { minLat: 31.05, maxLat: 31.40, minLng: 121.25, maxLng: 121.72 },
};

export interface DatasetValidationResult {
  valid: boolean;
  errors: string[];
  stats: {
    stationCount: number;
    edgeCount: number;
    hotspotCount: number;
    connectedCount: number;
  };
}

export function validateCityDataset(dataset: CityTransitDataset): DatasetValidationResult {
  const errors: string[] = [];
  const stationIds = new Set<string>();
  const lineIds = new Set(dataset.lines.map((l) => l.id));
  const bounds = CITY_BOUNDS[dataset.cityId];

  for (const s of dataset.stations) {
    if (stationIds.has(s.id)) {
      errors.push(`Duplicate station id: ${s.id}`);
    }
    stationIds.add(s.id);

    if (s.lat < bounds.minLat || s.lat > bounds.maxLat || s.lng < bounds.minLng || s.lng > bounds.maxLng) {
      errors.push(`Station ${s.id} (${s.name}) coordinates out of bounds: (${s.lat}, ${s.lng})`);
    }

    if (s.lines.length === 0) {
      errors.push(`Station ${s.id} (${s.name}) has no lines`);
    }

    for (const lid of s.lines) {
      if (!lineIds.has(lid)) {
        errors.push(`Station ${s.id} references unknown lineId: ${lid}`);
      }
    }

    if (s.hotspot) {
      if (!s.hotspot.name.trim()) {
        errors.push(`Station ${s.id} hotspot has empty name`);
      }
      if (s.hotspot.tags.length === 0) {
        errors.push(`Station ${s.id} hotspot has empty tags`);
      }
    }
  }

  const adj = new Map<string, Set<string>>();
  for (const id of stationIds) {
    adj.set(id, new Set());
  }

  const incidentLines = new Map<string, Set<string>>();
  for (const id of stationIds) {
    incidentLines.set(id, new Set());
  }

  for (const e of dataset.edges) {
    if (!lineIds.has(e.lineId)) {
      errors.push(`Edge ${e.from}->${e.to} references unknown lineId: ${e.lineId}`);
    }
    if (!stationIds.has(e.from)) {
      errors.push(`Edge references unknown 'from' station: ${e.from}`);
    }
    if (!stationIds.has(e.to)) {
      errors.push(`Edge references unknown 'to' station: ${e.to}`);
    }
    if (e.from === e.to) {
      errors.push(`Self-loop edge on station ${e.from}`);
    }
    if (!(e.minutes > 0)) {
      errors.push(`Edge ${e.from}->${e.to} has non-positive minutes: ${e.minutes}`);
    }
    if (stationIds.has(e.from) && stationIds.has(e.to)) {
      adj.get(e.from)!.add(e.to);
      adj.get(e.to)!.add(e.from);
      incidentLines.get(e.from)!.add(e.lineId);
      incidentLines.get(e.to)!.add(e.lineId);
    }
  }

  for (const s of dataset.stations) {
    const actualLines = incidentLines.get(s.id) ?? new Set<string>();
    for (const lid of s.lines) {
      if (!actualLines.has(lid)) {
        errors.push(`Station ${s.id} (${s.name}) declares line ${lid} but has no edge on that line`);
      }
    }
  }

  // BFS connectivity check
  const visited = new Set<string>();
  if (dataset.stations.length > 0) {
    const queue: string[] = [dataset.stations[0].id];
    visited.add(dataset.stations[0].id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of adj.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
  }

  if (visited.size !== dataset.stations.length) {
    const unreachable = dataset.stations.filter((s) => !visited.has(s.id)).map((s) => s.id);
    errors.push(`Graph is not fully connected; unreachable stations: ${unreachable.join(', ')}`);
  }

  for (const p of dataset.defaultParticipants) {
    if (p.originType === 'station' && (!p.stationId || !stationIds.has(p.stationId))) {
      errors.push(`Default participant ${p.id} references unknown stationId: ${p.stationId}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      stationCount: dataset.stations.length,
      edgeCount: dataset.edges.length,
      hotspotCount: dataset.stations.filter((s) => Boolean(s.hotspot)).length,
      connectedCount: visited.size,
    },
  };
}
