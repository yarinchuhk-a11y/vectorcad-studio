# VectorCAD Studio — PDF & JPG to AutoCAD DXF Web App

**Live Web App:** https://yarinchuhk-a11y.github.io/vectorcad-studio/

A zero-dependency, browser-based CAD conversion web application that converts **PDF** (both native vector PDFs and scanned PDFs) and **JPG / PNG / BMP / WebP** images into clean, layered **AutoCAD `.dxf`** files (plus `.svg`).

## How to Run

- **Option 1 (Recommended — Local Web Server):** Double-click `launch.bat` (uses Windows PowerShell's built-in HTTP server — no Node.js or Python needed) and your browser will open `http://localhost:8765`.
- **Option 2 (Direct File Open):** Double-click `index.html` directly in Chrome, Edge, or Firefox.

## Key Capabilities

1. **Direct Vector PDF Extraction**: Automatically detects CAD-exported vector PDFs and extracts exact lines, rectangles, Bezier curves, and text annotations directly from the PDF operator stream (zero pixel loss). Supports multi-page PDF navigation.
2. **Raster-to-CAD Engine (JPG / PNG / Scanned PDFs)**:
   - **Centerline Mode (Zhang-Suen Skeletonization)**: Converts thick blueprint lines into clean single-line CAD geometry rather than double outlines.
   - **Contour Mode (Marching Squares)**: Traces closed outlines around filled shapes, logos, and silhouettes.
   - **Edge Trace Mode (Sobel Gradient)**: Extracts vector edges from photos and shaded drawings.
   - Includes **Otsu Auto-Threshold**, **Dark Blueprint Invert**, **Despeckle**, **Ramer-Douglas-Peucker Simplification**, and **Ortho Snap (0° / 45° / 90°)**.
3. **2-Point Scale Calibration & CAD Units**: Click any two points on a known dimension, enter the real-world measurement (`mm`, `cm`, `m`, `in`, `ft`), and export at true 1:1 CAD scale.
4. **Universal AutoCAD DXF Export**: Outputs standards-compliant AutoCAD R12 (`AC1009`) DXF with proper Y-up coordinates, organized AutoCAD layers (`PDF_VECTORS`, `CENTERLINES`, `CONTOURS`, `EDGES`, `TEXT`, `FRAME`), and either connected `POLYLINE`s or exploded `LINE` segments.

> **Need `.dwg` format?** AutoCAD opens `.dxf` files natively (`File -> Open`), and you can immediately `Save As -> AutoCAD Drawing (.dwg)`. For offline batch `.dxf -> .dwg` conversion, you can use the free [ODA File Converter](https://www.opendesign.com/guestfiles/oda_file_converter).
