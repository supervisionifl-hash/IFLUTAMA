import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_COPY_MAP } from './copyDefaults';
import { fetchSiteCopy, readCachedSiteCopy } from './copyService';

interface CopyContextValue {
  copy: Record<string, string>;
  loaded: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
  setCopyLocal: (next: Record<string, string>) => void;
  refreshCopy: (force?: boolean) => Promise<void>;
}

const CopyContext = createContext<CopyContextValue>({
  copy: DEFAULT_COPY_MAP,
  loaded: false,
  t: (key) => DEFAULT_COPY_MAP[key] ?? '',
  setCopyLocal: () => {},
  refreshCopy: async () => {},
});

export function CopyProvider({ children }: { children: ReactNode }) {
  const [copy, setCopy] = useState<Record<string, string>>(
    () => readCachedSiteCopy() ?? DEFAULT_COPY_MAP
  );
  const [loaded, setLoaded] = useState(() => readCachedSiteCopy() !== null);

  const refreshCopy = useCallback(async (force = false) => {
    const next = await fetchSiteCopy(force);
    setCopy(next);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refreshCopy(false);
  }, [refreshCopy]);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let text = copy[key] ?? DEFAULT_COPY_MAP[key] ?? '';
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replace(new RegExp(`\\{${k}\\}`, 'gi'), String(v));
        }
      }
      return text;
    },
    [copy]
  );

  const value = useMemo<CopyContextValue>(
    () => ({
      copy,
      loaded,
      t,
      setCopyLocal: setCopy,
      refreshCopy,
    }),
    [copy, loaded, t, refreshCopy]
  );

  return <CopyContext.Provider value={value}>{children}</CopyContext.Provider>;
}

export function useCopy(): CopyContextValue {
  return useContext(CopyContext);
}
