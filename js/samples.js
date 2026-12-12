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

  /**
   * Build a valid 3-page Vector PDF (A4 landscape 842 x 595 pt) entirely in pure JS
   * so users can test PDF Page Selection & Direct Vector Extraction immediately.
   */
  function createMultiPageSamplePdf() {
    const page1Stream = [
      '0 0 0 RG 1.5 w',
      '30 30 782 535 re S',
      '30 30 782 48 re S',
      // Outer building walls
      '2.5 w 110 140 620 360 re S',
      // Interior partitions
      '1.8 w',
      '420 140 m 420 330 l S',
      '420 390 m 420 500 l S',
      '420 310 m 610 310 l S',
      '660 310 m 730 310 l S',
      '110 310 m 290 310 l S',
      // Door arc (cubic bezier approximation)
      '1.0 w 420 330 m 480 330 l S',
      '480 330 m 480 363 453 390 420 390 c S',
      // Furniture / conference table & desk
      '1.2 w 180 360 160 85 re S',
      '500 370 170 90 re S',
      // Dimension lines
      '0.8 w 110 525 m 730 525 l S',
      '110 515 m 110 535 l S 730 515 m 730 535 l S',
      // Title block & labels
      'BT /F1 14 Tf 48 48 Td (SHEET A-101 : GROUND FLOOR PLAN - PAGE 1 OF 3) Tj ET',
      'BT /F1 11 Tf 210 398 Td (STUDIO LIVING) Tj ET',
      'BT /F1 11 Tf 545 410 Td (BEDROOM 01) Tj ET',
      'BT /F1 11 Tf 530 215 Td (OFFICE / STUDY) Tj ET',
      'BT /F1 10 Tf 395 532 Td (12400 mm) Tj ET'
    ].join('\n');

    const page2Stream = [
      '0 0 0 RG 1.5 w',
      '30 30 782 535 re S',
      '30 30 782 48 re S',
      // Ground datum line
      '2.2 w 70 160 m 772 160 l S',
      // Main building facade
      '2.2 w 140 160 560 210 re S',
      // Pitched gable roof
      '2.5 w 110 370 m 420 495 l 730 370 l S',
      '1.5 w 130 370 m 420 480 l 710 370 l S',
      // Chimney
      '1.5 w 575 432 m 575 500 l 620 500 l 620 414 l S',
      // Entrance door
      '1.6 w 380 160 80 140 re S',
      '1.0 w 392 170 56 120 re S',
      // Windows (left & right)
      '1.4 w 190 220 120 95 re S 250 220 m 250 315 l S 190 268 m 310 268 l S',
      '1.4 w 530 220 120 95 re S 590 220 m 590 315 l S 530 268 m 650 268 l S',
      // Roof circular gable vent
      '1.2 w 420 442 m 438 442 452 428 452 410 c 452 392 438 378 420 378 c 402 378 388 392 388 410 c 388 428 402 442 420 442 c S',
      // Title & elevation markers
      'BT /F1 14 Tf 48 48 Td (SHEET A-201 : SOUTH ELEVATION - PAGE 2 OF 3) Tj ET',
      'BT /F1 10 Tf 78 168 Td (GL +0.000) Tj ET',
      'BT /F1 10 Tf 78 374 Td (EAVE +4.200) Tj ET',
      'BT /F1 10 Tf 385 504 Td (RIDGE +6.700) Tj ET'
    ].join('\n');

    const page3Stream = [
      '0 0 0 RG 1.5 w',
      '30 30 782 535 re S',
      '30 30 782 48 re S',
      // Spread concrete footing
      '2.4 w 180 130 480 95 re S',
      // Concrete pedestal pier
      '2.2 w 330 225 180 140 re S',
      // Steel base plate
      '2.0 w 350 365 140 20 re S',
      // Steel H-column rising upward
      '2.2 w 380 385 80 145 re S',
      '1.2 w 395 385 m 395 530 l S 445 385 m 445 530 l S',
      // Anchor bolts
      '1.2 w 365 280 m 365 398 l S 475 280 m 475 398 l S',
      '357 280 m 373 280 l S 467 280 m 483 280 l S',
      // Rebar mesh lines inside footing
      '1.0 w 200 152 m 640 152 l S 200 205 m 640 205 l S',
      '220 145 m 220 212 l S 300 145 m 300 212 l S 380 145 m 380 212 l S 460 145 m 460 212 l S 540 145 m 540 212 l S 620 145 m 620 212 l S',
      // Centerline
      '0.8 w 420 110 m 420 545 l S',
      // Callouts
      'BT /F1 14 Tf 48 48 Td (SHEET S-301 : FOOTING & COLUMN DETAIL - PAGE 3 OF 3) Tj ET',
      'BT /F1 10 Tf 505 460 Td (W250x73 STEEL COLUMN) Tj ET',
      'BT /F1 10 Tf 505 372 Td (20mm BASE PLATE + 4x M24 BOLTS) Tj ET',
      'BT /F1 10 Tf 530 290 Td (450x450 RC PEDESTAL) Tj ET',
      'BT /F1 10 Tf 530 115 Td (1800x1800x400 SPREAD FOOTING) Tj ET'
    ].join('\n');

    const streams = [page1Stream, page2Stream, page3Stream];

    // Assemble PDF objects:
    // 1: Catalog, 2: Pages, 3: Font Helvetica
    // For each page i (0..2): Page obj = 4 + i*2, Content obj = 5 + i*2
    const objects = [];
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    const kidsRef = streams.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
    objects[2] = `<< /Type /Pages /Kids [ ${kidsRef} ] /Count ${streams.length} >>`;
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

    for (let i = 0; i < streams.length; i++) {
      const pageObjId = 4 + i * 2;
      const contentObjId = 5 + i * 2;
      const st = streams[i];
      objects[pageObjId] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>`;
      objects[contentObjId] =
        `<< /Length ${st.length} >>\nstream\n${st}\nendstream`;
    }

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = pdf.length;
      pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }

    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length}\n`;
    pdf += '0000000000 65535 f \n';
    for (let id = 1; id < objects.length; id++) {
      pdf += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
    }
    pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) {
      bytes[i] = pdf.charCodeAt(i) & 0xff;
    }

    return {
      name: 'sample_blueprint_3pages.pdf',
      bytes
    };
  }

  return {
    createArchitecturalFloorPlan,
    createMechanicalFlange,
    createMultiPageSamplePdf
  };
})();
