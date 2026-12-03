// Anonymous counter: how many times the STL was downloaded and how many a request was sent, plus the
// usage events of SPEC §14bis (where visits come from, what is chosen by who reaches the Order panel).
// One row per event, with type, an optional detail taken from a closed list, and time: no IP, no
// cookie, no visitor id, never the text of the sign. Pure module: used by the Pages Functions, the
// page and the tests.

/** What is needed of a Cloudflare D1 database: this way the tests use an in-memory fake. */
export interface StatsStatement {
  bind(...values: unknown[]): StatsStatement;
  run(): Promise<unknown>;
  all<T>(): Promise<{ results?: T[] }>;
}
export interface StatsDb {
  prepare(query: string): StatsStatement;
}

export const EVENT_TYPES = ['stl', 'request', 'visit', 'order', 'font', 'source', 'plate', 'mount', 'edit', 'tour', 'text', 'style'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface UsageEvent {
  type: EventType;
  detail?: string;
}

/** The most events one call to /api/event may carry: the snapshot of the Order panel is the longest. */
export const EVENTS_MAX = 8;

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HOST = /^[a-z0-9][a-z0-9.-]{0,59}$/;
/**
 * What each type accepts as detail. `null`: the type has no detail. Everything is a short id or a
 * host name: free text never gets in, so the text of a sign cannot end up in the database.
 */
const DETAIL: Record<EventType, ((detail: string) => boolean) | null> = {
  stl: null,
  request: null,
  order: null,
  edit: null,
  text: null,
  style: null,
  visit: (detail) => HOST.test(detail),
  font: (detail) => ID.test(detail),
  plate: (detail) => ID.test(detail),
  mount: (detail) => ID.test(detail),
  source: (detail) => detail === 'text' || detail === 'image',
  tour: (detail) => detail === 'done' || detail === 'skipped',
};

/** A well-formed event, or null: a type of the list, with the detail that type expects and no other field. */
export function usageEvent(value: unknown): UsageEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, detail } = value as { type?: unknown; detail?: unknown };
  if (!isEventType(type)) return null;
  const check = DETAIL[type];
  if (!check) return detail === undefined || detail === null ? { type } : null;
  return typeof detail === 'string' && check(detail) ? { type, detail } : null;
}

/**
 * The events in the body of /api/event: one (`{ type, detail? }`) or a short list (`{ events: [...] }`).
 * null if anything in it is not valid: nothing is recorded by halves.
 */
export function usageEvents(body: unknown): UsageEvent[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const list = (body as { events?: unknown }).events;
  const items = list === undefined ? [body] : list;
  if (!Array.isArray(items) || items.length === 0 || items.length > EVENTS_MAX) return null;
  const events: UsageEvent[] = [];
  for (const item of items) {
    const event = usageEvent(item);
    if (!event) return null;
    events.push(event);
  }
  return events;
}

/**
 * Where a visit comes from: the `utm_source` of the address if there is one, otherwise the host of
 * the referrer without "www.", otherwise `direct`. Only the name of the site, never the full address.
 */
export function visitSource(search: string, referrer: string, host: string): string {
  const clean = (value: string): string => value.trim().toLowerCase().replace(/^www\./, '');
  let tagged = '';
  try {
    tagged = clean(new URLSearchParams(search).get('utm_source') ?? '');
  } catch {
    tagged = '';
  }
  if (HOST.test(tagged)) return tagged;
  try {
    const from = clean(new URL(referrer).hostname);
    if (from && from !== clean(host.split(':')[0] ?? '') && HOST.test(from)) return from;
  } catch {
    // No referrer, or not an address: a direct visit.
  }
  return 'direct';
}

export interface Stats {
  downloads: number;
  requests: number;
}

export function isEventType(value: unknown): value is EventType {
  return typeof value === 'string' && (EVENT_TYPES as readonly string[]).includes(value);
}

/**
 * Records an event. Returns false if the event is not valid, if the database is not bound or if
 * the write fails: the caller must never stop because of the counter.
 */
export async function recordEvent(type: unknown, db: StatsDb | undefined, now: Date, detail?: unknown): Promise<boolean> {
  const event = usageEvent(detail === undefined ? { type } : { type, detail });
  if (!db || !event) return false;
  try {
    await db
      .prepare('INSERT INTO events (type, detail, ts) VALUES (?, ?, ?)')
      .bind(event.type, event.detail ?? null, now.toISOString())
      .run();
    return true;
  } catch {
    return false;
  }
}

/** The two totals, or null if the database is not bound or does not answer. */
export async function readStats(db: StatsDb | undefined): Promise<Stats | null> {
  if (!db) return null;
  try {
    const { results } = await db.prepare('SELECT type, COUNT(*) AS n FROM events GROUP BY type').all<{ type: string; n: number }>();
    const stats: Stats = { downloads: 0, requests: 0 };
    for (const row of results ?? []) {
      if (row.type === 'stl') stats.downloads = Number(row.n) || 0;
      if (row.type === 'request') stats.requests = Number(row.n) || 0;
    }
    return stats;
  } catch {
    return null;
  }
}

/**
 * The event comes from the page served by the same host as the Function: no domain written in the
 * code, so it works on pages.dev, on previews and in forks. Without Origin the Referer is checked.
 */
export function sameOrigin(requestUrl: string, origin: string | null, referer: string | null): boolean {
  const source = origin && origin !== 'null' ? origin : referer;
  if (!source) return false;
  try {
    return new URL(source).host === new URL(requestUrl).host;
  } catch {
    return false;
  }
}

/** Line under the buttons: each total appears only from `min` up. Empty string: no line. */
export function statsLine(
  stats: { downloads?: unknown; requests?: unknown } | null,
  min: number,
  text: { downloads: (n: number) => string; requests: (n: number) => string; suffix: string },
): string {
  if (!stats) return '';
  const parts: string[] = [];
  const shown = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min;
  if (shown(stats.downloads)) parts.push(text.downloads(Math.floor(stats.downloads)));
  if (shown(stats.requests)) parts.push(text.requests(Math.floor(stats.requests)));
  return parts.length ? `${parts.join(' · ')} ${text.suffix}` : '';
}
