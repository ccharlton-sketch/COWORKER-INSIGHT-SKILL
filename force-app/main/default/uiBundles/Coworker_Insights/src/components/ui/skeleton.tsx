import * as React from 'react';
import { cn } from '../../lib/utils';

/** Soft shimmer placeholder (falls back to a static tint when reduced motion is on). */
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-shimmer rounded-md bg-linear-to-r from-slate-100 via-slate-200/70 to-slate-100 bg-size-[200%_100%]', className)}
      {...props}
    />
  );
}

export { Skeleton };
