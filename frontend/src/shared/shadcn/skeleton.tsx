/* Moved from gebeya/src/components/ui/skeleton.tsx; imports adapted to AppCore. */
import { cn } from '@/shared/gebeya/lib/utils';

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}

export { Skeleton };
