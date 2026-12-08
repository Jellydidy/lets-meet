import { describe, expect, it } from 'vitest';
import { BEIJING_DATASET, CITY_LIST, SHANGHAI_DATASET, validateCityDataset } from '../index.js';

describe('@lets-meet/city-data', () => {
  it('validates Beijing transit graph connectivity and metadata', () => {
    const res = validateCityDataset(BEIJING_DATASET);
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);
    expect(res.stats.stationCount).toBeGreaterThanOrEqual(75);
    expect(res.stats.hotspotCount).toBeGreaterThanOrEqual(16);
    expect(res.stats.connectedCount).toBe(res.stats.stationCount);
  });

  it('validates Shanghai transit graph connectivity and metadata', () => {
    const res = validateCityDataset(SHANGHAI_DATASET);
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);
    expect(res.stats.stationCount).toBeGreaterThanOrEqual(55);
    expect(res.stats.hotspotCount).toBeGreaterThanOrEqual(16);
    expect(res.stats.connectedCount).toBe(res.stats.stationCount);
  });

  it('exposes city summaries for Beijing and Shanghai', () => {
    expect(CITY_LIST.map((c) => c.cityId)).toEqual(['beijing', 'shanghai']);
  });
});
