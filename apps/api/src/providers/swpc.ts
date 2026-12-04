import { fetchWithRetry } from './httpClient.js';
import { ProviderError } from './providerError.js';
import type { ProviderRequestOptions } from './usgs.js';

export interface SwpcPayload {
  kp: unknown;
  alerts: unknown;
  solarWind: unknown;
}

export class SwpcProvider {
  constructor(
    private readonly kpUrl: string,
    private readonly alertsUrl: string,
    private readonly solarWindUrl: string,
    private readonly userAgent: string,
  ) {}

  async fetchProducts(options?: ProviderRequestOptions): Promise<SwpcPayload> {
    const load = async (url: string) => {
      const result = await fetchWithRetry<unknown>(url, {
        providerLabel: 'NOAA SWPC',
        accept: 'application/json',
        userAgent: this.userAgent,
        parse: 'json',
        ...(options?.timeoutMs != null ? { timeoutMs: options.timeoutMs } : {}),
        ...(options?.retries != null ? { retries: options.retries } : {}),
      });
      return result.status === 'ok' ? result.data : null;
    };

    const [kpResult, alertsResult, solarWindResult] = await Promise.allSettled([
      load(this.kpUrl),
      load(this.alertsUrl),
      load(this.solarWindUrl),
    ]);

    if (
      kpResult.status === 'rejected' &&
      alertsResult.status === 'rejected' &&
      solarWindResult.status === 'rejected'
    ) {
      const reason = kpResult.reason;
      throw reason instanceof ProviderError
        ? reason
        : new ProviderError('upstream', 'NOAA SWPC did not respond in time.');
    }

    return {
      kp: kpResult.status === 'fulfilled' ? kpResult.value : null,
      alerts: alertsResult.status === 'fulfilled' ? alertsResult.value : null,
      solarWind: solarWindResult.status === 'fulfilled' ? solarWindResult.value : null,
    };
  }
}
