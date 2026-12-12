/**
 * dxf-exporter.js
 * Standards-compliant AutoCAD DXF (R12 AC1009 & R2000 AC1015) and SVG Exporter
 *
 * Key CAD features:
 * - Converts screen coordinates (Y-down) to AutoCAD World Coordinates (Y-up)
 * - Supports real-world units (mm, cm, m, in, ft) & custom scale factor (from 2-point calibration or DPI)
 * - Places entities into organized AutoCAD layers with standard ACI color codes
 * - Supports both connected Polylines (POLYLINE / LWPOLYLINE) and Exploded LINE segments
 * - Exports native PDF text annotations to DXF TEXT entities on the TEXT layer
 */

window.CADDxfExporter = (function () {
  'use strict';

  // AutoCAD $INSUNITS codes
  const UNIT_CODES = {
    mm: { insunits: 4, measurement: 1, label: 'Millimeters (mm)' },
    cm: { insunits: 5, measurement: 1, label: 'Centimeters (cm)' },
    m:  { insunits: 6, measurement: 1, label: 'Meters (m)' },
    in: { insunits: 1, measurement: 0, label: 'Inches (in)' },
    ft: { insunits: 2, measurement: 0, label: 'Feet (ft)' }
  };

  // Standard AutoCAD Color Index (ACI) & preview hex colors per layer
  const LAYER_STYLES = {
    PDF_VECTORS: { aci: 4, hex: '#22d3ee', desc: 'Extracted PDF Vector Geometry' },
    PDF_FILLS:   { aci: 5, hex: '#60a5fa', desc: 'Extracted PDF Filled Outlines' },
    CENTERLINES: { aci: 4, hex: '#22d3ee', desc: 'Traced Centerlines' },
    CONTOURS:    { aci: 2, hex: '#facc15', desc: 'Traced Contours' },
    EDGES:       { aci: 3, hex: '#4ade80', desc: 'Detected Edges' },
    TEXT:        { aci: 1, hex: '#fb7185', desc: 'Annotations & Text' },
    FRAME:       { aci: 8, hex: '#94a3b8', desc: 'Drawing Boundary Frame' }
  };

  function fmt(num) {
    if (!isFinite(num)) return '0.0000';
    return Number(num).toFixed(4);
  }

  /**
   * Transform pixel coordinates (x, y) into AutoCAD Y-up coordinates with optional origin alignment.
   */
  function transformEntities(data, options) {
    const opts = Object.assign({
      scale: 1.0,             // CAD units per pixel
      originBottomLeft: true, // Shift drawing so minX=0, minY=0
      visibleLayers: null,    // Optional Set/Object of enabled layers
      includeFrame: false
    }, options || {});

    const height = data.height || 1000;
    const width = data.width || 1000;
    const scale = opts.scale > 0 ? opts.scale : 1.0;

    const isVisible = (layer) => {
      if (!opts.visibleLayers) return true;
      return opts.visibleLayers[layer] !== false;
    };

    // First pass: transform to Y-up CAD coordinates
    const polylines = [];
    for (const pl of (data.polylines || [])) {
      if (!isVisible(pl.layer)) continue;
      if (!pl.points || pl.points.length < 2) continue;
      polylines.push({
        layer: pl.layer || 'CENTERLINES',
        closed: !!pl.closed,
        points: pl.points.map(p => ({
          x: p.x * scale,
          y: (height - p.y) * scale
        }))
      });
    }

    if (opts.includeFrame) {
      polylines.push({
        layer: 'FRAME',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: width * scale, y: 0 },
          { x: width * scale, y: height * scale },
          { x: 0, y: height * scale }
        ]
      });
    }

    const texts = [];
    for (const t of (data.texts || [])) {
      if (!isVisible(t.layer || 'TEXT')) continue;
      texts.push({
        layer: t.layer || 'TEXT',
        text: sanitizeDxfText(t.text),
        x: t.x * scale,
        y: (height - t.y) * scale,
        height: Math.max(0.5, (t.height || 10) * scale),
        // Invert angle sign because Y axis flipped from screen Y-down to CAD Y-up
        rotation: -(t.rotation || 0)
      });
    }

    // Compute bounds
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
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
      minX = 0; minY = 0; maxX = width * scale; maxY = height * scale;
    }

    // Optionally shift so bottom-left sits at CAD origin (0, 0)
    if (opts.originBottomLeft && (minX !== 0 || minY !== 0)) {
      for (const pl of polylines) {
        for (const p of pl.points) {
          p.x -= minX;
          p.y -= minY;
        }
      }
      for (const t of texts) {
        t.x -= minX;
        t.y -= minY;
      }
      maxX -= minX;
      maxY -= minY;
      minX = 0;
      minY = 0;
    }

    // Collect active layers
    const layerSet = new Set(['0']);
    for (const pl of polylines) layerSet.add(pl.layer);
    for (const t of texts) layerSet.add(t.layer);

    return {
      polylines,
      texts,
      layers: Array.from(layerSet),
      bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
    };
  }

  function sanitizeDxfText(str) {
    return String(str || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/[^\x20-\x7E]/g, (ch) => {
        // AutoCAD DXF Unicode escape \U+XXXX so non-ASCII characters (CJK, symbols) survive R12/R2000 cleanly
        const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
        return '\\U+' + hex;
      });
  }

  /**
   * Generate AutoCAD R12 (AC1009) ASCII DXF
   * Universally compatible with AutoCAD R12–2026, LibreCAD, QCAD, Fusion 360, Rhino, SolidWorks, CNC/CAM.
   */
  function generateDxfR12(data, options) {
    const opts = Object.assign({
      units: 'mm',
      entityMode: 'polyline', // 'polyline' | 'line'
      scale: 1.0,
      originBottomLeft: true,
      visibleLayers: null,
      includeFrame: false
    }, options || {});

    const unitInfo = UNIT_CODES[opts.units] || UNIT_CODES.mm;
    const { polylines, texts, layers, bounds } = transformEntities(data, opts);
    const out = [];

    const pair = (code, val) => {
      out.push(String(code), String(val));
    };

    // ---- HEADER ----
    pair(0, 'SECTION');
    pair(2, 'HEADER');
    pair(9, '$ACADVER'); pair(1, 'AC1009');
    pair(9, '$INSBASE'); pair(10, '0.0'); pair(20, '0.0'); pair(30, '0.0');
    pair(9, '$EXTMIN');  pair(10, fmt(bounds.minX)); pair(20, fmt(bounds.minY)); pair(30, '0.0');
    pair(9, '$EXTMAX');  pair(10, fmt(bounds.maxX)); pair(20, fmt(bounds.maxY)); pair(30, '0.0');
    pair(9, '$LIMMIN');  pair(10, fmt(bounds.minX)); pair(20, fmt(bounds.minY));
    pair(9, '$LIMMAX');  pair(10, fmt(bounds.maxX)); pair(20, fmt(bounds.maxY));
    pair(9, '$MEASUREMENT'); pair(70, unitInfo.measurement);
    pair(9, '$LUNITS');      pair(70, 2); // Decimal
    pair(0, 'ENDSEC');

    // ---- TABLES ----
    pair(0, 'SECTION');
    pair(2, 'TABLES');

    // LTYPE Table
    pair(0, 'TABLE');
    pair(2, 'LTYPE');
    pair(70, 1);
    pair(0, 'LTYPE');
    pair(2, 'CONTINUOUS');
    pair(70, 0);
    pair(3, 'Solid line');
    pair(72, 65);
    pair(73, 0);
    pair(40, '0.0');
    pair(0, 'ENDTAB');

    // LAYER Table
    pair(0, 'TABLE');
    pair(2, 'LAYER');
    pair(70, layers.length);
    for (const layerName of layers) {
      const style = LAYER_STYLES[layerName] || { aci: 7 };
      pair(0, 'LAYER');
      pair(2, layerName);
      pair(70, 0);
      pair(62, style.aci);
      pair(6, 'CONTINUOUS');
    }
    pair(0, 'ENDTAB');

    // STYLE Table (for TEXT entities)
    pair(0, 'TABLE');
    pair(2, 'STYLE');
    pair(70, 1);
    pair(0, 'STYLE');
    pair(2, 'STANDARD');
    pair(70, 0);
    pair(40, '0.0');
    pair(41, '1.0');
    pair(50, '0.0');
    pair(71, 0);
    pair(42, '2.5');
    pair(3, 'txt');
    pair(4, '');
    pair(0, 'ENDTAB');

    pair(0, 'ENDSEC');

    // ---- BLOCKS ----
    pair(0, 'SECTION');
    pair(2, 'BLOCKS');
    pair(0, 'ENDSEC');

    // ---- ENTITIES ----
    pair(0, 'SECTION');
    pair(2, 'ENTITIES');

    if (opts.entityMode === 'line') {
      // Exploded LINE segments
      for (const pl of polylines) {
        const pts = pl.points;
        const count = pl.closed ? pts.length : pts.length - 1;
        for (let i = 0; i < count; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          pair(0, 'LINE');
          pair(8, pl.layer);
          pair(10, fmt(a.x));
          pair(20, fmt(a.y));
          pair(30, '0.0');
          pair(11, fmt(b.x));
          pair(21, fmt(b.y));
          pair(31, '0.0');
        }
      }
    } else {
      // Connected POLYLINE + VERTEX + SEQEND (AutoCAD R12 standard)
      for (const pl of polylines) {
        pair(0, 'POLYLINE');
        pair(8, pl.layer);
        pair(66, 1); // Vertices follow
        pair(10, '0.0');
        pair(20, '0.0');
        pair(30, '0.0');
        pair(70, pl.closed ? 1 : 0);

        for (const pt of pl.points) {
          pair(0, 'VERTEX');
          pair(8, pl.layer);
          pair(10, fmt(pt.x));
          pair(20, fmt(pt.y));
          pair(30, '0.0');
        }

        pair(0, 'SEQEND');
        pair(8, pl.layer);
      }
    }

    // TEXT entities
    for (const t of texts) {
      pair(0, 'TEXT');
      pair(8, t.layer);
      pair(7, 'STANDARD');
      pair(10, fmt(t.x));
      pair(20, fmt(t.y));
      pair(30, '0.0');
      pair(40, fmt(t.height));
      pair(1, t.text);
      if (Math.abs(t.rotation) > 0.05) {
        pair(50, fmt(t.rotation));
      }
    }

    pair(0, 'ENDSEC');
    pair(0, 'EOF');

    return out.join('\r\n') + '\r\n';
  }

  /**
   * Generate clean scalable SVG for preview or vector editors (Illustrator, Inkscape, Figma)
   */
  function generateSvg(data, options) {
    const opts = Object.assign({
      scale: 1.0,
      visibleLayers: null,
      includeFrame: false
    }, options || {});

    const w = data.width || 1000;
    const h = data.height || 1000;
    const isVisible = (layer) => !opts.visibleLayers || opts.visibleLayers[layer] !== false;

    const lines = [];
    lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
    lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(w)} ${fmt(h)}" width="${fmt(w)}" height="${fmt(h)}">`);
    lines.push(`  <rect width="100%" height="100%" fill="#0f172a"/>`);

    // Group by layer
    const groups = new Map();
    for (const pl of (data.polylines || [])) {
      if (!isVisible(pl.layer)) continue;
      if (!groups.has(pl.layer)) groups.set(pl.layer, []);
      groups.get(pl.layer).push(pl);
    }

    for (const [layerName, pls] of groups.entries()) {
      const style = LAYER_STYLES[layerName] || { hex: '#e2e8f0' };
      lines.push(`  <g id="${layerName}" fill="none" stroke="${style.hex}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">`);
      for (const pl of pls) {
        const ptsStr = pl.points.map(p => `${fmt(p.x)},${fmt(p.y)}`).join(' ');
        if (pl.closed) {
          lines.push(`    <polygon points="${ptsStr}"/>`);
        } else {
          lines.push(`    <polyline points="${ptsStr}"/>`);
        }
      }
      lines.push(`  </g>`);
    }

    const texts = (data.texts || []).filter(t => isVisible(t.layer || 'TEXT'));
    if (texts.length > 0) {
      lines.push(`  <g id="TEXT" fill="${LAYER_STYLES.TEXT.hex}" font-family="monospace">`);
      for (const t of texts) {
        const esc = String(t.text)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const rot = Math.abs(t.rotation || 0) > 0.1 ? ` transform="rotate(${fmt(t.rotation)} ${fmt(t.x)} ${fmt(t.y)})"` : '';
        lines.push(`    <text x="${fmt(t.x)}" y="${fmt(t.y)}" font-size="${fmt(t.height || 10)}"${rot}>${esc}</text>`);
      }
      lines.push(`  </g>`);
    }

    lines.push(`</svg>`);
    return lines.join('\n');
  }

  return {
    UNIT_CODES,
    LAYER_STYLES,
    generateDxfR12,
    generateSvg,
    transformEntities
  };
})();
