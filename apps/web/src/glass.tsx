import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type GlassStyle = 'ocean' | 'solucien' | 'midnight';
export const GLASS_ORDER: GlassStyle[] = ['ocean', 'solucien', 'midnight'];
export const GLASS_LABELS: Record<GlassStyle, string> = {
  ocean: 'Ocean Glass',
  solucien: 'Solucien Glass',
  midnight: 'Midnight Glass',
};

const STORAGE_KEY = 'sl-web-glass';

const GlassCtx = createContext<{
  glass: GlassStyle;
  setGlass: (next: GlassStyle) => void;
  cycleGlass: () => GlassStyle;
}>({
  glass: 'ocean',
  setGlass: () => undefined,
  cycleGlass: () => 'ocean',
});

export function WebGlassProvider({ children }: { children: ReactNode }) {
  const [glass, setGlassState] = useState<GlassStyle>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'ocean' || saved === 'solucien' || saved === 'midnight') return saved;
    } catch { /* ignore */ }
    return 'ocean';
  });

  useEffect(() => {
    document.documentElement.dataset.webGlass = glass;
    return () => { delete document.documentElement.dataset.webGlass; };
  }, [glass]);

  const setGlass = useCallback((next: GlassStyle) => {
    setGlassState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  }, []);

  const cycleGlass = useCallback(() => {
    const next = GLASS_ORDER[(GLASS_ORDER.indexOf(glass) + 1) % GLASS_ORDER.length]!;
    setGlass(next);
    return next;
  }, [glass, setGlass]);

  const value = useMemo(() => ({ glass, setGlass, cycleGlass }), [glass, setGlass, cycleGlass]);
  return <GlassCtx.Provider value={value}>{children}</GlassCtx.Provider>;
}

export function useWebGlass() {
  return useContext(GlassCtx);
}
