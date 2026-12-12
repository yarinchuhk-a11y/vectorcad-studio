/**
 * raster-tracer.js
 * In-browser Raster-to-Vector CAD Conversion Engine
 * Supports:
 * 1. Centerline Tracing (Zhang-Suen Skeletonization + Junction-Aware Graph Tracing)
 *    -> Ideal for CAD line drawings, floor plans, wiring diagrams, blueprints
 * 2. Contour / Outline Tracing (Marching Squares + Chain Stitching)
 *    -> Ideal for filled shapes, logos, silhouettes, thick structural walls
 * 3. Edge Detection Tracing (Sobel Gradient + Thinning)
 *    -> Ideal for photographs, shaded renders, low-contrast scans
 */

window.CADRasterTracer = (function () {
  'use strict';

  /**
   * Convert RGBA ImageData to grayscale Uint8Array (0..255)
   */
  function toGrayscale(imageData) {
    const { data, width, height } = imageData;
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const a = data[i + 3] / 255;
      // Composite transparent pixels over white
      const r = data[i] * a + 255 * (1 - a);
      const g = data[i + 1] * a + 255 * (1 - a);
      const b = data[i + 2] * a + 255 * (1 - a);
      gray[p] = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
    }
    return gray;
  }

  /**
   * Otsu's method for automatic optimal threshold
   */
  function computeOtsuThreshold(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

    const total = gray.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];

    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let bestT = 128;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;

      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const diff = mB - mF;
      const betweenVar = wB * wF * diff * diff;
      if (betweenVar > maxVar) {
        maxVar = betweenVar;
        bestT = t;
      }
    }
    return bestT;
  }

  /**
   * Threshold grayscale to binary Uint8Array (1 = foreground/ink, 0 = background)
   */
  function binarize(gray, threshold, invert) {
    const bin = new Uint8Array(gray.length);
    if (invert) {
      for (let i = 0; i < gray.length; i++) {
        bin[i] = gray[i] >= threshold ? 1 : 0;
      }
    } else {
      for (let i = 0; i < gray.length; i++) {
        bin[i] = gray[i] <= threshold ? 1 : 0;
      }
    }
    return bin;
  }

  /**
   * Sobel edge magnitude map -> binarized edge mask
   */
  function sobelEdges(gray, width, height, threshold) {
    const bin = new Uint8Array(width * height);
    const edgeThresh = Math.max(15, 255 - threshold); // higher threshold slider = more sensitive
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        const tl = gray[idx - width - 1];
        const tc = gray[idx - width];
        const tr = gray[idx - width + 1];
        const ml = gray[idx - 1];
        const mr = gray[idx + 1];
        const bl = gray[idx + width - 1];
        const bc = gray[idx + width];
        const br = gray[idx + width + 1];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.sqrt(gx * gx + gy * gy) * 0.25;
        if (mag >= edgeThresh * 0.45) {
          bin[idx] = 1;
        }
      }
    }
    return bin;
  }

  /**
   * Remove isolated speckle pixels (despeckle pass)
   */
  function despeckle(bin, width, height, passes) {
    if (passes <= 0) return bin;
    const out = new Uint8Array(bin);
    for (let pass = 0; pass < passes; pass++) {
      const src = pass === 0 ? bin : new Uint8Array(out);
      for (let y = 1; y < height - 1; y++) {
        const row = y * width;
        for (let x = 1; x < width - 1; x++) {
          const idx = row + x;
          if (src[idx] === 1) {
            const neighbors =
              src[idx - width - 1] + src[idx - width] + src[idx - width + 1] +
              src[idx - 1] + src[idx + 1] +
              src[idx + width - 1] + src[idx + width] + src[idx + width + 1];
            if (neighbors <= 1) out[idx] = 0;
          }
        }
      }
    }
    return out;
  }

  /**
   * Zhang-Suen Iterative Thinning (Skeletonization)
   * Reduces arbitrary stroke widths down to 1-pixel topological centerlines.
   */
  function zhangSuenThinning(bin, width, height) {
    const img = new Uint8Array(bin);
    // Clear 1px border to avoid bounds checks inside inner loop
    for (let x = 0; x < width; x++) {
      img[x] = 0;
      img[(height - 1) * width + x] = 0;
    }
    for (let y = 0; y < height; y++) {
      img[y * width] = 0;
      img[y * width + width - 1] = 0;
    }

    const toRemove = new Int32Array(width * height);
    let changed = true;
    let iter = 0;
    const maxIter = 80;

    while (changed && iter < maxIter) {
      changed = false;
      iter++;

      for (let step = 0; step < 2; step++) {
        let removeCount = 0;

        for (let y = 1; y < height - 1; y++) {
          const row = y * width;
          for (let x = 1; x < width - 1; x++) {
            const idx = row + x;
            if (img[idx] === 0) continue;

            const p2 = img[idx - width];
            const p3 = img[idx - width + 1];
            const p4 = img[idx + 1];
            const p5 = img[idx + width + 1];
            const p6 = img[idx + width];
            const p7 = img[idx + width - 1];
            const p8 = img[idx - 1];
            const p9 = img[idx - width - 1];

            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;

            // Count 0 -> 1 transitions in clockwise ring p2..p9..p2
            let A = 0;
            if (p2 === 0 && p3 === 1) A++;
            if (p3 === 0 && p4 === 1) A++;
            if (p4 === 0 && p5 === 1) A++;
            if (p5 === 0 && p6 === 1) A++;
            if (p6 === 0 && p7 === 1) A++;
            if (p7 === 0 && p8 === 1) A++;
            if (p8 === 0 && p9 === 1) A++;
            if (p9 === 0 && p2 === 1) A++;
            if (A !== 1) continue;

            if (step === 0) {
              if (p2 * p4 * p6 !== 0) continue;
              if (p4 * p6 * p8 !== 0) continue;
            } else {
              if (p2 * p4 * p8 !== 0) continue;
              if (p2 * p6 * p8 !== 0) continue;
            }

            toRemove[removeCount++] = idx;
          }
        }

        if (removeCount > 0) {
          changed = true;
          for (let i = 0; i < removeCount; i++) {
            img[toRemove[i]] = 0;
          }
        }
      }
    }

    return img;
  }

  /**
   * Trace a 1-pixel skeleton into clean polylines.
   * Respects endpoints & junctions (degree != 2) so T-junctions and crosses split cleanly.
   */
  function traceSkeleton(skel, width, height) {
    const dirs = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [1, -1], [-1, 1], [1, 1]
    ];

    // Compute 8-connected neighbor count for every skeleton pixel
    const deg = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (!skel[idx]) continue;
        let c = 0;
        for (let d = 0; d < 8; d++) {
          if (skel[idx + dirs[d][1] * width + dirs[d][0]]) c++;
        }
        deg[idx] = c;
      }
    }

    // Track visited edges via a Set of packed edge keys (minIdx * N + maxIdx)
    const visitedEdges = new Set();
    const N = width * height;
    const edgeKey = (a, b) => (a < b ? a * N + b : b * N + a);

    const polylines = [];

    function walkChain(startIdx, nextIdx) {
      const pts = [
        { x: startIdx % width, y: (startIdx / width) | 0 },
        { x: nextIdx % width, y: (nextIdx / width) | 0 }
      ];
      visitedEdges.add(edgeKey(startIdx, nextIdx));

      let prev = startIdx;
      let curr = nextIdx;

      while (true) {
        if (deg[curr] !== 2) break; // Reached endpoint or junction

        const cx = curr % width;
        const cy = (curr / width) | 0;
        let foundNext = -1;

        for (let d = 0; d < 8; d++) {
          const nx = cx + dirs[d][0];
          const ny = cy + dirs[d][1];
          const nIdx = ny * width + nx;
          if (!skel[nIdx] || nIdx === prev) continue;
          const ek = edgeKey(curr, nIdx);
          if (!visitedEdges.has(ek)) {
            foundNext = nIdx;
            break;
          }
        }

        if (foundNext === -1) break;
        visitedEdges.add(edgeKey(curr, foundNext));
        pts.push({ x: foundNext % width, y: (foundNext / width) | 0 });
        prev = curr;
        curr = foundNext;
        if (curr === startIdx) break; // Closed loop
      }

      const closed = curr === startIdx && pts.length >= 4;
      if (closed) pts.pop();
      return { points: pts, closed, layer: 'CENTERLINES' };
    }

    // Pass 1: Start from all endpoints (deg === 1) and junctions (deg >= 3)
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (!skel[idx] || deg[idx] === 2 || deg[idx] === 0) continue;

        for (let d = 0; d < 8; d++) {
          const nIdx = idx + dirs[d][1] * width + dirs[d][0];
          if (!skel[nIdx]) continue;
          if (!visitedEdges.has(edgeKey(idx, nIdx))) {
            polylines.push(walkChain(idx, nIdx));
          }
        }
      }
    }

    // Pass 2: Pick up pure closed loops (every pixel has deg === 2)
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (!skel[idx] || deg[idx] !== 2) continue;

        for (let d = 0; d < 8; d++) {
          const nIdx = idx + dirs[d][1] * width + dirs[d][0];
          if (!skel[nIdx]) continue;
          if (!visitedEdges.has(edgeKey(idx, nIdx))) {
            polylines.push(walkChain(idx, nIdx));
            break;
          }
        }
      }
    }

    return polylines;
  }

  /**
   * Marching Squares Contour Extraction
   * Extracts sub-pixel smooth boundaries around foreground regions and stitches them into closed polylines.
   */
  function traceContoursMarchingSquares(bin, width, height) {
    // Each cell (x, y) has 4 corners: tl=(x,y), tr=(x+1,y), br=(x+1,y+1), bl=(x,y+1)
    // Edge midpoints encoded as integer half-pixel coordinates (2*x, 2*y) to allow exact O(1) hash lookup
    const adj = new Map();

    function addSegment(ax, ay, bx, by) {
      const kA = ax + ',' + ay;
      const kB = bx + ',' + by;
      let listA = adj.get(kA);
      if (!listA) { listA = []; adj.set(kA, listA); }
      listA.push({ x: bx, y: by, key: kB, used: false });

      let listB = adj.get(kB);
      if (!listB) { listB = []; adj.set(kB, listB); }
      listB.push({ x: ax, y: ay, key: kA, used: false });
    }

    for (let y = 0; y < height - 1; y++) {
      const row0 = y * width;
      const row1 = (y + 1) * width;
      for (let x = 0; x < width - 1; x++) {
        const tl = bin[row0 + x];
        const tr = bin[row0 + x + 1];
        const br = bin[row1 + x + 1];
        const bl = bin[row1 + x];
        const state = (tl << 3) | (tr << 2) | (br << 1) | bl;
        if (state === 0 || state === 15) continue;

        // Half-pixel coordinates (x2) for top, right, bottom, left edges
        const tx = 2 * x + 1, ty = 2 * y;
        const rx = 2 * x + 2, ry = 2 * y + 1;
        const bx = 2 * x + 1, by = 2 * y + 2;
        const lx = 2 * x,     ly = 2 * y + 1;

        switch (state) {
          case 1:  addSegment(lx, ly, bx, by); break;
          case 2:  addSegment(bx, by, rx, ry); break;
          case 3:  addSegment(lx, ly, rx, ry); break;
          case 4:  addSegment(tx, ty, rx, ry); break;
          case 5:
            addSegment(lx, ly, tx, ty);
            addSegment(bx, by, rx, ry);
            break;
          case 6:  addSegment(tx, ty, bx, by); break;
          case 7:  addSegment(lx, ly, tx, ty); break;
          case 8:  addSegment(lx, ly, tx, ty); break;
          case 9:  addSegment(tx, ty, bx, by); break;
          case 10:
            addSegment(tx, ty, rx, ry);
            addSegment(lx, ly, bx, by);
            break;
          case 11: addSegment(tx, ty, rx, ry); break;
          case 12: addSegment(lx, ly, rx, ry); break;
          case 13: addSegment(bx, by, rx, ry); break;
          case 14: addSegment(lx, ly, bx, by); break;
        }
      }
    }

    // Walk stitched chains
    const visitedEdge = new Set();
    const polylines = [];

    for (const [startKey, neighbors] of adj.entries()) {
      for (const edge of neighbors) {
        const pairKey = startKey < edge.key ? startKey + '|' + edge.key : edge.key + '|' + startKey;
        if (visitedEdge.has(pairKey)) continue;

        visitedEdge.add(pairKey);
        const [sx, sy] = startKey.split(',').map(Number);
        const pts = [{ x: sx * 0.5, y: sy * 0.5 }, { x: edge.x * 0.5, y: edge.y * 0.5 }];

        let currKey = edge.key;
        while (currKey !== startKey) {
          const nextList = adj.get(currKey);
          if (!nextList) break;
          let moved = false;
          for (const ne of nextList) {
            const pk = currKey < ne.key ? currKey + '|' + ne.key : ne.key + '|' + currKey;
            if (!visitedEdge.has(pk)) {
              visitedEdge.add(pk);
              pts.push({ x: ne.x * 0.5, y: ne.y * 0.5 });
              currKey = ne.key;
              moved = true;
              break;
            }
          }
          if (!moved) break;
        }

        const closed = currKey === startKey && pts.length >= 4;
        if (closed) pts.pop();
        polylines.push({ points: pts, closed, layer: 'CONTOURS' });
      }
    }

    return polylines;
  }

  /**
   * Main entry point: trace an ImageData object with user options.
   * Returns { polylines, texts: [], width, height, autoThreshold, stats }
   */
  function traceImageData(imageData, options) {
    const G = window.CADGeometry;
    const opts = Object.assign({
      mode: 'centerline',       // 'centerline' | 'contour' | 'edge'
      autoThreshold: true,
      threshold: 160,
      invert: false,
      despeckle: 1,
      simplify: 1.5,            // RDP epsilon in pixels
      minLength: 6,             // Minimum polyline length in pixels
      orthoSnap: false,
      orthoAngle: 6,            // Snap tolerance in degrees
      ortho45: false,
      stitchTolerance: 2.0
    }, options || {});

    const { width, height } = imageData;
    const gray = toGrayscale(imageData);
    const otsu = computeOtsuThreshold(gray);
    const effectiveThreshold = opts.autoThreshold ? otsu : opts.threshold;

    let binary;
    if (opts.mode === 'edge') {
      binary = sobelEdges(gray, width, height, effectiveThreshold);
    } else {
      binary = binarize(gray, effectiveThreshold, opts.invert);
    }

    if (opts.despeckle > 0) {
      binary = despeckle(binary, width, height, opts.despeckle);
    }

    let rawPolylines = [];
    if (opts.mode === 'contour') {
      rawPolylines = traceContoursMarchingSquares(binary, width, height);
    } else {
      // Both 'centerline' and 'edge' benefit from Zhang-Suen thinning to single-pixel centerlines
      const skel = zhangSuenThinning(binary, width, height);
      rawPolylines = traceSkeleton(skel, width, height);
      if (opts.mode === 'edge') {
        rawPolylines.forEach(pl => { pl.layer = 'EDGES'; });
      }
    }

    // Stitch closely adjacent open endpoints (especially helpful after skeleton junctions)
    let stitched = opts.stitchTolerance > 0
      ? G.stitchPolylines(rawPolylines, opts.stitchTolerance)
      : rawPolylines;

    // Filter tiny noise fragments, simplify with RDP, optionally apply Ortho Snap
    const finalPolylines = [];
    let totalSegments = 0;

    for (const pl of stitched) {
      const len = G.polylineLength(pl.points, pl.closed);
      if (len < opts.minLength) continue;

      let pts = pl.closed
        ? G.simplifyClosedRDP(pl.points, opts.simplify)
        : G.simplifyRDP(pl.points, opts.simplify);

      if (opts.orthoSnap) {
        pts = G.snapOrtho(pts, pl.closed, opts.orthoAngle, opts.ortho45);
      }

      if (pts.length < 2 || (pl.closed && pts.length < 3)) continue;

      totalSegments += pl.closed ? pts.length : (pts.length - 1);
      finalPolylines.push({
        layer: pl.layer,
        closed: pl.closed,
        points: pts
      });
    }

    return {
      polylines: finalPolylines,
      texts: [],
      width,
      height,
      autoThreshold: otsu,
      effectiveThreshold,
      stats: {
        polylineCount: finalPolylines.length,
        segmentCount: totalSegments,
        textCount: 0
      }
    };
  }

  return {
    traceImageData,
    computeOtsuThreshold,
    toGrayscale
  };
})();
