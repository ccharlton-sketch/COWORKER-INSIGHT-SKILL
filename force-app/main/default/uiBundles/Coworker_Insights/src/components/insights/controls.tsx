import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronsUpDown, Search, UserRound, X } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

// Radix Select reserves the empty string, so '' options are carried under a sentinel and mapped back.
const EMPTY = '__empty__';
const enc = (v: string) => (v === '' ? EMPTY : v);
const dec = (v: string) => (v === EMPTY ? '' : v);

export interface Option {
  value: string;
  label: ReactNode;
}

/** Styled single-select that replaces native <select>. size 'sm' = 28px compact filter, 'md' = 32px, 'lg' = 36px form field. */
export function NiceSelect({
  value, onChange, options, ariaLabel, size = 'md', className, disabled, placeholder,
}: {
  value: string; onChange: (v: string) => void; options: Option[]; ariaLabel?: string;
  size?: 'sm' | 'md' | 'lg'; className?: string; disabled?: boolean; placeholder?: string;
}) {
  return (
    <Select value={enc(value)} onValueChange={v => onChange(dec(v))} disabled={disabled}>
      <SelectTrigger aria-label={ariaLabel}
        className={cn('rounded-md border-slate-200 bg-white text-slate-800 shadow-xs transition-colors hover:border-slate-300 disabled:bg-slate-50',
          size === 'sm' && 'h-7! text-xs', size === 'md' && 'h-8!', size === 'lg' && 'h-9! w-full', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="max-h-80">
        {options.map(o => (
          <SelectItem key={enc(o.value)} value={enc(o.value)} className={cn(size === 'sm' && 'text-xs')}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Searchable person picker for the global "All users / one user" filter. */
export function UserPicker({ value, onChange, users }: {
  value: string; onChange: (v: string) => void; users: [string, string][];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const selectedName = users.find(([id]) => id === value)?.[1];

  const items = useMemo(() => {
    const all: [string, string][] = [['', 'All users'], ...users];
    const t = q.trim().toLowerCase();
    return t ? all.filter(([id, n]) => id && n.toLowerCase().includes(t)) : all;
  }, [users, q]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(Math.max(0, [['', ''], ...users].findIndex(([id]) => id === value)));
    }
  }, [open, users, value]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button aria-label="User" title={value ? 'Dashboard filtered to one user' : 'Filter the dashboard to one user'}
          className={cn('flex h-8 max-w-56 items-center gap-1.5 rounded-md border px-2.5 text-sm shadow-xs transition-colors',
            value ? 'border-sky-300 bg-sky-50 font-medium text-sky-900 hover:border-sky-400' : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300')}>
          <UserRound className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="truncate">{selectedName || 'All users'}</span>
          <ChevronsUpDown className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search people…" aria-label="Search people"
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(items.length - 1, a + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
              if (e.key === 'Enter' && items[active]) { e.preventDefault(); choose(items[active][0]); }
            }}
            className="h-7 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
        </div>
        <ul ref={listRef} role="listbox" className="max-h-72 overflow-y-auto p-1">
          {items.length === 0 && <li className="px-2 py-3 text-center text-sm text-slate-500">No one matches “{q}”.</li>}
          {items.map(([id, name], i) => (
            <li key={id || 'all'} data-idx={i} role="option" aria-selected={id === value}
              onMouseEnter={() => setActive(i)} onClick={() => choose(id)}
              className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                i === active ? 'bg-slate-100 text-slate-900' : 'text-slate-700', !id && 'font-medium')}>
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                id ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-500')}>
                {id ? initials(name) : <UserRound className="h-3.5 w-3.5" />}
              </span>
              <span className="truncate">{name}</span>
              {id === value && <Check className="ml-auto h-4 w-4 text-sky-700" />}
            </li>
          ))}
        </ul>
        <div className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">
          {users.length} {users.length === 1 ? 'person' : 'people'} · ↑↓ and Enter to pick
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Removable chip that shows an active filter in the header. */
export function FilterChip({ label, onClear }: { label: ReactNode; onClear: () => void }) {
  return (
    <span className="inline-flex animate-in fade-in-0 zoom-in-95 items-center gap-1 rounded-full bg-sky-50 py-0.5 pr-1 pl-2.5 text-xs font-medium text-sky-900 ring-1 ring-sky-200">
      {label}
      <button onClick={onClear} aria-label="Clear filter" className="flex h-4.5 w-4.5 items-center justify-center rounded-full text-sky-700 transition-colors hover:bg-sky-100">
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
}
