import { ProviderError } from './providerError.js';

export interface HttpValidators {
  etag?: string | null;
  lastModified?: string | null;
}

export interface FetchOptions {
  providerLabel: string;
  accept: string;
  userAgent?: string;
  timeoutMs?: number;
  retries?: number;
  validators?: HttpValidators;
  parse: 'json' | 'text';
}

export type FetchResult<T> =
  | { status: 'not-modified'; etag: string | null; lastModified: string | null }
  | { status: 'ok'; data: T; etag: string | null; lastModified: string | null };

const isRetryableStatus = (status: number) => status === 429 || status >= 500;

async function backoff(attempt: number) {
  const baseMs = 250 * 2 ** attempt;
  const jitterMs = Math.floor(Math.random() * 150);
  await new Promise((resolve) => setTimeout(resolve, baseMs + jitterMs));
}

export async function fetchWithRetry<T = unknown>(url: string, options: FetchOptions): Promise<FetchResult<T>> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const retries = Math.max(0, options.retries ?? 0);
  const headers: Record<string, string> = { accept: options.accept };
  if (options.userAgent) headers['user-agent'] = options.userAgent;
  if (options.validators?.etag) headers['if-none-match'] = options.validators.etag;
  if (options.validators?.lastModified) headers['if-modified-since'] = options.validators.lastModified;

  let lastError: ProviderError | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      lastError = new ProviderError('upstream', `${options.providerLabel} did not respond in time.`);
      if (attempt < retries) {
        await backoff(attempt);
        continue;
      }
      throw lastError;
    }

    const etag = response.headers.get('etag');
    const lastModified = response.headers.get('last-modified');

    if (response.status === 304) {
      return {
        status: 'not-modified',
        etag: etag ?? options.validators?.etag ?? null,
        lastModified: lastModified ?? options.validators?.lastModified ?? null,
      };
    }

    if (!response.ok) {
      lastError = new ProviderError('upstream', `${options.providerLabel} returned status ${response.status}.`);
      if (attempt < retries && isRetryableStatus(response.status)) {
        await backoff(attempt);
        continue;
      }
      throw lastError;
    }

    try {
      const data = (options.parse === 'json' ? await response.json() : await response.text()) as T;
      return { status: 'ok', data, etag, lastModified };
    } catch {
      throw new ProviderError('malformed', `${options.providerLabel} returned unreadable data.`);
    }
  }

  throw lastError ?? new ProviderError('upstream', `${options.providerLabel} request failed.`);
}
