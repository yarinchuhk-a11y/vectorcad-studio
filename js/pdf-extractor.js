/**
 * pdf-extractor.js
 * Handles multi-page PDF loading via PDF.js:
 * 1. Direct Vector Extraction from PDF operator lists (lines, rectangles, curves, closed paths)
 * 2. Direct Text Extraction (position, font height, rotation -> DXF TEXT entities)
 * 3. High-DPI Raster Rendering for scanned PDFs and visual underlay
 */

window.CADPdfExtractor = (function () {
  'use strict';

  const PDFJS_CDN_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  function ensurePdfJs() {
    if (!window.pdfjsLib) {
      throw new Error(
        'PDF.js library did not load. Check your internet connection or use JPG/PNG images (which work 100% offline).'
      );
    }
    if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      // On http(s), use CDN worker; on file://, disable worker to avoid browser CORS restrictions
      if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_CDN_WORKER;
      }
    }
    return window.pdfjsLib;
  }

  /**
   * Load a PDF File or ArrayBuffer into a PDFDocumentProxy
   */
  async function loadPdfDocument(arrayBuffer) {
    const pdfjs = ensurePdfJs();
    const isFileProtocol = window.location.protocol === 'file:';
    const loadingTask = pdfjs.getDocument({
      data: arrayBuffer,
      disableWorker: isFileProtocol,
      cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
      cMapPacked: true
    });
    return await loadingTask.promise;
  }

  /**
   * Multiply two 2D affine matrices [a, b, c, d, e, f]
   */
  function mulMat(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function applyMat(m, x, y) {
    return {
      x: m[0] * x + m[2] * y + m[4],
      y: m[1] * x + m[3] * y + m[5]
    };
  }

  /**
   * Render a PDF page onto a new canvas at the given scale (e.g. 2.0 = 144 DPI, 3.0 = 216 DPI)
   */
  async function renderPageToCanvas(pdfDoc, pageNumber, renderScale) {
    const page = await pdfDoc.getPage(pageNumber);
    const scale = renderScale || 2.0;
    const viewport = page.getViewport({ scale });

    // Cap extreme canvas sizes so browser memory & thinning stay snappy
    const maxDim = 2600;
    let effectiveScale = scale;
    if (viewport.width > maxDim || viewport.height > maxDim) {
      effectiveScale = scale * Math.min(maxDim / viewport.width, maxDim / viewport.height);
    }
    const finalViewport = page.getViewport({ scale: effectiveScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(finalViewport.width));
    canvas.height = Math.max(1, Math.round(finalViewport.height));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: finalViewport }).promise;

    return {
      page,
      canvas,
      viewport: finalViewport,
      width: canvas.width,
      height: canvas.height,
      effectiveScale
    };
  }

  /**
   * Extract native vector paths and text directly from a PDF page's operator list.
   * Coordinates are transformed into the exact same pixel space as `viewport`.
   */
  async function extractVectorsFromPage(page, viewport, options) {
    const pdfjs = ensurePdfJs();
    const OPS = pdfjs.OPS;
    const G = window.CADGeometry;
    const opts = Object.assign({
      curveSegments: 12,
      minLength: 1.0,
      includeText: true,
      skipPageBorderFill: true
    }, options || {});

    const opList = await page.getOperatorList();
    const polylines = [];

    // Matrix stack starts with the PDF viewport transform (PDF user space -> canvas pixel space)
    let ctm = viewport.transform.slice();
    const stack = [];

    // Pending subpaths accumulated before a paint (stroke/fill) or discard (clip/endPath) op
    let pendingSubpaths = [];
    let currentSubpath = null;
    let currentPt = { x: 0, y: 0 };

    function pushSubpath(closed) {
      if (currentSubpath && currentSubpath.points.length >= 2) {
        currentSubpath.closed = closed;
        pendingSubpaths.push(currentSubpath);
      }
      currentSubpath = null;
    }

    function handlePathOp(op, coords, offset) {
      if (op === OPS.moveTo) {
        pushSubpath(false);
        const p = applyMat(ctm, coords[offset], coords[offset + 1]);
        currentSubpath = { points: [p], closed: false };
        currentPt = { x: coords[offset], y: coords[offset + 1] };
        return 2;
      }
      if (op === OPS.lineTo) {
        const p = applyMat(ctm, coords[offset], coords[offset + 1]);
        if (!currentSubpath) currentSubpath = { points: [p], closed: false };
        else currentSubpath.points.push(p);
        currentPt = { x: coords[offset], y: coords[offset + 1] };
        return 2;
      }
      if (op === OPS.curveTo) {
        const p0 = applyMat(ctm, currentPt.x, currentPt.y);
        const p1 = applyMat(ctm, coords[offset], coords[offset + 1]);
        const p2 = applyMat(ctm, coords[offset + 2], coords[offset + 3]);
        const p3 = applyMat(ctm, coords[offset + 4], coords[offset + 5]);
        if (!currentSubpath) currentSubpath = { points: [p0], closed: false };
        const sampled = G.sampleCubicBezier(p0, p1, p2, p3, opts.curveSegments);
        for (const sp of sampled) currentSubpath.points.push(sp);
        currentPt = { x: coords[offset + 4], y: coords[offset + 5] };
        return 6;
      }
      if (op === OPS.curveTo2) {
        // Initial control point equals current point
        const p0 = applyMat(ctm, currentPt.x, currentPt.y);
        const p2 = applyMat(ctm, coords[offset], coords[offset + 1]);
        const p3 = applyMat(ctm, coords[offset + 2], coords[offset + 3]);
        if (!currentSubpath) currentSubpath = { points: [p0], closed: false };
        const sampled = G.sampleCubicBezier(p0, p0, p2, p3, opts.curveSegments);
        for (const sp of sampled) currentSubpath.points.push(sp);
        currentPt = { x: coords[offset + 2], y: coords[offset + 3] };
        return 4;
      }
      if (op === OPS.curveTo3) {
        // Final control point equals final point
        const p0 = applyMat(ctm, currentPt.x, currentPt.y);
        const p1 = applyMat(ctm, coords[offset], coords[offset + 1]);
        const p3 = applyMat(ctm, coords[offset + 2], coords[offset + 3]);
        if (!currentSubpath) currentSubpath = { points: [p0], closed: false };
        const sampled = G.sampleCubicBezier(p0, p1, p3, p3, opts.curveSegments);
        for (const sp of sampled) currentSubpath.points.push(sp);
        currentPt = { x: coords[offset + 2], y: coords[offset + 3] };
        return 4;
      }
      if (op === OPS.closePath) {
        pushSubpath(true);
        return 0;
      }
      if (op === OPS.rectangle) {
        pushSubpath(false);
        const x = coords[offset];
        const y = coords[offset + 1];
        const w = coords[offset + 2];
        const h = coords[offset + 3];
        const pts = [
          applyMat(ctm, x, y),
          applyMat(ctm, x + w, y),
          applyMat(ctm, x + w, y + h),
          applyMat(ctm, x, y + h)
        ];
        pendingSubpaths.push({ points: pts, closed: true });
        currentPt = { x, y };
        return 4;
      }
      return 0;
    }

    function commitPending(layerName, forceClose) {
      pushSubpath(forceClose);
      for (const sp of pendingSubpaths) {
        const closed = sp.closed || forceClose;
        const len = G.polylineLength(sp.points, closed);
        if (len < opts.minLength) continue;

        // Skip full-page white background fill rectangles
        if (opts.skipPageBorderFill && layerName === 'PDF_FILLS' && sp.points.length === 4 && closed) {
          const b = G.computeBounds({ polylines: [sp], texts: [] });
          if (b.width >= viewport.width * 0.96 && b.height >= viewport.height * 0.96) {
            continue;
          }
        }

        polylines.push({
          layer: layerName,
          closed,
          points: sp.points
        });
      }
      pendingSubpaths = [];
      currentSubpath = null;
    }

    function discardPending() {
      pendingSubpaths = [];
      currentSubpath = null;
    }

    let rasterImageCount = 0;

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push(ctm.slice());
      } else if (fn === OPS.restore) {
        if (stack.length > 0) ctm = stack.pop();
      } else if (fn === OPS.transform) {
        ctm = mulMat(ctm, args);
      } else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(ctm.slice());
        if (args && Array.isArray(args[0]) && args[0].length === 6) {
          ctm = mulMat(ctm, args[0]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        if (stack.length > 0) ctm = stack.pop();
      } else if (fn === OPS.constructPath) {
        const subOps = args[0] || [];
        const coords = args[1] || [];
        let coordIdx = 0;
        for (let j = 0; j < subOps.length; j++) {
          coordIdx += handlePathOp(subOps[j], coords, coordIdx);
        }
      } else if (
        fn === OPS.moveTo || fn === OPS.lineTo ||
        fn === OPS.curveTo || fn === OPS.curveTo2 || fn === OPS.curveTo3 ||
        fn === OPS.closePath || fn === OPS.rectangle
      ) {
        handlePathOp(fn, args || [], 0);
      } else if (fn === OPS.stroke) {
        commitPending('PDF_VECTORS', false);
      } else if (fn === OPS.closeStroke) {
        commitPending('PDF_VECTORS', true);
      } else if (fn === OPS.fill || fn === OPS.eoFill) {
        commitPending('PDF_FILLS', true);
      } else if (fn === OPS.fillStroke || fn === OPS.eoFillStroke) {
        commitPending('PDF_VECTORS', false);
      } else if (fn === OPS.closeFillStroke || fn === OPS.closeEOFillStroke) {
        commitPending('PDF_VECTORS', true);
      } else if (fn === OPS.clip || fn === OPS.eoClip || fn === OPS.endPath) {
        discardPending();
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageXObjectRepeat ||
        fn === OPS.paintJpegXObject
      ) {
        rasterImageCount++;
      }
    }

    // Extract native text items for DXF TEXT entities
    const texts = [];
    if (opts.includeText) {
      try {
        const textContent = await page.getTextContent();
        for (const item of textContent.items) {
          const str = (item.str || '').trim();
          if (!str) continue;
          const tx = mulMat(viewport.transform, item.transform);
          const x = tx[4];
          const y = tx[5];
          const fontHeight = Math.max(4, Math.hypot(tx[2], tx[3]));
          // Rotation angle in screen coordinates (will be converted to CAD CCW degrees in DXF exporter)
          const angleRad = Math.atan2(tx[1], tx[0]);
          const angleDeg = (angleRad * 180) / Math.PI;
          texts.push({
            text: str,
            x,
            y,
            height: fontHeight,
            rotation: angleDeg,
            layer: 'TEXT'
          });
        }
      } catch (err) {
        console.warn('PDF text extraction warning:', err);
      }
    }

    let segmentCount = 0;
    for (const pl of polylines) {
      segmentCount += pl.closed ? pl.points.length : Math.max(0, pl.points.length - 1);
    }

    // Heuristic: distinguish true Vector PDFs from Scanned or Annotated Hybrid PDFs.
    // Many engineering PDFs are scanned/raster blueprints with a few PDF review markups on top.
    const isVectorPdf = rasterImageCount === 0
      ? polylines.length >= 2
      : polylines.length >= 50;
    const isHybridPdf = rasterImageCount > 0 && !isVectorPdf && (polylines.length > 0 || texts.length > 0);

    return {
      polylines,
      texts,
      width: viewport.width,
      height: viewport.height,
      isVectorPdf,
      isHybridPdf,
      rasterImageCount,
      stats: {
        polylineCount: polylines.length,
        segmentCount,
        textCount: texts.length
      }
    };
  }

  /**
   * Render a lightweight thumbnail image data URL for a PDF page
   */
  async function renderThumbnail(pdfDoc, pageNumber, maxWidth) {
    const page = await pdfDoc.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const targetW = maxWidth || 128;
    const scale = Math.min(targetW / baseViewport.width, (targetW * 1.4) / baseViewport.height);
    const viewport = page.getViewport({ scale: Math.max(0.08, scale) });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  }

  /**
   * Parse user page selection strings like "1, 3-5, 8" into sorted unique 1-based page numbers
   */
  function parsePageSelection(expr, totalPages) {
    const pages = new Set();
    const parts = String(expr || '').split(',');
    for (const raw of parts) {
      const token = raw.trim();
      if (!token) continue;
      const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        let a = parseInt(rangeMatch[1], 10);
        let b = parseInt(rangeMatch[2], 10);
        if (a > b) [a, b] = [b, a];
        for (let p = Math.max(1, a); p <= Math.min(totalPages, b); p++) {
          pages.add(p);
        }
      } else if (/^\d+$/.test(token)) {
        const p = parseInt(token, 10);
        if (p >= 1 && p <= totalPages) pages.add(p);
      }
    }
    return Array.from(pages).sort((a, b) => a - b);
  }

  return {
    loadPdfDocument,
    renderPageToCanvas,
    renderThumbnail,
    parsePageSelection,
    extractVectorsFromPage
  };
})();
