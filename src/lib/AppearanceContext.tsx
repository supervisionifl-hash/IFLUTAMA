import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  loadAppearanceConfigWithVersion,
  loadBackgroundPhotoForSlot,
  normalizeAppearanceConfig,
  readCachedAppearanceEntry,
  readDeviceAppearancePrefs,
  saveDeviceAppearancePrefs,
} from './appearanceService';
import {
  ACCENT_PALETTES,
  DEFAULT_APPEARANCE_CONFIG,
  DEFAULT_DEVICE_PREFS,
  MESH_PRESETS,
  type AppearanceConfig,
  type BackgroundPhotoDoc,
  type BackgroundSlot,
  type DeviceAppearancePrefs,
} from './appearanceTypes';

interface AppearanceContextValue {
  config: AppearanceConfig;
  appearanceVersion: string;
  isPreviewActive: boolean;
  photos: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>;
  devicePrefs: DeviceAppearancePrefs;
  activeSlot: BackgroundSlot;
  setActiveSlot: (slot: BackgroundSlot) => void;
  setPreviewDraft: (
    draft: {
      config: AppearanceConfig;
      photos?: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>;
    } | null
  ) => void;
  setSavedAppearance: (
    nextConfig: AppearanceConfig,
    nextPhotos: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>,
    nextVersion?: string
  ) => void;
  updateDevicePrefs: (patch: Partial<DeviceAppearancePrefs>) => void;
  ensureSlotsLoaded: (slots: BackgroundSlot[], force?: boolean) => Promise<void>;
  refreshAppearance: (force?: boolean) => Promise<void>;
  isDarkBackdrop: boolean;
  effectiveAnimations: boolean;
  effectiveReduceGlass: boolean;
  loaded: boolean;
}

const AppearanceContext = createContext<AppearanceContextValue>({
  config: DEFAULT_APPEARANCE_CONFIG,
  appearanceVersion: 'default',
  isPreviewActive: false,
  photos: {},
  devicePrefs: DEFAULT_DEVICE_PREFS,
  activeSlot: 'member',
  setActiveSlot: () => {},
  setPreviewDraft: () => {},
  setSavedAppearance: () => {},
  updateDevicePrefs: () => {},
  ensureSlotsLoaded: async () => {},
  refreshAppearance: async () => {},
  isDarkBackdrop: false,
  effectiveAnimations: true,
  effectiveReduceGlass: false,
  loaded: false,
});

function applyCssTokens(
  cfg: AppearanceConfig,
  devicePrefs: DeviceAppearancePrefs,
  isDarkBackdrop: boolean,
  hasPhotoBg: boolean
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const accent = ACCENT_PALETTES[cfg.accent] ?? ACCENT_PALETTES.teal;

  // Keep a readable floor so dark ink on frosted white glass stays >= 4.5:1 contrast
  const rawOpacity = cfg.glassOpacity / 100;
  const baseOpacity = Math.max(hasPhotoBg ? 0.80 : 0.68, Math.min(0.95, rawOpacity + 0.18));
  const barOpacity = Math.max(0.76, Math.min(0.92, baseOpacity + 0.02));
  const modalOpacity = Math.max(0.86, Math.min(0.96, baseOpacity + 0.10));
  const formOpacity = Math.max(0.84, Math.min(0.95, baseOpacity + 0.08));

  root.style.setProperty('--glass-blur', `${cfg.glassBlur}px`);
  root.style.setProperty('--glass-opacity', baseOpacity.toFixed(2));
  root.style.setProperty('--glass-bar-opacity', barOpacity.toFixed(2));
  root.style.setProperty('--glass-modal-opacity', modalOpacity.toFixed(2));
  root.style.setProperty('--glass-form-opacity', formOpacity.toFixed(2));
  root.style.setProperty('--glass-radius', `${cfg.cardRadius}px`);
  root.style.setProperty('--glass-radius-tight', `${Math.max(12, cfg.cardRadius - 4)}px`);

  root.style.setProperty('--accent', accent.main);
  root.style.setProperty('--accent-dark', accent.dark);
  root.style.setProperty('--accent-soft', accent.soft);

  root.dataset.reduceGlass = devicePrefs.reduceGlass ? 'true' : 'false';
  root.dataset.noAnim = !cfg.animationsEnabled || devicePrefs.disableAnimations ? 'true' : 'false';
  root.dataset.darkBg = isDarkBackdrop ? 'true' : 'false';
  root.dataset.photoBg = hasPhotoBg ? 'true' : 'false';
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const initialEntry = useMemo(() => readCachedAppearanceEntry(), []);
  const [savedConfig, setSavedConfig] = useState<AppearanceConfig>(
    () => initialEntry?.config ?? normalizeAppearanceConfig(null)
  );
  const [appearanceVersion, setAppearanceVersion] = useState<string>(
    () => initialEntry?.version ?? 'default'
  );
  const [savedPhotos, setSavedPhotos] = useState<
    Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>
  >({});
  const [previewDraft, setPreviewDraft] = useState<{
    config: AppearanceConfig;
    photos?: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>;
  } | null>(null);
  const [devicePrefs, setDevicePrefs] = useState<DeviceAppearancePrefs>(() =>
    readDeviceAppearancePrefs()
  );
  const [activeSlot, setActiveSlot] = useState<BackgroundSlot>('login');
  const [loaded, setLoaded] = useState(() => initialEntry !== null);

  // Track slots already resolved during this session so we never re-fetch on slot switch
  const resolvedSlotsRef = useRef<Set<BackgroundSlot>>(new Set());
  const savedConfigRef = useRef(savedConfig);
  savedConfigRef.current = savedConfig;
  const lastRemoteCheckRef = useRef(0);

  const ensureSlotsLoaded = useCallback(async (slots: BackgroundSlot[], force = false) => {
    const targets = force
      ? slots
      : slots.filter((slot) => !resolvedSlotsRef.current.has(slot));
    if (targets.length === 0) return;

    targets.forEach((s) => resolvedSlotsRef.current.add(s));
    const entries = await Promise.all(
      targets.map(async (slot) => {
        const photo = await loadBackgroundPhotoForSlot(slot, savedConfigRef.current, { force });
        return [slot, photo] as const;
      })
    );

    setSavedPhotos((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const [slot, photo] of entries) {
        if (photo) {
          next[slot] = photo;
          changed = true;
        } else if (slot in next) {
          delete next[slot];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  // Boot: load config (checking fresh remote version) + activeSlot photo lazily
  const refreshAppearance = useCallback(
    async (force = false) => {
      lastRemoteCheckRef.current = Date.now();
      const entry = await loadAppearanceConfigWithVersion(force);
      savedConfigRef.current = entry.config;
      setSavedConfig(entry.config);
      setAppearanceVersion(entry.version);
      setLoaded(true);
      await ensureSlotsLoaded([activeSlot], force);
    },
    [activeSlot, ensureSlotsLoaded]
  );

  useEffect(() => {
    let active = true;
    lastRemoteCheckRef.current = Date.now();
    // Force version check on app open / reload so members immediately get admin updates
    loadAppearanceConfigWithVersion(true).then((entry) => {
      if (!active) return;
      savedConfigRef.current = entry.config;
      setSavedConfig(entry.config);
      setAppearanceVersion(entry.version);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Re-check global appearance when member returns to the app (tab focus / visible), throttled >= 5s
  useEffect(() => {
    const syncOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastRemoteCheckRef.current < 5000) return;
      lastRemoteCheckRef.current = Date.now();
      loadAppearanceConfigWithVersion(true).then((entry) => {
        savedConfigRef.current = entry.config;
        setSavedConfig(entry.config);
        setAppearanceVersion(entry.version);
      });
    };
    window.addEventListener('focus', syncOnReturn);
    document.addEventListener('visibilitychange', syncOnReturn);
    return () => {
      window.removeEventListener('focus', syncOnReturn);
      document.removeEventListener('visibilitychange', syncOnReturn);
    };
  }, []);

  // Whenever the visible page slot changes (login / member / admin), load ONLY that slot
  useEffect(() => {
    void ensureSlotsLoaded([activeSlot], false);
  }, [activeSlot, ensureSlotsLoaded]);

  const effectiveConfig = previewDraft?.config ?? savedConfig;
  const effectivePhotos = previewDraft?.photos ?? savedPhotos;

  const isDarkBackdrop = useMemo(() => {
    const photo = effectivePhotos[activeSlot];
    if (photo?.dataUrl) {
      return photo.luminance < 110;
    }
    return MESH_PRESETS[effectiveConfig.preset]?.isDark ?? false;
  }, [effectiveConfig.preset, effectivePhotos, activeSlot]);

  const hasPhotoBg = Boolean(effectivePhotos[activeSlot]?.dataUrl);

  useEffect(() => {
    applyCssTokens(effectiveConfig, devicePrefs, isDarkBackdrop, hasPhotoBg);
  }, [effectiveConfig, devicePrefs, isDarkBackdrop, hasPhotoBg]);

  const updateDevicePrefs = useCallback((patch: Partial<DeviceAppearancePrefs>) => {
    setDevicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveDeviceAppearancePrefs(next);
      return next;
    });
  }, []);

  const setSavedAppearance = useCallback(
    (
      nextConfig: AppearanceConfig,
      nextPhotos: Partial<Record<BackgroundSlot, BackgroundPhotoDoc>>,
      nextVersion?: string
    ) => {
      const normalized = normalizeAppearanceConfig(nextConfig);
      savedConfigRef.current = normalized;
      setSavedConfig(normalized);
      if (nextVersion) {
        setAppearanceVersion(nextVersion);
      }
      setSavedPhotos(nextPhotos);
      resolvedSlotsRef.current = new Set(['login', 'member', 'admin', 'pdf_cover', 'pdf_page']);
      setPreviewDraft(null);
    },
    []
  );

  const isPreviewActive = previewDraft !== null;

  const value = useMemo<AppearanceContextValue>(
    () => ({
      config: effectiveConfig,
      appearanceVersion,
      isPreviewActive,
      photos: effectivePhotos,
      devicePrefs,
      activeSlot,
      setActiveSlot,
      setPreviewDraft,
      setSavedAppearance,
      updateDevicePrefs,
      ensureSlotsLoaded,
      refreshAppearance,
      isDarkBackdrop,
      effectiveAnimations: effectiveConfig.animationsEnabled && !devicePrefs.disableAnimations,
      effectiveReduceGlass: devicePrefs.reduceGlass,
      loaded,
    }),
    [
      effectiveConfig,
      appearanceVersion,
      isPreviewActive,
      effectivePhotos,
      devicePrefs,
      activeSlot,
      setSavedAppearance,
      updateDevicePrefs,
      ensureSlotsLoaded,
      refreshAppearance,
      isDarkBackdrop,
      loaded,
    ]
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue {
  return useContext(AppearanceContext);
}
