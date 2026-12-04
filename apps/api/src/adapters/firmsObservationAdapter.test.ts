import { describe, expect, it } from 'vitest';
import { ProviderError } from '../providers/providerError.js';
import { adaptFirmsObservations } from './firmsObservationAdapter.js';

describe('adaptFirmsObservations', () => {
  it('parses valid FIRMS CSV rows and rejects invalid coordinates', () => {
    const csv = [
      'latitude,longitude,bright_ti4,acq_date,acq_time,confidence,frp,satellite',
      '39.52,-121.48,342.6,2026-09-10,1835,h,48.2,N20',
      '95.00,-121.48,342.6,2026-09-10,1835,h,48.2,N20',
    ].join('\n');

    const result = adaptFirmsObservations(csv, 'VIIRS_NOAA20_NRT');
    expect(result.observations).toHaveLength(1);
    expect(result.rejectedCount).toBe(1);
    expect(result.observations[0]?.fireRadiativePower).toBe(48.2);
    expect(result.observations[0]?.brightness).toBe(342.6);
  });

  it('supports MODIS brightness column fallback', () => {
    const csv = [
      'latitude,longitude,brightness,acq_date,acq_time,confidence,frp,satellite',
      '34.12,-118.25,315.4,2026-09-10,0415,n,19.5,Aqua',
    ].join('\n');

    const result = adaptFirmsObservations(csv, 'MODIS_NRT');
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]?.brightness).toBe(315.4);
  });

  it('throws ProviderError malformed on HTTP 200 error bodies without required CSV headers', () => {
    expect(() => adaptFirmsObservations('Invalid MAP_KEY.', 'VIIRS_NOAA20_NRT')).toThrowError(ProviderError);
    expect(() => adaptFirmsObservations('', 'VIIRS_NOAA20_NRT')).toThrowError(ProviderError);
  });
});
