import type { GeoPoint, TravelMode } from '@lets-meet/shared';

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Estimate access minutes from an arbitrary coordinate to a metro station.
 * Short distances use walking (~4.5 km/h); longer distances assume shared bike / feeder bus.
 */
export function estimateAccessMinutes(distKm: number): number {
  if (distKm <= 0.15) return 2;
  const streetKm = distKm * 1.2;
  if (streetKm <= 1.2) {
    return Math.round((streetKm / 4.5) * 60 + 1.5);
  }
  return Math.round((streetKm / 12.5) * 60 + 3.5);
}

/**
 * Estimate direct door-to-door travel minutes for taxi or cycling modes.
 */
export function estimateDirectTravelMinutes(
  a: GeoPoint,
  b: GeoPoint,
  mode: Exclude<TravelMode, 'transit'>,
): number {
  const distKm = haversineDistanceKm(a, b);
  if (mode === 'taxi') {
    const roadKm = distKm * 1.32;
    const avgSpeedKmH = roadKm < 5 ? 20 : 25;
    return Math.max(5, Math.round((roadKm / avgSpeedKmH) * 60 + 5));
  }
  // cycling
  const bikeKm = distKm * 1.22;
  return Math.max(4, Math.round((bikeKm / 13) * 60 + 2));
}
