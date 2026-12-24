/**
 * Tells the server what was searched and whether an event was opened from it (`searchLogSchema`). The box filters in the browser,
 * so the server never hears it otherwise. The answer is not read: a lost one is only a missing count.
 */
export function reportSearch(id: string, text: string, results: number, openedEventId: string | null): void {
  // The server refuses a longer text.
  const body = JSON.stringify({ id, text: text.slice(0, 100), results, openedEventId });
  if (navigator.sendBeacon?.("/api/search-log", body)) return;
  fetch("/api/search-log", { method: "POST", body, keepalive: true }).catch(() => {});
}
