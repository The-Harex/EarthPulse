import { describe, expect, it } from 'vitest';
import { SpaceWeatherService } from './spaceWeatherService.js';

describe('SpaceWeatherService', () => {
  it('scales solar-wind speed and Kp into 0-100 severity scores without clamping speed directly to 100', async () => {
    const service = new SpaceWeatherService({
      recent: async () => [
        {
          id: 'swpc:kp:1',
          kind: 'geomagnetic',
          title: 'Geomagnetic Kp 4.3',
          severity: 'moderate',
          value: 4.3,
          unit: 'Kp',
          observedAt: '2026-09-10T12:00:00.000Z',
          metadata: {},
        },
        {
          id: 'swpc:wind:1',
          kind: 'solar-wind',
          title: 'Solar wind 450 km/s',
          severity: 'moderate',
          value: 450,
          unit: 'km/s',
          observedAt: '2026-09-10T12:00:00.000Z',
          metadata: {},
        },
      ],
    });

    const summary = await service.summary();
    expect(summary.latestEvents[0]?.severityScore).toBe(43);
    expect(summary.latestEvents[1]?.severityScore).toBe(45);
  });
});
