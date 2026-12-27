import { useEffect, useRef } from 'react';
import { useAppearance } from '../lib/AppearanceContext';
import { MESH_PRESETS } from '../lib/appearanceTypes';
import { useLiquidTheme } from '../lib/LiquidThemeContext';

/** Fixed full-viewport backdrop: supports admin-uploaded photos with identical transform/filter controls in both Classic and Liquid Glass modes */
export function AppBackground() {
  const { config, photos, activeSlot, effectiveAnimations, effectiveReduceGlass } = useAppearance();
  const { isLiquid, isLiquidDark, prefs } = useLiquidTheme();
  const rootRef = useRef<HTMLDivElement>(null);

  // Smooth rAF-throttled spotlight following cursor or touch (disabled in Liquid eco mode)
  useEffect(() => {
    if (isLiquid && prefs.ecoMode) return;
    if (!effectiveAnimations || effectiveReduceGlass) return;
    let rafId = 0;
    let nextX = 50;
    let nextY = 20;

    const flush = () => {
      rafId = 0;
      const el = rootRef.current;
      if (!el) return;
      el.style.setProperty('--spot-x', `${nextX}%`);
      el.style.setProperty('--spot-y', `${nextY}%`);
    };

    const onMove = (e: PointerEvent) => {
      nextX = Math.max(0, Math.min(100, (e.clientX / Math.max(1, window.innerWidth)) * 100));
      nextY = Math.max(0, Math.min(100, (e.clientY / Math.max(1, window.innerHeight)) * 100));
      if (!rafId) rafId = window.requestAnimationFrame(flush);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [effectiveAnimations, effectiveReduceGlass, isLiquid, prefs.ecoMode]);

  const photo = photos[activeSlot];
  const preset = MESH_PRESETS[config.preset] ?? MESH_PRESETS.teal;
  const transform = config.transforms[activeSlot] ?? photo?.transform ?? {
    x: 0,
    y: 0,
    zoom: 1,
    rotate: 0,
  };

  if (isLiquid) {
    // Adaptive contrast overlay so text stays readable over uploaded photos on both dark and light Liquid themes
    const darkBaseAlpha = photo
      ? photo.luminance > 180
        ? 0.56
        : photo.luminance > 110
          ? 0.44
          : 0.34
      : 0;
    const darkScrimAlpha = Math.min(0.86, darkBaseAlpha + (config.overlayDarkness / 100) * 0.65);

    const lightBaseAlpha = photo
      ? photo.luminance < 90
        ? 0.66
        : photo.luminance < 160
          ? 0.54
          : 0.42
      : 0;
    const lightScrimAlpha = Math.min(0.82, lightBaseAlpha + (config.overlayDarkness / 100) * 0.38);

    return (
      <div
        ref={rootRef}
        aria-hidden="true"
        className={`app-bg-layer lq-backdrop ${prefs.ecoMode ? 'lq-backdrop-eco' : ''}`}
      >
        {photo?.dataUrl ? (
          <>
            <img
              src={photo.dataUrl}
              alt=""
              className="absolute inset-0 w-full h-full object-cover select-none will-change-transform"
              style={{
                transform: `translate3d(${transform.x * 0.4}%, ${transform.y * 0.4}%, 0) scale(${Math.max(1.06, transform.zoom * 1.06)}) rotate(${transform.rotate}deg)`,
                filter: `blur(${config.photoBlur}px) brightness(${config.brightness}%) saturate(${config.saturation}%)`,
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                backgroundColor: isLiquidDark
                  ? `rgba(3, 6, 12, ${darkScrimAlpha.toFixed(2)})`
                  : `rgba(235, 241, 248, ${lightScrimAlpha.toFixed(2)})`,
              }}
            />
          </>
        ) : (
          <>
            <div className="lq-band lq-band-blue" />
            <div className="lq-band lq-band-cyan" />
            <div className="lq-band lq-band-sky" />
            <div className="lq-band lq-band-aurora" />
          </>
        )}
        <div className="lq-vignette" />
      </div>
    );
  }

  // Auto-adapt contrast overlay based on uploaded photo luminance
  const autoScrim = photo
    ? photo.luminance < 110
      ? 'rgba(9, 24, 46, 0.48)'
      : photo.luminance > 195
        ? 'rgba(15, 37, 68, 0.24)'
        : 'rgba(9, 24, 46, 0.34)'
    : 'transparent';

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="app-bg-layer"
      style={{
        ['--spot-x' as string]: '50%',
        ['--spot-y' as string]: '18%',
        backgroundColor: preset.base,
      }}
    >
      {photo?.dataUrl ? (
        <>
          <img
            src={photo.dataUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover select-none will-change-transform"
            style={{
              transform: `translate3d(${transform.x * 0.4}%, ${transform.y * 0.4}%, 0) scale(${Math.max(1.06, transform.zoom * 1.06)}) rotate(${transform.rotate}deg)`,
              filter: `blur(${config.photoBlur}px) brightness(${config.brightness}%) saturate(${config.saturation}%)`,
            }}
          />
          <div
            className="absolute inset-0"
            style={{ backgroundColor: autoScrim }}
          />
          <div
            className="absolute inset-0"
            style={{ backgroundColor: `rgba(9, 24, 46, ${config.overlayDarkness / 100})` }}
          />
        </>
      ) : (
        <div className="absolute inset-0 overflow-hidden">
          <div
            className={`mesh-blob mesh-blob-1 ${effectiveAnimations ? 'mesh-drift-a' : ''}`}
            style={{ backgroundColor: preset.blobs[0] }}
          />
          <div
            className={`mesh-blob mesh-blob-2 ${effectiveAnimations ? 'mesh-drift-b' : ''}`}
            style={{ backgroundColor: preset.blobs[1] }}
          />
          <div
            className={`mesh-blob mesh-blob-3 ${effectiveAnimations ? 'mesh-drift-c' : ''}`}
            style={{ backgroundColor: preset.blobs[2] }}
          />
          <div
            className={`mesh-blob mesh-blob-4 ${effectiveAnimations ? 'mesh-drift-a' : ''}`}
            style={{ backgroundColor: preset.blobs[3] }}
          />
          {config.overlayDarkness > 0 && (
            <div
              className="absolute inset-0"
              style={{ backgroundColor: `rgba(9, 24, 46, ${(config.overlayDarkness / 100) * 0.65})` }}
            />
          )}
        </div>
      )}

      {/* Subtle cursor/touch light spotlight */}
      {effectiveAnimations && !effectiveReduceGlass && (
        <div
          className="absolute inset-0 transition-opacity duration-300"
          style={{
            background:
              'radial-gradient(460px circle at var(--spot-x) var(--spot-y), rgba(255, 255, 255, 0.28), transparent 60%)',
          }}
        />
      )}
    </div>
  );
}
