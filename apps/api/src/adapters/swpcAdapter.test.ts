import { describe, expect, it, vi } from 'vitest';
import { adaptSwpcProducts } from './swpcAdapter.js';

describe('adaptSwpcProducts', () => {
  it('generates distinct alert ids from product_id and issue_datetime and supports partial payloads', () => {
    const result = adaptSwpcProducts({
      kp: [
        ['time_tag', 'Kp', 'a_running', 'station_count'],
        ['2026-09-10 12:00:00.000', '5.33', '48', '8'],
      ],
      alerts: [
        { product_id: 'ALTK05', issue_datetime: '2026-09-10 12:05:00.000', message: 'Geomagnetic K-index of 5' },
        { product_id: 'ALTK05', issue_datetime: '2026-09-10 15:05:00.000', message: 'Geomagnetic K-index of 5 again' },
      ],
      solarWind: undefined,
    });

    const alerts = result.events.filter((item) => item.kind === 'alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]?.id).not.toBe(alerts[1]?.id);
    expect(result.events.some((item) => item.kind === 'geomagnetic' && item.value === 5.33)).toBe(true);
  });

  it('preserves existing tabular Kp IDs on hosts outside UTC', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      const { events } = adaptSwpcProducts({
        kp: [
          ['time_tag', 'Kp'],
          ['2026-12-04 15:00:00.000', '1.67'],
          ['2026-12-04 18:00:00.000', '3.33'],
        ],
        alerts: undefined,
        solarWind: undefined,
      });
      expect(events).toMatchObject([
        { providerEventId: 'kp:2026-12-04T23:00:00.000Z', value: 1.67 },
        { providerEventId: 'kp:2026-12-05T02:00:00.000Z', value: 3.33 },
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reads NOAA Kp objects with timezone-less UTC timestamps and rejects missing values', () => {
    const result = adaptSwpcProducts({
      kp: [
        { time_tag: '2026-12-04T15:00:00', Kp: 0, a_running: 0, station_count: 8 },
        { time_tag: '2026-12-04T18:00:00', Kp: 3.33, a_running: 18, station_count: 8 },
        { time_tag: '2026-12-04T21:00:00', Kp: null, a_running: null, station_count: 8 },
      ],
      alerts: undefined,
      solarWind: undefined,
    });

    expect(result.events).toMatchObject([
      { kind: 'geomagnetic', observedAt: '2026-12-04T15:00:00.000Z', value: 0, severity: 'low' },
      { kind: 'geomagnetic', observedAt: '2026-12-04T18:00:00.000Z', value: 3.33, severity: 'moderate' },
    ]);
    expect(result.rejectedCount).toBe(1);
  });

  it('reads only the latest solar-wind record', () => {
    const result = adaptSwpcProducts({
      kp: undefined,
      alerts: undefined,
      solarWind: [
        ['time_tag', 'density', 'speed', 'temperature'],
        ['2026-09-10 11:00:00.000', '4.1', '380', '80000'],
        ['2026-09-10 12:00:00.000', '6.2', '620', '120000'],
      ],
    });

    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe('solar-wind');
    expect(result.events[0]?.value).toBe(620);
  });
});
