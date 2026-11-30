import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

import { cn } from '../../lib/utils';
import { Pager, savedPageSize } from './pager';

/**
 * Table with a sticky header, row hover, tabular numbers, click-to-sort columns and paging.
 *
 * Sorting happens in React (rows are reordered as elements, never moved in the DOM): clicking a header cycles
 * descending → ascending → original order. The sort key is the visible text of that column's cell, understood as a
 * number where it looks like one ("1,234", "45%", "850 ms", "1.2 s", "3.5 h"), as a date for ISO dates, else as text.
 * Pass sortable={false} for editable tables.
 *
 * Long tables page themselves: once a table has more rows than the page size (the user's "Rows per page", 25 by
 * default) a pager appears under it, and sorting always applies to every row before paging. Lists that are read from
 * the server one page at a time pass paginate={false} and render their own <Pager>; they can also take over sorting
 * with sort / onSortChange (and limit it to sortableColumns) so the order covers every row, not just the loaded page.
 */

export type SortState = { col: number; dir: 'asc' | 'desc' } | null;
type Ctx = {
  sort: SortState; setSort: (s: SortState) => void; sortable: boolean; controlled: boolean; sortableColumns?: number[];
  paginate: boolean; page: number; size: number; setTotal: (n: number) => void;
};
const SortCtx = React.createContext<Ctx | null>(null);

function Table({
  className,
  'aria-label': ariaLabel = 'Table',
  sortable = true,
  maxHeight = '70vh',
  paginate = true,
  pageSize,
  noun = 'rows',
  sort: sortProp,
  onSortChange,
  sortableColumns,
  ...props
}: React.ComponentProps<'table'> & {
  sortable?: boolean; maxHeight?: string | null; paginate?: boolean; pageSize?: number; noun?: string;
  sort?: SortState; onSortChange?: (s: SortState) => void; sortableColumns?: number[];
}) {
  const [localSort, setLocalSort] = React.useState<SortState>(null);
  const controlled = onSortChange !== undefined;
  const sort = controlled ? sortProp ?? null : localSort;
  const [page, setPage] = React.useState(0);
  const [size, setSize] = React.useState(() => pageSize ?? savedPageSize());
  const [total, setTotal] = React.useState(0);
  const box = React.useRef<HTMLDivElement>(null);
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(page, pages - 1);
  const setSort = React.useCallback((s: SortState) => {
    setPage(0);
    if (controlled) onSortChange?.(s);
    else setLocalSort(s);
  }, [controlled, onSortChange]);
  const goTo = (p: number) => {
    setPage(Math.max(0, Math.min(pages - 1, p)));
    if (box.current) box.current.scrollTop = 0;
  };
  const showPager = paginate && total > size;
  // A short page fits on screen, so it needs no inner scroll box; long pages keep the box (and its sticky header).
  const cap = showPager && size <= 25 ? null : maxHeight;
  return (
    <SortCtx.Provider value={{ sort, setSort, sortable, controlled, sortableColumns, paginate, page: cur, size, setTotal }}>
      <div
        ref={box}
        data-slot="table-container"
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
        className="relative w-full overflow-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
        style={cap ? { maxHeight: cap } : undefined}
      >
        <table
          data-slot="table"
          className={cn('w-full caption-bottom text-sm', className)}
          {...props}
        />
      </div>
      {showPager && (
        <Pager page={cur} pageSize={size} total={total} noun={noun} onPage={goTo}
          onPageSize={n => { setSize(n); setPage(0); }} />
      )}
    </SortCtx.Provider>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead
      data-slot="table-header"
      className={cn('[&_tr]:border-b-0 [&_tr]:hover:bg-transparent', className)}
      {...props}
    />
  );
}

// ---- sorting helpers --------------------------------------------------------------------------------------------

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return '';
}

const UNIT: Record<string, number> = { ms: 1, s: 1000, sec: 1000, m: 60000, min: 60000, h: 3600000, hr: 3600000, k: 1e3, M: 1e6 };

type Key = { kind: 0; n: number } | { kind: 1; s: string } | { kind: 2 };

function keyOf(raw: string): Key {
  const t = raw.trim();
  if (!t || t === '—' || t === '-' || /^n\/?a$/i.test(t)) return { kind: 2 };
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return { kind: 1, s: t };
  const m = /^[^\d-]{0,3}(-?[\d,]*\.?\d+)\s*(ms|sec|min|hr|s|m|h|k|M)?\b/.exec(t);
  if (m) {
    const n = parseFloat(m[1].replace(/,/g, ''));
    if (Number.isFinite(n)) return { kind: 0, n: n * (m[2] ? UNIT[m[2]] ?? 1 : 1) };
  }
  return { kind: 1, s: t.toLowerCase() };
}

function compareKeys(a: Key, b: Key): number {
  if (a.kind === 2 || b.kind === 2) return a.kind === b.kind ? 0 : a.kind === 2 ? 1 : -1; // blanks always last
  if (a.kind !== b.kind) return a.kind - b.kind; // numbers before text
  return a.kind === 0 ? a.n - (b as { n: number }).n : a.s.localeCompare((b as { s: string }).s, undefined, { numeric: true });
}

function TableBody({ className, children, ...props }: React.ComponentProps<'tbody'>) {
  const ctx = React.useContext(SortCtx);
  const sort = ctx?.sortable && !ctx.controlled ? ctx.sort : null;
  const sorted = React.useMemo(() => {
    const list = React.Children.toArray(children);
    if (!sort) return list;
    // Only plain <TableRow> children can be sorted safely (expandable row groups keep their order).
    if (!list.every(r => React.isValidElement(r) && r.type === TableRow)) return list;
    const keyed = list.map((r, i) => {
      const cells = React.Children.toArray((r as React.ReactElement<{ children?: React.ReactNode }>).props.children);
      return { r, i, k: keyOf(textOf(cells[sort.col] as React.ReactNode)) };
    });
    if (keyed.every(x => x.k.kind === 2)) return list;
    keyed.sort((a, b) => {
      const c = compareKeys(a.k, b.k);
      if (c === 0) return a.i - b.i;
      if (a.k.kind === 2 || b.k.kind === 2) return c; // blanks last in both directions
      return sort.dir === 'asc' ? c : -c;
    });
    return keyed.map(x => x.r);
  }, [children, sort]);
  const setTotal = ctx?.setTotal;
  React.useLayoutEffect(() => {
    setTotal?.(sorted.length);
  }, [setTotal, sorted.length]);
  const rows = ctx?.paginate ? sorted.slice(ctx.page * ctx.size, (ctx.page + 1) * ctx.size) : sorted;
  return (
    <tbody
      data-slot="table-body"
      className={cn('[&_tr:last-child]:border-0', className)}
      {...props}
    >
      {rows}
    </tbody>
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        'bg-muted/50 border-t font-medium [&>tr]:last:border-b-0',
        className
      )}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b border-slate-100 transition-colors hover:bg-sky-50/50 data-[state=selected]:bg-muted',
        className
      )}
      {...props}
    />
  );
}

function TableHead({ className, children, ...props }: React.ComponentProps<'th'>) {
  const ctx = React.useContext(SortCtx);
  const ref = React.useRef<HTMLTableCellElement>(null);
  const [idx, setIdx] = React.useState(-1);
  React.useLayoutEffect(() => {
    if (ref.current) setIdx(ref.current.cellIndex);
  });
  const canSort = !!ctx?.sortable && textOf(children).trim() !== '' && !props.colSpan
    && (!ctx.sortableColumns || ctx.sortableColumns.includes(idx));
  const active = canSort && ctx?.sort?.col === idx ? ctx.sort.dir : null;
  const cycle = () => {
    if (!ctx || idx < 0) return;
    ctx.setSort(active === null ? { col: idx, dir: 'desc' } : active === 'desc' ? { col: idx, dir: 'asc' } : null);
  };
  return (
    <th
      ref={ref}
      data-slot="table-head"
      aria-sort={active ? (active === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn(
        'sticky top-0 z-[1] h-10 bg-white px-2 text-left align-middle text-xs font-semibold whitespace-nowrap text-slate-500 shadow-[inset_0_-1px_0_var(--color-slate-200)] [&:has([role=checkbox])]:pr-0',
        className
      )}
      {...props}
    >
      {canSort ? (
        <button type="button" onClick={cycle} title="Sort by this column"
          className={cn('group/sort inline-flex items-center rounded underline-offset-4 decoration-dotted hover:underline transition-colors hover:text-slate-900', active && 'gap-1 text-slate-900')}>
          {children}
          {active === 'desc' ? <ArrowDown className="h-3 w-3 shrink-0 text-sky-700" /> : active === 'asc' ? <ArrowUp className="h-3 w-3 shrink-0 text-sky-700" />
            : <ArrowUpDown className="h-3 w-0 shrink-0 overflow-visible opacity-0 transition-opacity group-hover/sort:opacity-60" />}
        </button>
      ) : children}
    </th>
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        'p-2 align-middle whitespace-nowrap tabular-nums [&:has([role=checkbox])]:pr-0',
        className
      )}
      {...props}
    />
  );
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('text-muted-foreground mt-4 text-sm', className)}
      {...props}
    />
  );
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
