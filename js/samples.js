/**
 * samples.js
 * Procedurally generated technical drawings so users can immediately test
 * raster-to-CAD vectorization, Ortho Snap, 2-Point Calibration, and DXF export.
 */

window.CADSamples = (function () {
  'use strict';

  function createArchitecturalFloorPlan() {
    const w = 1000;
    const h = 720;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // Clean drafting paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // Outer perimeter walls (800px = 8000 mm at scale 10 mm/px)
    const x0 = 100, y0 = 100, bw = 800, bh = 520;
    ctx.lineWidth = 7;
    ctx.strokeRect(x0, y0, bw, bh);

    // Interior partition walls
    ctx.lineWidth = 5;
    ctx.beginPath();
    // Vertical divider between Living Room and Bedrooms (at x = 520)
    ctx.moveTo(520, y0);
    ctx.lineTo(520, 310);
    ctx.moveTo(520, 390); // Doorway gap 80px
    ctx.lineTo(520, y0 + bh);

    // Horizontal divider between Bedroom 1 & Bedroom 2 / Bath (at y = 360)
    ctx.moveTo(520, 360);
    ctx.lineTo(740, 360);
    ctx.moveTo(810, 360);
    ctx.lineTo(x0 + bw, 360);

    // Kitchen / Living partial partition
    ctx.moveTo(x0, 380);
    ctx.lineTo(310, 380);

    // Bathroom wall
    ctx.moveTo(710, 360);
    ctx.lineTo(710, 480);
    ctx.moveTo(710, 540);
    ctx.lineTo(710, y0 + bh);
    ctx.stroke();

    // Door swing arcs
    ctx.lineWidth = 2.5;
    // Main entrance door (bottom wall x=220..300)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(220, y0 + bh - 6, 80, 12);
    ctx.beginPath();
    ctx.moveTo(220, y0 + bh);
    ctx.lineTo(220, y0 + bh - 80);
    ctx.arc(220, y0 + bh, 80, -Math.PI / 2, 0);
    ctx.stroke();

    // Hallway door (x=520, y=310..390)
    ctx.beginPath();
    ctx.moveTo(520, 310);
    ctx.lineTo(600, 310);
    ctx.arc(520, 310, 80, 0, Math.PI / 2);
    ctx.stroke();

    // Windows (double-line glazing symbols)
    ctx.lineWidth = 2.5;
    function drawHWindow(wx, wy, len) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(wx, wy - 5, len, 10);
      ctx.strokeRect(wx, wy - 5, len, 10);
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + len, wy);
      ctx.stroke();
    }
    drawHWindow(180, y0, 180);
    drawHWindow(620, y0, 180);
    drawHWindow(560, y0 + bh, 110);

    // Architectural fixtures (Dining table + Kitchen counter + Bed)
    ctx.lineWidth = 2.5;
    // Kitchen L-counter
    ctx.beginPath();
    ctx.moveTo(x0 + 10, 390);
    ctx.lineTo(x0 + 10, y0 + bh - 10);
    ctx.lineTo(x0 + 190, y0 + bh - 10);
    ctx.lineTo(x0 + 190, y0 + bh - 65);
    ctx.lineTo(x0 + 65, y0 + bh - 65);
    ctx.lineTo(x0 + 65, 390);
    ctx.closePath();
    ctx.stroke();

    // Conference / Dining table
    ctx.strokeRect(210, 180, 190, 95);

    // Bed outline in Bedroom 1
    ctx.strokeRect(695, 130, 175, 135);
    ctx.strokeRect(825, 145, 34, 46);
    ctx.strokeRect(825, 205, 34, 46);

    // Outer Dimension Lines (8000 mm top, 5200 mm left)
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Top dimension
    ctx.moveTo(x0, 55); ctx.lineTo(x0 + bw, 55);
    ctx.moveTo(x0, 44); ctx.lineTo(x0, 88);
    ctx.moveTo(x0 + bw, 44); ctx.lineTo(x0 + bw, 88);
    // Left dimension
    ctx.moveTo(55, y0); ctx.lineTo(55, y0 + bh);
    ctx.moveTo(44, y0); ctx.lineTo(88, y0);
    ctx.moveTo(44, y0 + bh); ctx.lineTo(88, y0 + bh);
    ctx.stroke();

    return {
      name: 'sample_floor_plan.png',
      canvas,
      width: w,
      height: h,
      suggestedScale: 10.0, // 800 px -> 8000 mm
      suggestedUnits: 'mm',
      description: 'Architectural Floor Plan (Outer span = 8000 × 5200 mm). Try Ortho Snap & 2-Point Calibration!'
    };
  }

  function createMechanicalFlange() {
    const w = 900;
    const h = 720;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 5;

    // Outer Flange Circle (R = 250 px -> Dia 500 -> 250 mm at scale 0.5)
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.stroke();

    // Inner Bore Circle with Keyway
    const boreR = 88;
    const kwHalf = 18;
    const kwDepth = 22;
    const angle = Math.asin(kwHalf / boreR);
    ctx.beginPath();
    ctx.arc(cx, cy, boreR, -Math.PI / 2 + angle, Math.PI * 1.5 - angle);
    ctx.lineTo(cx - kwHalf, cy - boreR - kwDepth);
    ctx.lineTo(cx + kwHalf, cy - boreR - kwDepth);
    ctx.closePath();
    ctx.stroke();

    // Raised hub ring
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 132, 0, Math.PI * 2);
    ctx.stroke();

    // 6 Bolt Holes on Bolt Circle (R = 188)
    const bcdR = 188;
    const holeR = 24;
    ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const hx = cx + Math.cos(a) * bcdR;
      const hy = cy + Math.sin(a) * bcdR;
      ctx.beginPath();
      ctx.arc(hx, hy, holeR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center crosshairs & Bolt Circle Reference (dashed)
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, bcdR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 285, cy);
    ctx.lineTo(cx + 285, cy);
    ctx.moveTo(cx, cy - 285);
    ctx.lineTo(cx, cy + 285);
    ctx.stroke();
    ctx.setLineDash([]);

    // Outer title border
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, w - 72, h - 72);

    return {
      name: 'sample_mechanical_flange.png',
      canvas,
      width: w,
      height: h,
      suggestedScale: 0.5, // 480px OD -> 240 mm OD
      suggestedUnits: 'mm',
      description: 'Mechanical Mounting Flange (OD = 240 mm, 6× bolt holes, bore with keyway).'
    };
  }

  return {
    createArchitecturalFloorPlan,
    createMechanicalFlange
  };
})();
