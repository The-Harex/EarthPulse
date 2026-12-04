import { fetchWithRetry, type FetchResult, type HttpValidators } from './httpClient.js';

export { ProviderError } from './providerError.js';

export interface ProviderRequestOptions {
  timeoutMs?: number;
  retries?: number;
  validators?: HttpValidators;
}

export class UsgsProvider {
  constructor(private readonly feedUrl: string, private readonly userAgent: string) {}

  fetchFeed(options?: ProviderRequestOptions): Promise<FetchResult<unknown>> {
    return fetchWithRetry<unknown>(this.feedUrl, {
      providerLabel: 'USGS',
      accept: 'application/geo+json, application/json',
      userAgent: this.userAgent,
      parse: 'json',
      ...(options?.timeoutMs != null ? { timeoutMs: options.timeoutMs } : {}),
      ...(options?.retries != null ? { retries: options.retries } : {}),
      ...(options?.validators ? { validators: options.validators } : {}),
    });
  }
}
