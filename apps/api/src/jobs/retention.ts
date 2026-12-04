import { sql } from 'kysely';
import { config } from '../config.js';
import type { EarthPulseDatabase } from '../db/database.js';

export interface RetentionOptions {
  lockId?: number;
  batchSize?: number;
  earthquakeRetentionDays?: number;
  weatherRetentionDays?: number;
  eonetRetentionDays?: number;
  firmsRetentionDays?: number;
  spaceWeatherRetentionDays?: number;
}

export async function runRetention(db: EarthPulseDatabase, options: RetentionOptions = {}) {
  const lockId = options.lockId ?? config.ingestionLockId + 100;
  const batch = Math.min(50_000, Math.max(100, options.batchSize ?? config.retentionBatchSize));
  const quakeDays = options.earthquakeRetentionDays ?? config.earthquakeRetentionDays;
  const weatherDays = options.weatherRetentionDays ?? config.weatherRetentionDays;
  const eonetDays = options.eonetRetentionDays ?? config.eonetRetentionDays;
  const firmsDays = options.firmsRetentionDays ?? config.firmsRetentionDays;
  const swpcDays = options.spaceWeatherRetentionDays ?? config.spaceWeatherRetentionDays;

  return db.connection().execute(async (connection) => {
    const lock = await sql<{ acquired: boolean }>`SELECT pg_try_advisory_lock(${lockId}) AS acquired`.execute(connection);
    if (!lock.rows[0]?.acquired) return { acquired: false };

    try {
      await sql`
        DELETE FROM earth_events
        WHERE ctid IN (
          SELECT ctid FROM earth_events
          WHERE status <> 'active'
            AND (
              (provider = 'usgs' AND started_at < now() - (${quakeDays} * interval '1 day'))
              OR (provider = 'nws' AND ended_at < now() - (${weatherDays} * interval '1 day'))
              OR (provider = 'eonet' AND ended_at < now() - (${eonetDays} * interval '1 day'))
            )
          LIMIT ${batch}
        )`.execute(connection);

      await sql`
        DELETE FROM earth_observations
        WHERE ctid IN (
          SELECT ctid FROM earth_observations
          WHERE observed_at < now() - (${firmsDays} * interval '1 day')
          LIMIT ${batch}
        )`.execute(connection);

      await sql`
        DELETE FROM space_weather_events
        WHERE ctid IN (
          SELECT ctid FROM space_weather_events
          WHERE observed_at < now() - (${swpcDays} * interval '1 day')
          LIMIT ${batch}
        )`.execute(connection);

      return { acquired: true };
    } finally {
      await sql`SELECT pg_advisory_unlock(${lockId})`.execute(connection);
    }
  });
}
