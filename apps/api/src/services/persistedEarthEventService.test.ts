import { describe, expect, it, vi } from 'vitest';
import { balancedEventQueries, PersistedEarthEventService, withinLiveWindow } from './persistedEarthEventService.js';

describe('balancedEventQueries', () => {
  it('allocates an unfiltered global request across every event provider', () => {
    expect(balancedEventQueries({ limit: 100 })).toEqual([
      { limit: 34, provider: 'usgs' },
      { limit: 33, provider: 'eonet' },
      { limit: 33, provider: 'nws' },
    ]);
  });

  it('preserves a focused provider or type query', () => {
    expect(balancedEventQueries({ provider: 'usgs', limit: 25 })).toEqual([{ provider: 'usgs', limit: 25 }]);
    expect(balancedEventQueries({ types: ['earthquake'], limit: 25 })).toEqual([{ types: ['earthquake'], limit: 25 }]);
  });

  it('gives the map a full per-provider window instead of the feed allocation', () => {
    expect(balancedEventQueries({ mapView: true, limit: 2000 })).toEqual([
      { mapView: true, limit: 2000, provider: 'usgs' },
      { mapView: true, limit: 2000, provider: 'eonet' },
      { mapView: true, limit: 2000, provider: 'nws' },
    ]);
  });

  it('adds a rolling 24-hour range with active-event retention unless the caller explicitly supplies one', () => {
    const now = new Date('2026-09-11T12:00:00.000Z');
    expect(withinLiveWindow({}, now)).toEqual({
      from: '2026-09-10T12:00:00.000Z',
      to: '2026-09-11T12:00:00.000Z',
      includeActiveOutsideWindow: true,
    });
    expect(withinLiveWindow({ from: '2026-09-01T00:00:00.000Z' }, now)).toEqual({
      from: '2026-09-01T00:00:00.000Z',
    });
  });

  it('includes swpc in aggregate status health', async () => {
    const okStatus = { configured: true, healthy: true, state: 'ok' as const, lastSuccess: '2026-09-11T12:00:00.000Z', lastError: null };
    const degradedStatus = { configured: true, healthy: false, state: 'degraded' as const, lastSuccess: null, lastError: 'PROVIDER_UPSTREAM' };
    const service = new PersistedEarthEventService(
      { query: vi.fn(), findById: vi.fn(), nearby: vi.fn() } as never,
      { countAll: vi.fn() } as never,
      {
        all: vi.fn().mockResolvedValue({
          providers: { usgs: okStatus, eonet: okStatus, nws: okStatus, firms: okStatus },
          swpc: degradedStatus,
        }),
      } as never,
    );

    const status = await service.getStatus();
    expect(status.status).toBe('degraded');
    expect(status.swpc.state).toBe('degraded');
  });
});
