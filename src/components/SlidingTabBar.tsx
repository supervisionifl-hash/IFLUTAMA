import type { LucideIcon } from 'lucide-react';

export interface SlidingTabItem<T extends string> {
  key: T;
  label: string;
  icon: LucideIcon;
  badge?: string;
  dot?: boolean;
}

interface FloatingBottomTabBarProps<T extends string> {
  items: Array<SlidingTabItem<T>>;
  active: T;
  onSelect: (key: T) => void;
  ariaLabel: string;
}

/** iOS 27 Liquid Glass floating bottom tab bar with sliding capsule indicator */
export function FloatingBottomTabBar<T extends string>({
  items,
  active,
  onSelect,
  ariaLabel,
}: FloatingBottomTabBarProps<T>) {
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.key === active)
  );
  const count = Math.max(1, items.length);

  return (
    <nav
      aria-label={ariaLabel}
      className="md:hidden fixed inset-x-3 safe-bottom-bar z-40 glass-bar rounded-full p-1.5"
    >
      <div className="relative grid" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {/* Sliding glass pill indicator */}
        <span
          aria-hidden="true"
          className="glass-capsule absolute top-0 bottom-0 left-0 rounded-full pointer-events-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${100 / count}%`,
            transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
          }}
        />
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.key === active;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative z-10 min-h-[54px] px-1 rounded-full flex flex-col items-center justify-center gap-0.5 cursor-pointer press-scale ${
                isActive ? 'text-[#0F2544]' : 'text-[#334E68]'
              }`}
            >
              <span className="relative">
                <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.4 : 2} />
                {item.dot && !isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[#0B6B63]"
                  />
                )}
              </span>
              <span className="text-[12px] sm:text-[13px] leading-none font-bold tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

interface SegmentedGlassTabsProps<T extends string> {
  items: Array<SlidingTabItem<T>>;
  active: T;
  onSelect: (key: T) => void;
  ariaLabel: string;
}

/** Desktop horizontal sliding glass capsule tabs */
export function SegmentedGlassTabs<T extends string>({
  items,
  active,
  onSelect,
  ariaLabel,
}: SegmentedGlassTabsProps<T>) {
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.key === active)
  );
  const count = Math.max(1, items.length);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="relative inline-grid p-1 rounded-full bg-white/35 border border-white/50"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="glass-capsule absolute top-1 bottom-1 left-1 rounded-full pointer-events-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
        }}
      />
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.key === active;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(item.key)}
            className={`relative z-10 min-h-[42px] px-4 rounded-full text-[15px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer press-scale ${
              isActive ? 'text-[#0F2544]' : 'text-[#1E3454] hover:text-[#0F2544]'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
            {item.badge && (
              <span
                className={`font-mono text-[13px] font-bold tabular-nums ${
                  isActive ? 'text-[#0B6B63]' : 'text-[#334E68]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
