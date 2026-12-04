import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithRetry } from './httpClient.js';
import { ProviderError } from './providerError.js';

describe('fetchWithRetry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends conditional headers and handles 304 Not Modified', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, {
        status: 304,
        headers: { etag: '"v2"', 'last-modified': 'Wed, 21 Oct 2026 07:28:00 GMT' },
      }),
    );

    const result = await fetchWithRetry('https://example.test/feed.json', {
      providerLabel: 'USGS',
      accept: 'application/json',
      parse: 'json',
      validators: { etag: '"v1"', lastModified: 'Wed, 21 Oct 2026 07:00:00 GMT' },
    });

    expect(result).toEqual({
      status: 'not-modified',
      etag: '"v2"',
      lastModified: 'Wed, 21 Oct 2026 07:28:00 GMT',
    });
    const init = fetchSpy.mock.calls[0]?.[1];
    expect((init?.headers as Record<string, string>)['if-none-match']).toBe('"v1"');
    expect((init?.headers as Record<string, string>)['if-modified-since']).toBe('Wed, 21 Oct 2026 07:00:00 GMT');
  });

  it('retries retryable 5xx responses and succeeds', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { etag: '"fresh"' },
        }),
      );

    const result = await fetchWithRetry<{ ok: boolean }>('https://example.test/feed.json', {
      providerLabel: 'USGS',
      accept: 'application/json',
      parse: 'json',
      retries: 1,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ status: 'ok', data: { ok: true }, etag: '"fresh"', lastModified: null });
  });

  it('does not retry non-retryable 404 responses', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('not found', { status: 404 }));

    await expect(
      fetchWithRetry('https://example.test/missing.json', {
        providerLabel: 'USGS',
        accept: 'application/json',
        parse: 'json',
        retries: 2,
      }),
    ).rejects.toBeInstanceOf(ProviderError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
