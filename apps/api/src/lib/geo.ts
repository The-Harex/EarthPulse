import type { EarthEvent, EarthGeometry } from '@earth-pulse/shared';

const radians = (value: number) => (value * Math.PI) / 180;

export function distanceKm(a: EarthEvent, b: EarthEvent): number | null {
  if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function ringVertices(ring: [number, number][]): [number, number][] {
  if (ring.length > 1) {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) {
      return ring.slice(0, -1);
    }
  }
  return ring;
}

export function geometryCentroid(value: EarthGeometry): [number, number] {
  if (value.type === 'Point') return value.coordinates;
  const rings =
    value.type === 'Polygon'
      ? value.coordinates
      : value.coordinates.flatMap((polygon) => polygon);
  const points = rings.flatMap((ring) => ringVertices(ring));
  if (!points.length) return [0, 0];
  let sumLon = 0;
  let sumLat = 0;
  for (const [lon, lat] of points) {
    sumLon += lon;
    sumLat += lat;
  }
  return [sumLon / points.length, sumLat / points.length];
}
