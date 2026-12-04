import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

  it('serves the web app and its assets without falling back for API or non-GET requests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'earthpulse-web-'));
    const html = '<html>Earth Pulse</html>';
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), html);
    writeFileSync(join(dir, 'assets', 'index.js'), 'console.log("Earth Pulse");');
    vi.stubEnv('WEB_DIST_DIR', dir);
    const options = {
      logger: false,
      services: {
        persistedEvents: {
          getEvents: vi.fn(),
          getEventDetail: vi.fn(),
          getStatus: vi.fn().mockResolvedValue({ database: { ready: true } }),
          globalPulse: vi.fn(),
        },
        observations: { query: vi.fn() },
        states: { get: vi.fn() },
        airQuality: { current: vi.fn() },
        nearby: { get: vi.fn(), localPulse: vi.fn() },
        spaceWeather: { summary: vi.fn() },
        geocode: { search: vi.fn() },
      },
    };
    const app = buildPersistedApp(options);
    try {
      for (const url of ['/', '/places/reykjavik?zoom=4', '/apiary']) {
        const response = await app.inject({ method: 'GET', url });
        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toMatch(/^text\/html\b/);
        expect(response.body).toBe(html);
      }

      const asset = await app.inject({ method: 'GET', url: '/assets/index.js?v=1' });
      expect(asset.statusCode).toBe(200);
      expect(asset.headers['content-type']).toMatch(/^text\/javascript\b/);
      expect(asset.body).toBe('console.log("Earth Pulse");');

      const status = await app.inject({ method: 'GET', url: '/api/status' });
      expect(status.json()).toEqual({ database: { ready: true } });
      for (const [method, url] of [['GET', '/api?probe=1'], ['GET', '/api/unknown'], ['POST', '/']] as const) {
        const missing = await app.inject({ method, url });
        expect(missing.statusCode).toBe(404);
        expect(missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
      }

      vi.stubEnv('WEB_DIST_DIR', join(dir, 'absent'));
      const apiOnlyApp = buildPersistedApp(options);
      try {
        const missing = await apiOnlyApp.inject({ method: 'GET', url: '/' });
        expect(missing.statusCode).toBe(404);
        expect(missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
      } finally {
        await apiOnlyApp.close();
      }
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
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
