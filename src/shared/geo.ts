export interface GeoCoords {
  lat: number;
  lng: number;
}

function normalizeCoords(latRaw: string, lngRaw: string): GeoCoords | null {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6))
  };
}

export function extractCoordsFromMapsUrl(raw?: string | null): GeoCoords | null {
  const input = (raw || '').trim();
  if (!input) return null;

  // 1. Exact Google Maps place pin (!3dLAT!4dLNG)
  const pinMatch = input.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (pinMatch) {
    const coords = normalizeCoords(pinMatch[1], pinMatch[2]);
    if (coords) return coords;
  }

  // 2. Google Maps viewport coordinates (/@LAT,LNG)
  const atMatch = input.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (atMatch) {
    const coords = normalizeCoords(atMatch[1], atMatch[2]);
    if (coords) return coords;
  }

  // 3. Query string coords (?q=LAT,LNG, ?query=LAT%2CLNG, ?ll=LAT,LNG, ?center=..., ?destination=...)
  const qMatch = input.match(
    /[?&](?:q|query|ll|center|destination|sll)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i
  );
  if (qMatch) {
    const coords = normalizeCoords(qMatch[1], qMatch[2]);
    if (coords) return coords;
  }

  // 4. Raw "LAT, LNG" or /place/LAT,LNG path segment
  const rawMatch = input.match(/(?:^|\/|\s)(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})(?:$|\/|\?|\s)/);
  if (rawMatch) {
    const coords = normalizeCoords(rawMatch[1], rawMatch[2]);
    if (coords) return coords;
  }

  return null;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1)} km`;
}
