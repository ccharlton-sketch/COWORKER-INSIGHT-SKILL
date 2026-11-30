/**
 * Coworker Insights data client. Calls the CoworkerInsightsRest Apex endpoint through the
 * platform SDK's authenticated fetch (session cookie + CSRF handled by the SDK).
 * Every number is an exact aggregate computed in Data Cloud; this client only caches per filter.
 */
import { createDataSDK } from '@salesforce/platform-sdk';

export type View = 'overview' | 'skills' | 'delegation' | 'reads' | 'requests' | 'sessions' | 'change_page'
  | 'compare' | 'changes' | 'patterns' | 'session' | 'search' | 'themes' | 'value' | 'followup' | 'teams' | 'usage' | 'quality';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export interface ViewResult {
  view: View;
  agent: string;
  from: string;
  to: string;
  userId: string | null;
  asOf: string;
  sections: Record<string, Row[]>;
  errors: Record<string, string>;
  userNames: Record<string, string>;
  /** True when the user holds the conversation-content permission. */
  contentAccess?: boolean;
  /** Sections withheld because the user lacks the content permission. */
  restricted?: string[];
  /** The org's My Domain URL, for record links. */
  orgUrl?: string;
  /** Org-wide, owner-approved time baselines. */
  baselines?: BaselineRow[];
  /** True when the user may edit and approve baselines. */
  canEditBaselines?: boolean;
  /** Follow-through on surfaced Cases and Opportunities ('followup' view). */
  followUp?: FollowUp;
  /** Team attributes per user id. */
  userInfo?: Record<string, UserInfo>;
  /** Agent label and kind per agent API name ('teams' view). */
  agentInfo?: Record<string, { label: string; kind: string; agentType?: string }>;
  /** Active standard users per team value, per dimension ('teams' view). */
  teamSizes?: Record<string, Record<string, number>>;
  /** Org-wide settings: credit rate card, digest, Coworker access definition. */
  settings?: Settings;
  /** Present when a record-level list was read one page at a time. */
  page?: PageInfo;
  /** Use-case charters agreed with business owners. */
  useCases?: UseCase[];
  /** People holding Coworker access ('teams' view). */
  eligibility?: Eligibility;
  /** Manager chains and team sizes for roll-ups ('teams' view). */
  hierarchy?: Hierarchy;
}

export interface PageInfo {
  offset: number;
  limit: number;
  /** True when at least one more row exists after this page. */
  hasMore: boolean;
  rows: number;
  /** Row counts (only when requested with count=1). */
  counts?: Record<string, number>;
}

export interface Settings {
  creditsPerUnit: number | null; costPerCredit: number | null; currency: string;
  digestFrequency: 'Off' | 'Weekly' | 'Monthly'; digestHour: number; digestRecipients: string[]; digestRecipientCount: number;
  digestNextRun: string | null; eligibleAccess: string[]; eligibleAccessDefault: boolean; canEdit: boolean; myEmail?: string;
}

export const MEASURES = ['Hours returned', 'Requests', 'Active users', 'Follow-through rate', 'Opportunities advanced', 'Pipeline advanced',
  'Cases closed', 'Meetings logged', 'Struggle rate'] as const;
export type Measure = typeof MEASURES[number];

export interface UseCase {
  id?: string; name: string; theme: string; skill?: string | null; ownerId?: string | null; owner?: string | null;
  measure: Measure; baseline?: number | null; target?: number | null; targetDate?: string | null;
  status: 'Proposed' | 'Agreed' | 'Retired'; agreedBy?: string | null; agreedOn?: string | null; notes?: string | null;
  updated?: string | null; updatedBy?: string | null; remove?: boolean;
}

export interface EligibleUser {
  id: string; name: string; role: string | null; profile: string | null; department: string | null; division: string | null;
  title: string | null; managerId: string | null; manager: string | null; lastLogin: string | null; via: string[];
}

export interface Eligibility { access: string[]; unmatched: string[]; users: EligibleUser[]; total: number; capped: boolean; errors: string[] }

export interface Hierarchy {
  chains: Record<string, string[]>;
  managers: Record<string, { name: string; managerId: string | null; directs: number; total: number; active: boolean }>;
  capped: boolean;
}

export interface Outcomes {
  opps: number; pipeline: number; opps_advanced: number; advanced_amount: number; opps_advanced_before: number;
  opps_won: number; won_amount: number; cases: number; cases_closed: number; cases_closed_before: number;
  meeting_records: number; meeting_records_before: number; stage_history_rows?: number;
  by_theme?: (Omit<Outcomes, 'by_theme'> & { theme: string })[];
}

export interface UserInfo {
  name: string; role: string | null; profile: string | null; department: string | null; division: string | null;
  title: string | null; manager: string | null; managerId?: string | null; active: boolean;
}

export interface BaselineRow {
  id?: string;
  kind: 'Skill' | 'Object' | 'Default';
  target: string;
  without: number | null;
  with: number | null;
  net?: number | null;
  source?: string | null;
  status?: 'Draft' | 'Approved' | null;
  approvedBy?: string | null;
  approvedOn?: string | null;
  note?: string | null;
  updated?: string | null;
  updatedBy?: string | null;
  remove?: boolean;
}

export interface FollowAgg {
  answers: number; actioned: number; by_user: number; by_others: number; prior: number;
  records: number; records_actioned: number; records_by_user: number; records_prior: number; median_minutes: number | null;
  [k: string]: unknown;
}

export interface FollowUp {
  window: number;
  totals: FollowAgg & { surfaced: number; not_visible: number; open_window: number; distinct_records: number };
  by_object: FollowAgg[]; by_theme: FollowAgg[]; by_skill: FollowAgg[]; by_user: FollowAgg[];
  kinds: { kind: string; count: number }[];
  fields: { field: string; count: number }[];
  time_to_action: { bucket: string; count: number }[];
  examples: Row[];
  records: Row[];
  unavailableSources?: string[];
  cappedSources?: string[];
  outcomes?: Outcomes;
}

export interface Filters {
  from: string;
  to: string;
  user: string;
  /** Session id, only for the 'session' (timeline) view. */
  session?: string;
  /** Search keyword, only for the 'search' view. */
  q?: string;
  /** Follow-up window in hours, only for the 'followup' view. */
  window?: number;
  /** Page request for record-level lists (offset, limit, count, filter, sort, dir, op, status, scope). */
  page?: Record<string, string>;
}

/** Stable text form of a page request, for cache keys and effect dependencies. */
export function pageKey(p?: Record<string, string>) {
  return p ? Object.keys(p).sort().map(k => `${k}=${p[k]}`).join('&') : '';
}

const ENDPOINT = '/services/apexrest/coworker-insights/v1';
const cache = new Map<string, Promise<ViewResult>>();
let sdkPromise: ReturnType<typeof createDataSDK> | null = null;

function key(view: View, f: Filters) {
  return `${view}|${f.from}|${f.to}|${f.user}|${f.session ?? ''}|${f.q ?? ''}|${f.window ?? ''}|${pageKey(f.page)}`;
}

async function request(view: View, f: Filters): Promise<ViewResult> {
  if (!sdkPromise) sdkPromise = createDataSDK();
  const sdk = await sdkPromise;
  const qs = new URLSearchParams({ view, from: f.from, to: f.to });
  if (f.user) qs.set('user', f.user);
  if (f.session) qs.set('session', f.session);
  if (f.q) qs.set('q', f.q);
  if (f.window) qs.set('window', String(f.window));
  for (const [k, v] of Object.entries(f.page || {})) if (v !== '') qs.set(k, v);
  const url = `${ENDPOINT}?${qs.toString()}`;
  const doFetch = sdk.fetch ? sdk.fetch.bind(sdk) : fetch;
  const res = await doFetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Unexpected response (${res.status}).`);
  }
  if (!res.ok) {
    const msg = (body as { error?: string; message?: string }[] | { error?: string })
    const err = Array.isArray(msg) ? msg[0]?.message : msg?.error;
    throw new Error(err || `Request failed (${res.status}).`);
  }
  return body as ViewResult;
}

export function loadView(view: View, f: Filters, force = false): Promise<ViewResult> {
  const k = key(view, f);
  if (force) cache.delete(k);
  if (!cache.has(k)) {
    const p = request(view, f).catch(e => {
      cache.delete(k);
      throw e;
    });
    cache.set(k, p);
  }
  return cache.get(k)!;
}

async function sdkFetch() {
  if (!sdkPromise) sdkPromise = createDataSDK();
  const sdk = await sdkPromise;
  return sdk.fetch ? sdk.fetch.bind(sdk) : fetch;
}

async function post<T>(payload: Record<string, unknown>): Promise<T> {
  const doFetch = await sdkFetch();
  const res = await doFetch(ENDPOINT, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Unexpected response (${res.status}).`);
  }
  if (!res.ok) {
    const err = Array.isArray(body) ? (body[0] as { message?: string })?.message : (body as { error?: string }).error;
    throw new Error(err || `Save failed (${res.status}).`);
  }
  return body as T;
}

/** Saves (upserts or removes) value baselines. Requires the Value Admin permission set. */
export async function saveBaselines(baselines: BaselineRow[]): Promise<BaselineRow[]> {
  const body = await post<{ baselines?: BaselineRow[] }>({ action: 'saveBaselines', baselines });
  clearCache();
  return body.baselines || [];
}

/** Saves (upserts or removes) use-case charters. Requires the Value Admin permission set. */
export async function saveUseCases(useCases: UseCase[]): Promise<UseCase[]> {
  const body = await post<{ useCases?: UseCase[] }>({ action: 'saveUseCases', useCases });
  clearCache();
  return body.useCases || [];
}

/** Saves org-wide settings (rate card, digest, Coworker access). Requires the Value Admin permission set. */
export async function saveSettings(settings: Partial<Omit<Settings, 'digestRecipients' | 'eligibleAccess'>> & { digestRecipients?: string[]; eligibleAccess?: string[] }): Promise<Settings> {
  const body = await post<{ settings: Settings }>({ action: 'saveSettings', settings });
  clearCache();
  return body.settings;
}

/** Sends the digest now: to the caller only (test) or to all recipients. */
export async function sendDigest(toMe: boolean): Promise<{ sent: number; subject: string }> {
  return post<{ sent: number; subject: string }>({ action: 'sendDigest', toMe });
}

export function clearCache() {
  cache.clear();
}
