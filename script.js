const canvas = document.getElementById('drawingCanvas');
const ctx = canvas.getContext('2d');

const undoBtn = document.getElementById('undoBtn');
const clearBtn = document.getElementById('clearBtn');
const fillBtn = document.getElementById('fillBtn');
const canvasPanel = document.getElementById('canvasPanel');

const vertexCount = document.getElementById('vertexCount');
const segmentCount = document.getElementById('segmentCount');
const areaStat = document.getElementById('areaStat');
const areaValue = document.getElementById('areaValue');
const statusText = document.getElementById('statusText');

const exportBtn = document.getElementById('exportBtn');
const scaleInput = document.getElementById('scaleInput');
const cellSize = document.getElementById('cellSize');
const pinoutPanel = document.getElementById('pinoutPanel');
const pinoutBody = document.getElementById('pinoutBody');
const pinoutSummary = document.getElementById('pinoutSummary');
const pinoutCsvBtn = document.getElementById('pinoutCsvBtn');

const cellTypeSelect = document.getElementById('cellTypeSelect');
const groundLabel = document.getElementById('groundLabel');
const marginInput = document.getElementById('marginInput');
const groundSelect = document.getElementById('groundSelect');
const kicadBtn = document.getElementById('kicadBtn');
const fillStat = document.getElementById('fillStat');
const cellCount = document.getElementById('cellCount');
const gridSize = document.getElementById('gridSize');
const channelCount = document.getElementById('channelCount');
const cableBtn = document.getElementById('cableBtn');
const neckInput = document.getElementById('neckInput');
const neckLabel = document.getElementById('neckLabel');

let vertices = [];
// Cable edge: index of the outline edge (vertex i to i+1) the tail leaves
// from, or null. pickingEdge is true while waiting for the user to click it.
let cableEdge = null;
let pickingEdge = false;
let hoverEdge = null;
let pointer = null;
let closed = false;
let dpr = 1;
let width = 0;
let height = 0;

// Result of the last fill (null when the outline hasn't been filled).
let fill = null;
let hoverCell = null;

const COLORS = {
  line: '#60a5fa',
  glow: '#3b82f6',
  preview: '#38bdf8',
  vertex: '#e0f2fe',
  first: '#34d399',
  fill: 'rgba(56, 189, 248, 0.13)',
  previewFill: 'rgba(56, 189, 248, 0.09)',
  cellBox: 'rgba(148, 163, 184, 0.35)',
  rowElec: 'rgba(251, 191, 36, 0.85)',   // R..E2 / R..E3 (row-shared)
  colElec: 'rgba(96, 165, 250, 0.85)',   // C..E1 / C..E4 (column-shared)
  hover: '#f472b6',
  cable: '#fb923c',
  wire: {
    sc: '#a78bfa',    // SC wires (In2.Cu)
    sd: '#34d399',    // SD wires (B.Cu)
    power: '#f87171', // 3.3V / GND at the tail end (F.Cu)
    nmos: '#fbbf24'   // LED control (In1.Cu)
  },
  finger: '#e2e8f0',  // tail end fingers (J1)
  layer: {            // capacitive wires, by copper layer
    'F.Cu': '#f87171',
    'In1.Cu': '#34d399',
    'In2.Cu': '#a78bfa'
  }
};

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = rect.width;
  height = rect.height;

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  // Draw in CSS pixels, even on high-density screens.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

function getPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top
  };
}

function polygonArea(points) {
  let sum = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }

  return Math.abs(sum) / 2;
}

function tracePoints(points, close = false) {
  if (!points.length) return;

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }

  if (close) ctx.closePath();
}

function strokePath(color, lineWidth = 2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawPolygonFill(points, fillColor) {
  if (points.length < 3) return;

  tracePoints(points, true);
  ctx.fillStyle = fillColor;
  ctx.fill();
}

function drawEdges() {
  if (vertices.length < 2) return;

  tracePoints(vertices, closed);

  // Subtle outer glow.
  ctx.save();
  ctx.strokeStyle = COLORS.glow;
  ctx.lineWidth = 7;
  ctx.globalAlpha = 0.13;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  tracePoints(vertices, closed);
  strokePath(COLORS.line, 2);
}

// Cable edge (orange), the edge under the cursor while picking, and the
// tail outline the export will add.
function drawCable() {
  const n = vertices.length;
  const edgeLine = (i, dash, lineWidth) => {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = COLORS.cable;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  if (fill && fill.tail && !fill.tail.error) {
    const k = pxPerMm();
    // Capacitive: the lower board's tail (fainter) under the upper one.
    [fill.tail.lower, fill.tail].filter(Boolean).forEach((t, i, all) => {
      const pts = t.tail.map((p) => ({ x: fill.origin.x + p.x * k, y: fill.origin.y + p.y * k }));
      tracePoints(pts, true);
      ctx.save();
      ctx.fillStyle = 'rgba(251, 146, 60, 0.10)';
      ctx.fill();
      ctx.setLineDash(i < all.length - 1 ? [2, 4] : [6, 5]);
      ctx.strokeStyle = COLORS.cable;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    });
  }
  if (fill && fill.tail && !fill.tail.error && fill.tail.wires) {
    const k = pxPerMm();
    const toPx = (p) => ({ x: fill.origin.x + p.x * k, y: fill.origin.y + p.y * k });
    ctx.save();
    ctx.lineWidth = Math.max(0.6, 0.2 * k);
    ctx.lineJoin = 'round';
    // Tail end fingers (J1), 3 mm long, drawn under the wires.
    ctx.strokeStyle = COLORS.finger;
    (fill.tail.wires.fingers || []).forEach((p) => {
      const a = toPx({ x: p.x - 1.5, y: p.y });
      const b = toPx({ x: p.x + 1.5, y: p.y });
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    });
    fill.tail.wires.tracks.forEach((t) => {
      ctx.strokeStyle = COLORS.wire[t.kind] || COLORS.layer[t.layer] || COLORS.wire.sd;
      ctx.beginPath();
      t.pts.map(toPx).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    });
    // Sensors left without wires get an orange ring.
    const missing = new Set(fill.tail.wires.skipped.map((s) => s.ref));
    ctx.strokeStyle = COLORS.cable;
    ctx.lineWidth = 2;
    fill.cells.forEach((c) => {
      if (!missing.has(c.ref)) return;
      const p = toPx(c);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, 1.2 * k), 0, 2 * Math.PI);
      ctx.stroke();
    });
    ctx.restore();
  }
  if (cableEdge != null && cableEdge < n) edgeLine(cableEdge, [], 4);
  if (pickingEdge && hoverEdge != null) edgeLine(hoverEdge, [6, 5], 3);
}

// Index of the outline edge within 10 px of the point, or null.
function nearestEdge(pt) {
  let best = null;
  let bestD = 10;
  vertices.forEach((a, i) => {
    const b = vertices[(i + 1) % vertices.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L)) : 0;
    const d = Math.hypot(pt.x - a.x - t * dx, pt.y - a.y - t * dy);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

function drawPreview() {
  if (!pointer || !vertices.length || closed) return;

  const last = vertices[vertices.length - 1];
  const first = vertices[0];

  // Preview the potential polygon using the cursor as its next vertex.
  // This fill is temporary; it does not modify the saved vertices.
  if (vertices.length >= 2) {
    const previewPolygon = [...vertices, pointer];
    drawPolygonFill(previewPolygon, COLORS.previewFill);
  }

  // Dashed closing edge from cursor back to the first vertex.
  ctx.save();
  ctx.setLineDash([5, 6]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = COLORS.preview;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(pointer.x, pointer.y);
  ctx.lineTo(first.x, first.y);
  ctx.stroke();
  ctx.restore();

  // Solid live segment from the last placed point to the cursor.
  ctx.save();
  ctx.strokeStyle = COLORS.preview;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(pointer.x, pointer.y);
  ctx.stroke();
  ctx.restore();

  // Cursor target.
  ctx.save();
  ctx.beginPath();
  ctx.arc(pointer.x, pointer.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.preview;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(pointer.x, pointer.y, 10, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(56,189,248,.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawVertices() {
  vertices.forEach((v, index) => {
    ctx.save();

    // Soft halo around each handle.
    ctx.beginPath();
    ctx.arc(v.x, v.y, index === 0 ? 10 : 8, 0, Math.PI * 2);
    ctx.fillStyle = index === 0
      ? 'rgba(52,211,153,.12)'
      : 'rgba(96,165,250,.10)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(v.x, v.y, index === 0 ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = index === 0 ? COLORS.first : COLORS.vertex;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = index === 0 ? '#a7f3d0' : COLORS.line;
    ctx.stroke();

    ctx.restore();
  });
}

function render() {
  ctx.clearRect(0, 0, width, height);

  if (closed) {
    drawPolygonFill(vertices, COLORS.fill);
  } else if (vertices.length >= 3) {
    // Show the currently committed vertices as a tentative shape.
    drawPolygonFill(vertices, COLORS.fill);
  }

  drawCells();
  drawEdges();
  drawCable();
  drawPreview();
  drawVertices();
  drawScaleBar();
  updateUI();
}

function updateUI() {
  const n = vertices.length;

  vertexCount.textContent = n;
  segmentCount.textContent = closed ? n : Math.max(0, n - 1);

  undoBtn.disabled = n === 0;
  clearBtn.disabled = n === 0;
  fillBtn.disabled = n < 3;
  exportBtn.disabled = !fill || fill.cells.length === 0;
  kicadBtn.disabled = exportBtn.disabled;
  cableBtn.disabled = !closed;
  cableBtn.classList.toggle('active', pickingEdge);

  fillStat.hidden = !fill;
  if (!fill || !fill.cells.length) pinoutPanel.hidden = true;
  if (fill) {
    cellCount.textContent = fill.cells.length;
    gridSize.textContent = fill.cells.length
      ? `${fill.rowCount} rows × ${fill.colCount} cols`
      : '—';
    channelCount.textContent = fill.cells.length ? fill.channelText : '—';
  }

  const tail = fill && fill.tail;
  if (pickingEdge) {
    statusText.textContent = 'Click the outline edge where the cable should leave (left or right side) · Esc to cancel';
  } else if (hoverCell) {
    statusText.textContent = `Cell r${hoverCell.row} c${hoverCell.col} · ${hoverText(hoverCell)}`;
  } else if (tail && tail.error) {
    statusText.textContent = `Cable edge: ${tail.error}`;
  } else if (tail && tail.lower) {
    statusText.textContent =
      `Filled · tails on the ${tail.side}: upper neck ${tail.neckWidth.toFixed(1)} mm to J1, ` +
      `lower neck ${tail.lower.neckWidth.toFixed(1)} mm to J2, ${tail.neckLength} mm long · ` +
      upperWireText(tail.wires) + ' · lower board wires come next';
  } else if (tail) {
    statusText.textContent =
      `Filled · tail on the ${tail.side}: neck ${tail.neckWidth.toFixed(1)} × ${tail.neckLength} mm, ` +
      `end ${tail.endWidth.toFixed(1)} mm wide · ` + wireText(tail.wires);
  } else if (fill && fill.cells.length === 0) {
    statusText.textContent = 'No cell fits inside this outline at the current pitch';
  } else if (fill && fill.splitLines && fill.splitLines.length) {
    statusText.textContent =
      `Filled · ${fill.splitLines.length} row/col line(s) are split by the outline ` +
      `(${fill.splitLines.slice(0, 4).join(', ')}${fill.splitLines.length > 4 ? '…' : ''})`;
  } else if (closed) {
    statusText.textContent = fill ? 'Outline filled' : 'Outline completed';
  }

  if (closed) {
    const mm2 = polygonArea(vertices) / (pxPerMm() ** 2);
    areaStat.hidden = false;
    areaValue.textContent = `${mm2.toFixed(1)} mm²`;
  } else {
    if (!hoverCell) statusText.textContent = n === 0
      ? 'Ready to draw'
      : `${n} point${n === 1 ? '' : 's'} placed`;

    areaStat.hidden = true;
  }
}

function addVertex(point) {
  if (closed) return;

  vertices.push(point);
  pointer = point;
  render();
}

function undo() {
  if (!vertices.length) return;

  // Undo first removes a fill, then reopens/edits the outline.
  if (fill) {
    fill = null;
    hoverCell = null;
    render();
    return;
  }

  closed = false;
  vertices.pop();
  cableEdge = null;
  pickingEdge = false;

  pointer = vertices.length
    ? { ...vertices[vertices.length - 1] }
    : null;

  render();
}

function clearDrawing() {
  vertices = [];
  pointer = null;
  closed = false;
  fill = null;
  hoverCell = null;
  cableEdge = null;
  pickingEdge = false;
  hoverEdge = null;
  render();
}

function finishDrawing() {
  if (vertices.length < 3 || closed) return;

  closed = true;
  pointer = null;
  render();
}

canvas.addEventListener('pointermove', (e) => {
  if (closed && pickingEdge) {
    hoverEdge = nearestEdge(getPoint(e));
    render();
    return;
  }
  if (closed) {
    updateHover(getPoint(e));
    return;
  }
  pointer = getPoint(e);
  render();
});

canvas.addEventListener('pointerleave', () => {
  pointer = null;
  hoverCell = null;
  render();
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && closed && pickingEdge) {
    e.preventDefault();
    const i = nearestEdge(getPoint(e));
    if (i == null) return;
    // Clicking the current cable edge again removes it.
    cableEdge = i === cableEdge ? null : i;
    pickingEdge = false;
    hoverEdge = null;
    if (fill) runFill();
    else render();
    return;
  }
  if (e.button !== 0 || closed) return;

  e.preventDefault();
  const point = getPoint(e);

  // Clicking near the first vertex closes the polygon.
  if (vertices.length >= 3) {
    const first = vertices[0];
    const distance = Math.hypot(
      point.x - first.x,
      point.y - first.y
    );

    if (distance < 14) {
      finishDrawing();
      return;
    }
  }

  addVertex(point);
});

undoBtn.addEventListener('click', undo);
clearBtn.addEventListener('click', clearDrawing);
fillBtn.addEventListener('click', () => {
  if (vertices.length < 3) return;
  closed = true;
  pointer = null;
  runFill();
});

exportBtn.addEventListener('click', exportFill);
kicadBtn.addEventListener('click', exportKicad);
cableBtn.addEventListener('click', () => {
  pickingEdge = !pickingEdge;
  hoverEdge = null;
  render();
});

// Zoom: rescale the drawn points so the outline keeps its size in mm.
let lastScale = pxPerMm();
scaleInput.addEventListener('input', () => {
  const k = pxPerMm();
  const r = k / lastScale;
  lastScale = k;
  vertices = vertices.map((v) => ({ x: v.x * r, y: v.y * r }));
  if (fill) runFill();
  else render();
});

cellTypeSelect.addEventListener('change', () => {
  updateCellTypeUI();
  if (fill) runFill();
  else render();
});

// Re-run the fill live when a parameter changes.
[marginInput, groundSelect, neckInput].forEach((input) => {
  input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => {
    if (fill) runFill();
    else render();
  });
});

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  }

  if (e.key === 'Escape') {
    pointer = null;
    pickingEdge = false;
    hoverEdge = null;
    render();
  }
});

/* ------------------------------------------------------------------ */
/*  Sensor fill                                                        */
/* ------------------------------------------------------------------ */

// Cell types. Each one's pitch is fixed by its KiCad template; it is not a
// user setting.
//
//   photodiode  TCS34725 unit from singleunit_corner.kicad_pcb, pitch from
//               4b4TCS.kicad_pcb (4.415 x 4.796 mm). Every sensor has its own
//               I2C pair (/SCn, /SDn); 3.3V, GND and /NMOS Cntrl are shared.
//               The LED + resistor sit at the cell's bottom-right corner, so a
//               cell only gets them when its right, lower and diagonal
//               neighbours exist (the 4x4 has 9 LEDs for 16 sensors).
//   capacitive  CoinFT-style comb cell from pads.kicad_pcb, 8 mm pitch, nets
//               shared along rows and columns.
const CELL_TYPES = {
  photodiode: {
    label: 'Photodiode (TCS34725)',
    get tpl() { return window.PHOTODIODE_TEMPLATE; },
    get pitchX() { return this.tpl.pitchX; },
    get pitchY() { return this.tpl.pitchY; }
  },
  capacitive: {
    label: 'Capacitive (CoinFT comb)',
    get tpl() { return window.CELL_TEMPLATE; },
    get pitchX() { return this.tpl.pitch; },
    get pitchY() { return this.tpl.pitch; }
  }
};

function cellType() { return cellTypeSelect.value; }

function updateCellTypeUI() {
  const t = CELL_TYPES[cellType()];
  cellSize.textContent = cellType() === 'capacitive'
    ? `Cell ${t.pitchX} × ${t.pitchY} mm · pad ${t.tpl.pad} mm`
    : `Cell ${t.pitchX} × ${t.pitchY} mm`;
  groundLabel.hidden = cellType() !== 'capacitive';
  // Both cell types can have a cable tail (tail.js).
  neckLabel.hidden = false;
}

function num(input, fallback) {
  const v = parseFloat(input.value);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function pxPerMm() { return num(scaleInput, 4); }

function fillParams() {
  const type = cellType();
  const t = CELL_TYPES[type];
  const p = {
    type,
    px: t.pitchX,
    py: t.pitchY,
    margin: Math.max(0, parseFloat(marginInput.value) || 0)
  };
  if (type === 'capacitive') {
    p.pitch = t.pitchX;
    p.pad = t.tpl.pad;
  }
  return p;
}

// Even-odd point in polygon.
function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function segmentsIntersect(p1, p2, p3, p4) {
  const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(p3, p4, p1);
  const d2 = d(p3, p4, p2);
  const d3 = d(p1, p2, p3);
  const d4 = d(p1, p2, p4);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

// True when the axis-aligned rectangle [x, x+w] x [y, y+h] lies entirely
// inside the polygon: all corners inside, no outline vertex inside the
// rectangle, and no outline edge crossing a rectangle edge. This is what
// makes concave outlines (L shapes, notches) come out right.
function rectInside(x, y, w, h, poly) {
  const c = [
    { x, y }, { x: x + w, y },
    { x: x + w, y: y + h }, { x, y: y + h }
  ];

  if (!c.every((p) => pointInPolygon(p, poly))) return false;

  for (const v of poly) {
    if (v.x > x && v.x < x + w && v.y > y && v.y < y + h) return false;
  }

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    for (let k = 0; k < 4; k++) {
      if (segmentsIntersect(a, b, c[k], c[(k + 1) % 4])) return false;
    }
  }
  return true;
}

// Polygon in mm (y down, same as KiCad), origin at the outline's top-left.
function outlineMm() {
  const k = pxPerMm();
  const minX = Math.min(...vertices.map((v) => v.x));
  const minY = Math.min(...vertices.map((v) => v.y));
  return {
    origin: { x: minX, y: minY },
    poly: vertices.map((v) => ({ x: (v.x - minX) / k, y: (v.y - minY) / k }))
  };
}

// Place cells for one grid offset. A cell fits when its whole pitch
// rectangle, grown by the margin, lies inside the outline.
function placeCells(poly, ox, oy, p) {
  const maxX = Math.max(...poly.map((v) => v.x));
  const maxY = Math.max(...poly.map((v) => v.y));
  const out = [];

  for (let gy = 0; oy + (gy + 1) * p.py <= maxY + 1e-9; gy++) {
    for (let gx = 0; ox + (gx + 1) * p.px <= maxX + 1e-9; gx++) {
      const x = ox + gx * p.px;
      const y = oy + gy * p.py;
      if (rectInside(x - p.margin, y - p.margin, p.px + 2 * p.margin, p.py + 2 * p.margin, poly)) {
        out.push({ gx, gy, x, y });
      }
    }
  }
  return out;
}

function runFill() {
  const p = fillParams();
  const { origin, poly } = outlineMm();

  // Slide the grid over one pitch in both axes and keep the offset that
  // fits the most cells; ties go to the most centred arrangement.
  const steps = 16;
  let best = null;

  const cx = poly.reduce((s, v) => s + v.x, 0) / poly.length;
  const cy = poly.reduce((s, v) => s + v.y, 0) / poly.length;

  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const ox = (i / steps) * p.px;
      const oy = (j / steps) * p.py;
      const cells = placeCells(poly, ox, oy, p);
      if (!cells.length) continue;

      const mx = cells.reduce((s, c) => s + c.x, 0) / cells.length + p.px / 2;
      const my = cells.reduce((s, c) => s + c.y, 0) / cells.length + p.py / 2;
      const offCentre = Math.hypot(mx - cx, my - cy);

      if (!best || cells.length > best.cells.length ||
          (cells.length === best.cells.length && offCentre < best.offCentre - 1e-6)) {
        best = { cells, offCentre };
      }
    }
  }

  fill = buildFill(best ? best.cells : [], p, origin, poly);
  hoverCell = null;
  renderPinout();
  render();
}

function buildFill(cells, p, origin, poly) {
  const gys = [...new Set(cells.map((c) => c.gy))].sort((a, b) => a - b);
  const gxs = [...new Set(cells.map((c) => c.gx))].sort((a, b) => a - b);
  const rowOf = new Map(gys.map((g, i) => [g, i + 1]));
  const colOf = new Map(gxs.map((g, i) => [g, i + 1]));

  cells.sort((a, b) => a.gy - b.gy || a.gx - b.gx);

  const base = cells.map((c) => ({
    gx: c.gx,
    gy: c.gy,
    row: rowOf.get(c.gy),
    col: colOf.get(c.gx),
    // Cell centre in mm, relative to the outline's top-left.
    x: c.x + p.px / 2,
    y: c.y + p.py / 2
  }));

  const result = {
    params: p,
    type: p.type,
    origin,
    poly,
    cells: base,
    rowCount: gys.length,
    colCount: gxs.length
  };

  if (p.type === 'photodiode') {
    buildPhotodiode(result);
    result.tail = window.buildPhotodiodeTail(result, cableEdge, num(neckInput, 60));
    // With a wired tail the pinout becomes the tail end connector J1.
    if (result.tail && !result.tail.error) result.pinout = window.buildPhotodiodePinout(result);
  } else {
    buildCapacitive(result);
    // One tail per board (upper, and lower in .lower), ending in J1 / J2.
    result.tail = window.buildCapacitiveTails(result, window.CELL_TEMPLATE, cableEdge, num(neckInput, 60));
    // With the upper board wired, J1's pins follow the wires.
    if (result.tail && result.tail.upperPinout) {
      result.pinout.raw = { ...result.pinout.raw, upper: result.tail.upperPinout };
      result.pinout.tables = capacitiveTables(result.pinout.raw);
    }
  }
  return result;
}

// Photodiode: sensors numbered row-major like 4b4TCS.kicad_pcb (U1 top-left).
function buildPhotodiode(f) {
  const occupied = new Set(f.cells.map((c) => `${c.gx},${c.gy}`));
  const has = (gx, gy) => occupied.has(`${gx},${gy}`);
  let leds = 0;

  f.cells.forEach((c, i) => {
    const n = i + 1;
    c.ref = `U${n}`;
    c.nets = { sc: `/SC${n}`, sd: `/SD${n}` };
    c.led = has(c.gx + 1, c.gy) && has(c.gx, c.gy + 1) && has(c.gx + 1, c.gy + 1);
    if (c.led) c.ledRef = `LED${++leds}`;
  });

  f.ledCount = leds;
  // One I2C pair per sensor (fixed TCS34725 address) + 3.3V, GND, /NMOS Cntrl.
  f.channels = 2 * f.cells.length + 3;
  f.channelText = `${f.channels} lines (${f.cells.length} SC + ${f.cells.length} SD + 3 shared) · ${leds} LEDs`;
  f.pinout = window.buildPhotodiodePinout(f);
}

// Capacitive: same naming as pads.kicad_pcb: column electrodes C<c>E1 /
// C<c>E4, row electrodes R<r>E2 / R<r>E3, shared shield S. The lower-board
// ground depends on the selected scheme:
//   individual: G<n> per cell, numbered row-major (as in pads.kicad_pcb)
//   diagonal:   G<r+c-1>, cells on the same anti-diagonal share a ground.
//               Any two cells in the same row or the same column get
//               different grounds, so an electrode shared along a row or
//               column still sees a unique ground per cell.
//   common:     one G for every cell.
function buildCapacitive(f) {
  f.cells.forEach((c, i) => {
    const { row, col } = c;
    c.nets = {
      colA: `C${col}E1`,
      colB: `C${col}E4`,
      rowA: `R${row}E2`,
      rowB: `R${row}E3`,
      gnd: groundSelect.value === 'common' ? 'G'
        : groundSelect.value === 'diagonal' ? `G${row + col - 1}`
        : `G${i + 1}`,
      shield: 'S'
    };
  });

  // A row (or column) whose cells aren't contiguous needs its shared nets
  // routed around a notch in the outline; flag those.
  const splitLines = [];
  const check = (key, other, label) => {
    const groups = new Map();
    f.cells.forEach((c) => {
      if (!groups.has(c[key])) groups.set(c[key], []);
      groups.get(c[key]).push(c[other]);
    });
    groups.forEach((list, k) => {
      list.sort((a, b) => a - b);
      for (let i = 1; i < list.length; i++) {
        if (list[i] - list[i - 1] > 1) { splitLines.push(`${label}${k}`); break; }
      }
    });
  };
  check('row', 'col', 'R');
  check('col', 'row', 'C');

  f.splitLines = splitLines;
  f.groundScheme = groundSelect.value;
  f.groundCount = new Set(f.cells.map((c) => c.nets.gnd)).size;
  // Each row contributes 2 row electrodes, each column 2 column electrodes.
  f.channels = 2 * f.rowCount + 2 * f.colCount;
  f.channelText = `${f.channels} (+${f.groundCount} G, 1 S)`;

  const po = window.buildPinout(f, window.CELL_TEMPLATE);
  f.pinout = { tables: capacitiveTables(po), raw: po };
}

// Short summary of the upper-board wiring for the status line.
function upperWireText(w) {
  if (!w) return '';
  if (w.note) return w.note;
  const lines = w.pins.length;
  if (!w.skipped.length) return `upper board wired: ${lines} lines to J1`;
  return `upper board: ${lines} lines to J1; not wired: ` +
    w.skipped.map((s) => `${s.what} (${s.why})`).join('; ');
}

function capacitiveTables(po) {
  return [['upper', 'Upper board'], ['lower', 'Lower board']]
    .filter(([key]) => po[key])
    .map(([key, label]) => ({ key, title: label, ...po[key] }));
}

// Short summary of the SC/SD wiring for the status line.
function wireText(w) {
  if (!w) return '';
  if (w.note) return w.note;
  const total = w.wired.length + w.skipped.length;
  const pins = w.fingers ? w.fingers.length : 0;
  const led = !w.nmos ? '' : w.nmos.wired ? ` · LED control wired to ${w.nmos.leds} LEDs`
    : w.nmos.why === 'no LEDs on this board' ? '' : ` · LED control not wired (${w.nmos.why})`;
  if (!w.skipped.length) return `all ${total} sensors wired to the ${pins} tail fingers (J1)${led}`;
  const byWhy = new Map();
  w.skipped.forEach((s) => byWhy.set(s.why, [...(byWhy.get(s.why) || []), s.ref]));
  const list = (refs) => refs.slice(0, 6).join(', ') + (refs.length > 6 ? ` +${refs.length - 6}` : '');
  return `${w.wired.length} of ${total} sensors wired to the ${pins} tail fingers (J1)${led}; not wired: ` +
    [...byWhy].map(([why, refs]) => `${list(refs)} (${why})`).join('; ');
}

function hoverText(c) {
  if (fill.type === 'photodiode') {
    const wires = fill.tail && !fill.tail.error && fill.tail.wires;
    const miss = wires && wires.skipped.find((s) => s.ref === c.ref);
    return `${c.ref} · ${c.nets.sc} / ${c.nets.sd}${c.led ? ` · ${c.ledRef} at corner` : ''}` +
      (miss ? ` · not wired: ${miss.why}` : '');
  }
  const n = c.nets;
  return `${n.colA}/${n.colB} · ${n.rowA}/${n.rowB} · ${n.gnd}`;
}

function cellToPx(c) {
  const k = pxPerMm();
  return { x: fill.origin.x + c.x * k, y: fill.origin.y + c.y * k };
}

function drawCells() {
  if (!fill) return;
  const k = pxPerMm();
  const { px, py } = fill.params;

  fill.cells.forEach((c) => {
    const { x, y } = cellToPx(c);

    // Pitch box.
    ctx.save();
    ctx.strokeStyle = c === hoverCell ? COLORS.hover : COLORS.cellBox;
    ctx.lineWidth = c === hoverCell ? 2 : 1;
    ctx.setLineDash(c === hoverCell ? [] : [3, 3]);
    ctx.strokeRect(x - (px * k) / 2, y - (py * k) / 2, px * k, py * k);
    ctx.restore();

    if (fill.type === 'photodiode') drawPhotodiode(c, x, y, k);
    else drawCapacitive(c, x, y, k);
  });
}

// Parts at their real offsets from the sensor (from the template).
function drawPhotodiode(c, x, y, k) {
  const fp = Object.fromEntries(window.PHOTODIODE_TEMPLATE.footprints.map((f) => [f.role, f]));
  const box = (dx, dy, w, h, fillStyle, stroke) => {
    ctx.fillStyle = fillStyle;
    ctx.fillRect(x + (dx - w / 2) * k, y + (dy - h / 2) * k, w * k, h * k);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + (dx - w / 2) * k, y + (dy - h / 2) * k, w * k, h * k);
    }
  };

  ctx.save();
  // TCS34725 body (2.0 x 2.4 mm) with its photodiode window.
  box(0, 0, 2.0, 2.4, 'rgba(96, 165, 250, 0.22)', 'rgba(147, 197, 253, 0.9)');
  box(0, -0.2, 0.7, 0.7, 'rgba(147, 197, 253, 0.55)');
  // Decoupling cap.
  if (fp.C) box(fp.C.dx, fp.C.dy, 0.6, 0.3, 'rgba(203, 213, 225, 0.75)');
  if (c.led) {
    if (fp.R) box(fp.R.dx, fp.R.dy, 0.3, 0.6, 'rgba(203, 213, 225, 0.75)');
    if (fp.LED) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.95)';
      ctx.beginPath();
      ctx.arc(x + (fp.LED.dx + 0.4) * k, y + (fp.LED.dy + 0.4) * k, Math.max(0.45 * k, 2), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawCapacitive(c, x, y, k) {
  const hs = (fill.params.pad * k) / 2;

  // Sensing area as four comb quadrants, like the single cell:
  // top/bottom = row electrodes (horizontal fingers),
  // left/right = column electrodes (vertical fingers).
  const tl = { x: x - hs, y: y - hs };
  const tr = { x: x + hs, y: y - hs };
  const br = { x: x + hs, y: y + hs };
  const bl = { x: x - hs, y: y + hs };
  const ctr = { x, y };
  const quads = [
    [tl, tr, COLORS.rowElec, 'h'],
    [br, bl, COLORS.rowElec, 'h'],
    [bl, tl, COLORS.colElec, 'v'],
    [tr, br, COLORS.colElec, 'v']
  ];

  quads.forEach(([a, b, color, dir]) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(ctr.x, ctr.y);
    ctx.closePath();
    ctx.fillStyle = color.replace('0.85', '0.12');
    ctx.fill();
    ctx.clip();

    // Fingers every ~0.6 mm, but never denser than 3 px on screen.
    const step = Math.max(0.6 * k, 3);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.2 * k, 0.75);
    ctx.beginPath();
    for (let t = -hs; t <= hs; t += step) {
      if (dir === 'h') { ctx.moveTo(x - hs, y + t); ctx.lineTo(x + hs, y + t); }
      else { ctx.moveTo(x + t, y - hs); ctx.lineTo(x + t, y + hs); }
    }
    ctx.stroke();
    ctx.restore();
  });

  ctx.save();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - hs, y - hs, hs * 2, hs * 2);
  ctx.restore();
}

function drawScaleBar() {
  const k = pxPerMm();
  const mm = k * 10 >= 40 ? 10 : 50;
  const len = mm * k;
  const x = 18;
  const y = height - 18;

  ctx.save();
  ctx.strokeStyle = '#8998b3';
  ctx.fillStyle = '#8998b3';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + len, y); ctx.lineTo(x + len, y - 4);
  ctx.stroke();
  ctx.font = '11px Inter, system-ui, sans-serif';
  ctx.fillText(`${mm} mm`, x + len + 6, y + 3);
  ctx.restore();
}

function updateHover(pt) {
  let found = null;
  if (fill) {
    const k = pxPerMm();
    const hx = (fill.params.px * k) / 2;
    const hy = (fill.params.py * k) / 2;
    found = fill.cells.find((c) => {
      const q = cellToPx(c);
      return Math.abs(pt.x - q.x) <= hx && Math.abs(pt.y - q.y) <= hy;
    }) || null;
  }
  if (found !== hoverCell) {
    hoverCell = found;
    render();
  }
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportKicad() {
  if (!fill || !fill.cells.length) return;
  try {
    if (fill.type === 'photodiode') {
      download('sensor_fill.kicad_pcb',
        window.generatePhotodiodePcb(fill, window.PHOTODIODE_TEMPLATE), 'text/plain');
      // Same 0.1 mm rules as the capacitive board: the lab's photodiode boards
      // have 0.18 mm pad gaps and 0.1-0.125 mm via gaps (mentor: keep them).
      setTimeout(() => download('sensor_fill.kicad_pro', window.generateKicadPro('sensor_fill'), 'application/json'), 300);
      statusText.textContent = 'Exported sensor_fill.kicad_pcb + sensor_fill.kicad_pro (KiCad 10 format)';
      return;
    }
    const pcb = window.generateKicadPcb(fill, window.CELL_TEMPLATE);
    download('sensor_fill.kicad_pcb', pcb, 'text/plain');
    // The project file carries the 0.1 mm design rules; keep it next to the board.
    setTimeout(() => download('sensor_fill.kicad_pro', window.generateKicadPro('sensor_fill'), 'application/json'), 300);
    statusText.textContent = 'Exported sensor_fill.kicad_pcb + sensor_fill.kicad_pro';
  } catch (err) {
    statusText.textContent = err.message;
  }
}

function renderPinout() {
  if (!fill || !fill.cells.length) {
    pinoutPanel.hidden = true;
    return;
  }
  pinoutPanel.hidden = false;

  const esc = (t) => String(t).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const problems = [];

  pinoutBody.innerHTML = fill.pinout.tables.map((t) => {
    if (t.overflow.length) problems.push(`${t.title}: ${t.overflow.length} net(s) don't fit`);
    const rows = t.pins.map((p) =>
      `<tr><td>${esc(p.pin)}</td><td class="${p.net ? '' : 'nc'}">${p.net ? esc(p.net) : 'NC'}</td></tr>`).join('');
    const over = t.overflow.length
      ? `<tr><td colspan="2" class="warn">No pin for: ${t.overflow.map(esc).join(', ')}</td></tr>` : '';
    const part = t.ref ? ` · ${esc(t.ref)} · ${esc(t.footprint)}` : '';
    return `<table>
      <caption>${esc(t.title)}${part} · ${t.used}/${t.pins.length} ${t.ref ? 'pins' : 'lines'}</caption>
      <tr><th>${t.ref ? 'Pin' : '#'}</th><th>Net</th></tr>${rows}${over}</table>`;
  }).join('');

  pinoutSummary.textContent = problems.length
    ? `⚠ ${problems.join(' · ')}`
    : fill.pinout.tables.map((t) => `${t.used} ${t.ref ? `${t.title.toLowerCase()} pins` : 'lines'}`).join(' + ') + ' used';
}

pinoutCsvBtn.addEventListener('click', () => {
  if (!fill || !fill.pinout) return;
  const lines = ['board,ref,footprint,pin,net'];
  fill.pinout.tables.forEach((t) => {
    t.pins.forEach((p) => lines.push(`${t.key},${t.ref || ''},"${t.footprint || ''}",${p.pin},${p.net || 'NC'}`));
    t.overflow.forEach((n) => lines.push(`${t.key},${t.ref || ''},"${t.footprint || ''}",NONE,${n}`));
  });
  download('sensor_fill_pinout.csv', lines.join('\n') + '\n', 'text/csv');
});

function exportFill() {
  if (!fill || !fill.cells.length) return;

  const r = (v) => Math.round(v * 1e4) / 1e4;
  const data = {
    units: 'mm',
    note: 'Coordinates are relative to the outline bounding box top-left, y down (KiCad convention).',
    cellType: fill.type,
    pitchX: fill.params.px,
    pitchY: fill.params.py,
    margin: fill.params.margin,
    rows: fill.rowCount,
    cols: fill.colCount,
    channels: fill.channels,
    pinout: fill.pinout.tables,
    outline: fill.poly.map((v) => [r(v.x), r(v.y)]),
    cells: fill.cells.map((c) => {
      const out = { row: c.row, col: c.col, x: r(c.x), y: r(c.y), nets: c.nets };
      if (fill.type === 'photodiode') {
        out.ref = c.ref;
        out.led = c.led ? c.ledRef : null;
      }
      return out;
    })
  };
  if (fill.tail && !fill.tail.error) {
    data.cable = {
      edge: fill.tail.edge,
      side: fill.tail.side,
      neckWidth: r(fill.tail.neckWidth),
      neckLength: fill.tail.neckLength,
      endWidth: r(fill.tail.endWidth),
      endLines: fill.tail.endLines,
      boardOutline: fill.tail.outline.map((v) => [r(v.x), r(v.y)]),
      wired: fill.tail.wires ? fill.tail.wires.wired : [],
      notWired: fill.tail.wires ? fill.tail.wires.skipped : [],
      ledControl: fill.tail.wires ? fill.tail.wires.nmos : null
    };
    if (fill.tail.lower) {
      data.cable.lower = {
        neckWidth: r(fill.tail.lower.neckWidth),
        endWidth: r(fill.tail.lower.endWidth),
        boardOutline: fill.tail.lower.outline.map((v) => [r(v.x), r(v.y)])
      };
    }
  }
  if (fill.type === 'capacitive') {
    data.groundScheme = fill.groundScheme;
    data.groundNets = fill.groundCount;
    data.splitLines = fill.splitLines;
  }

  download('sensor_fill.json', JSON.stringify(data, null, 2), 'application/json');
}

updateCellTypeUI();
const observer = new ResizeObserver(resizeCanvas);
observer.observe(canvasPanel);
resizeCanvas();
