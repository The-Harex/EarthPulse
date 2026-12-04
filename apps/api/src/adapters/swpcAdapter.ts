import { createHash } from 'node:crypto';

export type SpaceWeatherSeverity = 'low' | 'moderate' | 'high' | 'severe' | 'extreme';

export interface NormalizedSpaceWeatherEvent {
  id: string;
  providerEventId: string;
  kind: 'geomagnetic' | 'alert' | 'solar-wind';
  title: string;
  observedAt: string;
  endedAt?: string;
  severity: SpaceWeatherSeverity;
  value?: number;
  unit?: string;
  sourceUrl: string;
  metadata: Record<string, unknown>;
}

const iso = (value: unknown) => {
  const date = typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
  return date && !Number.isNaN(date.valueOf()) ? date.toISOString() : null;
};

const parseNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const severityForKp = (kp: number): SpaceWeatherSeverity =>
  kp >= 8 ? 'extreme' : kp >= 7 ? 'severe' : kp >= 5 ? 'high' : kp >= 3 ? 'moderate' : 'low';

const stableId = (prefix: string, value: unknown) =>
  `${prefix}:${createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 20)}`;

export function adaptSwpcProducts(payload: { kp: unknown; alerts: unknown; solarWind: unknown }) {
  const events: NormalizedSpaceWeatherEvent[] = [];
  let rejectedCount = 0;

  if (Array.isArray(payload.kp)) {
    const firstRow: unknown = payload.kp[0];
    const tabular = Array.isArray(firstRow);
    const header = tabular ? firstRow.map(String) : [];
    const timeIndex = header.findIndex((value) => /time/i.test(value));
    const kpIndex = header.findIndex((value) => /kp/i.test(value));
    for (const raw of tabular ? payload.kp.slice(1) : payload.kp) {
      const time = tabular ? raw?.[timeIndex] : raw?.time_tag;
      const value = tabular ? raw?.[kpIndex] : raw?.Kp;
      const observedAt = iso(
        !tabular && typeof time === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(time)
          ? `${time.replace(' ', 'T')}Z`
          : time,
      );
      const kp = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? parseNumber(value) : null;
      if (!observedAt || kp == null || kp < 0 || kp > 9) {
        rejectedCount++;
        continue;
      }
      const providerEventId = `kp:${observedAt}`;
      events.push({
        id: `swpc:${providerEventId}`,
        providerEventId,
        kind: 'geomagnetic',
        title: `Planetary K-index ${kp.toFixed(1)}`,
        observedAt,
        severity: severityForKp(kp),
        value: kp,
        unit: 'Kp',
        sourceUrl: 'https://www.swpc.noaa.gov/',
        metadata: { raw },
      });
    }
  }

  if (Array.isArray(payload.alerts)) {
    for (const raw of payload.alerts) {
      if (!raw || typeof raw !== 'object') {
        rejectedCount++;
        continue;
      }
      const alert = raw as Record<string, unknown>;
      const observedAt = iso(alert.issue_datetime ?? alert.issueTime ?? alert.message);
      if (!observedAt) {
        rejectedCount++;
        continue;
      }
      const rawProductId = alert.product_id ?? alert.productId;
      const providerEventId =
        typeof rawProductId === 'string' && rawProductId.trim()
          ? `${rawProductId.trim()}:${observedAt}`
          : stableId('alert', raw);
      const message = String(alert.message ?? alert.summary ?? 'NOAA SWPC alert');
      events.push({
        id: `swpc:${providerEventId}`,
        providerEventId,
        kind: 'alert',
        title: message.split('\n')[0]!.slice(0, 180),
        observedAt,
        severity: /G[4-5]|S[4-5]|R5/i.test(message)
          ? 'extreme'
          : /G3|S3|R[3-4]/i.test(message)
            ? 'severe'
            : /warning|watch/i.test(message)
              ? 'high'
              : 'moderate',
        sourceUrl: 'https://www.swpc.noaa.gov/products/alerts-watches-and-warnings',
        metadata: alert,
      });
    }
  }

  if (Array.isArray(payload.solarWind) && payload.solarWind.length > 1) {
    const header = Array.isArray(payload.solarWind[0]) ? payload.solarWind[0].map(String) : [];
    const timeIndex = header.findIndex((value) => /time/i.test(value));
    const speedIndex = header.findIndex((value) => /speed/i.test(value));
    if (timeIndex >= 0 && speedIndex >= 0) {
      const raw = payload.solarWind.at(-1);
      if (Array.isArray(raw)) {
        const observedAt = iso(raw[timeIndex]);
        const speed = parseNumber(raw[speedIndex]);
        if (observedAt && speed != null) {
          const providerEventId = `solar-wind:${observedAt}`;
          events.push({
            id: `swpc:${providerEventId}`,
            providerEventId,
            kind: 'solar-wind',
            title: `Solar wind ${Math.round(speed)} km/s`,
            observedAt,
            severity: speed >= 800 ? 'high' : speed >= 600 ? 'moderate' : 'low',
            value: speed,
            unit: 'km/s',
            sourceUrl: 'https://www.swpc.noaa.gov/products/real-time-solar-wind',
            metadata: { raw },
          });
        }
      }
    }
  }

  return { events, rejectedCount };
}
