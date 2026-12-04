import { fetchWithRetry, type FetchResult } from './httpClient.js';
import type { ProviderRequestOptions } from './usgs.js';

export class NwsProvider {
  constructor(private readonly url: string, private readonly userAgent: string) {}

  fetchAlerts(options?: ProviderRequestOptions): Promise<FetchResult<unknown>> {
    return fetchWithRetry<unknown>(this.url, {
      providerLabel: 'NWS',
      accept: 'application/geo+json, application/json',
      userAgent: this.userAgent,
      parse: 'json',
      ...(options?.timeoutMs != null ? { timeoutMs: options.timeoutMs } : {}),
      ...(options?.retries != null ? { retries: options.retries } : {}),
      ...(options?.validators ? { validators: options.validators } : {}),
    });
  }
}
