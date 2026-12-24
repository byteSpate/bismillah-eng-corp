import { Skeleton } from '@ui';

export function FormSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex max-w-xl flex-col gap-4 panel py-4" aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}
