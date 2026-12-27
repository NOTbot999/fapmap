// What is saved while the page closes. The browser still sends it then only with "keepalive", at most 64 KiB for all such
// requests of the page together, and refuses the one that is over: so they are counted here, and one that has no room any
// more goes as an ordinary request (it usually still arrives, but nothing promises it). The first one asked gets the room:
// the drawing listens to "pagehide" with {capture: true}, so it goes before the state and the tracks.
//
// Contract: sendLeaving(url, method, doc) -> the promise of fetch()

const MAX = 60000;                            // bytes, a little under the browser's limit
let going = 0;

export function sendLeaving(url, method, doc) {
  const body = JSON.stringify(doc), size = new Blob([body]).size, keepalive = going + size < MAX;
  if (keepalive) going += size;
  return fetch(url, { method, body, keepalive, headers: { "X-FAP": "1", "Content-Type": "application/json" } })
    .finally(() => { if (keepalive) going -= size; });
}
