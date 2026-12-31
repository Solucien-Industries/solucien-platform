import { ApiClient, ApiError, getRuntimeApiUrl } from '@solucien/api-client';
export const api = new ApiClient({ baseUrl: getRuntimeApiUrl(), storageKey: 'sl-admin-token' });
export const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong');
export const fieldErrors = (e: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (e instanceof ApiError && Array.isArray(e.details)) for (const d of e.details as Array<{ path?: string; message: string }>) if (d.path) out[d.path] = d.message;
  return out;
};
