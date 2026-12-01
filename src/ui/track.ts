// Anonymous usage events of the customer page (SPEC §14bis): sent to /api/event of the same site, with
// no cookie and no visitor id. Each event is a type and a short detail from a closed list; the text of
// the sign, the image and the customer's data never leave the page this way.
import { visitSource, type UsageEvent } from '../api/statsStore';

/** Sends the events in one call. It never throws and never waits: the page does not depend on it. */
export function track(events: UsageEvent[]): void {
  if (events.length === 0) return;
  try {
    const body = events.length === 1 ? events[0] : { events };
    navigator.sendBeacon(`${import.meta.env.BASE_URL}api/event`, new Blob([JSON.stringify(body)], { type: 'application/json' }));
  } catch {
    // No counter: nothing else changes.
  }
}

const sent = new Set<string>();
/** Like `track`, but at most once per page load for each `key`. */
export function trackOnce(key: string, events: () => UsageEvent[]): void {
  if (sent.has(key)) return;
  sent.add(key);
  track(events());
}

/** One `visit` per page load, with the site it comes from (only its name) or `direct`. */
export function trackVisit(): void {
  trackOnce('visit', () => [{ type: 'visit', detail: visitSource(window.location.search, document.referrer, window.location.host) }]);
}
