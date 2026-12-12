/**
 * geometry.js
 * Pure geometric algorithms for CAD vectorization:
 * - Ramer-Douglas-Peucker simplification
 * - Collinear segment merging
 * - Orthogonal / 45-degree angle snapping
 * - Polyline stitching & filtering
 * - Bounding box & real-world scaling
 */

window.CADGeometry = (function () {
  'use strict';

  function distSq(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  }

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pointToSegmentDistSq(p, v, w) {
    const l2 = distSq(v, w);
    if (l2 === 0) return distSq(p, v);
    let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
    t = Math.max(0, Math.min(1, t));
    const projX = v.x + t * (w.x - v.x);
    const projY = v.y + t * (w.y - v.y);
    const dx = p.x - projX;
    const dy = p.y - projY;
    return dx * dx + dy * dy;
  }

  /**
   * Iterative Ramer-Douglas-Peucker polyline simplification
   */
  function simplifyRDP(points, epsilon) {
    if (!points || points.length <= 2 || epsilon <= 0) return points ? points.slice() : [];
    const epsSq = epsilon * epsilon;
    const n = points.length;
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;

    const stack = [[0, n - 1]];
    while (stack.length > 0) {
      const [start, end] = stack.pop();
      let maxDistSq = 0;
      let maxIdx = -1;

      const a = points[start];
      const b = points[end];

      for (let i = start + 1; i < end; i++) {
        const dSq = pointToSegmentDistSq(points[i], a, b);
        if (dSq > maxDistSq) {
          maxDistSq = dSq;
          maxIdx = i;
        }
      }

      if (maxDistSq > epsSq && maxIdx !== -1) {
        keep[maxIdx] = 1;
        stack.push([start, maxIdx], [maxIdx, end]);
      }
    }

    const result = [];
    for (let i = 0; i < n; i++) {
      if (keep[i]) result.push(points[i]);
    }
    return result;
  }

  /**
   * Closed-loop RDP simplification: splits at the two farthest points so the seam doesn't create an artifact.
   */
  function simplifyClosedRDP(points, epsilon) {
    if (!points || points.length <= 3 || epsilon <= 0) return points ? points.slice() : [];
    let p0 = 0;
    let maxD = -1;
    for (let i = 1; i < points.length; i++) {
      const d = distSq(points[0], points[i]);
      if (d > maxD) {
        maxD = d;
        p0 = i;
      }
    }
    // Split into two open chains: 0..p0 and p0..0
    const chain1 = points.slice(0, p0 + 1);
    const chain2 = points.slice(p0).concat([points[0]]);
    const s1 = simplifyRDP(chain1, epsilon);
    const s2 = simplifyRDP(chain2, epsilon);
    // Combine without duplicate join points
    const combined = s1.slice(0, -1).concat(s2.slice(0, -1));
    return combined.length >= 3 ? combined : points.slice();
  }

  /**
   * Compute total arc length of a polyline
   */
  function polylineLength(points, closed) {
    if (!points || points.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += dist(points[i - 1], points[i]);
    }
    if (closed && points.length > 2) {
      total += dist(points[points.length - 1], points[0]);
    }
    return total;
  }

  /**
   * Snap near-horizontal, near-vertical, and optionally near-45° segments cleanly
   * Useful for architectural floor plans and orthogonal CAD sketches.
   */
  function snapOrtho(points, closed, angleTolDeg, include45) {
    if (!points || points.length < 2 || angleTolDeg <= 0) return points;
    const pts = points.map(p => ({ x: p.x, y: p.y }));
    const stepDeg = include45 ? 45 : 90;
    const tolRad = (angleTolDeg * Math.PI) / 180;
    const stepRad = (stepDeg * Math.PI) / 180;

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;

      const angle = Math.atan2(dy, dx);
      const snappedAngle = Math.round(angle / stepRad) * stepRad;
      let diff = Math.abs(angle - snappedAngle);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;

      if (diff <= tolRad) {
        // Snap endpoint along snappedAngle while preserving segment length
        const deg = Math.round((snappedAngle * 180) / Math.PI);
        const normDeg = ((deg % 180) + 180) % 180;
        if (normDeg === 0) {
          curr.y = prev.y;
        } else if (normDeg === 90) {
          curr.x = prev.x;
        } else {
          curr.x = prev.x + len * Math.cos(snappedAngle);
          curr.y = prev.y + len * Math.sin(snappedAngle);
        }
      }
    }

    // Re-close if needed
    if (closed && pts.length > 2) {
      const last = pts[pts.length - 1];
      const first = pts[0];
      const dx = first.x - last.x;
      const dy = first.y - last.y;
      if (Math.abs(dx) < 2 && Math.abs(dy) > 2) last.x = first.x;
      if (Math.abs(dy) < 2 && Math.abs(dx) > 2) last.y = first.y;
    }

    return removeCollinear(pts, closed, 0.25);
  }

  /**
   * Remove redundant collinear points along straight lines
   */
  function removeCollinear(points, closed, tolPx) {
    if (!points || points.length <= 2) return points;
    const tolSq = (tolPx || 0.2) * (tolPx || 0.2);
    const out = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const prev = out[out.length - 1];
      const curr = points[i];
      const next = points[i + 1];
      if (pointToSegmentDistSq(curr, prev, next) > tolSq) {
        out.push(curr);
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  /**
   * Stitch open polylines whose endpoints are very close into longer continuous polylines.
   * Reduces entity fragmentation in AutoCAD.
   */
  function stitchPolylines(polylines, tolerance) {
    if (!polylines || polylines.length === 0) return [];
    const tolSq = tolerance * tolerance;
    const open = [];
    const result = [];

    for (const pl of polylines) {
      if (pl.closed || pl.points.length < 2) {
        result.push(pl);
      } else {
        open.push({
          layer: pl.layer,
          closed: false,
          points: pl.points.slice()
        });
      }
    }

    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < open.length; i++) {
        const a = open[i];
        if (!a) continue;
        for (let j = i + 1; j < open.length; j++) {
          const b = open[j];
          if (!b || a.layer !== b.layer) continue;

          const aStart = a.points[0];
          const aEnd = a.points[a.points.length - 1];
          const bStart = b.points[0];
          const bEnd = b.points[b.points.length - 1];

          if (distSq(aEnd, bStart) <= tolSq) {
            a.points = a.points.concat(b.points.slice(1));
            open[j] = null;
            merged = true;
          } else if (distSq(aEnd, bEnd) <= tolSq) {
            a.points = a.points.concat(b.points.slice(0, -1).reverse());
            open[j] = null;
            merged = true;
          } else if (distSq(aStart, bEnd) <= tolSq) {
            a.points = b.points.concat(a.points.slice(1));
            open[j] = null;
            merged = true;
          } else if (distSq(aStart, bStart) <= tolSq) {
            a.points = b.points.slice(1).reverse().concat(a.points);
            open[j] = null;
            merged = true;
          }
        }
      }
    }

    for (const pl of open) {
      if (!pl) continue;
      // Check if endpoints now meet to form a closed loop
      if (pl.points.length >= 4 && distSq(pl.points[0], pl.points[pl.points.length - 1]) <= tolSq) {
        pl.points.pop();
        pl.closed = true;
      }
      result.push(pl);
    }

    return result;
  }

  /**
   * Compute bounding box across all entities (polylines + texts)
   */
  function computeBounds(entities) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const polylines = entities.polylines || [];
    const texts = entities.texts || [];

    for (const pl of polylines) {
      for (const p of pl.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    for (const t of texts) {
      if (t.x < minX) minX = t.x;
      if (t.y < minY) minY = t.y;
      if (t.x > maxX) maxX = t.x;
      if (t.y > maxY) maxY = t.y;
    }

    if (!isFinite(minX)) {
      return { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
    }
    return {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1e-6, maxX - minX),
      height: Math.max(1e-6, maxY - minY)
    };
  }

  /**
   * Discretize a cubic Bezier curve into line segments using adaptive flatness
   */
  function sampleCubicBezier(p0, p1, p2, p3, segments) {
    const n = Math.max(4, segments || 12);
    const pts = [];
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const x = mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x;
      const y = mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y;
      pts.push({ x, y });
    }
    return pts;
  }

  return {
    dist,
    distSq,
    simplifyRDP,
    simplifyClosedRDP,
    polylineLength,
    snapOrtho,
    removeCollinear,
    stitchPolylines,
    computeBounds,
    sampleCubicBezier
  };
})();
