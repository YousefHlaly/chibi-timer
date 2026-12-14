/** What's left of [a, b] once every [c, d] is taken out. */
export function uncovered(a, b, covers) {
  let parts = [[a, b]];
  for (const [c, d] of covers) parts = parts.flatMap(([p, q]) => (d <= p || c >= q ? [[p, q]] : [[p, c], [d, q]].filter(([x, y]) => y > x)));
  return parts;
}
