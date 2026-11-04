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
const pitchInput = document.getElementById('pitchInput');
const padInput = document.getElementById('padInput');
const marginInput = document.getElementById('marginInput');
const groundSelect = document.getElementById('groundSelect');
const kicadBtn = document.getElementById('kicadBtn');
const fillStat = document.getElementById('fillStat');
const cellCount = document.getElementById('cellCount');
const gridSize = document.getElementById('gridSize');
const channelCount = document.getElementById('channelCount');

let vertices = [];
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
  hover: '#f472b6'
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

  fillStat.hidden = !fill;
  if (fill) {
    cellCount.textContent = fill.cells.length;
    gridSize.textContent = fill.cells.length
      ? `${fill.rowCount} rows × ${fill.colCount} cols`
      : '—';
    channelCount.textContent = fill.cells.length
      ? `${fill.channels} (+${fill.groundCount} G, 1 S)`
      : '—';
  }

  if (hoverCell) {
    const n = hoverCell.nets;
    statusText.textContent =
      `Cell r${hoverCell.row} c${hoverCell.col} · ` +
      `${n.colA}/${n.colB} · ${n.rowA}/${n.rowB} · ${n.gnd}`;
  } else if (fill && fill.cells.length === 0) {
    statusText.textContent = 'No cell fits inside this outline at the current pitch';
  } else if (fill && fill.splitLines.length) {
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
  render();
}

function finishDrawing() {
  if (vertices.length < 3 || closed) return;

  closed = true;
  pointer = null;
  render();
}

canvas.addEventListener('pointermove', (e) => {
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

// Re-run the fill live when a parameter changes.
[scaleInput, pitchInput, padInput, marginInput, groundSelect].forEach((input) => {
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
    render();
  }
});

/* ------------------------------------------------------------------ */
/*  Sensor fill                                                        */
/* ------------------------------------------------------------------ */

// Matches the array in pads.kicad_pcb: cells on an 8 mm pitch, each with a
// 6.5 mm x 6.5 mm sensing area (the User.4 rectangles), leaving 1.5 mm
// between cells for the row/column interconnect.

function num(input, fallback) {
  const v = parseFloat(input.value);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function pxPerMm() { return num(scaleInput, 4); }

function fillParams() {
  const pitch = num(pitchInput, 8);
  return {
    pitch,
    pad: Math.min(num(padInput, 6.5), pitch),
    margin: Math.max(0, parseFloat(marginInput.value) || 0)
  };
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

// True when the axis-aligned square [x, x+s] x [y, y+s] lies entirely
// inside the polygon: all corners inside, no outline vertex inside the
// square, and no outline edge crossing a square edge. This is what makes
// concave outlines (L shapes, notches) come out right.
function squareInside(x, y, s, poly) {
  const c = [
    { x, y }, { x: x + s, y },
    { x: x + s, y: y + s }, { x, y: y + s }
  ];

  if (!c.every((p) => pointInPolygon(p, poly))) return false;

  for (const v of poly) {
    if (v.x > x && v.x < x + s && v.y > y && v.y < y + s) return false;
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

// Place cells for one grid offset. A cell "fits" when its full pitch
// square (pad + routing gap), shrunk by nothing and grown by the margin,
// lies inside the outline.
function placeCells(poly, ox, oy, p) {
  const xs = poly.map((v) => v.x);
  const ys = poly.map((v) => v.y);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  const keep = p.pitch + 2 * p.margin;
  const out = [];

  for (let gy = 0; oy + gy * p.pitch + p.pitch <= maxY + 1e-9; gy++) {
    for (let gx = 0; ox + gx * p.pitch + p.pitch <= maxX + 1e-9; gx++) {
      const x = ox + gx * p.pitch;
      const y = oy + gy * p.pitch;
      if (squareInside(x - p.margin, y - p.margin, keep, poly)) {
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
      const ox = (i / steps) * p.pitch;
      const oy = (j / steps) * p.pitch;
      const cells = placeCells(poly, ox, oy, p);
      if (!cells.length) continue;

      const mx = cells.reduce((s, c) => s + c.x, 0) / cells.length + p.pitch / 2;
      const my = cells.reduce((s, c) => s + c.y, 0) / cells.length + p.pitch / 2;
      const offCentre = Math.hypot(mx - cx, my - cy);

      if (!best || cells.length > best.cells.length ||
          (cells.length === best.cells.length && offCentre < best.offCentre - 1e-6)) {
        best = { cells, ox, oy, offCentre };
      }
    }
  }

  fill = buildFill(best ? best.cells : [], p, origin, poly);
  hoverCell = null;
  render();
}

// Number the occupied rows/columns and assign nets using the same naming
// as pads.kicad_pcb: column electrodes C<c>E1 / C<c>E4, row electrodes
// R<r>E2 / R<r>E3, shared shield S. The lower-board ground depends on the
// selected scheme:
//   individual: G<n> per cell, numbered row-major (as in pads.kicad_pcb)
//   diagonal:   G<r+c-1>, cells on the same anti-diagonal share a ground.
//               Any two cells in the same row or the same column get
//               different grounds, so an electrode shared along a row or
//               column still sees a unique ground per cell.
//   common:     one G for every cell.
function buildFill(cells, p, origin, poly) {
  const gys = [...new Set(cells.map((c) => c.gy))].sort((a, b) => a - b);
  const gxs = [...new Set(cells.map((c) => c.gx))].sort((a, b) => a - b);
  const rowOf = new Map(gys.map((g, i) => [g, i + 1]));
  const colOf = new Map(gxs.map((g, i) => [g, i + 1]));

  cells.sort((a, b) => a.gy - b.gy || a.gx - b.gx);

  const out = cells.map((c, i) => {
    const row = rowOf.get(c.gy);
    const col = colOf.get(c.gx);
    return {
      row,
      col,
      // Cell centre in mm, relative to the outline's top-left.
      x: c.x + p.pitch / 2,
      y: c.y + p.pitch / 2,
      nets: {
        colA: `C${col}E1`,
        colB: `C${col}E4`,
        rowA: `R${row}E2`,
        rowB: `R${row}E3`,
        gnd: groundSelect.value === 'common' ? 'G'
          : groundSelect.value === 'diagonal' ? `G${row + col - 1}`
          : `G${i + 1}`,
        shield: 'S'
      }
    };
  });

  // A row (or column) whose cells aren't contiguous needs its shared nets
  // routed around a notch in the outline; flag those.
  const splitLines = [];
  const check = (key, other, label) => {
    const groups = new Map();
    out.forEach((c) => {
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

  return {
    params: p,
    groundScheme: groundSelect.value,
    groundCount: new Set(out.map((c) => c.nets.gnd)).size,
    origin,
    poly,
    cells: out,
    rowCount: gys.length,
    colCount: gxs.length,
    // Each row contributes 2 row electrodes, each column 2 column electrodes.
    channels: 2 * gys.length + 2 * gxs.length,
    splitLines
  };
}

function cellToPx(c) {
  const k = pxPerMm();
  return { x: fill.origin.x + c.x * k, y: fill.origin.y + c.y * k };
}

function drawCells() {
  if (!fill) return;
  const k = pxPerMm();
  const { pitch, pad } = fill.params;
  const hp = (pitch * k) / 2;
  const hs = (pad * k) / 2;

  fill.cells.forEach((c) => {
    const { x, y } = cellToPx(c);

    // Pitch box (routing keep-out between cells).
    ctx.save();
    ctx.strokeStyle = COLORS.cellBox;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(x - hp, y - hp, hp * 2, hp * 2);
    ctx.restore();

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
    ctx.strokeStyle = c === hoverCell ? COLORS.hover : 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = c === hoverCell ? 2 : 1;
    ctx.strokeRect(x - hs, y - hs, hs * 2, hs * 2);
    ctx.restore();
  });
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
    const hs = (fill.params.pad * pxPerMm()) / 2;
    found = fill.cells.find((c) => {
      const q = cellToPx(c);
      return Math.abs(pt.x - q.x) <= hs && Math.abs(pt.y - q.y) <= hs;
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
    const pcb = window.generateKicadPcb(fill, window.CELL_TEMPLATE);
    download('sensor_fill.kicad_pcb', pcb, 'text/plain');
    // The project file carries the 0.1 mm design rules; keep it next to the board.
    setTimeout(() => download('sensor_fill.kicad_pro', window.generateKicadPro('sensor_fill'), 'application/json'), 300);
    statusText.textContent = 'Exported sensor_fill.kicad_pcb + sensor_fill.kicad_pro';
  } catch (err) {
    statusText.textContent = err.message;
  }
}

function exportFill() {
  if (!fill || !fill.cells.length) return;

  const r = (v) => Math.round(v * 1e4) / 1e4;
  const data = {
    units: 'mm',
    note: 'Coordinates are relative to the outline bounding box top-left, y down (KiCad convention).',
    pitch: fill.params.pitch,
    pad: fill.params.pad,
    margin: fill.params.margin,
    rows: fill.rowCount,
    cols: fill.colCount,
    channels: fill.channels,
    groundScheme: fill.groundScheme,
    groundNets: fill.groundCount,
    splitLines: fill.splitLines,
    outline: fill.poly.map((v) => [r(v.x), r(v.y)]),
    cells: fill.cells.map((c) => ({
      row: c.row,
      col: c.col,
      x: r(c.x),
      y: r(c.y),
      nets: c.nets
    }))
  };

  download('sensor_fill.json', JSON.stringify(data, null, 2), 'application/json');
}

const observer = new ResizeObserver(resizeCanvas);
observer.observe(canvasPanel);
resizeCanvas();
