import type { CityTransitDataset, Station } from '@lets-meet/shared';

export function searchStations(
  dataset: CityTransitDataset,
  query: string,
  options?: { limit?: number; hotspotsOnly?: boolean },
): Station[] {
  const limit = options?.limit ?? 20;
  const trimmed = query.trim().toLowerCase();

  let pool = dataset.stations;
  if (options?.hotspotsOnly) {
    pool = pool.filter((s) => Boolean(s.hotspot));
  }

  if (!trimmed) {
    // Return hotspots first, then major transfer hubs
    return [...pool]
      .sort((a, b) => {
        const aScore = (a.hotspot ? (a.hotspot.tier === 1 ? 100 : 60) : 0) + a.lines.length * 10;
        const bScore = (b.hotspot ? (b.hotspot.tier === 1 ? 100 : 60) : 0) + b.lines.length * 10;
        return bScore - aScore;
      })
      .slice(0, limit);
  }

  const scored: Array<{ station: Station; rank: number }> = [];
  for (const station of pool) {
    const nameLower = station.name.toLowerCase();
    const pinyinLower = station.pinyin.toLowerCase();
    const hotspotName = station.hotspot?.name.toLowerCase() ?? '';
    const aliases = (station.hotspot?.aliases ?? []).map((a) => a.toLowerCase());
    const tagsJoined = station.hotspot?.tags.join(' ').toLowerCase() ?? '';

    let rank = 0;
    if (nameLower === trimmed || pinyinLower === trimmed || aliases.includes(trimmed)) {
      rank = 100;
    } else if (
      nameLower.startsWith(trimmed) ||
      pinyinLower.startsWith(trimmed) ||
      aliases.some((a) => a.startsWith(trimmed))
    ) {
      rank = 88;
    } else if (hotspotName.includes(trimmed) || aliases.some((a) => a.includes(trimmed))) {
      rank = 78;
    } else if (nameLower.includes(trimmed) || pinyinLower.includes(trimmed)) {
      rank = 65;
    } else if (tagsJoined.includes(trimmed)) {
      rank = 50;
    }

    if (rank > 0) {
      scored.push({
        station,
        rank: rank + (station.hotspot ? 5 : 0) + station.lines.length,
      });
    }
  }

  scored.sort((a, b) => b.rank - a.rank);
  return scored.slice(0, limit).map((item) => item.station);
}
