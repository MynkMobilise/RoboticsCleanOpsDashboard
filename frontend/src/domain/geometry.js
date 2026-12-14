// Floor-map geometry. Map coordinates are in metres on a 60 x 36 grid.
// TODO(BRD open question): confirm Keenon's positionX/positionY origin and the floor-plan scale.

/** Boustrophedon (lawn-mower) cleaning position inside a zone for progress t in [0,1]. */
export function cleanPos(z, t) {
  const rows = Math.max(2, Math.floor((z.h - 2.4) / 1.6) + 1);
  const u = Math.min(0.9999, Math.max(0, t)) * rows, ri = Math.floor(u), f = u - ri, x0 = z.x + 1.3, x1 = z.x + z.w - 1.3;
  return { x: ri % 2 ? x1 - (x1 - x0) * f : x0 + (x1 - x0) * f, y: z.y + 1.3 + ((z.h - 2.6) * ri) / (rows - 1), ri, rows, x0, x1 };
}

/** SVG polyline points for the path already cleaned. */
export function trailPts(z, t) {
  const p = cleanPos(z, t), pts = [];
  for (let i = 0; i < p.ri; i++) {
    const y = z.y + 1.3 + ((z.h - 2.6) * i) / (p.rows - 1);
    pts.push(i % 2 ? [p.x1, y] : [p.x0, y], i % 2 ? [p.x0, y] : [p.x1, y]);
  }
  pts.push(p.ri % 2 ? [p.x1, p.y] : [p.x0, p.y], [p.x, p.y]);
  return pts.map((a) => a[0].toFixed(1) + ',' + a[1].toFixed(1)).join(' ');
}

export const dockPos = (f, slot) => ({ x: f.dock.x - slot * 2.8, y: f.dock.y });
