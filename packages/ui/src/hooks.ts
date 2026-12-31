import { useCallback, useEffect, useRef, useState } from 'react';

export interface AsyncState<T> { data: T | undefined; error: Error | null; loading: boolean; reload: () => void; setData: (d: T) => void }

/** Minimal data-loading hook: ignores stale responses, exposes reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): AsyncState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn); fnRef.current = fn;
  const seqRef = useRef(0);
  const prevDepsRef = useRef<unknown[] | null>(null);
  useEffect(() => {
    const seq = seqRef;
    const reqId = ++seq.current;
    const depsChanged = prevDepsRef.current === null || deps.length !== prevDepsRef.current.length || deps.some((d, i) => !Object.is(d, prevDepsRef.current![i]));
    prevDepsRef.current = deps;
    if (depsChanged) setDataState(undefined);
    setLoading(true);
    fnRef.current()
      .then((d) => { if (seq.current === reqId) { setDataState(d); setError(null); } })
      .catch((e) => { if (seq.current === reqId) setError(e as Error); })
      .finally(() => { if (seq.current === reqId) setLoading(false); });
    return () => { if (seq.current === reqId) seq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const setData = useCallback((d: T) => { seqRef.current++; setDataState(d); setError(null); setLoading(false); }, []);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Polls while `active` is true. */
export function usePolling(fn: () => void, active: boolean, ms = 1500) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => { if (!active) return; const t = setInterval(() => ref.current(), ms); return () => clearInterval(t); }, [active, ms]);
}

export function useOutsideClick(ref: React.RefObject<HTMLElement>, onOutside: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOutside(); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [ref, onOutside, active]);
}
