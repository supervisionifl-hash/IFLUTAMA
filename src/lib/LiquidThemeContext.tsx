import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAppearance } from './AppearanceContext';
import {
  applyLiquidThemeToDocument,
  clearLocalLiquidOverride,
  DEFAULT_LIQUID_PREFS,
  LIQUID_THEMES,
  readLocalLiquidOverride,
  sanitizeLiquidPrefs,
  saveLocalLiquidOverride,
  type LiquidThemePrefs,
} from './liquidTheme';

interface LiquidThemeContextValue {
  prefs: LiquidThemePrefs;
  globalPrefs: LiquidThemePrefs;
  hasLocalOverride: boolean;
  isLiquid: boolean;
  isLiquidDark: boolean;
  updatePrefs: (patch: Partial<LiquidThemePrefs>) => void;
  toggleUiStyle: () => void;
  resetLiquidPrefs: () => void;
  clearLocalOverride: () => void;
}

const LiquidThemeContext = createContext<LiquidThemeContextValue>({
  prefs: DEFAULT_LIQUID_PREFS,
  globalPrefs: DEFAULT_LIQUID_PREFS,
  hasLocalOverride: false,
  isLiquid: false,
  isLiquidDark: false,
  updatePrefs: () => {},
  toggleUiStyle: () => {},
  resetLiquidPrefs: () => {},
  clearLocalOverride: () => {},
});

export function LiquidThemeProvider({ children }: { children: ReactNode }) {
  const { config, appearanceVersion, isPreviewActive } = useAppearance();

  const globalPrefs = useMemo<LiquidThemePrefs>(
    () =>
      sanitizeLiquidPrefs({
        uiStyle: config.uiStyle,
        theme: config.liquidTheme,
        font: config.liquidFont,
        glassStrength: config.liquidGlassStrength,
        ecoMode: config.liquidEcoMode,
      }),
    [
      config.uiStyle,
      config.liquidTheme,
      config.liquidFont,
      config.liquidGlassStrength,
      config.liquidEcoMode,
    ]
  );

  // Local member override only applies when its baseVersion matches current global appearanceVersion
  const [localOverride, setLocalOverride] = useState<{
    baseVersion: string;
    prefs: LiquidThemePrefs;
  } | null>(() => {
    const stored = readLocalLiquidOverride(appearanceVersion);
    return stored ? { baseVersion: appearanceVersion, prefs: stored } : null;
  });

  // Whenever admin saves a newer global config (appearanceVersion changes), discard stale local override
  useEffect(() => {
    if (!appearanceVersion) return;
    setLocalOverride((prev) => {
      if (prev && prev.baseVersion === appearanceVersion) return prev;
      const stored = readLocalLiquidOverride(appearanceVersion);
      if (stored) {
        return { baseVersion: appearanceVersion, prefs: stored };
      }
      clearLocalLiquidOverride();
      return null;
    });
  }, [appearanceVersion]);

  // Admin live preview always wins while editing in Pengaturan > Tampilan
  const effectivePrefs = isPreviewActive
    ? globalPrefs
    : localOverride && localOverride.baseVersion === appearanceVersion
      ? localOverride.prefs
      : globalPrefs;

  useEffect(() => {
    applyLiquidThemeToDocument(effectivePrefs);
  }, [effectivePrefs]);

  const updatePrefs = useCallback(
    (patch: Partial<LiquidThemePrefs>) => {
      const next = sanitizeLiquidPrefs({ ...effectivePrefs, ...patch });
      saveLocalLiquidOverride(appearanceVersion, next);
      setLocalOverride({ baseVersion: appearanceVersion, prefs: next });
    },
    [effectivePrefs, appearanceVersion]
  );

  const toggleUiStyle = useCallback(() => {
    updatePrefs({ uiStyle: effectivePrefs.uiStyle === 'liquid' ? 'classic' : 'liquid' });
  }, [effectivePrefs.uiStyle, updatePrefs]);

  const resetLiquidPrefs = useCallback(() => {
    const next: LiquidThemePrefs = {
      ...DEFAULT_LIQUID_PREFS,
      uiStyle: 'liquid',
    };
    saveLocalLiquidOverride(appearanceVersion, next);
    setLocalOverride({ baseVersion: appearanceVersion, prefs: next });
  }, [appearanceVersion]);

  const clearLocalOverride = useCallback(() => {
    clearLocalLiquidOverride();
    setLocalOverride(null);
  }, []);

  const value = useMemo<LiquidThemeContextValue>(() => {
    const isLiquid = effectivePrefs.uiStyle === 'liquid';
    const isLiquidDark = isLiquid && (LIQUID_THEMES[effectivePrefs.theme]?.isDark ?? true);
    const hasLocalOverride =
      !isPreviewActive && Boolean(localOverride && localOverride.baseVersion === appearanceVersion);
    return {
      prefs: effectivePrefs,
      globalPrefs,
      hasLocalOverride,
      isLiquid,
      isLiquidDark,
      updatePrefs,
      toggleUiStyle,
      resetLiquidPrefs,
      clearLocalOverride,
    };
  }, [
    effectivePrefs,
    globalPrefs,
    isPreviewActive,
    localOverride,
    appearanceVersion,
    updatePrefs,
    toggleUiStyle,
    resetLiquidPrefs,
    clearLocalOverride,
  ]);

  return <LiquidThemeContext.Provider value={value}>{children}</LiquidThemeContext.Provider>;
}

export function useLiquidTheme(): LiquidThemeContextValue {
  return useContext(LiquidThemeContext);
}
