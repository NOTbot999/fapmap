// An outside address through the app's cache, with the word whether the answer is fresh. For tools where an old answer must not look like
// today's (warnings, forecasts): the app gives a kept one with status 200 when the source is silent or »Brez povezave« is on.
//
// Contract: const get = await keptReader(ctx, api)   asks once whether the app is offline (ctx: of the map, docs/EXTENSIONS.md)
//           get.offline: bool;  await get(url, ttl s) -> {text, saved: bool, at: ms | null}   saved = kept from before, not asked now; at = when
//           the service gave this answer (it may be up to ttl s old); throws when there is none
export async function keptReader(ctx, api) {
  const offline = await api.get("/api/map/network").then((r) => !!r.offline, () => false);
  const get = async (url, ttl) => {
    const r = await ctx.bg(`/api/map/fetch?ttl=${ttl}&url=${encodeURIComponent(url)}`), how = r.headers.get("X-Cache");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return { text: await r.text(), saved: how === "stale" || (offline && how === "hit"), at: r.headers.get("X-Fetched") * 1000 || null };
  };
  get.offline = offline;
  return get;
}
