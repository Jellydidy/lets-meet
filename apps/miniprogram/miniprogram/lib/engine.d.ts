import type {
  CalculationRequest,
  CalculationResponse,
  CityId,
  CitySummary,
  CityTransitDataset,
  GraphStats,
  Station,
} from '@lets-meet/shared';

export declare const CITY_DATASETS: Record<CityId, CityTransitDataset>;
export declare const CITY_LIST: CitySummary[];
export declare function getCityDataset(cityId: CityId): CityTransitDataset;
export declare function calculateFairMeetingPoints(
  dataset: CityTransitDataset,
  request: CalculationRequest,
): CalculationResponse;
export declare function searchStations(
  dataset: CityTransitDataset,
  query: string,
  options?: { limit?: number; hotspotsOnly?: boolean },
): Station[];
export declare function getTransitGraph(dataset: CityTransitDataset): {
  stats: GraphStats;
};
