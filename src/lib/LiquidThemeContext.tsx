import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  applyLiquidThemeToDocument,
  DEFAULT_LIQUID_PREFS,
  LIQUID_THEMES,
  readLiquidThemePrefs,
  saveLiquidThemePrefs,
  type LiquidThemePrefs,
} from './liquidTheme';

interface LiquidThemeContextValue {
  prefs: LiquidThemePrefs;
  isLiquid: boolean;
  isLiquidDark: boolean;
  updatePrefs: (patch: Partial<LiquidThemePrefs>) => void;
  toggleUiStyle: () => void;
  resetLiquidPrefs: () => void;
}

const LiquidThemeContext = createContext<LiquidThemeContextValue>({
  prefs: DEFAULT_LIQUID_PREFS,
  isLiquid: false,
  isLiquidDark: false,
  updatePrefs: () => {},
  toggleUiStyle: () => {},
  resetLiquidPrefs: () => {},
});

export function LiquidThemeProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<LiquidThemePrefs>(() => {
    const initial = readLiquidThemePrefs();
    applyLiquidThemeToDocument(initial);
    return initial;
  });

  useEffect(() => {
    applyLiquidThemeToDocument(prefs);
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<LiquidThemePrefs>) => {
    setPrefs((prev) => {
      const next: LiquidThemePrefs = { ...prev, ...patch };
      saveLiquidThemePrefs(next);
      return next;
    });
  }, []);

  const toggleUiStyle = useCallback(() => {
    setPrefs((prev) => {
      const next: LiquidThemePrefs = {
        ...prev,
        uiStyle: prev.uiStyle === 'liquid' ? 'classic' : 'liquid',
      };
      saveLiquidThemePrefs(next);
      return next;
    });
  }, []);

  const resetLiquidPrefs = useCallback(() => {
    const next: LiquidThemePrefs = {
      ...DEFAULT_LIQUID_PREFS,
      uiStyle: 'liquid',
    };
    saveLiquidThemePrefs(next);
    setPrefs(next);
  }, []);

  const value = useMemo<LiquidThemeContextValue>(() => {
    const isLiquid = prefs.uiStyle === 'liquid';
    const isLiquidDark = isLiquid && (LIQUID_THEMES[prefs.theme]?.isDark ?? true);
    return {
      prefs,
      isLiquid,
      isLiquidDark,
      updatePrefs,
      toggleUiStyle,
      resetLiquidPrefs,
    };
  }, [prefs, updatePrefs, toggleUiStyle, resetLiquidPrefs]);

  return <LiquidThemeContext.Provider value={value}>{children}</LiquidThemeContext.Provider>;
}

export function useLiquidTheme(): LiquidThemeContextValue {
  return useContext(LiquidThemeContext);
}
