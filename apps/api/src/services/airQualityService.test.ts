import { afterEach, describe, expect, it, vi } from 'vitest';
import { AirQualityService } from './airQualityService.js';

describe('AirQualityService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent requests and returns rounded coordinates', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          current: { time: '2026-09-10T12:00', us_aqi: 42, pm2_5: 8.4 },
        }),
        { status: 200 },
      ),
    );

    const service = new AirQualityService('https://air-quality.test/v1/air-quality');
    const [first, second] = await Promise.all([
      service.current(37.7749, -122.4194),
      service.current(37.7711, -122.4211),
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(first.location).toEqual({ latitude: 37.77, longitude: -122.42 });
    expect(second.location).toEqual({ latitude: 37.77, longitude: -122.42 });
  });
});
