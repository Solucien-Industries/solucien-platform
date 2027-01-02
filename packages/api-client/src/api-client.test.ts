import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiClient, ApiError } from './index';

describe('ApiClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('builds URLs, omits empty query params, and attaches bearer token', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 't1' }], meta: { page: 1, pageSize: 10, total: 1 } }), { status: 200 }));
    const client = new ApiClient({ baseUrl: 'http://api.test/', fetchImpl: fetchImpl as typeof fetch });
    client.setToken('tok_123');

    const res = await client.raw('GET', '/templates', { query: { q: 'booking', empty: '', skip: undefined, page: 2 } });
    expect(res.data).toEqual([{ id: 't1' }]);
    expect(res.meta?.total).toBe(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api.test/api/v1/templates?q=booking&page=2');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_123');
  });

  it('does not store a token on MFA challenge responses', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: { mfaRequired: true, challengeToken: 'chal_1' } }), { status: 200 }));
    const client = new ApiClient({ baseUrl: 'http://api.test', fetchImpl: fetchImpl as typeof fetch });
    const res = await client.login('admin@solucien.test', 'pw');
    expect('mfaRequired' in res && res.mfaRequired).toBe(true);
    expect(client.getToken()).toBeNull();
  });

  it('clears token and fires unauthorized callback on 401', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired', requestId: 'req_1' } }), { status: 401 }));
    const client = new ApiClient({ baseUrl: 'http://api.test', fetchImpl: fetchImpl as typeof fetch });
    const onUnauth = vi.fn();
    client.setToken('old_tok');
    client.onUnauthorized(onUnauth);

    await expect(client.me()).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED', requestId: 'req_1' });
    expect(client.getToken()).toBeNull();
    expect(onUnauth).toHaveBeenCalledTimes(1);
  });

  it('wraps fetch rejections as ApiError NETWORK_ERROR', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('offline'); });
    const client = new ApiClient({ baseUrl: 'http://api.test', fetchImpl: fetchImpl as typeof fetch });
    let err: unknown;
    try { await client.publicConfig(); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('NETWORK_ERROR');
    expect((err as ApiError).status).toBe(0);
  });
});
