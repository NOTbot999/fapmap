// Talking to the app server. Every write carries the X-FAP header (the server refuses writes without it).
//
// Contract:
//   api.get(path, {signal}) -> parsed JSON; throws ApiError {status, message} on an error answer; signal: stops the question
//   api.put(path, value)   -> parsed JSON
//   api.del(path)          -> parsed JSON
//   api.post(path, value, {signal})  -> parsed JSON
//   api.bg(path, {priority, group, signal}) -> parsed JSON of a background GET through the shared queue
//                          (web/shared/net.js: at most a few at once, "202 pending" asked again); for data the
//                          page loads by itself (markers, first aid), never for what a click waits for

import { bgFetch } from "./net.js";

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(method, path, value, bgOpts, signal) {
  const opts = { method, headers: {} };
  if (signal) opts.signal = signal;
  if (method !== "GET") opts.headers["X-FAP"] = "1";
  if (value !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(value);
  }
  const r = bgOpts ? await bgFetch(path, bgOpts) : await fetch(path, opts);
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text.slice(0, 200) }; }
  if (!r.ok) throw new ApiError(r.status, (data && data.error) || r.statusText);
  if (r.status === 202 && data?.pending) throw new ApiError(202, "still being fetched, try again later");
  return data;
}

export const api = {
  get: (path, { signal } = {}) => call("GET", path, undefined, undefined, signal),
  put: (path, value) => call("PUT", path, value),
  post: (path, value, { signal } = {}) => call("POST", path, value, undefined, signal),
  del: (path) => call("DELETE", path),
  bg: (path, opts = {}) => call("GET", path, undefined, opts),
};
export default api;
