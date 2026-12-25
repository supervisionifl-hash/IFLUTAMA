interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function AppBootSkeleton() {
  return (
    <div className="min-h-screen px-4 sm:px-6 pt-16 pb-10 max-w-4xl mx-auto space-y-5" aria-label="Sedang memuat portal">
      <div className="flex items-center justify-between">
        <Skeleton className="h-9 w-40 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
      </div>
      <Skeleton className="h-44 w-full rounded-[24px]" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Skeleton className="h-28 rounded-[24px]" />
        <Skeleton className="h-28 rounded-[24px]" />
        <Skeleton className="h-28 rounded-[24px]" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Skeleton className="h-48 rounded-[24px]" />
        <Skeleton className="h-48 rounded-[24px]" />
      </div>
    </div>
  );
}

export function ContentCardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="ios-card p-6 space-y-4" aria-label="Sedang memuat data">
      <Skeleton className="h-7 w-48 rounded-full" />
      <Skeleton className="h-4 w-72 max-w-full rounded-full" />
      <div className="space-y-3 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-[18px]" />
        ))}
      </div>
    </div>
  );
}
