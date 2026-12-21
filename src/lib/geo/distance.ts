const EARTH_RADIUS_KM = 6371;

export interface GeoPoint {
  lat: number;
  lng: number;
}

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function nearestKm(point: GeoPoint, origins: readonly GeoPoint[]): number | null {
  let best: number | null = null;
  for (const origin of origins) {
    const km = distanceKm(origin, point);
    if (best === null || km < best) best = km;
  }
  return best;
}

/** "800 m" under a kilometre, "1,8 km" above it, Indonesian decimal comma. */
export function formatDistanceKm(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  const rounded = Math.round(km * 10) / 10;
  return `${rounded.toFixed(1).replace(".", ",")} km`;
}
