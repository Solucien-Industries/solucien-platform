import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '@solucien/auth/react';
import { ThemeProvider, ToastProvider } from '@solucien/ui';
import { defaultBrand, defaultModules, defaultRegional, DEFAULT_CATEGORIES } from '@solucien/config';
import { api } from './api';
import { PlatformProvider } from './platform';
import { App } from './App';

const publicConfig = { brand: defaultBrand(), modules: defaultModules(), authMethods: [], regional: defaultRegional(), categories: DEFAULT_CATEGORIES, environment: 'test', provisioningMode: 'sandbox', sourceOrg: 'Solucien-Industries', paymentsSandbox: true };
const dashboard = { users: 5, customers: 3, templates: { published: 8 }, projects: 2, activeProvisioning: 0, provisioningSuccessRate: 100, revenueMinor: 0, transactions: 0, signups: [], projectsByDay: [], revenueByDay: [], topTemplates: [], repeatedFailures: [] };
const sessionUser = (permissions: string[], role = 'support') => ({ id: 'u1', email: 'a@b.co', name: 'Test Person', role, status: 'active', emailVerified: true, permissions, avatarUrl: null, createdAt: '2026-01-01' });

function mockFetch(me: unknown) {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input); const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
    if (url.includes('/config/public')) return ok(publicConfig);
    if (url.includes('/auth/me')) return me ? ok(me) : new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'no' } }), { status: 401 });
    if (url.includes('/admin/dashboard')) return ok(dashboard);
    return ok([]);
  }) as typeof fetch;
}
const mount = (route = '/') => render(<ThemeProvider><ToastProvider><PlatformProvider><AuthProvider client={api}><MemoryRouter initialEntries={[route]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><App /></MemoryRouter></AuthProvider></PlatformProvider></ToastProvider></ThemeProvider>);

describe('admin app', () => {
  beforeEach(() => { localStorage.clear(); api.setToken(null); });
  it('sends anonymous visitors to the sign-in screen', async () => {
    mockFetch(null); mount('/templates');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
  it('refuses accounts without admin.access', async () => {
    api.setToken('t'); mockFetch(sessionUser([], 'user')); mount('/');
    expect(await screen.findByText(/cannot access the admin panel/i)).toBeInTheDocument();
  });
  it('shows only the navigation a role is permitted to use', async () => {
    api.setToken('t'); mockFetch(sessionUser(['admin.access', 'dashboard.view', 'user.view', 'template.view'])); mount('/');
    await waitFor(() => expect(screen.getByRole('link', { name: /^dashboard$/i })).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /^users$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^templates$/i })).toBeInTheDocument();
    for (const hidden of [/roles & permissions/i, /platform settings/i, /audit log/i, /payments/i]) expect(screen.queryByRole('link', { name: hidden })).not.toBeInTheDocument();
  });
  it('blocks direct navigation to an area the role lacks', async () => {
    api.setToken('t'); mockFetch(sessionUser(['admin.access', 'dashboard.view'])); mount('/roles');
    expect(await screen.findByText(/do not have access to this area/i)).toBeInTheDocument();
  });
  it('hides navigation for disabled modules', async () => {
    api.setToken('t'); publicConfig.modules = { ...defaultModules(), payments: false };
    mockFetch(sessionUser(['admin.access', 'dashboard.view', 'payment.view'])); mount('/');
    await waitFor(() => expect(screen.getByRole('link', { name: /^dashboard$/i })).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: /payments/i })).not.toBeInTheDocument(); publicConfig.modules = defaultModules();
  });
});
