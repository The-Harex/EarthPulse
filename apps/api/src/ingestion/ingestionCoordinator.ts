import { sql } from 'kysely';
import { adaptEonetEvents } from '../adapters/eonetAdapter.js';
import { adaptFirmsObservations } from '../adapters/firmsObservationAdapter.js';
import { adaptNwsAlerts } from '../adapters/nwsAlertAdapter.js';
import { adaptSwpcProducts } from '../adapters/swpcAdapter.js';
import { adaptUsgsFeed } from '../adapters/usgsEarthquakeAdapter.js';
import { config } from '../config.js';
import type { EarthPulseDatabase } from '../db/database.js';
import { EonetProvider } from '../providers/eonet.js';
import { FirmsProvider } from '../providers/firms.js';
import { NwsProvider } from '../providers/nws.js';
import { ProviderError } from '../providers/providerError.js';
import { SwpcProvider } from '../providers/swpc.js';
import { UsgsProvider } from '../providers/usgs.js';
import { EventRepository } from '../repositories/eventRepository.js';
import { ObservationRepository } from '../repositories/observationRepository.js';
import { ProviderStateRepository, type ProviderName } from '../repositories/providerStateRepository.js';
import { SpaceWeatherRepository } from '../repositories/spaceWeatherRepository.js';
import { providerRegistry, type ProviderRegistration } from './providerRegistry.js';

export interface IngestionProviders {
  usgs: Pick<UsgsProvider, 'fetchFeed'>;
  eonet: Pick<EonetProvider, 'fetchEvents'>;
  nws: Pick<NwsProvider, 'fetchAlerts'>;
  firms: Pick<FirmsProvider, 'fetchDetections' | 'configured'>;
  swpc: Pick<SwpcProvider, 'fetchProducts'>;
}

const errorCode = (error: unknown) =>
  error instanceof ProviderError
    ? `PROVIDER_${error.kind.toUpperCase()}`
    : error instanceof Error && /valid|payload|response/i.test(error.message)
      ? 'PROVIDER_DATA_INVALID'
      : 'INGESTION_FAILED';

const providerLockOffset: Record<ProviderName, number> = {
  usgs: 1,
  nws: 2,
  swpc: 3,
  eonet: 4,
  firms: 5,
};

export class IngestionCoordinator {
  private readonly events: EventRepository;
  private readonly observations: ObservationRepository;
  private readonly state: ProviderStateRepository;
  private readonly spaceWeather: SpaceWeatherRepository;

  constructor(
    private readonly db: EarthPulseDatabase,
    private readonly providers: IngestionProviders,
    private readonly firmsSource: string,
    private readonly baseLockId = config.ingestionLockId,
  ) {
    this.events = new EventRepository(db);
    this.observations = new ObservationRepository(db);
    this.state = new ProviderStateRepository(db);
    this.spaceWeather = new SpaceWeatherRepository(db);
  }

  async runDue(now = new Date()) {
    const results = await Promise.allSettled(
      providerRegistry.map((registration) => this.runProviderIfDue(registration, now)),
    );

    const completed: ProviderName[] = [];
    let anyAcquired = false;
    for (const result of results) {
      if (result.status === 'fulfilled') {
        if (result.value.acquired) anyAcquired = true;
        if (result.value.ran) completed.push(result.value.provider);
      }
    }

    return { acquired: anyAcquired, providers: completed };
  }

  private async runProviderIfDue(registration: ProviderRegistration, now: Date) {
    const lockId = this.baseLockId + providerLockOffset[registration.name];
    return this.db.connection().execute(async (connection) => {
      const lock = await sql<{ acquired: boolean }>`SELECT pg_try_advisory_lock(${lockId}) AS acquired`.execute(connection);
      if (!lock.rows[0]?.acquired) {
        return { provider: registration.name, acquired: false, ran: false };
      }
      try {
        const newlyConfiguredFirms =
          registration.name === 'firms' &&
          this.providers.firms.configured &&
          !(await this.state.get('firms')).configured;

        if (newlyConfiguredFirms || (await this.state.isDue(registration.name, registration.intervalMs, now))) {
          await this.ingest(registration.name, now, registration);
          return { provider: registration.name, acquired: true, ran: true };
        }
        return { provider: registration.name, acquired: true, ran: false };
      } finally {
        await sql`SELECT pg_advisory_unlock(${lockId})`.execute(connection);
      }
    });
  }

  async ingest(provider: ProviderName, started = new Date(), registration?: ProviderRegistration) {
    const spec = registration ?? providerRegistry.find((item) => item.name === provider);
    const startMs = Date.now();
    let inserted = 0;
    let updated = 0;
    let rejected = 0;
    let etag: string | null | undefined;
    let lastModified: string | null | undefined;

    const configured = provider !== 'firms' || this.providers.firms.configured;
    if (!configured) {
      await this.state.record(provider, {
        configured: false,
        healthy: false,
        state: 'unconfigured',
        lastAttemptAt: started,
        durationMs: 0,
        inserted: 0,
        updated: 0,
        rejected: 0,
        errorCode: 'NOT_CONFIGURED',
      });
      return;
    }

    try {
      const validators = provider === 'swpc' ? undefined : await this.state.getHttpValidators(provider);
      const requestOptions = {
        ...(spec?.timeoutMs != null ? { timeoutMs: spec.timeoutMs } : {}),
        ...(spec?.retries != null ? { retries: spec.retries } : {}),
        ...(validators ? { validators } : {}),
      };

      let notModified = false;

      if (provider === 'usgs') {
        const result = await this.providers.usgs.fetchFeed(requestOptions);
        etag = result.etag;
        lastModified = result.lastModified;
        if (result.status === 'not-modified') {
          notModified = true;
        } else {
          const adapted = adaptUsgsFeed(result.data);
          rejected = adapted.rejectedCount;
          ({ inserted, updated } = await this.events.upsertBatch(provider, adapted.events, started));
        }
      } else if (provider === 'eonet') {
        const result = await this.providers.eonet.fetchEvents(requestOptions);
        etag = result.etag;
        lastModified = result.lastModified;
        if (result.status === 'not-modified') {
          notModified = true;
        } else {
          const adapted = adaptEonetEvents(result.data);
          rejected = adapted.rejectedCount;
          ({ inserted, updated } = await this.events.upsertBatch(provider, adapted.events, started));
          const cutoff = new Date(started.valueOf() - config.eonetMissingThresholdHours * 3_600_000);
          await this.events.reconcileClosedEonet(cutoff, started);
        }
      } else if (provider === 'nws') {
        const result = await this.providers.nws.fetchAlerts(requestOptions);
        etag = result.etag;
        lastModified = result.lastModified;
        if (result.status === 'not-modified') {
          notModified = true;
        } else {
          const adapted = adaptNwsAlerts(result.data);
          rejected = adapted.rejectedCount;
          ({ inserted, updated } = await this.events.upsertBatch(provider, adapted.events, started));
        }
        await this.events.expireNws(started);
      } else if (provider === 'firms') {
        const result = await this.providers.firms.fetchDetections(requestOptions);
        etag = result.etag;
        lastModified = result.lastModified;
        if (result.status === 'not-modified') {
          notModified = true;
        } else {
          const adapted = adaptFirmsObservations(result.data, this.firmsSource);
          rejected = adapted.rejectedCount;
          ({ inserted } = await this.observations.insertBatch(provider, adapted.observations, started));
        }
      } else if (provider === 'swpc') {
        const adapted = adaptSwpcProducts(await this.providers.swpc.fetchProducts(requestOptions));
        rejected = adapted.rejectedCount;
        ({ inserted, updated } = await this.spaceWeather.upsertBatch(adapted.events, started));
      }

      const completedAt = new Date();
      await this.state.record(provider, {
        configured: true,
        healthy: true,
        state: 'ok',
        lastAttemptAt: started,
        lastSuccessAt: completedAt,
        ...(notModified ? {} : { lastIngestedAt: completedAt }),
        durationMs: Date.now() - startMs,
        inserted,
        updated,
        rejected,
        ...(etag !== undefined ? { etag } : {}),
        ...(lastModified !== undefined ? { lastModified } : {}),
      });
    } catch (error) {
      await this.state.record(provider, {
        configured: true,
        healthy: false,
        state: 'degraded',
        lastAttemptAt: started,
        durationMs: Date.now() - startMs,
        inserted,
        updated,
        rejected,
        errorCode: errorCode(error),
      });
    }
  }
}
