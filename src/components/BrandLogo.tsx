import { useBranding } from '../lib/BrandingContext';
import { resolveLogoDisplayConfig } from '../lib/raportUtils';
import type { AppBranding } from '../lib/types';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  inverted?: boolean;
  /** Optional override used for live preview in Pengaturan before saving */
  brandingOverride?: Partial<AppBranding>;
  /** Optional custom pixel dimension overriding size preset */
  pixelSize?: number;
}

const SIZE_MAP = {
  xs: { cls: 'w-6 h-6', px: 24 },
  sm: { cls: 'w-8 h-8', px: 32 },
  md: { cls: 'w-9 h-9', px: 36 },
  lg: { cls: 'w-12 h-12', px: 48 },
  xl: { cls: 'w-16 h-16', px: 64 },
} as const;

export function BrandLogo({
  size = 'md',
  inverted = false,
  brandingOverride,
  pixelSize,
}: BrandLogoProps) {
  const { branding } = useBranding();
  const effective = brandingOverride ? { ...branding, ...brandingOverride } : branding;
  const cfg = resolveLogoDisplayConfig(effective);
  const logoUrl = effective.logoDataUrl || '';

  const dimPx = pixelSize ?? SIZE_MAP[size].px;
  const dimCls = pixelSize ? '' : SIZE_MAP[size].cls;

  const radiusCls =
    cfg.shape === 'circle'
      ? 'rounded-full'
      : cfg.shape === 'square'
        ? 'rounded-sm'
        : size === 'xs'
          ? 'rounded-md'
          : size === 'sm'
            ? 'rounded-lg'
            : 'rounded-xl';

  if (logoUrl) {
    // Scale padding proportionally so small header badges don't squash the logo
    const scaledPad =
      dimPx <= 28
        ? Math.round(cfg.padding * 0.25)
        : dimPx <= 40
          ? Math.round(cfg.padding * 0.45)
          : Math.round(cfg.padding * 0.75);

    const bgCls =
      cfg.bg === 'transparent'
        ? inverted
          ? 'bg-transparent'
          : 'bg-transparent'
        : inverted
          ? 'bg-white'
          : 'bg-white border border-[#DCE3EC]';

    return (
      <div
        className={`${dimCls} ${radiusCls} ${bgCls} flex items-center justify-center shrink-0 overflow-hidden`}
        style={{
          ...(pixelSize ? { width: `${pixelSize}px`, height: `${pixelSize}px` } : {}),
          padding: `${scaledPad}px`,
        }}
      >
        <img
          src={logoUrl}
          alt={effective.organizationName || 'Logo IFL'}
          className={`w-full h-full ${cfg.fit === 'cover' ? 'object-cover' : 'object-contain'} ${
            cfg.shape === 'circle' ? 'rounded-full' : ''
          }`}
        />
      </div>
    );
  }

  const fallbackBg = inverted ? 'bg-white/10 border border-white/20' : 'bg-[#0F2544]';
  const accent = inverted ? '#2DD4BF' : '#14B8A6';
  const strokeMain = '#FFFFFF';

  return (
    <div
      className={`${dimCls} ${radiusCls} ${fallbackBg} flex items-center justify-center shrink-0`}
      style={pixelSize ? { width: `${pixelSize}px`, height: `${pixelSize}px` } : undefined}
      aria-hidden="true"
    >
      <svg viewBox="0 0 28 28" className="w-[62%] h-[62%]" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M6.5 9.5C6.5 7.84315 7.84315 6.5 9.5 6.5H18.5C20.1569 6.5 21.5 7.84315 21.5 9.5V14.5"
          stroke={strokeMain}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M6.5 14V18.5C6.5 20.1569 7.84315 21.5 9.5 21.5H13"
          stroke={strokeMain}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M11 12.5H16.5"
          stroke={strokeMain}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M14.8 18.8L17.3 21.2L22 15.8"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
