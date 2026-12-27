// Shortest ways in a network of links (pure, tested in node). Used by Druga prestolnica (the main roads of the country) and Ena cesta manj (the roads around a click).
//
// Contract:
//   network(count, links) -> G            links = [a, b, cost, a, b, cost …] (numbers one after another); every link goes one way only
//   reach(G, from, {closed: Set(link number), limit = Infinity}) -> {cost: Float64Array (Infinity = no way), by: Int32Array (the link one came by, −1)}
//        from = a node, or [[node, cost at the start] …]
//   wayTo(G, r, node) -> [node …] from the start to the node | null
export function network(count, links) {
  const n = links.length / 3, first = new Int32Array(count + 1), order = new Int32Array(n);
  for (let i = 0; i < n; i++) first[links[3 * i] + 1]++;
  for (let i = 0; i < count; i++) first[i + 1] += first[i];
  const at = first.slice();
  for (let i = 0; i < n; i++) order[at[links[3 * i]]++] = i;
  return { count, links, first, order };
}
export function reach(G, from, { closed = null, limit = Infinity } = {}) {
  const cost = new Float64Array(G.count).fill(Infinity), by = new Int32Array(G.count).fill(-1), heap = [];
  const push = (c, v) => { let i = heap.length; heap.push([c, v]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= c) break; heap[i] = heap[p]; i = p; } heap[i] = [c, v]; };
  const pop = () => {
    const top = heap[0], x = heap.pop();
    if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= x[0]) break; heap[i] = heap[k]; i = k; } heap[i] = x; }
    return top;
  };
  for (const [v, c] of Array.isArray(from) ? from : [[from, 0]]) if (c < cost[v]) { cost[v] = c; push(c, v); }
  while (heap.length) {
    const [c, v] = pop();
    if (c > cost[v]) continue;
    if (c > limit) break;
    for (let k = G.first[v]; k < G.first[v + 1]; k++) {
      const i = G.order[k];
      if (closed?.has(i)) continue;
      const w = G.links[3 * i + 1], d = c + G.links[3 * i + 2];
      if (d < cost[w]) { cost[w] = d; by[w] = i; push(d, w); }
    }
  }
  return { cost, by };
}
export function wayTo(G, r, node) {
  if (!Number.isFinite(r.cost[node])) return null;
  const out = [node];
  while (r.by[node] >= 0) { node = G.links[3 * r.by[node]]; out.push(node); }
  return out.reverse();
}
