import { fetchWithRetry, type FetchResult } from './httpClient.js';
import { ProviderError } from './providerError.js';
import type { ProviderRequestOptions } from './usgs.js';

export class FirmsProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly mapKey: string,
    private readonly source: string,
    private readonly dayRange: number,
  ) {}

  get configured() {
    return Boolean(this.mapKey);
  }

  fetchDetections(options?: ProviderRequestOptions): Promise<FetchResult<string>> {
    if (!this.mapKey) throw new ProviderError('unconfigured', 'FIRMS_MAP_KEY is required.');
    const days = Math.max(1, Math.min(5, this.dayRange));
    const url = `${this.baseUrl}/${encodeURIComponent(this.mapKey)}/${encodeURIComponent(this.source)}/world/${days}`;
    return fetchWithRetry<string>(url, {
      providerLabel: 'FIRMS',
      accept: 'text/csv',
      timeoutMs: options?.timeoutMs ?? 20_000,
      parse: 'text',
      ...(options?.retries != null ? { retries: options.retries } : {}),
      ...(options?.validators ? { validators: options.validators } : {}),
    });
  }
}
