import { describe, expect, it } from 'vitest';
import { geometryCentroid } from './geo.js';

describe('geometryCentroid', () => {
  it('computes polygon centroid without double-counting the closing ring vertex', () => {
    const [lon, lat] = geometryCentroid({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ],
      ],
    });
    expect(lon).toBeCloseTo(5, 6);
    expect(lat).toBeCloseTo(5, 6);
  });

  it('returns point coordinates directly', () => {
    expect(geometryCentroid({ type: 'Point', coordinates: [-122.4, 37.8] })).toEqual([-122.4, 37.8]);
  });
});
