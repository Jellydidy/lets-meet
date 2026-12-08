import type { CityId, CitySummary, CityTransitDataset } from '@lets-meet/shared';
import { BEIJING_DATASET } from './beijing.js';
import { SHANGHAI_DATASET } from './shanghai.js';

export { BEIJING_DATASET } from './beijing.js';
export { SHANGHAI_DATASET } from './shanghai.js';
export { validateCityDataset, type DatasetValidationResult } from './validate.js';

export const CITY_DATASETS: Record<CityId, CityTransitDataset> = {
  beijing: BEIJING_DATASET,
  shanghai: SHANGHAI_DATASET,
};

export function getCityDataset(cityId: CityId): CityTransitDataset {
  const dataset = CITY_DATASETS[cityId];
  if (!dataset) {
    throw new Error(`Unsupported cityId: ${String(cityId)}`);
  }
  return dataset;
}

export const CITY_LIST: CitySummary[] = (Object.values(CITY_DATASETS) as CityTransitDataset[]).map((d) => ({
  cityId: d.cityId,
  cityName: d.cityName,
  center: d.center,
  defaultDemoName: d.defaultDemoName,
  stationCount: d.stations.length,
  hotspotCount: d.stations.filter((s) => Boolean(s.hotspot)).length,
  lineCount: d.lines.length,
}));
