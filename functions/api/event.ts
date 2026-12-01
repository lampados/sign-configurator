// POST /api/event — anonymous usage events (SPEC §14 and §14bis). Body: { "type": "stl" }, or
// { "type": "visit", "detail": "makerworld.com" }, or { "events": [ ... ] } for a few together.
// Requests are counted in /api/design, not here. The D1 is bound from Cloudflare Pages →
// Settings → Bindings, with the name STATS; without it, the events are accepted and not counted.
import { recordEvent, sameOrigin, usageEvents, type StatsDb } from '../../src/api/statsStore';

interface Env {
  STATS?: StatsDb;
}

const HEADERS = { 'Cache-Control': 'no-store' };

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request } = context;
  if (!sameOrigin(request.url, request.headers.get('Origin'), request.headers.get('Referer'))) {
    return new Response(null, { status: 403, headers: HEADERS });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const events = usageEvents(body);
  // `request` is written by /api/design when the design is saved: the page cannot send it.
  if (!events || events.some((event) => event.type === 'request')) return new Response(null, { status: 400, headers: HEADERS });
  const now = new Date();
  for (const event of events) await recordEvent(event.type, context.env.STATS, now, event.detail);
  return new Response(null, { status: 204, headers: HEADERS });
}
