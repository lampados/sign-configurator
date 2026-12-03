import { describe, expect, it } from 'vitest';
import {
  EVENTS_MAX,
  readStats,
  recordEvent,
  sameOrigin,
  statsLine,
  usageEvent,
  usageEvents,
  visitSource,
  type StatsDb,
  type StatsStatement,
} from '../src/api/statsStore';

/** Fake D1: it keeps the rows in memory and understands the two queries of the module. */
type Row = { type: string; detail: string | null; ts: string };
function memoryDb(): StatsDb & { rows: Row[] } {
  const rows: Row[] = [];
  return {
    rows,
    prepare(query: string): StatsStatement {
      let bound: unknown[] = [];
      const statement: StatsStatement = {
        bind: (...values) => {
          bound = values;
          return statement;
        },
        run: async () => {
          if (!query.startsWith('INSERT')) throw new Error('query');
          rows.push({ type: String(bound[0]), detail: bound[1] === null ? null : String(bound[1]), ts: String(bound[2]) });
        },
        all: async <T>() => {
          const counts = new Map<string, number>();
          for (const row of rows) counts.set(row.type, (counts.get(row.type) ?? 0) + 1);
          return { results: [...counts].map(([type, n]) => ({ type, n })) as T[] };
        },
      };
      return statement;
    },
  };
}

const brokenDb: StatsDb = {
  prepare: () => {
    throw new Error('D1 down');
  },
};
const NOW = new Date('2026-11-17T10:00:00Z');
const TEXT = { downloads: (n: number) => `${n} downloads`, requests: (n: number) => `${n} requests`, suffix: 'so far' };

describe('statsStore', () => {
  it('records type and time, and nothing else', async () => {
    const db = memoryDb();
    expect(await recordEvent('stl', db, NOW)).toBe(true);
    expect(db.rows).toEqual([{ type: 'stl', detail: null, ts: '2026-11-17T10:00:00.000Z' }]);
  });

  it('records the detail of a usage event', async () => {
    const db = memoryDb();
    expect(await recordEvent('visit', db, NOW, 'makerworld.com')).toBe(true);
    expect(await recordEvent('font', db, NOW, 'sacramento')).toBe(true);
    expect(db.rows.map((row) => [row.type, row.detail])).toEqual([
      ['visit', 'makerworld.com'],
      ['font', 'sacramento'],
    ]);
    // A detail the type does not expect, or free text, is never written.
    expect(await recordEvent('stl', db, NOW, 'x')).toBe(false);
    expect(await recordEvent('font', db, NOW, 'Ciao Torino')).toBe(false);
    expect(await recordEvent('visit', db, NOW)).toBe(false);
    expect(db.rows).toHaveLength(2);
  });

  it('a usage event is a known type with the detail of that type', () => {
    expect(usageEvent({ type: 'order' })).toEqual({ type: 'order' });
    expect(usageEvent({ type: 'text' })).toEqual({ type: 'text' });
    expect(usageEvent({ type: 'style' })).toEqual({ type: 'style' });
    expect(usageEvent({ type: 'source', detail: 'image' })).toEqual({ type: 'source', detail: 'image' });
    expect(usageEvent({ type: 'tour', detail: 'skipped' })).toEqual({ type: 'tour', detail: 'skipped' });
    expect(usageEvent({ type: 'mount', detail: 'skadis' })).toEqual({ type: 'mount', detail: 'skadis' });
    // Other fields are dropped: only type and detail are kept.
    expect(usageEvent({ type: 'plate', detail: 'none', text: 'Ciao', email: 'a@b.c' })).toEqual({ type: 'plate', detail: 'none' });
    for (const bad of [
      null,
      'stl',
      { type: 'click' },
      { type: 'order', detail: 'x' },
      { type: 'text', detail: 'Ciao' },
      { type: 'style', detail: 'sacramento' },
      { type: 'source', detail: 'video' },
      { type: 'tour', detail: 'half' },
      { type: 'font', detail: 'Ciao amore mio' },
      { type: 'font', detail: 'a'.repeat(41) },
      { type: 'font', detail: 7 },
      { type: 'visit', detail: 'https://example.com/page?id=1' },
      { type: 'visit', detail: 'name@example.com' },
    ]) {
      expect(usageEvent(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('the body carries one event or a short list, all valid or none', () => {
    expect(usageEvents({ type: 'stl' })).toEqual([{ type: 'stl' }]);
    expect(usageEvents({ events: [{ type: 'order' }, { type: 'font', detail: 'kanit' }] })).toEqual([
      { type: 'order' },
      { type: 'font', detail: 'kanit' },
    ]);
    expect(usageEvents({ events: [{ type: 'order' }, { type: 'font', detail: 'Ciao!' }] })).toBeNull();
    expect(usageEvents({ events: [] })).toBeNull();
    expect(usageEvents({ events: 'order' })).toBeNull();
    expect(usageEvents({ events: Array.from({ length: EVENTS_MAX + 1 }, () => ({ type: 'order' })) })).toBeNull();
    expect(usageEvents(null)).toBeNull();
    expect(usageEvents('stl')).toBeNull();
  });

  it('a visit keeps only the name of the site it comes from', () => {
    const host = 'ciao.lighting';
    expect(visitSource('', '', host)).toBe('direct');
    expect(visitSource('', 'https://makerworld.com/en/models/123456?from=search', host)).toBe('makerworld.com');
    expect(visitSource('', 'https://www.Reddit.com/r/3Dprinting/comments/abc', host)).toBe('reddit.com');
    // The tag of a campaign wins over the referrer.
    expect(visitSource('?utm_source=Newsletter&utm_campaign=x', 'https://mail.example.com/', host)).toBe('newsletter');
    // A tag that is not a short id is ignored; the site itself is not a source.
    expect(visitSource('?utm_source=hello%20world', 'https://officine.cc/cart', host)).toBe('officine.cc');
    expect(visitSource('', 'https://ciao.lighting/spec.html', host)).toBe('direct');
    expect(visitSource('', 'http://localhost:5173/spec.html', 'localhost:5173')).toBe('direct');
    expect(visitSource('', 'not an address', host)).toBe('direct');
  });

  it('rejects an invalid type', async () => {
    const db = memoryDb();
    for (const type of ['click', '', 'STL', 7, null, undefined]) expect(await recordEvent(type, db, NOW)).toBe(false);
    expect(db.rows).toEqual([]);
  });

  it('without a database, or if the database fails, it does not throw', async () => {
    expect(await recordEvent('stl', undefined, NOW)).toBe(false);
    expect(await recordEvent('request', brokenDb, NOW)).toBe(false);
    expect(await readStats(undefined)).toBeNull();
    expect(await readStats(brokenDb)).toBeNull();
  });

  it('counts downloads and requests', async () => {
    const db = memoryDb();
    expect(await readStats(db)).toEqual({ downloads: 0, requests: 0 });
    for (let i = 0; i < 3; i += 1) await recordEvent('stl', db, NOW);
    await recordEvent('request', db, NOW);
    expect(await readStats(db)).toEqual({ downloads: 3, requests: 1 });
  });

  it('accepts only the page served by the same host', () => {
    const url = 'https://sign-configurator.pages.dev/api/event';
    expect(sameOrigin(url, 'https://sign-configurator.pages.dev', null)).toBe(true);
    expect(sameOrigin(url, null, 'https://sign-configurator.pages.dev/index.html')).toBe(true);
    expect(sameOrigin(url, 'https://fork.pages.dev', null)).toBe(false);
    expect(sameOrigin(url, 'null', 'https://fork.pages.dev/')).toBe(false);
    expect(sameOrigin(url, null, null)).toBe(false);
    expect(sameOrigin(url, 'non un url', null)).toBe(false);
  });

  it('the line shows each total only from the threshold up', () => {
    expect(statsLine({ downloads: 123, requests: 12 }, 10, TEXT)).toBe('123 downloads · 12 requests so far');
    expect(statsLine({ downloads: 123, requests: 9 }, 10, TEXT)).toBe('123 downloads so far');
    expect(statsLine({ downloads: 9, requests: 10 }, 10, TEXT)).toBe('10 requests so far');
    expect(statsLine({ downloads: 9, requests: 9 }, 10, TEXT)).toBe('');
    expect(statsLine({ downloads: null, requests: null }, 10, TEXT)).toBe('');
    expect(statsLine({}, 10, TEXT)).toBe('');
    expect(statsLine(null, 10, TEXT)).toBe('');
  });
});
