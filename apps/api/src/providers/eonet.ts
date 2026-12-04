import { fetchWithRetry, type FetchResult } from './httpClient.js';
import type { ProviderRequestOptions } from './usgs.js';

export class EonetProvider {
  constructor(private readonly url: string, private readonly userAgent: string) {}

  fetchEvents(options?: ProviderRequestOptions): Promise<FetchResult<unknown>> {
    return fetchWithRetry<unknown>(this.url, {
      providerLabel: 'EONET',
      accept: 'application/json',
      userAgent: this.userAgent,
      parse: 'json',
      ...(options?.timeoutMs != null ? { timeoutMs: options.timeoutMs } : {}),
      ...(options?.retries != null ? { retries: options.retries } : {}),
      ...(options?.validators ? { validators: options.validators } : {}),
    });
  }
}
