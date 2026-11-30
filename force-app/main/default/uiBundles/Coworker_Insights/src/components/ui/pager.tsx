import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2 } from 'lucide-react';
import { NiceSelect } from '@/components/insights/controls';
import { cn } from '@/lib/utils';

export const PAGE_SIZES = [10, 25, 50, 100];
const SIZE_KEY = 'coworkerInsights.pageSize';

/** The rows-per-page the user last picked (shared by every table), falling back to `fallback`. */
export function savedPageSize(fallback = 25): number {
  const n = Number(localStorage.getItem(SIZE_KEY));
  return PAGE_SIZES.includes(n) ? n : fallback;
}
export function savePageSize(n: number) {
  localStorage.setItem(SIZE_KEY, String(n));
}

/** 1 … 4 5 [6] 7 8 … 20, zero-based in and out. */
function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const set = new Set([0, pages - 1, page - 1, page, page + 1].filter(p => p >= 0 && p < pages));
  if (page <= 2) [1, 2, 3].forEach(p => set.add(p));
  if (page >= pages - 3) [pages - 4, pages - 3, pages - 2].forEach(p => set.add(p));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(null);
    out.push(p);
  });
  return out;
}

/**
 * Pagination bar. `total` may be unknown (null) for on-demand lists; then `hasMore` decides whether Next is enabled.
 * `onPrefetch` is called when the pointer or focus reaches Next, so the following page can load before the click.
 */
export function Pager({
  page, pageSize, total, hasMore, onPage, onPageSize, loading, onPrefetch, noun = 'rows', className,
}: {
  page: number; pageSize: number; total: number | null; hasMore?: boolean;
  onPage: (p: number) => void; onPageSize?: (n: number) => void;
  loading?: boolean; onPrefetch?: (p: number) => void; noun?: string; className?: string;
}) {
  const pages = total === null ? null : Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : page * pageSize + 1;
  const last = total === null ? page * pageSize + pageSize : Math.min(total, (page + 1) * pageSize);
  const canNext = pages === null ? Boolean(hasMore) : page < pages - 1;
  const btn = 'flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-35';

  return (
    <nav aria-label="Pagination" className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 text-xs text-slate-500', className)}>
      <div className="flex items-center gap-2 tabular-nums" aria-live="polite">
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" aria-hidden />}
        <span>
          Showing <span className="font-medium text-slate-800">{first.toLocaleString()}–{last.toLocaleString()}</span>
          {total !== null ? <> of <span className="font-medium text-slate-800">{total.toLocaleString()}</span></> : hasMore ? ' of many' : ''} {noun}
        </span>
      </div>
      <div className="flex items-center gap-3">
        {onPageSize && (
          <label className="flex items-center gap-1.5">
            <span className="hidden sm:inline">Rows per page</span>
            <NiceSelect size="sm" ariaLabel="Rows per page" value={String(pageSize)} className="w-16"
              onChange={v => { savePageSize(Number(v)); onPageSize(Number(v)); }}
              options={PAGE_SIZES.map(n => ({ value: String(n), label: String(n) }))} />
          </label>
        )}
        <div className="flex items-center gap-0.5">
          {pages !== null && pages > 2 && (
            <button type="button" className={btn} onClick={() => onPage(0)} disabled={page === 0} aria-label="First page" title="First page"><ChevronsLeft className="h-3.5 w-3.5" /></button>
          )}
          <button type="button" className={btn} onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Previous page" title="Previous page"><ChevronLeft className="h-3.5 w-3.5" /></button>
          {pages !== null ? pageList(page, pages).map((p, i) => p === null
            ? <span key={`gap-${i}`} className="px-1 text-slate-400">…</span>
            : (
              <button type="button" key={p} onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined}
                onMouseEnter={() => p !== page && onPrefetch?.(p)}
                className={cn(btn, 'tabular-nums', p === page && 'bg-sky-600 font-semibold text-white hover:bg-sky-600 hover:text-white')}>{p + 1}</button>
            )) : <span className="px-2 tabular-nums">Page {page + 1}</span>}
          <button type="button" className={btn} onClick={() => onPage(page + 1)} disabled={!canNext} aria-label="Next page" title="Next page"
            onMouseEnter={() => canNext && onPrefetch?.(page + 1)} onFocus={() => canNext && onPrefetch?.(page + 1)}><ChevronRight className="h-3.5 w-3.5" /></button>
          {pages !== null && pages > 2 && (
            <button type="button" className={btn} onClick={() => onPage(pages - 1)} disabled={page >= pages - 1} aria-label="Last page" title="Last page"><ChevronsRight className="h-3.5 w-3.5" /></button>
          )}
        </div>
      </div>
    </nav>
  );
}
