import type { Hierarchy, UserInfo } from '@/api/insights';

export type TeamDim = 'role' | 'profile' | 'department' | 'department_or_role' | 'division' | 'title' | 'manager' | 'manager2' | 'manager_top';

export const TEAM_DIMS: { value: TeamDim; label: string }[] = [
  { value: 'role', label: 'Role' },
  { value: 'profile', label: 'Profile' },
  { value: 'department', label: 'Department' },
  { value: 'department_or_role', label: 'Department (role if blank)' },
  { value: 'division', label: 'Division' },
  { value: 'title', label: 'Title' },
  { value: 'manager', label: 'Manager' },
  { value: 'manager2', label: "Manager's manager" },
  { value: 'manager_top', label: 'Top of reporting line' },
];

export const NOT_SET = '(not set)';

/** Dimensions that need the manager hierarchy (returned by the 'teams' view). */
export const HIERARCHY_DIMS = new Set<TeamDim>(['manager2', 'manager_top']);

export function teamOf(info: Record<string, UserInfo> | undefined, uid: unknown, dim: TeamDim, hier?: Hierarchy): string {
  const id = String(uid ?? '');
  const u = info?.[id];
  if (!u) return '(unknown user)';
  if (dim === 'department_or_role') return u.department || (u.role ? `${u.role} (role)` : NOT_SET);
  if (dim === 'manager2' || dim === 'manager_top') {
    const chain = hier?.chains?.[id];
    if (!chain) return u.manager || NOT_SET;
    const mid = dim === 'manager2' ? chain[1] ?? chain[0] : chain[chain.length - 1];
    return mid ? hier?.managers?.[mid]?.name ?? mid : NOT_SET;
  }
  const v = u[dim];
  return v ? String(v) : NOT_SET;
}

export function dimLabel(dim: TeamDim) {
  return TEAM_DIMS.find(d => d.value === dim)?.label ?? dim;
}
