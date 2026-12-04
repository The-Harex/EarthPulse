import type { EarthObservation } from '@earth-pulse/shared';
import { ProviderError } from '../providers/providerError.js';

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += char;
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      out.push(cell.trim());
      cell = '';
    } else {
      cell += char;
    }
  }
  out.push(cell.trim());
  return out;
}

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseObservedAt(date: string | undefined, rawTime: string | undefined): string | undefined {
  const time = rawTime?.padStart(4, '0');
  const parsed = date && time ? new Date(`${date}T${time.slice(0, 2)}:${time.slice(2)}:00Z`) : null;
  return parsed && !Number.isNaN(parsed.valueOf()) ? parsed.toISOString() : undefined;
}

function parseConfidence(value: string | undefined): EarthObservation['confidence'] {
  const normalized = value?.toLowerCase();
  if (normalized === 'h' || normalized === 'high') return 'high';
  if (normalized === 'n' || normalized === 'nominal') return 'nominal';
  if (normalized === 'l' || normalized === 'low') return 'low';
  return 'unknown';
}

export function adaptFirmsObservations(
  input: string,
  source: string,
): { observations: EarthObservation[]; rejectedCount: number } {
  const trimmed = input.trim();
  if (!trimmed) throw new ProviderError('malformed', 'FIRMS returned an empty payload.');

  const lines = trimmed.split(/\r?\n/);
  const header = parseCsvLine(lines[0]!).map((column) => column.toLowerCase());
  const indexOf = (name: string) => header.indexOf(name);

  const latIdx = indexOf('latitude');
  const lonIdx = indexOf('longitude');
  const dateIdx = indexOf('acq_date');
  const timeIdx = indexOf('acq_time');

  if (latIdx === -1 || lonIdx === -1 || dateIdx === -1 || timeIdx === -1) {
    throw new ProviderError('malformed', 'FIRMS CSV payload is missing required columns.');
  }

  const confIdx = indexOf('confidence');
  const brightTi4Idx = indexOf('bright_ti4');
  const brightnessIdx = indexOf('brightness');
  const frpIdx = indexOf('frp');
  const satIdx = indexOf('satellite');
  const instIdx = indexOf('instrument');
  const daynightIdx = indexOf('daynight');
  const versionIdx = indexOf('version');

  const seen = new Set<string>();
  const observations: EarthObservation[] = [];
  let rejectedCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const latitude = parseNumber(cols[latIdx]);
    const longitude = parseNumber(cols[lonIdx]);
    const at = parseObservedAt(cols[dateIdx], cols[timeIdx]);

    if (
      latitude == null ||
      longitude == null ||
      !at ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      rejectedCount++;
      continue;
    }

    const satellite = satIdx >= 0 ? cols[satIdx] : undefined;
    const id = `firms:${source}:${latitude.toFixed(4)}:${longitude.toFixed(4)}:${at}:${satellite ?? ''}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const brightness =
      (brightTi4Idx >= 0 ? parseNumber(cols[brightTi4Idx]) : undefined) ??
      (brightnessIdx >= 0 ? parseNumber(cols[brightnessIdx]) : undefined);
    const frp = frpIdx >= 0 ? parseNumber(cols[frpIdx]) : undefined;
    const instrument = instIdx >= 0 ? cols[instIdx] : undefined;

    observations.push({
      id,
      type: 'wildfire-detection',
      latitude,
      longitude,
      observedAt: at,
      confidence: parseConfidence(confIdx >= 0 ? cols[confIdx] : undefined),
      source: 'NASA FIRMS',
      ...(brightness != null ? { brightness } : {}),
      ...(frp != null ? { fireRadiativePower: frp } : {}),
      ...(satellite ? { satellite } : {}),
      ...(instrument ? { instrument } : {}),
      metadata: {
        product: source,
        daynight: daynightIdx >= 0 ? (cols[daynightIdx] ?? '') : '',
        version: versionIdx >= 0 ? (cols[versionIdx] ?? '') : '',
      },
    });
  }

  return { observations, rejectedCount };
}
