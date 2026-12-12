/**
 * app.js
 * Main UI Controller & Interactive CAD Viewport for VectorCAD Studio
 */

(function () {
  'use strict';

  const state = {
    sourceType: null,       // 'image' | 'pdf' | 'sample'
    fileName: '',
    sourceCanvas: null,     // Rendered raster canvas of current image or PDF page
    width: 0,
    height: 0,

    // PDF state
    pdfDoc: null,
    pdfPageNum: 1,
    pdfPageCount: 1,
    pdfSelectedPages: new Set([1]),
    pdfSessionId: 0,
    currentPdfPage: null,
    currentPdfViewport: null,
    cachedPdfVectors: null,

    // Vectorization settings
    mode: 'centerline',     // 'pdf-vector' | 'centerline' | 'contour' | 'edge'
    userOverrodeMode: false,
    autoThreshold: true,
    threshold: 160,
    invert: false,
    simplify: 1.5,
    minLength: 6,
    despeckle: 1,
    orthoSnap: false,
    ortho45: false,
    orthoAngle: 6,
    includeText: true,
    curveSegments: 12,

    // Scale & DXF export settings
    units: 'mm',
    scale: 1.0,             // CAD units per pixel
    entityMode: 'polyline',
    originZero: true,
    includeFrame: false,
    visibleLayers: {},

    // Current vectorized result
    result: null,           // { polylines, texts, width, height, stats }

    // Viewport camera state
    viewMode: 'overlay',    // 'overlay' | 'cad' | 'original'
    underlayOpacity: 0.35,
    showGrid: true,
    zoom: 1,
    panX: 0,
    panY: 0,
    isPanning: false,
    lastMouseX: 0,
    lastMouseY: 0,

    // 2-Point Scale Calibration state
    calibrating: false,
    calPt1: null,
    calPt2: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const dom = {};
  let ctx = null;
  let retraceTimer = null;

  function cacheDom() {
    const ids = [
      'fileInput', 'btnOpenFile', 'btnDropBrowse', 'fileBadge', 'fileNameLabel', 'fileTypeTag',
      'pdfPageNav', 'btnPrevPage', 'btnNextPage', 'pdfPageInput', 'pdfPageTotalLabel',
      'pdfPagesPanel', 'pdfTotalBadge', 'selPdfPage', 'pdfThumbGrid', 'pdfBatchControls',
      'pdfRangeInput', 'btnApplyPageRange', 'btnSelectAllPages', 'btnSelectCurrentPage',
      'pdfSelectedCount', 'btnBatchExportDxf',
      'btnExportDxf', 'btnExportSvg',
      'modeSelector', 'modePdfVector', 'modeCenterline', 'modeContour', 'modeEdge',
      'detectionBanner', 'rasterTuningPanel', 'pdfVectorPanel', 'btnResetParams',
      'chkAutoThreshold', 'rngThreshold', 'valThreshold', 'chkInvert',
      'rngSimplify', 'valSimplify', 'rngMinLength', 'valMinLength',
      'rngDespeckle', 'valDespeckle',
      'chkOrthoSnap', 'chkOrtho45', 'rngOrthoAngle', 'valOrthoAngle',
      'chkIncludeText', 'rngCurveSegs', 'valCurveSegs',
      'selUnits', 'numScale', 'btnCalibrate', 'calibrationBox', 'calibrationInstruction',
      'calibrationInputGroup', 'calRealDist', 'calUnitSuffix', 'btnApplyCal', 'btnCancelCal',
      'outputDimLabel', 'selEntityMode', 'chkOriginZero', 'chkIncludeFrame', 'layerList',
      'viewportToolbar', 'viewModeGroup', 'rngOpacity',
      'btnZoomOut', 'btnZoomIn', 'btnFitView', 'btnToggleGrid', 'zoomLabel',
      'canvasContainer', 'cadCanvas', 'dropOverlay', 'loadingOverlay', 'loadingText',
      'btnSamplePdf', 'btnSampleFloorPlan', 'btnSampleFlange',
      'statusCoord', 'statusPolylines', 'statusSegments', 'statusTexts', 'statusTime', 'toast'
    ];
    ids.forEach(id => { dom[id] = $(id); });
    ctx = dom.cadCanvas.getContext('2d');
  }

  let toastTimer = null;
  function showToast(msg, isError) {
    dom.toast.textContent = msg;
    dom.toast.classList.toggle('error', !!isError);
    dom.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 3400);
  }

  function setLoading(active, text) {
    dom.loadingOverlay.classList.toggle('hidden', !active);
    if (text) dom.loadingText.textContent = text;
  }

  function resizeCanvas() {
    const rect = dom.canvasContainer.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    dom.cadCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    dom.cadCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    renderViewport();
  }

  function fitToView() {
    if (!state.width || !state.height) return;
    const rect = dom.canvasContainer.getBoundingClientRect();
    const pad = 56;
    const availW = Math.max(100, rect.width - pad * 2);
    const availH = Math.max(100, rect.height - pad * 2);
    state.zoom = Math.min(availW / state.width, availH / state.height);
    state.panX = (rect.width - state.width * state.zoom) * 0.5;
    state.panY = (rect.height - state.height * state.zoom) * 0.5;
    updateZoomLabel();
    renderViewport();
  }

  function updateZoomLabel() {
    dom.zoomLabel.textContent = Math.round(state.zoom * 100) + '%';
  }

  function screenToDrawing(clientX, clientY) {
    const rect = dom.cadCanvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - state.panX) / state.zoom,
      y: (sy - state.panY) / state.zoom
    };
  }

  // ---- File Loading ----

  async function handleFile(file) {
    if (!file) return;
    const name = file.name || 'drawing';
    const ext = name.split('.').pop().toLowerCase();
    const isPdf = file.type === 'application/pdf' || ext === 'pdf';

    cancelCalibration();
    state.fileName = name;
    dom.fileNameLabel.textContent = name;
    dom.fileBadge.classList.remove('hidden');

    if (isPdf) {
      await loadPdfFile(file);
    } else if (file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'].includes(ext)) {
      await loadImageFile(file);
    } else {
      showToast('Unsupported file format. Please choose a PDF, JPG, PNG, BMP, or WebP file.', true);
    }
  }

  async function loadImageFile(file) {
    setLoading(true, 'Loading image...');
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image'));
        el.src = dataUrl;
      });

      // Downscale ultra-huge camera photos to keep skeletonization snappy (< 2200px max side)
      const maxSide = 2200;
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      if (w > maxSide || h > maxSide) {
        const ratio = Math.min(maxSide / w, maxSide / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.drawImage(img, 0, 0, w, h);

      state.sourceType = 'image';
      state.pdfDoc = null;
      state.sourceCanvas = canvas;
      state.width = w;
      state.height = h;

      dom.fileTypeTag.textContent = (file.name.split('.').pop() || 'IMG').toUpperCase();
      state.pdfSessionId++;
      dom.pdfPageNav.classList.add('hidden');
      dom.pdfPagesPanel.classList.add('hidden');
      dom.modePdfVector.disabled = true;
      dom.detectionBanner.classList.add('hidden');

      if (state.mode === 'pdf-vector') {
        setMode('centerline', false);
      }

      onSourceReady();
      runVectorization();
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Error loading image', true);
    } finally {
      setLoading(false);
    }
  }

  async function loadPdfFile(file) {
    setLoading(true, 'Parsing PDF document...');
    try {
      const arrayBuffer = await file.arrayBuffer();
      await loadPdfArrayBuffer(arrayBuffer, file.name);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to open PDF file', true);
      setLoading(false);
    }
  }

  async function loadPdfArrayBuffer(arrayBuffer, displayName) {
    setLoading(true, 'Parsing PDF document...');
    try {
      const pdfDoc = await window.CADPdfExtractor.loadPdfDocument(arrayBuffer);

      state.pdfSessionId++;
      const sessionId = state.pdfSessionId;
      state.sourceType = 'pdf';
      state.userOverrodeMode = false;
      state.fileName = displayName || 'document.pdf';
      state.pdfDoc = pdfDoc;
      state.pdfPageCount = pdfDoc.numPages;
      state.pdfPageNum = 1;
      state.pdfSelectedPages = new Set([1]);

      dom.fileNameLabel.textContent = state.fileName;
      dom.fileTypeTag.textContent = 'PDF';
      dom.fileBadge.classList.remove('hidden');
      dom.pdfPageNav.classList.remove('hidden');
      dom.pdfPagesPanel.classList.remove('hidden');
      dom.modePdfVector.disabled = false;

      buildPdfPageSelectorUI(pdfDoc, sessionId);
      await loadPdfPage(1, true);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Failed to open PDF file', true);
      setLoading(false);
    }
  }

  function buildPdfPageSelectorUI(pdfDoc, sessionId) {
    const count = pdfDoc.numPages;
    dom.pdfPageInput.min = '1';
    dom.pdfPageInput.max = String(count);
    dom.pdfPageInput.value = '1';
    dom.pdfPageTotalLabel.textContent = `/ ${count}`;
    dom.pdfTotalBadge.textContent = count === 1 ? '1 page' : `${count} pages`;
    dom.pdfBatchControls.classList.toggle('hidden', count <= 1);
    dom.pdfRangeInput.value = '';

    // Populate Active Page dropdown
    dom.selPdfPage.innerHTML = '';
    for (let p = 1; p <= count; p++) {
      const opt = document.createElement('option');
      opt.value = String(p);
      opt.textContent = `Page ${p} of ${count}`;
      dom.selPdfPage.appendChild(opt);
    }

    // Build visual thumbnail cards
    dom.pdfThumbGrid.innerHTML = '';
    for (let p = 1; p <= count; p++) {
      const card = document.createElement('div');
      card.className = 'pdf-thumb-card' + (p === 1 ? ' active' : '');
      card.dataset.page = String(p);
      card.title = `Click to view & convert Page ${p}`;

      const checkWrap = count > 1
        ? `<label class="pdf-thumb-check" title="Include Page ${p} in batch DXF export"><input type="checkbox" data-check-page="${p}" ${state.pdfSelectedPages.has(p) ? 'checked' : ''} /></label>`
        : '';

      card.innerHTML = `
        ${checkWrap}
        <div class="pdf-thumb-img-wrap" id="pdfThumbWrap_${p}">
          <span class="pdf-thumb-placeholder">P${p}</span>
        </div>
        <div class="pdf-thumb-footer">
          <span>Page ${p}</span>
        </div>
      `;

      // Prevent checkbox click from triggering card page switch
      const chk = card.querySelector('input[type="checkbox"]');
      if (chk) {
        chk.addEventListener('click', (e) => e.stopPropagation());
        chk.addEventListener('change', () => {
          if (chk.checked) state.pdfSelectedPages.add(p);
          else state.pdfSelectedPages.delete(p);
          syncPdfPageSelectionUI();
        });
      }

      card.addEventListener('click', () => {
        if (state.pdfPageNum !== p) {
          loadPdfPage(p, !state.userOverrodeMode);
        }
      });

      dom.pdfThumbGrid.appendChild(card);
    }

    syncPdfPageSelectionUI();
    renderThumbnailsAsync(pdfDoc, sessionId);
  }

  async function renderThumbnailsAsync(pdfDoc, sessionId) {
    const count = pdfDoc.numPages;
    for (let p = 1; p <= count; p++) {
      if (state.pdfSessionId !== sessionId) return;
      try {
        const dataUrl = await window.CADPdfExtractor.renderThumbnail(pdfDoc, p, 128);
        if (state.pdfSessionId !== sessionId) return;
        const wrap = document.getElementById(`pdfThumbWrap_${p}`);
        if (wrap) {
          wrap.innerHTML = `<img src="${dataUrl}" alt="Page ${p}" />`;
        }
      } catch (err) {
        console.warn(`Thumbnail render skipped for page ${p}:`, err);
      }
      // Yield briefly to keep UI interactive
      await new Promise(r => setTimeout(r, 10));
    }
  }

  function syncPdfPageSelectionUI() {
    if (state.sourceType !== 'pdf') return;
    dom.pdfPageInput.value = String(state.pdfPageNum);
    dom.selPdfPage.value = String(state.pdfPageNum);
    dom.btnPrevPage.disabled = state.pdfPageNum <= 1;
    dom.btnNextPage.disabled = state.pdfPageNum >= state.pdfPageCount;

    dom.pdfThumbGrid.querySelectorAll('.pdf-thumb-card').forEach(card => {
      const p = parseInt(card.dataset.page, 10);
      card.classList.toggle('active', p === state.pdfPageNum);
      const chk = card.querySelector('input[type="checkbox"]');
      if (chk) chk.checked = state.pdfSelectedPages.has(p);
    });

    const selectedCount = state.pdfSelectedPages.size;
    dom.pdfSelectedCount.textContent = `${selectedCount} selected`;
    dom.btnBatchExportDxf.disabled = selectedCount === 0;
    dom.btnBatchExportDxf.textContent = selectedCount > 0
      ? `Download ${selectedCount} Selected Page${selectedCount > 1 ? 's' : ''} (.DXF)`
      : 'Select Pages to Download (.DXF)';
  }

  function jumpToPdfPage(rawPage) {
    if (state.sourceType !== 'pdf' || !state.pdfDoc) return;
    let p = parseInt(rawPage, 10);
    if (!isFinite(p)) {
      dom.pdfPageInput.value = String(state.pdfPageNum);
      return;
    }
    p = Math.max(1, Math.min(state.pdfPageCount, p));
    dom.pdfPageInput.value = String(p);
    if (p !== state.pdfPageNum) {
      loadPdfPage(p, !state.userOverrodeMode);
    }
  }

  async function loadPdfPage(pageNum, autoDetectMode) {
    if (!state.pdfDoc) return;
    setLoading(true, `Rendering & analyzing PDF page ${pageNum}...`);
    try {
      state.pdfPageNum = pageNum;
      syncPdfPageSelectionUI();

      // Scroll active thumbnail into view gently
      const activeCard = dom.pdfThumbGrid.querySelector(`.pdf-thumb-card[data-page="${pageNum}"]`);
      if (activeCard && activeCard.scrollIntoView) {
        activeCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }

      const rendered = await window.CADPdfExtractor.renderPageToCanvas(state.pdfDoc, pageNum, 2.5);
      state.sourceCanvas = rendered.canvas;
      state.currentPdfPage = rendered.page;
      state.currentPdfViewport = rendered.viewport;
      state.width = rendered.width;
      state.height = rendered.height;

      // Always probe PDF vector content on page load
      const vec = await window.CADPdfExtractor.extractVectorsFromPage(
        rendered.page,
        rendered.viewport,
        { curveSegments: state.curveSegments, includeText: state.includeText }
      );
      state.cachedPdfVectors = vec;

      if (autoDetectMode) {
        if (vec.isVectorPdf) {
          setMode('pdf-vector', false);
          dom.detectionBanner.classList.remove('hidden', 'warn');
          dom.detectionBanner.innerHTML =
            `<strong>Vector PDF detected (Page ${pageNum}):</strong> Extracted ${vec.stats.polylineCount} exact CAD paths and ${vec.stats.textCount} text labels.`;
        } else {
          setMode('centerline', false);
          dom.detectionBanner.classList.remove('hidden');
          dom.detectionBanner.classList.add('warn');
          dom.detectionBanner.innerHTML = vec.isHybridPdf
            ? `<strong>Scanned / Hybrid PDF detected (Page ${pageNum}):</strong> Drawing is an embedded raster image with PDF markup &mdash; switched to Centerline Raster Trace.`
            : `<strong>Scanned / Raster PDF detected (Page ${pageNum}):</strong> Switched to Centerline Raster Trace.`;
        }
      } else if (state.mode === 'pdf-vector') {
        dom.detectionBanner.classList.remove('hidden', 'warn');
        dom.detectionBanner.innerHTML =
          `<strong>Page ${pageNum} of ${state.pdfPageCount}:</strong> Extracted ${vec.stats.polylineCount} exact CAD paths and ${vec.stats.textCount} text labels.`;
      }

      onSourceReady();
      await runVectorization();
    } catch (err) {
      console.error(err);
      showToast('Error processing PDF page: ' + err.message, true);
    } finally {
      setLoading(false);
    }
  }

  async function loadBuiltInSample(kind) {
    cancelCalibration();
    if (kind === 'pdf') {
      const pdfSample = window.CADSamples.createMultiPageSamplePdf();
      state.scale = 1.0;
      state.units = 'mm';
      dom.selUnits.value = state.units;
      dom.numScale.value = state.scale.toFixed(4);
      dom.calUnitSuffix.textContent = state.units;
      await loadPdfArrayBuffer(pdfSample.bytes, pdfSample.name);
      return;
    }

    const sample = kind === 'flange'
      ? window.CADSamples.createMechanicalFlange()
      : window.CADSamples.createArchitecturalFloorPlan();

    state.pdfSessionId++;
    state.sourceType = 'sample';
    state.pdfDoc = null;
    state.fileName = sample.name;
    state.sourceCanvas = sample.canvas;
    state.width = sample.width;
    state.height = sample.height;
    state.scale = sample.suggestedScale || 1.0;
    state.units = sample.suggestedUnits || 'mm';

    dom.fileNameLabel.textContent = sample.name;
    dom.fileTypeTag.textContent = 'SAMPLE';
    dom.fileBadge.classList.remove('hidden');
    dom.pdfPageNav.classList.add('hidden');
    dom.pdfPagesPanel.classList.add('hidden');
    dom.modePdfVector.disabled = true;
    dom.selUnits.value = state.units;
    dom.numScale.value = state.scale.toFixed(4);
    dom.calUnitSuffix.textContent = state.units;

    dom.detectionBanner.classList.remove('hidden', 'warn');
    dom.detectionBanner.innerHTML = `<strong>Sample Loaded:</strong> ${sample.description}`;

    setMode('centerline', false);
    onSourceReady();
    runVectorization();
  }

  function onSourceReady() {
    dom.dropOverlay.classList.add('hidden');
    dom.viewportToolbar.classList.remove('hidden');
    dom.btnExportDxf.disabled = false;
    dom.btnExportSvg.disabled = false;
    dom.btnCalibrate.disabled = false;
    resizeCanvas();
    fitToView();
  }

  // ---- Mode & Vectorization Pipeline ----

  function setMode(mode, triggerRun) {
    state.mode = mode;
    dom.modeSelector.querySelectorAll('.mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    const isPdfVec = mode === 'pdf-vector';
    dom.rasterTuningPanel.classList.toggle('hidden', isPdfVec);
    dom.pdfVectorPanel.classList.toggle('hidden', !isPdfVec);

    if (triggerRun && state.sourceCanvas) {
      runVectorization();
    }
  }

  function scheduleRetrace() {
    if (!state.sourceCanvas) return;
    clearTimeout(retraceTimer);
    retraceTimer = setTimeout(() => runVectorization(), 140);
  }

  async function runVectorization() {
    if (!state.sourceCanvas) return;
    const t0 = performance.now();
    setLoading(true, state.mode === 'pdf-vector' ? 'Extracting exact PDF vectors...' : 'Tracing CAD vectors...');

    // Allow browser to paint loading indicator before heavy pixel work
    await new Promise(r => setTimeout(r, 18));

    try {
      let result;
      if (state.mode === 'pdf-vector' && state.currentPdfPage && state.currentPdfViewport) {
        result = await window.CADPdfExtractor.extractVectorsFromPage(
          state.currentPdfPage,
          state.currentPdfViewport,
          {
            curveSegments: state.curveSegments,
            includeText: state.includeText
          }
        );
      } else {
        const sCtx = state.sourceCanvas.getContext('2d', { willReadFrequently: true });
        const imgData = sCtx.getImageData(0, 0, state.width, state.height);
        result = window.CADRasterTracer.traceImageData(imgData, {
          mode: state.mode,
          autoThreshold: state.autoThreshold,
          threshold: state.threshold,
          invert: state.invert,
          despeckle: state.despeckle,
          simplify: state.simplify,
          minLength: state.minLength,
          orthoSnap: state.orthoSnap,
          orthoAngle: state.orthoAngle,
          ortho45: state.ortho45
        });

        if (state.autoThreshold) {
          dom.valThreshold.textContent = `Auto (${result.autoThreshold})`;
          dom.rngThreshold.value = result.autoThreshold;
        }
      }

      state.result = result;
      syncLayersUI(result);
      updateStatsUI(result, performance.now() - t0);
      updateOutputDimensionsUI();
      renderViewport();
    } catch (err) {
      console.error(err);
      showToast('Vectorization error: ' + err.message, true);
    } finally {
      setLoading(false);
    }
  }

  function syncLayersUI(result) {
    const counts = {};
    for (const pl of result.polylines) {
      counts[pl.layer] = (counts[pl.layer] || 0) + 1;
    }
    for (const t of result.texts) {
      const l = t.layer || 'TEXT';
      counts[l] = (counts[l] || 0) + 1;
    }

    const layerNames = Object.keys(counts);
    if (layerNames.length === 0) {
      dom.layerList.innerHTML = '<div class="empty-layers">No vectors detected — try adjusting Threshold or Invert</div>';
      return;
    }

    dom.layerList.innerHTML = '';
    for (const name of layerNames) {
      if (state.visibleLayers[name] === undefined) {
        state.visibleLayers[name] = true;
      }
      const style = window.CADDxfExporter.LAYER_STYLES[name] || { hex: '#e2e8f0' };
      const item = document.createElement('label');
      item.className = 'layer-item';
      item.innerHTML = `
        <span class="layer-left">
          <input type="checkbox" ${state.visibleLayers[name] ? 'checked' : ''} data-layer="${name}" />
          <span class="layer-swatch" style="background:${style.hex}"></span>
          <span>${name}</span>
        </span>
        <span class="layer-count">${counts[name]}</span>
      `;
      item.querySelector('input').addEventListener('change', (e) => {
        state.visibleLayers[name] = e.target.checked;
        renderViewport();
      });
      dom.layerList.appendChild(item);
    }
  }

  function updateStatsUI(result, elapsedMs) {
    dom.statusPolylines.textContent = result.stats.polylineCount.toLocaleString();
    dom.statusSegments.textContent = result.stats.segmentCount.toLocaleString();
    dom.statusTexts.textContent = result.stats.textCount.toLocaleString();
    dom.statusTime.textContent = `Traced in ${Math.round(elapsedMs)} ms`;
  }

  function updateOutputDimensionsUI() {
    if (!state.width || !state.height) {
      dom.outputDimLabel.textContent = '—';
      return;
    }
    const w = (state.width * state.scale).toFixed(1);
    const h = (state.height * state.scale).toFixed(1);
    dom.outputDimLabel.textContent = `${w} × ${h} ${state.units}`;
  }

  // ---- Interactive CAD Canvas Renderer ----

  function renderViewport() {
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = dom.cadCanvas.width / dpr;
    const ch = dom.cadCanvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background fill
    ctx.fillStyle = '#0b111a';
    ctx.fillRect(0, 0, cw, ch);

    if (!state.sourceCanvas) {
      ctx.restore();
      return;
    }

    // 1. Adaptive CAD Grid
    if (state.showGrid) {
      drawCadGrid(cw, ch);
    }

    // Enter drawing coordinate space
    ctx.save();
    ctx.translate(state.panX, state.panY);
    ctx.scale(state.zoom, state.zoom);

    // 2. Original Raster Underlay
    if (state.viewMode === 'overlay' || state.viewMode === 'original') {
      ctx.save();
      ctx.globalAlpha = state.viewMode === 'original' ? 1.0 : state.underlayOpacity;
      ctx.drawImage(state.sourceCanvas, 0, 0);
      ctx.restore();
    }

    // 3. Drawing Boundary Frame & CAD Origin Axes (bottom-left = CAD 0,0)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1 / state.zoom;
    ctx.strokeRect(0, 0, state.width, state.height);

    // Red X-axis and Green Y-axis at CAD origin (bottom-left of sheet)
    const axisLen = 28 / state.zoom;
    ctx.lineWidth = 2 / state.zoom;
    ctx.strokeStyle = '#ef4444'; // X axis
    ctx.beginPath();
    ctx.moveTo(0, state.height);
    ctx.lineTo(axisLen, state.height);
    ctx.stroke();

    ctx.strokeStyle = '#22c55e'; // Y axis (up)
    ctx.beginPath();
    ctx.moveTo(0, state.height);
    ctx.lineTo(0, state.height - axisLen);
    ctx.stroke();

    // 4. Extracted CAD Vectors
    if (state.result && state.viewMode !== 'original') {
      const layerStyles = window.CADDxfExporter.LAYER_STYLES;
      const lineW = Math.max(1.1 / state.zoom, 0.5);
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Group stroke calls by layer for fast rendering
      const byLayer = new Map();
      for (const pl of state.result.polylines) {
        if (state.visibleLayers[pl.layer] === false) continue;
        if (!byLayer.has(pl.layer)) byLayer.set(pl.layer, []);
        byLayer.get(pl.layer).push(pl);
      }

      for (const [layerName, pls] of byLayer.entries()) {
        const style = layerStyles[layerName] || { hex: '#22d3ee' };
        ctx.strokeStyle = style.hex;
        ctx.beginPath();
        for (const pl of pls) {
          const pts = pl.points;
          if (pts.length < 2) continue;
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          if (pl.closed) ctx.closePath();
        }
        ctx.stroke();
      }

      // Extracted Text Annotations
      if (state.visibleLayers['TEXT'] !== false && state.result.texts.length > 0) {
        ctx.fillStyle = layerStyles.TEXT.hex;
        for (const t of state.result.texts) {
          ctx.save();
          ctx.translate(t.x, t.y);
          if (t.rotation) ctx.rotate((t.rotation * Math.PI) / 180);
          ctx.font = `${Math.max(6, t.height)}px monospace`;
          ctx.fillText(t.text, 0, 0);
          ctx.restore();
        }
      }
    }

    // 5. Calibration Overlay Line & Markers
    if (state.calPt1) {
      drawCalibrationOverlay();
    }

    ctx.restore();
    ctx.restore();
  }

  function drawCadGrid(cw, ch) {
    // Pick a clean grid step in drawing pixels so screen spacing stays ~40-90px
    const targetScreenStep = 56;
    const rawStep = targetScreenStep / state.zoom;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    let step = mag;
    if (rawStep / mag > 5) step = 5 * mag;
    else if (rawStep / mag > 2) step = 2 * mag;

    const startX = Math.floor((-state.panX / state.zoom) / step) * step;
    const endX = (-state.panX + cw) / state.zoom;
    const startY = Math.floor((-state.panY / state.zoom) / step) * step;
    const endY = (-state.panY + ch) / state.zoom;

    ctx.strokeStyle = 'rgba(50, 73, 107, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += step) {
      const sx = Math.round(x * state.zoom + state.panX) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, ch);
    }
    for (let y = startY; y <= endY; y += step) {
      const sy = Math.round(y * state.zoom + state.panY) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(cw, sy);
    }
    ctx.stroke();
  }

  function drawCalibrationOverlay() {
    const r = 6 / state.zoom;
    ctx.strokeStyle = '#f59e0b';
    ctx.fillStyle = '#f59e0b';
    ctx.lineWidth = 2 / state.zoom;

    const drawMarker = (pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pt.x - r * 1.6, pt.y);
      ctx.lineTo(pt.x + r * 1.6, pt.y);
      ctx.moveTo(pt.x, pt.y - r * 1.6);
      ctx.lineTo(pt.x, pt.y + r * 1.6);
      ctx.stroke();
    };

    drawMarker(state.calPt1);
    if (state.calPt2) {
      drawMarker(state.calPt2);
      ctx.setLineDash([6 / state.zoom, 4 / state.zoom]);
      ctx.beginPath();
      ctx.moveTo(state.calPt1.x, state.calPt1.y);
      ctx.lineTo(state.calPt2.x, state.calPt2.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ---- 2-Point Scale Calibration ----

  function startCalibration() {
    state.calibrating = true;
    state.calPt1 = null;
    state.calPt2 = null;
    dom.canvasContainer.classList.add('calibrating');
    dom.btnCalibrate.classList.add('active-tool');
    dom.calibrationBox.classList.remove('hidden');
    dom.calibrationInputGroup.classList.add('hidden');
    dom.calibrationInstruction.textContent = 'Step 1/2: Click the FIRST point of a known dimension.';
    renderViewport();
  }

  function cancelCalibration() {
    state.calibrating = false;
    state.calPt1 = null;
    state.calPt2 = null;
    dom.canvasContainer.classList.remove('calibrating');
    dom.btnCalibrate.classList.remove('active-tool');
    dom.calibrationBox.classList.add('hidden');
    renderViewport();
  }

  function handleCalibrationClick(pt) {
    if (!state.calPt1) {
      state.calPt1 = pt;
      dom.calibrationInstruction.textContent = 'Step 2/2: Click the SECOND point of that dimension.';
      renderViewport();
    } else if (!state.calPt2) {
      state.calPt2 = pt;
      const pxDist = Math.hypot(state.calPt2.x - state.calPt1.x, state.calPt2.y - state.calPt1.y);
      if (pxDist < 2) {
        showToast('Points are too close together. Pick two distinct points.', true);
        state.calPt2 = null;
        return;
      }
      dom.calibrationInstruction.textContent =
        `Measured ${pxDist.toFixed(1)} px. Enter the real-world length:`;
      dom.calibrationInputGroup.classList.remove('hidden');
      dom.calRealDist.value = (pxDist * state.scale).toFixed(1);
      dom.calRealDist.focus();
      dom.calRealDist.select();
      renderViewport();
    }
  }

  function applyCalibration() {
    if (!state.calPt1 || !state.calPt2) return;
    const realDist = parseFloat(dom.calRealDist.value);
    if (!isFinite(realDist) || realDist <= 0) {
      showToast('Enter a positive real-world distance.', true);
      return;
    }
    const pxDist = Math.hypot(state.calPt2.x - state.calPt1.x, state.calPt2.y - state.calPt1.y);
    state.scale = realDist / pxDist;
    dom.numScale.value = state.scale.toFixed(4);
    updateOutputDimensionsUI();
    cancelCalibration();
    showToast(`Scale calibrated: 1 px = ${state.scale.toFixed(4)} ${state.units}`);
  }

  // ---- Export Downloads ----

  function downloadBlob(content, mimeType, filename) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getBaseFileName() {
    const base = (state.fileName || 'drawing').replace(/\.[^.]+$/, '');
    const suffix = state.sourceType === 'pdf' && state.pdfPageCount > 1
      ? `_page${state.pdfPageNum}`
      : '';
    return base + suffix;
  }

  function exportDxf() {
    if (!state.result) return;
    const dxfContent = window.CADDxfExporter.generateDxfR12(state.result, {
      units: state.units,
      entityMode: state.entityMode,
      scale: state.scale,
      originBottomLeft: state.originZero,
      visibleLayers: state.visibleLayers,
      includeFrame: state.includeFrame
    });
    const fname = getBaseFileName() + '.dxf';
    downloadBlob(dxfContent, 'application/dxf', fname);
    showToast(`Downloaded AutoCAD file: ${fname}`);
  }

  function exportSvg() {
    if (!state.result) return;
    const svgContent = window.CADDxfExporter.generateSvg(state.result, {
      scale: state.scale,
      visibleLayers: state.visibleLayers,
      includeFrame: state.includeFrame
    });
    const fname = getBaseFileName() + '.svg';
    downloadBlob(svgContent, 'image/svg+xml', fname);
    showToast(`Downloaded SVG file: ${fname}`);
  }

  async function exportSelectedPdfPagesDxf() {
    if (state.sourceType !== 'pdf' || !state.pdfDoc) return;
    const pages = Array.from(state.pdfSelectedPages).sort((a, b) => a - b);
    if (pages.length === 0) {
      showToast('Select at least one PDF page to export.', true);
      return;
    }

    const base = (state.fileName || 'drawing').replace(/\.[^.]+$/, '');
    setLoading(true, `Exporting ${pages.length} selected PDF page(s)...`);

    try {
      for (let i = 0; i < pages.length; i++) {
        const pageNum = pages[i];
        setLoading(true, `Converting Page ${pageNum} (${i + 1} of ${pages.length})...`);

        let pageResult;
        if (pageNum === state.pdfPageNum && state.result) {
          pageResult = state.result;
        } else {
          const rendered = await window.CADPdfExtractor.renderPageToCanvas(state.pdfDoc, pageNum, 2.5);
          if (state.mode === 'pdf-vector') {
            pageResult = await window.CADPdfExtractor.extractVectorsFromPage(
              rendered.page,
              rendered.viewport,
              { curveSegments: state.curveSegments, includeText: state.includeText }
            );
          } else {
            const sCtx = rendered.canvas.getContext('2d', { willReadFrequently: true });
            const imgData = sCtx.getImageData(0, 0, rendered.width, rendered.height);
            pageResult = window.CADRasterTracer.traceImageData(imgData, {
              mode: state.mode,
              autoThreshold: state.autoThreshold,
              threshold: state.threshold,
              invert: state.invert,
              despeckle: state.despeckle,
              simplify: state.simplify,
              minLength: state.minLength,
              orthoSnap: state.orthoSnap,
              orthoAngle: state.orthoAngle,
              ortho45: state.ortho45
            });
          }
        }

        const dxfContent = window.CADDxfExporter.generateDxfR12(pageResult, {
          units: state.units,
          entityMode: state.entityMode,
          scale: state.scale,
          originBottomLeft: state.originZero,
          visibleLayers: state.visibleLayers,
          includeFrame: state.includeFrame
        });

        downloadBlob(dxfContent, 'application/dxf', `${base}_page${pageNum}.dxf`);
        // Brief pause between downloads so browser does not throttle multiple files
        if (i < pages.length - 1) {
          await new Promise(r => setTimeout(r, 250));
        }
      }
      showToast(`Downloaded ${pages.length} AutoCAD DXF file${pages.length > 1 ? 's' : ''}!`);
    } catch (err) {
      console.error(err);
      showToast('Batch export error: ' + err.message, true);
    } finally {
      setLoading(false);
    }
  }

  // ---- Event Wiring ----

  function bindEvents() {
    window.addEventListener('resize', resizeCanvas);

    // File open & drag-drop
    dom.btnOpenFile.addEventListener('click', () => dom.fileInput.click());
    dom.btnDropBrowse.addEventListener('click', () => dom.fileInput.click());
    dom.fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    const container = dom.canvasContainer;
    ['dragenter', 'dragover'].forEach(ev => {
      container.addEventListener(ev, (e) => {
        e.preventDefault();
        container.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      container.addEventListener(ev, (e) => {
        e.preventDefault();
        container.classList.remove('drag-over');
      });
    });
    container.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    });

    // Built-in samples
    dom.btnSamplePdf.addEventListener('click', () => loadBuiltInSample('pdf'));
    dom.btnSampleFloorPlan.addEventListener('click', () => loadBuiltInSample('floorplan'));
    dom.btnSampleFlange.addEventListener('click', () => loadBuiltInSample('flange'));

    // PDF pagination & page selector
    dom.btnPrevPage.addEventListener('click', () => {
      if (state.pdfPageNum > 1) loadPdfPage(state.pdfPageNum - 1, !state.userOverrodeMode);
    });
    dom.btnNextPage.addEventListener('click', () => {
      if (state.pdfPageNum < state.pdfPageCount) loadPdfPage(state.pdfPageNum + 1, !state.userOverrodeMode);
    });
    dom.pdfPageInput.addEventListener('change', () => {
      jumpToPdfPage(dom.pdfPageInput.value);
    });
    dom.pdfPageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        jumpToPdfPage(dom.pdfPageInput.value);
        dom.pdfPageInput.blur();
      }
    });
    dom.selPdfPage.addEventListener('change', () => {
      jumpToPdfPage(dom.selPdfPage.value);
    });
    dom.btnSelectAllPages.addEventListener('click', () => {
      state.pdfSelectedPages.clear();
      for (let p = 1; p <= state.pdfPageCount; p++) state.pdfSelectedPages.add(p);
      syncPdfPageSelectionUI();
    });
    dom.btnSelectCurrentPage.addEventListener('click', () => {
      state.pdfSelectedPages = new Set([state.pdfPageNum]);
      syncPdfPageSelectionUI();
    });
    dom.btnApplyPageRange.addEventListener('click', () => {
      const parsed = window.CADPdfExtractor.parsePageSelection(dom.pdfRangeInput.value, state.pdfPageCount);
      if (parsed.length === 0) {
        showToast(`Enter valid pages between 1 and ${state.pdfPageCount} (e.g. 1, 2-3).`, true);
        return;
      }
      state.pdfSelectedPages = new Set(parsed);
      syncPdfPageSelectionUI();
      if (!parsed.includes(state.pdfPageNum)) {
        loadPdfPage(parsed[0], false);
      }
      showToast(`Selected pages: ${parsed.join(', ')}`);
    });
    dom.pdfRangeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dom.btnApplyPageRange.click();
    });
    dom.btnBatchExportDxf.addEventListener('click', exportSelectedPdfPagesDxf);

    // Mode buttons
    dom.modeSelector.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!btn.disabled) {
          state.userOverrodeMode = true;
          setMode(btn.dataset.mode, true);
        }
      });
    });

    // Raster tuning controls
    dom.chkAutoThreshold.addEventListener('change', () => {
      state.autoThreshold = dom.chkAutoThreshold.checked;
      dom.rngThreshold.disabled = state.autoThreshold;
      dom.valThreshold.textContent = state.autoThreshold ? 'Auto' : String(state.threshold);
      scheduleRetrace();
    });

    dom.rngThreshold.addEventListener('input', () => {
      state.threshold = parseInt(dom.rngThreshold.value, 10);
      dom.valThreshold.textContent = String(state.threshold);
      scheduleRetrace();
    });

    dom.chkInvert.addEventListener('change', () => {
      state.invert = dom.chkInvert.checked;
      scheduleRetrace();
    });

    dom.rngSimplify.addEventListener('input', () => {
      state.simplify = parseFloat(dom.rngSimplify.value);
      dom.valSimplify.textContent = state.simplify.toFixed(1) + ' px';
      scheduleRetrace();
    });

    dom.rngMinLength.addEventListener('input', () => {
      state.minLength = parseInt(dom.rngMinLength.value, 10);
      dom.valMinLength.textContent = state.minLength + ' px';
      scheduleRetrace();
    });

    dom.rngDespeckle.addEventListener('input', () => {
      state.despeckle = parseInt(dom.rngDespeckle.value, 10);
      dom.valDespeckle.textContent = String(state.despeckle);
      scheduleRetrace();
    });

    dom.chkOrthoSnap.addEventListener('change', () => {
      state.orthoSnap = dom.chkOrthoSnap.checked;
      dom.chkOrtho45.disabled = !state.orthoSnap;
      dom.rngOrthoAngle.disabled = !state.orthoSnap;
      scheduleRetrace();
    });

    dom.chkOrtho45.addEventListener('change', () => {
      state.ortho45 = dom.chkOrtho45.checked;
      scheduleRetrace();
    });

    dom.rngOrthoAngle.addEventListener('input', () => {
      state.orthoAngle = parseInt(dom.rngOrthoAngle.value, 10);
      dom.valOrthoAngle.textContent = state.orthoAngle + '°';
      scheduleRetrace();
    });

    dom.btnResetParams.addEventListener('click', () => {
      state.autoThreshold = true;
      state.threshold = 160;
      state.invert = false;
      state.simplify = 1.5;
      state.minLength = 6;
      state.despeckle = 1;
      state.orthoSnap = false;
      state.ortho45 = false;
      state.orthoAngle = 6;

      dom.chkAutoThreshold.checked = true;
      dom.rngThreshold.disabled = true;
      dom.rngThreshold.value = 160;
      dom.valThreshold.textContent = 'Auto';
      dom.chkInvert.checked = false;
      dom.rngSimplify.value = 1.5;
      dom.valSimplify.textContent = '1.5 px';
      dom.rngMinLength.value = 6;
      dom.valMinLength.textContent = '6 px';
      dom.rngDespeckle.value = 1;
      dom.valDespeckle.textContent = '1';
      dom.chkOrthoSnap.checked = false;
      dom.chkOrtho45.checked = false;
      dom.chkOrtho45.disabled = true;
      dom.rngOrthoAngle.disabled = true;
      dom.rngOrthoAngle.value = 6;
      dom.valOrthoAngle.textContent = '6°';
      scheduleRetrace();
    });

    // PDF Vector options
    dom.chkIncludeText.addEventListener('change', () => {
      state.includeText = dom.chkIncludeText.checked;
      scheduleRetrace();
    });
    dom.rngCurveSegs.addEventListener('input', () => {
      state.curveSegments = parseInt(dom.rngCurveSegs.value, 10);
      dom.valCurveSegs.textContent = state.curveSegments + ' segs';
      scheduleRetrace();
    });

    // Scale & DXF options
    dom.selUnits.addEventListener('change', () => {
      state.units = dom.selUnits.value;
      dom.calUnitSuffix.textContent = state.units;
      updateOutputDimensionsUI();
    });

    dom.numScale.addEventListener('change', () => {
      const val = parseFloat(dom.numScale.value);
      if (isFinite(val) && val > 0) {
        state.scale = val;
        updateOutputDimensionsUI();
      }
    });

    dom.btnCalibrate.addEventListener('click', () => {
      if (state.calibrating) cancelCalibration();
      else startCalibration();
    });
    dom.btnCancelCal.addEventListener('click', cancelCalibration);
    dom.btnApplyCal.addEventListener('click', applyCalibration);
    dom.calRealDist.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCalibration();
    });

    dom.selEntityMode.addEventListener('change', () => {
      state.entityMode = dom.selEntityMode.value;
    });
    dom.chkOriginZero.addEventListener('change', () => {
      state.originZero = dom.chkOriginZero.checked;
    });
    dom.chkIncludeFrame.addEventListener('change', () => {
      state.includeFrame = dom.chkIncludeFrame.checked;
    });

    // Exports
    dom.btnExportDxf.addEventListener('click', exportDxf);
    dom.btnExportSvg.addEventListener('click', exportSvg);

    // Viewport toolbar
    dom.viewModeGroup.querySelectorAll('.seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.dataset.view;
        dom.viewModeGroup.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderViewport();
      });
    });

    dom.rngOpacity.addEventListener('input', () => {
      state.underlayOpacity = parseInt(dom.rngOpacity.value, 10) / 100;
      renderViewport();
    });

    dom.btnZoomIn.addEventListener('click', () => zoomByCenter(1.25));
    dom.btnZoomOut.addEventListener('click', () => zoomByCenter(0.8));
    dom.btnFitView.addEventListener('click', fitToView);
    dom.btnToggleGrid.addEventListener('click', () => {
      state.showGrid = !state.showGrid;
      dom.btnToggleGrid.classList.toggle('active', state.showGrid);
      renderViewport();
    });

    // Canvas pan, zoom, coordinate tracking & calibration click
    dom.cadCanvas.addEventListener('wheel', (e) => {
      if (!state.sourceCanvas) return;
      e.preventDefault();
      const rect = dom.cadCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const newZoom = Math.max(0.08, Math.min(25, state.zoom * factor));
      state.panX = mx - (mx - state.panX) * (newZoom / state.zoom);
      state.panY = my - (my - state.panY) * (newZoom / state.zoom);
      state.zoom = newZoom;
      updateZoomLabel();
      renderViewport();
    }, { passive: false });

    dom.cadCanvas.addEventListener('mousedown', (e) => {
      if (!state.sourceCanvas) return;
      if (state.calibrating && e.button === 0) {
        const pt = screenToDrawing(e.clientX, e.clientY);
        handleCalibrationClick(pt);
        return;
      }
      state.isPanning = true;
      state.lastMouseX = e.clientX;
      state.lastMouseY = e.clientY;
      dom.canvasContainer.classList.add('panning');
    });

    window.addEventListener('mousemove', (e) => {
      if (!state.sourceCanvas) return;

      // Update live CAD world coordinate readout (Y-up!)
      const pt = screenToDrawing(e.clientX, e.clientY);
      const cadX = (pt.x * state.scale).toFixed(1);
      const cadY = ((state.height - pt.y) * state.scale).toFixed(1);
      dom.statusCoord.textContent = `X: ${cadX} ${state.units}  Y: ${cadY} ${state.units}`;

      if (state.isPanning) {
        state.panX += e.clientX - state.lastMouseX;
        state.panY += e.clientY - state.lastMouseY;
        state.lastMouseX = e.clientX;
        state.lastMouseY = e.clientY;
        renderViewport();
      }
    });

    window.addEventListener('mouseup', () => {
      if (state.isPanning) {
        state.isPanning = false;
        dom.canvasContainer.classList.remove('panning');
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'f' || e.key === 'F') fitToView();
      if (e.key === 'g' || e.key === 'G') {
        state.showGrid = !state.showGrid;
        dom.btnToggleGrid.classList.toggle('active', state.showGrid);
        renderViewport();
      }
      if (e.key === 'Escape' && state.calibrating) cancelCalibration();
    });
  }

  function zoomByCenter(factor) {
    const rect = dom.cadCanvas.getBoundingClientRect();
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const newZoom = Math.max(0.08, Math.min(25, state.zoom * factor));
    state.panX = cx - (cx - state.panX) * (newZoom / state.zoom);
    state.panY = cy - (cy - state.panY) * (newZoom / state.zoom);
    state.zoom = newZoom;
    updateZoomLabel();
    renderViewport();
  }

  // Initialize
  window.addEventListener('DOMContentLoaded', () => {
    cacheDom();
    bindEvents();
    resizeCanvas();
  });
})();
