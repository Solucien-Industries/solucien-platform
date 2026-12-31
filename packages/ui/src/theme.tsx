import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';
const Ctx = createContext<{ theme: Theme; toggle: () => void } | null>(null);
const KEY = 'sl-theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    try { const s = localStorage.getItem(KEY); if (s === 'light' || s === 'dark') return s; } catch { /* ignore */ }
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem(KEY, theme); } catch { /* ignore */ } }, [theme]);
  const value = useMemo(() => ({ theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) }), [theme]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useTheme() { const v = useContext(Ctx); if (!v) throw new Error('useTheme needs <ThemeProvider>'); return v; }
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return <button className="btn btn-ghost btn-icon" onClick={toggle} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>;
}

/** Applies runtime branding without touching components: one primary colour drives the whole palette. */
export function applyBrand(brand: { primary: string; name?: string }) {
  document.documentElement.style.setProperty('--primary', brand.primary);
  if (brand.name) document.title = brand.name;
}
