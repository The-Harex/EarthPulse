import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildPersistedApp, resolveSafeStaticPath } from './persistedApp.js';

describe('persistedApp', () => {
  it('blocks static path traversal attempts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'earthpulse-web-'));
    writeFileSync(join(dir, 'index.html'), '<html>ok</html>');

    expect(resolveSafeStaticPath(dir, '/')).toBe(join(dir, 'index.html'));
    expect(resolveSafeStaticPath(dir, '/../../etc/passwd')).toBeNull();
    expect(resolveSafeStaticPath(dir, '/%2e%2e/%2e%2e/etc/passwd')).toBeNull();
  });

  it('validates composite cursors and delegates /api/pulse/local to localPulse', async () => {
    const getEvents = vi.fn().mockResolvedValue({ events: [], relations: [], summary: {}, meta: {} });
    const localPulse = vi.fn().mockResolvedValue({ score: 12, band: 'normal', disclaimer: 'test' });
    const getEventDetail = vi.fn().mockResolvedValue(null);

    const app = buildPersistedApp({
      logger: false,
      services: {
        persistedEvents: {
          getEvents,
          getEventDetail,
          getStatus: vi.fn().mockResolvedValue({ status: 'ok', database: { ready: true } }),
          globalPulse: vi.fn().mockResolvedValue({ score: 10, band: 'quiet', categories: [], updatedAt: '', disclaimer: '' }),
        },
        observations: { query: vi.fn() },
        states: { get: vi.fn() },
        airQuality: { current: vi.fn() },
        nearby: { get: vi.fn(), localPulse },
        spaceWeather: { summary: vi.fn() },
        geocode: { search: vi.fn() },
      },
    });

    const badCursor = await app.inject({ method: 'GET', url: '/api/events?cursor=not-a-date' });
    expect(badCursor.statusCode).toBe(400);

    const goodCursor = await app.inject({
      method: 'GET',
      url: '/api/events?cursor=2026-09-10T12:00:00.000Z%7Cusgs:1',
    });
    expect(goodCursor.statusCode).toBe(200);
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ cursor: '2026-09-10T12:00:00.000Z|usgs:1' }));

    const missing = await app.inject({ method: 'GET', url: '/api/events/unknown-id' });
    expect(missing.statusCode).toBe(404);

    const pulse = await app.inject({ method: 'GET', url: '/api/pulse/local?lat=37.77&lon=-122.42' });
    expect(pulse.statusCode).toBe(200);
    expect(localPulse).toHaveBeenCalledTimes(1);

    await app.close();
  });
});
