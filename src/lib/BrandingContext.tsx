import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getAppBranding, readCachedAppBranding } from './raportService';
import { DEFAULT_BRANDING, resolveLogoDisplayConfig } from './raportUtils';
import type { AppBranding, LogoDisplayConfig } from './types';

interface BrandingContextValue {
  branding: AppBranding;
  logoConfig: LogoDisplayConfig;
  loaded: boolean;
  refreshBranding: (force?: boolean) => Promise<void>;
  setBrandingLocal: (next: AppBranding) => void;
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: DEFAULT_BRANDING,
  logoConfig: resolveLogoDisplayConfig(DEFAULT_BRANDING),
  loaded: false,
  refreshBranding: async () => {},
  setBrandingLocal: () => {},
});

function syncFavicon(logoDataUrl: string) {
  if (typeof document === 'undefined') return;
  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!logoDataUrl) {
    if (link && link.dataset.iflDynamic === '1') {
      link.remove();
    }
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.dataset.iflDynamic = '1';
    document.head.appendChild(link);
  }
  link.type = 'image/png';
  link.href = logoDataUrl;
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<AppBranding>(
    () => readCachedAppBranding() ?? DEFAULT_BRANDING
  );
  const [loaded, setLoaded] = useState(() => readCachedAppBranding() !== null);

  useEffect(() => {
    if (branding.logoDataUrl) syncFavicon(branding.logoDataUrl);
  }, [branding.logoDataUrl]);

  const refreshBranding = useCallback(async (force = false) => {
    const next = await getAppBranding(force);
    setBranding(next);
    syncFavicon(next.logoDataUrl);
    setLoaded(true);
  }, []);

  const setBrandingLocal = useCallback((next: AppBranding) => {
    const cfg = resolveLogoDisplayConfig(next);
    const normalized: AppBranding = {
      logoDataUrl: next.logoDataUrl || '',
      organizationName: next.organizationName?.trim() || DEFAULT_BRANDING.organizationName,
      logoShape: cfg.shape,
      logoFit: cfg.fit,
      logoPadding: cfg.padding,
      logoBg: cfg.bg,
      logoPdfSize: cfg.pdfSize,
      logoPdfAlign: cfg.pdfAlign,
      logoShowInPdfHeader: cfg.showInPdfHeader,
    };
    setBranding(normalized);
    syncFavicon(normalized.logoDataUrl);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refreshBranding(false);
  }, [refreshBranding]);

  const logoConfig = resolveLogoDisplayConfig(branding);

  return (
    <BrandingContext.Provider
      value={{
        branding,
        logoConfig,
        loaded,
        refreshBranding,
        setBrandingLocal,
      }}
    >
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
