/**
 * On-demand paging for record-level lists (Session explorer, change audit trail). Only the visible page is read from
 * Data Cloud; the row counts behind the pager are read once per filter set, and the next page can be prefetched.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadView, type Filters, type PageInfo, type Row, type View, type ViewResult } from '@/api/insights';
import { useInsights, useViewWith } from '@/lib/state';

/** Largest page the server reads in one request, used when exporting every matching row. */
const EXPORT_PAGE = 500;

export interface PagedList {
  rows: Row[];
  data: ViewResult | null;
  info: PageInfo | null;
  counts: Record<string, number> | null;
  loading: boolean;
  error: string | null;
  prefetch: (page: number) => void;
  /** Loads another page of the same list (shares the cache with the pager). */
  loadPage: (page: number) => Promise<Row[]>;
  /** Reads every matching row (page by page, up to `max`), for CSV export. */
  fetchAll: (max?: number, onProgress?: (n: number) => void) => Promise<Row[]>;
}

/**
 * @param query    list-specific filters sent to the server (filter / sort / dir, or op / status / scope)
 * @param countBy  the query keys that change the row counts; counts are re-read only when these change
 */
export function usePagedList(view: View, section: string, query: Record<string, string>, page: number, pageSize: number,
  countBy: string[] = Object.keys(query)): PagedList {
  const { filters, refreshToken } = useInsights();
  const countKey = JSON.stringify([view, filters.from, filters.to, filters.user, refreshToken, countBy.map(k => query[k] ?? '')]);
  const [countCache, setCountCache] = useState<Record<string, Record<string, number>>>({});
  const counts = countCache[countKey] ?? null;

  const pageFilters = useCallback((p: number, size: number, withCount: boolean): Filters => ({
    ...filters,
    page: { ...query, offset: String(p * size), limit: String(size), ...(withCount ? { count: '1' } : {}) },
  }), [filters, query]);

  // Ask for counts on the first page of a filter set (or whenever they are not known yet).
  const wantCount = page === 0 || !counts;
  const f = useMemo(() => pageFilters(page, pageSize, wantCount), [pageFilters, page, pageSize, wantCount]);
  const st = useViewWith(view, f);

  useEffect(() => {
    const c = st.data?.page?.counts;
    if (c) setCountCache(m => (m[countKey] === c ? m : { ...m, [countKey]: c }));
  }, [st.data, countKey]);

  const prefetch = useCallback((p: number) => {
    if (p < 0) return;
    loadView(view, pageFilters(p, pageSize, p === 0 || !counts)).catch(() => undefined);
  }, [view, pageFilters, pageSize, counts]);

  const loadPage = useCallback((p: number) =>
    loadView(view, pageFilters(p, pageSize, p === 0 || !counts)).then(d => d.sections[section] || []),
  [view, section, pageFilters, pageSize, counts]);

  const fetchAll = useCallback(async (max = 5000, onProgress?: (n: number) => void) => {
    const out: Row[] = [];
    for (let p = 0; out.length < max; p++) {
      const d = await loadView(view, pageFilters(p, EXPORT_PAGE, false));
      out.push(...(d.sections[section] || []));
      onProgress?.(out.length);
      if (!d.page?.hasMore) break;
    }
    return out.slice(0, max);
  }, [view, section, pageFilters]);

  return {
    rows: st.data?.sections[section] || [],
    data: st.data,
    info: st.data?.page ?? null,
    counts,
    loading: st.loading,
    error: st.error,
    prefetch,
    loadPage,
    fetchAll,
  };
}

// ---- Session explorer list position, shared with the session page for Newer / Older ---------------------------

export type SessionFilter = 'all' | 'struggled' | 'smooth' | 'skill' | 'delegated' | 'changed' | 'failed';
export interface SessionListState {
  filter: SessionFilter; sort: string; dir: 'asc' | 'desc'; page: number; pageSize: number;
  /** Period and user the page number belongs to; a different period starts again at page 1. */
  scope?: string;
}
const LIST_KEY = 'coworkerInsights.sessionList';

export const SESSION_COUNT_KEY: Record<SessionFilter, string> = {
  all: 'n_all', struggled: 'n_struggled', smooth: 'n_smooth', skill: 'n_skill', delegated: 'n_delegated', changed: 'n_changed', failed: 'n_failed',
};

export function readSessionList(fallbackSize: number): SessionListState {
  try {
    const v = JSON.parse(sessionStorage.getItem(LIST_KEY) || 'null') as SessionListState | null;
    if (v && typeof v.page === 'number') return v;
  } catch {
    /* ignore */
  }
  return { filter: 'all', sort: 'started', dir: 'desc', page: 0, pageSize: fallbackSize };
}
export function saveSessionList(s: SessionListState) {
  sessionStorage.setItem(LIST_KEY, JSON.stringify(s));
}
/** Server query for a list state (the default newest-first order sends nothing). */
export function sessionQuery(s: Pick<SessionListState, 'filter' | 'sort' | 'dir'>): Record<string, string> {
  const q: Record<string, string> = {};
  if (s.filter !== 'all') q.filter = s.filter;
  if (s.sort !== 'started' || s.dir !== 'desc') { q.sort = s.sort; q.dir = s.dir; }
  return q;
}
