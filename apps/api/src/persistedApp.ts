import cors from '@fastify/cors';
import Fastify from 'fastify';
import { earthEventTypeSchema, severitySchema } from '@earth-pulse/shared';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { config } from './config.js';
import { createDatabase, type EarthPulseDatabase } from './db/database.js';
import { EventRepository, parseEventCursor } from './repositories/eventRepository.js';
import { ObservationRepository } from './repositories/observationRepository.js';
import { ProviderStateRepository } from './repositories/providerStateRepository.js';
import { SpaceWeatherRepository } from './repositories/spaceWeatherRepository.js';
import { AirQualityService } from './services/airQualityService.js';
import { GeocodeService } from './services/geocodeService.js';
import { NearbyService } from './services/nearbyService.js';
import { PersistedEarthEventService } from './services/persistedEarthEventService.js';
import { SpaceWeatherService } from './services/spaceWeatherService.js';

const eventQuerySchema = z.object({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  severity: severitySchema.optional(),
  provider: z.string().trim().min(1).max(80).optional(),
  source: z.string().trim().min(1).max(80).optional(),
  minMagnitude: z.coerce.number().min(0).max(10).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  bbox: z.string().optional(),
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(2_000).optional(),
  view: z.enum(['map']).optional(),
});

const observationQuerySchema = z.object({
  bbox: z.string().optional(),
  zoom: z.coerce.number().min(0).max(20).optional(),
  limit: z.coerce.number().int().min(1).max(20_000).optional(),
});

const locationQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(40).max(805).optional(),
});

const geocodeQuerySchema = z.object({ q: z.string().trim().min(2).max(120) });

const contentTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function parseBbox(value: string | undefined): [number, number, number, number] | undefined | null {
  if (!value) return undefined;
  const values = value.split(',').map(Number);
  if (values.length !== 4 || values.some((item) => !Number.isFinite(item))) return null;
  const [west, south, east, north] = values as [number, number, number, number];
  return west < -180 || west > 180 || east < -180 || east > 180 || south < -90 || south > 90 || north < -90 || north > 90 || south > north
    ? null
    : [west, south, east, north];
}

function parseTypes(value: string | string[] | undefined) {
  if (!value) return undefined;
  const values = (Array.isArray(value) ? value : [value]).flatMap((item) => item.split(',')).filter(Boolean);
  const parsed = z.array(earthEventTypeSchema).safeParse(values);
  return parsed.success ? parsed.data : null;
}

export function resolveSafeStaticPath(webRoot: string, rawUrl: string): string | null {
  const resolvedRoot = resolve(webRoot);
  const requestedPath = (rawUrl.split('?')[0] ?? '/').replace(/^\/+/, '');
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(requestedPath);
  } catch {
    return null;
  }

  const candidate = resolve(resolvedRoot, decodedPath || 'index.html');
  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}${sep}`)) {
    return null;
  }

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }

  const fallback = join(resolvedRoot, 'index.html');
  return existsSync(fallback) ? fallback : null;
}

export interface PersistedAppServices {
  persistedEvents: Pick<PersistedEarthEventService, 'getEvents' | 'getEventDetail' | 'getStatus' | 'globalPulse'>;
  observations: Pick<ObservationRepository, 'query'>;
  states: Pick<ProviderStateRepository, 'get'>;
  airQuality: Pick<AirQualityService, 'current'>;
  nearby: Pick<NearbyService, 'get' | 'localPulse'>;
  spaceWeather: Pick<SpaceWeatherService, 'summary'>;
  geocode: Pick<GeocodeService, 'search'>;
}

export interface BuildPersistedAppOptions {
  db?: EarthPulseDatabase;
  ownsDb?: boolean;
  services?: PersistedAppServices;
  logger?: boolean;
}

export function buildPersistedApp(options: BuildPersistedAppOptions = {}) {
  let db: EarthPulseDatabase | undefined = options.db;
  let ownsDb = options.ownsDb ?? false;

  const resolved: PersistedAppServices =
    options.services ??
    (() => {
      if (!db) {
        if (!config.databaseUrl) throw new Error('DATABASE_URL is required for the persisted API.');
        db = createDatabase(config.databaseUrl, config.databaseSsl);
        ownsDb = true;
      }
      const events = new EventRepository(db);
      const observations = new ObservationRepository(db);
      const states = new ProviderStateRepository(db);
      const persistedEvents = new PersistedEarthEventService(events, observations, states);
      const airQuality = new AirQualityService(config.openMeteoAirQualityUrl, config.airQualityCacheTtlMs);
      const nearby = new NearbyService(events, observations, states, airQuality);
      const spaceWeather = new SpaceWeatherService(new SpaceWeatherRepository(db));
      const geocode = new GeocodeService(config.nominatimBaseUrl, config.userAgent);
      return { persistedEvents, observations, states, airQuality, nearby, spaceWeather, geocode };
    })();

  const logger =
    options.logger !== undefined
      ? options.logger
      : config.logLevel === 'silent'
        ? false
        : { level: config.logLevel };

  const app = Fastify({ logger });
  void app.register(cors, { origin: config.webOrigin });

  if (db && ownsDb) {
    const ownedDb = db;
    app.addHook('onClose', async () => {
      await ownedDb.destroy();
    });
  }

  app.get('/api/events', async (request, reply) => {
    const query = eventQuerySchema.safeParse(request.query);
    const types = query.success ? parseTypes(query.data.type) : null;
    const bounds = query.success ? parseBbox(query.data.bbox) : null;
    const cursorOk = !query.success || !query.data.cursor || parseEventCursor(query.data.cursor) !== null;

    if (!query.success || types === null || bounds === null || !cursorOk) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Invalid event query.' } });
    }

    return resolved.persistedEvents.getEvents({
      ...(types ? { types } : {}),
      ...(query.data.severity ? { severity: query.data.severity } : {}),
      ...(query.data.provider ? { provider: query.data.provider } : {}),
      ...(query.data.source ? { source: query.data.source } : {}),
      ...(query.data.minMagnitude != null ? { minMagnitude: query.data.minMagnitude } : {}),
      ...(query.data.from ? { from: query.data.from } : {}),
      ...(query.data.to ? { to: query.data.to } : {}),
      ...(bounds ? { bbox: bounds } : {}),
      ...(query.data.cursor ? { cursor: query.data.cursor } : {}),
      ...(query.data.limit ? { limit: query.data.limit } : {}),
      ...(query.data.view === 'map' ? { mapView: true } : {}),
    });
  });

  app.get('/api/events/:id', async (request, reply) => {
    const id = (request.params as { id?: string }).id;
    if (!id) return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Event id is required.' } });
    const detail = await resolved.persistedEvents.getEventDetail(id);
    return detail ?? reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Event not found.' } });
  });

  app.get('/api/observations', async (request, reply) => {
    const query = observationQuerySchema.safeParse(request.query);
    const bounds = query.success ? parseBbox(query.data.bbox) : null;
    if (!query.success || bounds === null) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Invalid observation query.' } });
    }
    return resolved.observations.query(
      {
        ...(bounds ? { bbox: bounds } : {}),
        ...(query.data.zoom != null ? { zoom: query.data.zoom } : {}),
        ...(query.data.limit != null ? { limit: query.data.limit } : {}),
      },
      await resolved.states.get('firms'),
    );
  });

  app.get('/api/nearby', async (request, reply) => {
    const query = locationQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Invalid nearby-location query.' } });
    }
    return resolved.nearby.get(query.data.lat, query.data.lon, query.data.radiusKm ?? 160.934);
  });

  app.get('/api/environment', async (request, reply) => {
    const query = locationQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Invalid location query.' } });
    }
    return resolved.airQuality.current(query.data.lat, query.data.lon);
  });

  app.get('/api/space-weather', async () => resolved.spaceWeather.summary());
  app.get('/api/pulse/global', async () => resolved.persistedEvents.globalPulse());

  app.get('/api/pulse/local', async (request, reply) => {
    const query = locationQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Invalid location query.' } });
    }
    return resolved.nearby.localPulse(query.data.lat, query.data.lon, query.data.radiusKm ?? 160.934);
  });

  app.get('/api/status', async (_request, reply) => {
    try {
      return await resolved.persistedEvents.getStatus();
    } catch {
      return reply.code(503).send({ status: 'unavailable', database: { ready: false } });
    }
  });

  app.get('/api/geocode', async (request, reply) => {
    const query = geocodeQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: { code: 'INVALID_QUERY', message: 'Enter 2–120 characters.' } });
    }
    try {
      return { results: await resolved.geocode.search(query.data.q) };
    } catch {
      return reply.code(503).send({
        error: { code: 'GEOCODER_UNAVAILABLE', message: 'Location search is temporarily unavailable.', retryable: true },
      });
    }
  });

  const webRoot = process.env.WEB_DIST_DIR ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
  const hasWebDist = existsSync(join(webRoot, 'index.html'));
  app.setNotFoundHandler(async (request, reply) => {
    if (hasWebDist && request.method === 'GET' && !/^\/api(?:[/?]|$)/.test(request.url)) {
      const filePath = resolveSafeStaticPath(webRoot, request.url);
      if (filePath) {
        return reply.type(contentTypes[extname(filePath)] ?? 'application/octet-stream').send(await readFile(filePath));
      }
    }
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  return app;
}
