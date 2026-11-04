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

let vertices = [];
let pointer = null;
let closed = false;
let dpr = 1;
let width = 0;
let height = 0;

const COLORS = {
  line: '#60a5fa',
  glow: '#3b82f6',
  preview: '#38bdf8',
  vertex: '#e0f2fe',
  first: '#34d399',
  fill: 'rgba(56, 189, 248, 0.13)',
  previewFill: 'rgba(56, 189, 248, 0.09)'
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

  drawEdges();
  drawPreview();
  drawVertices();
  updateUI();
}

function updateUI() {
  const n = vertices.length;

  vertexCount.textContent = n;
  segmentCount.textContent = closed ? n : Math.max(0, n - 1);

  undoBtn.disabled = n === 0;
  clearBtn.disabled = n === 0;
  // fillBtn.disabled = closed || n < 3;

  if (closed) {
    statusText.textContent = 'Outline completed';
    areaStat.hidden = false;
    areaValue.textContent = `${Math.round(polygonArea(vertices)).toLocaleString()} px²`;
  } else {
    statusText.textContent = n === 0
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

  // Undo also reopens a finished polygon.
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
  render();
}

function finishDrawing() {
  if (vertices.length < 3 || closed) return;

  closed = true;
  pointer = null;
  render();
}

canvas.addEventListener('pointermove', (e) => {
  if (closed) return;
  pointer = getPoint(e);
  render();
});

canvas.addEventListener('pointerleave', () => {
  pointer = null;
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
// fillBtn.addEventListener('click', finishDrawing);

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

const observer = new ResizeObserver(resizeCanvas);
observer.observe(canvasPanel);
resizeCanvas();
