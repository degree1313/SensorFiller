// Photodiode (TCS34725) cells: pinout and KiCad board export.
//
// The board is written in KiCad 10 format because the footprints are copied
// as-is from singleunit_corner.kicad_pcb (via photodiode_template.js), and the
// stackup/setup header comes from 4b4TCS.kicad_pcb. Per cell it places:
//   U<n>  TCS34725       nets /SC<n>, /SD<n>, 3.3V, GND
//   C<n>  0.1 uF         3.3V / GND
// and, at corners shared by four sensors (see buildPhotodiode in script.js):
//   LED<k> + R<k>        /NMOS Cntrl, Net-(LED<k>-Pad2), 3.3V, plus the
//                        short LED-R trace from the single unit
// The GND (In1) and 3.3V (In2) pours of the 4x4 board cover the outline.
// Each power pad gets the via (and short F.Cu trace) the 4x4 board uses most
// often for it, so the pads reach the pours. With a cable edge set, the
// outline gets a LuxTac-style tail (buildPhotodiodeTail) and each sensor's
// SC/SD lines run along its row into the neck (routePhotodiodeWires); the
// tail end and the LED control line come later. Everything else stays as
// ratsnest.

(function () {
  const PAGE_OFFSET = { x: 30, y: 30 };

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  const f = (v) => {
    const s = (Math.round(v * 1e6) / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  };

  // Readout lines: shared nets first, then each sensor's I2C pair.
  // No connector part yet, so these are numbered lines, not connector pins.
  function buildPhotodiodePinout(fill) {
    const tpl = window.PHOTODIODE_TEMPLATE;
    const pins = tpl.shared.map((net) => ({ net }));
    fill.cells.forEach((c) => pins.push({ net: c.nets.sc }, { net: c.nets.sd }));
    pins.forEach((p, i) => { p.pin = String(i + 1); });
    return {
      tables: [{
        key: 'lines',
        title: 'Readout lines (no connector part yet)',
        pins,
        used: pins.length,
        overflow: []
      }]
    };
  }

  // ---- Tail (taper + neck + end strip), shaped like LuxTac_4x4 -------------
  //
  // LuxTac_4x4 leaves the sensor head on one side, narrows at 45 degrees into
  // a long neck, and ends in a strip of lines 0.5 mm apart. The wires run
  // along the sensor rows, so the cable must leave from a left or right edge.
  // Sizes below follow LuxTac: 0.2 mm traces 0.3 mm apart in the neck (two
  // signal layers), 0.5 mm line spacing at the end, 3 x 3.3V + 3 x GND lines.
  const TAIL = {
    trackPitch: 0.3,   // neck: centre-to-centre, 0.2 mm trace + 0.1 mm gap
    traceWidth: 0.2,
    endPitch: 0.5,     // tail end lines, as on LuxTac
    powerLines: 6,     // 3 x 3.3V + 3 x GND at the tail end
    sideKeep: 1.0,     // copper-free border along each side of the neck
    minNeck: 4,
    endLength: 10,     // straight end strip where the lines finish
    maxTilt: 30        // degrees from vertical the cable edge may lean
  };

  function inside(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) &&
          p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }

  function crosses(p1, p2, p3, p4) {
    const d = (a, b, c) => (c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x);
    const d1 = d(p3, p4, p1);
    const d2 = d(p3, p4, p2);
    const d3 = d(p1, p2, p3);
    const d4 = d(p1, p2, p4);
    return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
           ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
  }

  // Tail for the cable edge (outline edge index from vertex edgeIndex to the
  // next one). All in mm, outline coordinates. Returns { error } when the
  // edge can't take a tail.
  function buildPhotodiodeTail(fill, edgeIndex, neckLength) {
    const tpl = window.PHOTODIODE_TEMPLATE;
    const poly = fill.poly;
    const n = poly.length;
    if (edgeIndex == null || edgeIndex < 0 || edgeIndex >= n) return null;
    if (!fill.cells.length) return { error: 'Fill the outline first.' };

    const A = poly[edgeIndex];
    const B = poly[(edgeIndex + 1) % n];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    if (Math.abs(dx) > Math.abs(dy) * Math.tan((TAIL.maxTilt * Math.PI) / 180)) {
      return { error: `Pick a left or right edge (within ${TAIL.maxTilt}° of upright): the wires run along the sensor rows.` };
    }

    // Which way is outside?
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    const out = inside({ x: mid.x + 0.5, y: mid.y }, poly) ? -1 : 1;

    // The taper starts on the part of the edge that runs alongside the sensors.
    const ys = fill.cells.map((c) => c.y);
    const top = Math.max(Math.min(...ys) - tpl.pitchY / 2, Math.min(A.y, B.y));
    // The bottom row's wires run in the strip under it, a little below the
    // cell, so the taper starts low enough to take them (wire + edge gap).
    const lanes = laneOffsets(tpl);
    const below = Math.max(tpl.pitchY / 2,
      (lanes.length ? lanes[lanes.length - 1] : 0) + WIRE.width / 2 + WIRE.edgeClearance + 0.01);
    const bot = Math.min(Math.max(...ys) + below, Math.max(A.y, B.y));
    if (bot - top < 1) return { error: 'Pick an edge that runs alongside the sensors.' };

    const xAt = (y) => A.x + (dx * (y - A.y)) / dy;
    const pTop = { x: xAt(top), y: top };
    const pBot = { x: xAt(bot), y: bot };
    const yc = (top + bot) / 2;

    const sensors = fill.cells.length;
    const neckW = Math.max(TAIL.minNeck,
      (sensors - 1) * TAIL.trackPitch + TAIL.traceWidth + 2 * TAIL.sideKeep);
    const endLines = 2 * sensors + 1 + TAIL.powerLines; // SC + SD per sensor, LED control, power
    const endW = Math.max(neckW, (endLines - 1) * TAIL.endPitch + TAIL.traceWidth + 2 * TAIL.sideKeep);

    const x0 = out > 0 ? Math.max(pTop.x, pBot.x) : Math.min(pTop.x, pBot.x);
    const taperL = Math.max(2, Math.abs(bot - top - neckW) / 2);
    const flareL = (endW - neckW) / 2;
    const x1 = x0 + out * taperL;
    const x2 = x1 + out * neckLength;
    const x3 = x2 + out * flareL;
    const x4 = x3 + out * TAIL.endLength;

    const path = [
      pTop,
      { x: x1, y: yc - neckW / 2 }, { x: x2, y: yc - neckW / 2 },
      { x: x3, y: yc - endW / 2 }, { x: x4, y: yc - endW / 2 },
      { x: x4, y: yc + endW / 2 }, { x: x3, y: yc + endW / 2 },
      { x: x2, y: yc + neckW / 2 }, { x: x1, y: yc + neckW / 2 },
      pBot
    ];
    const same = (p, q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
    const tail = path.filter((p, i) => i === 0 || !same(p, path[i - 1]));

    // The tail must not run back across the outline.
    for (let i = 0; i + 1 < tail.length; i++) {
      for (let k = 0; k < n; k++) {
        if (k === edgeIndex) continue;
        if (crosses(tail[i], tail[i + 1], poly[k], poly[(k + 1) % n])) {
          return { error: 'The tail would cross the outline here. Pick an outer edge.' };
        }
      }
    }

    // Board outline: the drawn outline with the tail spliced into the edge.
    const ordered = A.y <= B.y ? tail : [...tail].reverse();
    const outline = [];
    poly.forEach((p, i) => {
      outline.push(p);
      if (i === edgeIndex) ordered.forEach((q) => outline.push(q));
    });
    const board = outline.filter((p, i) => !same(p, outline[(i + outline.length - 1) % outline.length]));

    const result = {
      edge: edgeIndex,
      side: out > 0 ? 'right' : 'left',
      tail,
      outline: board,
      neckWidth: neckW,
      neckLength,
      endWidth: endW,
      endLines,
      length: Math.abs(x4 - x0),
      dir: out,
      yc,
      neckStart: x1,
      neckEnd: x2
    };
    result.wires = routePhotodiodeWires(fill, result, tpl);
    return result;
  }

  // ---- SC/SD wires from the sensors into the neck, after LuxTac_4x4 ----------
  //
  // Each sensor has a short F.Cu stub from its SC and SD pads to a via
  // (tpl.signal, copied from LuxTac). From the via the wire drops straight
  // down into the via-free strip under its sensor row and runs along the row
  // to the cable side: SC on In2.Cu, SD on B.Cu, 0.2 mm wide, 0.3 mm apart.
  // The sensor nearest the cable takes the top lane of the strip, the next one
  // the lane below, and so on, so no two wires on a layer cross. Past the
  // sensors every wire bends 45 degrees into its neck lane; the neck lanes
  // keep the same top-to-bottom order (row 1 first). Wires end where the neck
  // ends; the tail end comes in step 3.
  const WIRE = {
    width: 0.2,
    pitch: 0.3,         // centre-to-centre, so 0.1 mm gaps (the .kicad_pro rule)
    clearance: 0.1,
    edgeClearance: 0.3, // min_copper_edge_clearance in generateKicadPro
    layers: { sc: 'In2.Cu', sd: 'B.Cu' }
  };

  function viaRadius(tpl) {
    const m = /\(size ([\d.]+)\)/.exec(tpl.via);
    return m ? parseFloat(m[1]) / 2 : 0.3;
  }

  // All vias of one cell, relative to its sensor: power and signal. Without
  // a cell the R via is included too (it only exists where the cell has an LED).
  function cellVias(tpl, cell) {
    return [...(tpl.power || []), ...(tpl.signal || [])]
      .filter((p) => !cell || cell.led || !p.pad.startsWith('R.'))
      .map((p) => ({ x: p.via[0], y: p.via[1] }));
  }

  // Lane offsets (below the sensor centre) in the strip between this row's
  // vias and the next row's.
  function laneOffsets(tpl) {
    const keep = viaRadius(tpl) + WIRE.clearance + WIRE.width / 2 + 0.005;
    const ys = [];
    cellVias(tpl).forEach((v) => { ys.push(v.y, v.y + tpl.pitchY); });
    const blocked = ys.map((y) => [y - keep, y + keep]).sort((a, b) => a[0] - b[0]);
    let best = [0, 0];
    let reach = 0;
    blocked.forEach(([lo, hi]) => {
      if (lo > reach && Math.min(lo, tpl.pitchY) - reach > best[1] - best[0]) best = [reach, Math.min(lo, tpl.pitchY)];
      reach = Math.max(reach, hi);
    });
    const lanes = [];
    for (let y = best[0]; y <= best[1] + 1e-9; y += WIRE.pitch) lanes.push(y);
    return lanes;
  }

  function pointSegDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }

  function segDist(a, b, c, d) {
    if (crosses(a, b, c, d)) return 0;
    return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
  }

  function routePhotodiodeWires(fill, tail, tpl) {
    if (!tpl.signal || tpl.signal.length < 2) {
      return { tracks: [], wired: [], skipped: [], lanes: 0, note: 'photodiode_template.js has no SC/SD stubs (rerun the extractor with LuxTac_4x4.kicad_pcb)' };
    }
    const s = tail.dir;               // +1: cable on the right, -1: on the left
    const u = (x) => s * x;           // distance towards the cable
    const stub = Object.fromEntries(tpl.signal.map((p) => [p.net.toLowerCase(), p]));
    const lanes = laneOffsets(tpl);
    const U0 = Math.max(...fill.cells.map((c) => u(c.x))) + tpl.pitchX / 2; // past every sensor
    const diag = WIRE.pitch * Math.SQRT2; // spacing of parallel 45 degree wires

    // Rank of each sensor in its row, nearest the cable first.
    const rows = new Map();
    fill.cells.forEach((c) => {
      if (!rows.has(c.gy)) rows.set(c.gy, []);
      rows.get(c.gy).push(c);
    });
    const rank = new Map();
    rows.forEach((cs) => cs.sort((a, b) => u(b.x) - u(a.x)).forEach((c, k) => rank.set(c, k)));

    const skipped = new Map();
    fill.cells.forEach((c) => {
      if (rank.get(c) >= lanes.length) {
        skipped.set(c, `more than ${lanes.length} sensors from the cable edge in its row`);
      }
    });

    // Fixed copper the wires must clear: every via on the board.
    const vr = viaRadius(tpl);
    const vias = [];
    fill.cells.forEach((c) => cellVias(tpl, c).forEach((v) => vias.push({ x: c.x + v.x, y: c.y + v.y, cell: c })));
    const outline = tail.outline;

    const build = (cells) => {
      // Bus order: rows top to bottom, then lane order inside the row.
      const bus = cells.slice().sort((a, b) => a.gy - b.gy || rank.get(a) - rank.get(b));
      const M = bus.length;
      const yh = bus.map((c) => c.y + lanes[rank.get(c)]);
      const yn = bus.map((_, j) => tail.yc + (j - (M - 1) / 2) * WIRE.pitch);

      // 45 degree bend for each wire, as the u where it leaves its row lane.
      // Wires moving down (above the neck centre) bend from the innermost one
      // outwards; each outer wire bends later so parallel slants stay 0.3 mm
      // apart. Wires moving up mirror this.
      const start = new Array(M).fill(U0);
      const down = [];
      const up = [];
      bus.forEach((_, i) => {
        if (yn[i] > yh[i] + 1e-9) down.push(i);
        else if (yn[i] < yh[i] - 1e-9) up.push(i);
      });
      const chain = (idx, sign, innerStart) => {
        // idx: innermost first. Diagonal: y*sign = u + c.
        let prev = null;
        idx.forEach((i, n) => {
          const y = yh[i] * sign;
          let c = y - (n === 0 ? innerStart : U0);
          if (prev !== null) c = Math.min(c, prev - diag);
          start[i] = y - c;
          prev = c;
        });
      };
      const innerDown = down.length ? down[down.length - 1] : null;
      chain(down.slice().reverse(), 1, U0);
      if (up.length) {
        const innerUp = up[0];
        let st = U0;
        if (innerDown !== null) {
          // Keep the two innermost slants apart where they meet the neck.
          const endDown = start[innerDown] + (yn[innerDown] - yh[innerDown]);
          st = Math.max(U0, endDown + 0.13 - (yh[innerUp] - yn[innerUp]));
        }
        chain(up, -1, st);
      }

      const uEnd = u(tail.neckEnd);
      const tracks = [];
      bus.forEach((c, i) => {
        ['sc', 'sd'].forEach((kind) => {
          const v = { x: c.x + stub[kind].via[0], y: c.y + stub[kind].via[1] };
          const d = Math.abs(yn[i] - yh[i]);
          const pts = [v, { x: v.x, y: yh[i] }, { x: s * start[i], y: yh[i] },
            { x: s * (start[i] + d), y: yn[i] }, { x: s * uEnd, y: yn[i] }];
          const clean = pts.filter((p, k) => k === 0 || Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) > 1e-6);
          tracks.push({ cell: c, kind, net: c.nets[kind], layer: WIRE.layers[kind], pts: clean });
        });
      });
      return tracks;
    };

    // Check the wires against each other, the vias and the board edge. A
    // sensor whose wire doesn't fit is left as ratsnest and the bus rebuilt.
    const problem = (tracks) => {
      const segs = [];
      tracks.forEach((t) => t.pts.slice(1).forEach((b, k) => segs.push({ t, a: t.pts[k], b })));
      const tol = 1e-6;
      for (const sg of segs) {
        for (const v of vias) {
          const own = v.cell === sg.t.cell && Math.hypot(v.x - sg.t.pts[0].x, v.y - sg.t.pts[0].y) < 1e-6;
          if (!own && pointSegDist(v, sg.a, sg.b) < vr + WIRE.clearance + WIRE.width / 2 - tol) {
            return { cell: sg.t.cell, why: 'its wire would run into a via' };
          }
        }
        if (!inside(sg.a, outline) || !inside(sg.b, outline)) return { cell: sg.t.cell, why: 'no room inside the board outline' };
        for (let k = 0; k < outline.length; k++) {
          const e1 = outline[k];
          const e2 = outline[(k + 1) % outline.length];
          if (segDist(sg.a, sg.b, e1, e2) < WIRE.edgeClearance + WIRE.width / 2 - tol) {
            return { cell: sg.t.cell, why: 'too close to the board edge (try a bigger Margin)' };
          }
        }
      }
      for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
          const p = segs[i];
          const q = segs[j];
          if (p.t === q.t || p.t.layer !== q.t.layer || p.t.cell === q.t.cell && p.t.kind === q.t.kind) continue;
          if (segDist(p.a, p.b, q.a, q.b) < WIRE.pitch - tol) {
            const far = rank.get(p.t.cell) >= rank.get(q.t.cell) ? p.t.cell : q.t.cell;
            return { cell: far, why: 'no room for its wire next to the others' };
          }
        }
      }
      return null;
    };

    let tracks = [];
    for (;;) {
      const cells = fill.cells.filter((c) => !skipped.has(c));
      tracks = build(cells);
      const bad = problem(tracks);
      if (!bad) break;
      skipped.set(bad.cell, bad.why);
    }

    return {
      tracks: tracks.map(({ net, layer, pts, kind }) => ({ net, layer, kind, pts })),
      wired: fill.cells.filter((c) => !skipped.has(c)).map((c) => c.ref),
      skipped: [...skipped].map(([c, why]) => ({ ref: c.ref, why })),
      lanes: lanes.length
    };
  }

  function generatePhotodiodePcb(fill, tpl) {
    if (!fill || !fill.cells.length) throw new Error('Nothing to export: fill the outline first.');
    if (!tpl) throw new Error('photodiode_template.js is missing.');

    const off = PAGE_OFFSET;
    const items = [];
    const fp = Object.fromEntries(tpl.footprints.map((t) => [t.role, t]));

    const place = (role, at, ref, nets) => {
      const t = fp[role];
      if (!t) return;
      const x = at.x + t.dx;
      const y = at.y + t.dy;
      const rot = t.rot ? ` ${f(t.rot)}` : '';
      let text = t.text
        .replace('{{AT}}', `(at ${f(x)} ${f(y)}${rot})`)
        .replace('{{REF}}', ref)
        .replace(/\{\{UUID\}\}/g, () => uuid());
      Object.entries(nets).forEach(([k, v]) => {
        text = text.split(`{{${k}}}`).join(v);
      });
      items.push('\t' + text);
    };

    const segment = (a, b, w, layer, net) => items.push(
      `\t(segment\n\t\t(start ${f(a.x)} ${f(a.y)})\n\t\t(end ${f(b.x)} ${f(b.y)})\n` +
      `\t\t(width ${f(w)})\n\t\t(layer "${layer}")\n\t\t(net "${net}")\n\t\t(uuid "${uuid()}")\n\t)`);

    const line = (a, b) => items.push(
      `\t(gr_line\n\t\t(start ${f(a.x)} ${f(a.y)})\n\t\t(end ${f(b.x)} ${f(b.y)})\n` +
      `\t\t(stroke\n\t\t\t(width 0.05)\n\t\t\t(type default)\n\t\t)\n` +
      `\t\t(layer "Edge.Cuts")\n\t\t(uuid "${uuid()}")\n\t)`);

    // Outline: the drawn shape, plus the tail when a cable edge is set.
    const tail = fill.tail && !fill.tail.error ? fill.tail : null;
    const pts = (tail ? tail.outline : fill.poly).map((v) => ({ x: v.x + off.x, y: v.y + off.y }));
    pts.forEach((p, i) => line(p, pts[(i + 1) % pts.length]));

    // Power vias and short F.Cu traces joining the 3.3V/GND pads to the inner
    // pours, as drawn on the 4x4 board. Neighbouring cells share some of these
    // (the R trace ends on the next sensor's 3.3V via), so each via or trace
    // is written once.
    const placed = new Set();
    // Match positions to 0.01 mm: neighbouring cells reach the same via from
    // two sides, and their float positions can differ in the 4th decimal.
    const key = (...v) => v.map((n) => Math.round(n * 100)).join(',');
    const via = (p, net) => {
      const k = `v${net}${key(p.x, p.y)}`;
      if (placed.has(k)) return;
      placed.add(k);
      items.push('\t' + tpl.via
        .replace('{{AT}}', `(at ${f(p.x)} ${f(p.y)})`)
        .replace('{{NET}}', net)
        .replace('{{UUID}}', uuid()));
    };
    const powerSegment = (a, b, w, net) => {
      const k = `s${net}${[key(a.x, a.y), key(b.x, b.y)].sort().join('|')}`;
      if (placed.has(k)) return;
      placed.add(k);
      segment(a, b, w, 'F.Cu', net);
    };
    const power = (at, part) => (tpl.power || []).forEach((p) => {
      if (!p.pad.startsWith(`${part}.`)) return;
      p.segments.forEach((s) => powerSegment(
        { x: at.x + s.a[0], y: at.y + s.a[1] }, { x: at.x + s.b[0], y: at.y + s.b[1] }, s.w, p.net));
      via({ x: at.x + p.via[0], y: at.y + p.via[1] }, p.net);
    });

    // Sensors that get SC/SD wires (see routePhotodiodeWires).
    const wires = tail && tail.wires ? tail.wires : null;
    const wiredRefs = new Set(wires ? wires.wired : []);

    // Cells.
    let cIndex = 0;
    fill.cells.forEach((c) => {
      const at = { x: c.x + off.x, y: c.y + off.y };
      place('U', at, c.ref, { SC: c.nets.sc, SD: c.nets.sd, UREF: c.ref });
      place('C', at, `C${++cIndex}`, {});
      power(at, 'U');
      power(at, 'C');
      if (wiredRefs.has(c.ref)) {
        // SC/SD stubs to their vias (LuxTac_4x4); the wires start there.
        (tpl.signal || []).forEach((p) => {
          const net = p.net === 'SC' ? c.nets.sc : c.nets.sd;
          p.segments.forEach((sg) => segment({ x: at.x + sg.a[0], y: at.y + sg.a[1] },
            { x: at.x + sg.b[0], y: at.y + sg.b[1] }, sg.w, 'F.Cu', net));
          via({ x: at.x + p.via[0], y: at.y + p.via[1] }, net);
        });
      }
      if (c.led) {
        // The R trace runs to the right-hand sensor's 3.3V via; a cell only
        // has an LED when that neighbour exists.
        power(at, 'R');
        const k = c.ledRef.slice(3);
        const ledNet = `Net-(${c.ledRef}-Pad2)`;
        place('LED', at, c.ledRef, { LEDNET: ledNet });
        place('R', at, `R${k}`, { LEDNET: ledNet });
        tpl.segments.forEach((s) => {
          if (s.net !== 'LEDNET') return;
          segment({ x: at.x + s.a[0], y: at.y + s.a[1] }, { x: at.x + s.b[0], y: at.y + s.b[1] },
            s.w, s.layer, ledNet);
        });
      }
    });

    // SC/SD wires from the vias along the rows and down the neck.
    if (wires) {
      wires.tracks.forEach((t) => t.pts.slice(1).forEach((b, k) => segment(
        { x: t.pts[k].x + off.x, y: t.pts[k].y + off.y }, { x: b.x + off.x, y: b.y + off.y }, 0.2, t.layer, t.net)));
    }

    // Power pours, as on the 4x4 board: GND on In1, 3.3V on In2.
    const xy = pts.map((p) => `(xy ${f(p.x)} ${f(p.y)})`).join(' ');
    tpl.pours.forEach((pour) => {
      items.push('\t' + tpl.zone
        .replace('{{NET}}', pour.net)
        .replace('{{LAYER}}', pour.layer)
        .replace('{{UUID}}', uuid())
        .replace('{{PTS}}', xy));
    });

    // Note on the drawing so it's clear what this file is.
    const tailNote = tail
      ? ` · tail ${tail.side}, neck ${f(tail.neckWidth)} x ${f(tail.neckLength)} mm` +
        (wires ? ` · SC/SD wired for ${wires.wired.length} of ${fill.cells.length} sensors (tail end not yet)` : '')
      : '';
    items.push(
      `\t(gr_text "SensorFiller · ${fill.cells.length} TCS34725 cells · ${fill.ledCount} LEDs${tailNote}"\n` +
      `\t\t(at ${f(off.x)} ${f(off.y - 4)} 0)\n\t\t(layer "Cmts.User")\n\t\t(uuid "${uuid()}")\n` +
      `\t\t(effects\n\t\t\t(font\n\t\t\t\t(size 1.5 1.5)\n\t\t\t\t(thickness 0.2)\n\t\t\t)\n` +
      `\t\t\t(justify left)\n\t\t)\n\t)`);

    return tpl.header + items.join('\n') + '\n\t(embedded_fonts no)\n)\n';
  }

  window.buildPhotodiodePinout = buildPhotodiodePinout;
  window.generatePhotodiodePcb = generatePhotodiodePcb;
  window.buildPhotodiodeTail = buildPhotodiodeTail;
})();
