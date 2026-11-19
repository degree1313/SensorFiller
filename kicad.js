// KiCad board generator.
//
// Takes the fill result from script.js and the cell template from
// cell_template.js and writes one .kicad_pcb holding both sensing boards
// side by side: the upper board (comb electrodes, row/column nets) and the
// lower board (per-cell ground + shared shield, edge slots, S pour on In2).
//
// Every cell is a stamped copy of the template with its nets renamed, so the
// copper inside each cell matches the hand-drawn cell exactly. With a cable
// edge each board gets a tail (buildCapacitiveTails, shape from tail.js)
// with its connector, J1 or J2, at the end. On the upper board the links
// between cells are stamped (stampUpperLinks) and, with a tail, the row and
// column ends are closed and wired to J1 (routeCapacitiveUpper). The lower
// board's wires to J2 are NOT generated yet: they show as ratsnest in KiCad.
//
// Output uses the KiCad 7 file format (version 20221018) so KiCad 7, 8, 9
// and 10 can all open it.

(function () {
  const VERSION = 20221018;
  const BOARD_GAP_MM = 15;   // space between the upper and lower boards
  const PAGE_OFFSET = { x: 30, y: 40 };

  // Cable tails, sized from pads.kicad_pcb: its upper tail carries its lines
  // 0.6 mm apart on F.Cu, the lower one 0.46 mm apart on B.Cu; each tail end
  // is as wide as its connector plus 0.325 mm each side (25.5 mm for J1,
  // 14.5 mm for J2), and the pad centres sit CONNECTOR_INSET mm from the end.
  const CAP_TAIL = {
    pitch: { upper: 0.6, lower: 0.46 },
    traceWidth: 0.2,
    sideKeep: 1.0,
    minNeck: 4,
    endSide: 0.325,
    endLength: 8
  };
  const CONNECTOR_INSET = { upper: 2.228, lower: 2.473 };
  const EDGE_W = 0.05;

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
  const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

  const LAYERS = `  (layers
    (0 "F.Cu" signal)
    (1 "In1.Cu" signal)
    (2 "In2.Cu" signal)
    (31 "B.Cu" signal)
    (32 "B.Adhes" user "B.Adhesive")
    (33 "F.Adhes" user "F.Adhesive")
    (34 "B.Paste" user)
    (35 "F.Paste" user)
    (36 "B.SilkS" user "B.Silkscreen")
    (37 "F.SilkS" user "F.Silkscreen")
    (38 "B.Mask" user)
    (39 "F.Mask" user)
    (40 "Dwgs.User" user "User.Drawings")
    (41 "Cmts.User" user "User.Comments")
    (42 "Eco1.User" user "User.Eco1")
    (43 "Eco2.User" user "User.Eco2")
    (44 "Edge.Cuts" user)
    (45 "Margin" user)
    (46 "B.CrtYd" user "B.Courtyard")
    (47 "F.CrtYd" user "F.Courtyard")
    (48 "B.Fab" user)
    (49 "F.Fab" user)
    (50 "User.1" user)
    (51 "User.2" user)
    (52 "User.3" user)
    (53 "User.4" user)
  )`;

  // ---- pinout ---------------------------------------------------------------
  //
  // Upper connector (50-pin FH28D in pads.kicad_pcb): the 2R + 2C electrode
  // nets go on a centred block of pins, grouped like the original board:
  // all C..E4, then each row's E2/E3 pair from the last row up, then all
  // C..E1. Pins outside the block are left NC (on pads.kicad_pcb they carry
  // the separate pressure-matrix rows/cols, which this tool doesn't place).
  //
  // Lower connector (28-pin FPC): pins that carry S on the original stay S;
  // grounds fill the original G pins starting from the one next to S
  // (that's where G1 sits on pads.kicad_pcb).
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });

  function buildPinout(fill, tpl) {
    const conn = tpl.connectors || {};
    const pinNum = (p) => parseInt(p.num, 10);

    const colsN = fill.colCount;
    const rowsN = fill.rowCount;
    const upperNets = [];
    for (let c = 1; c <= colsN; c++) upperNets.push(`C${c}E4`);
    for (let r = rowsN; r >= 1; r--) upperNets.push(`R${r}E2`, `R${r}E3`);
    for (let c = colsN; c >= 1; c--) upperNets.push(`C${c}E1`);

    const out = {};

    if (conn.upper) {
      const pads = [...conn.upper.pads].sort((a, b) => pinNum(a) - pinNum(b));
      const cap = pads.length;
      const used = Math.min(upperNets.length, cap);
      const start = Math.floor((cap - used) / 2);
      out.upper = {
        ref: 'J1',
        footprint: conn.upper.footprint,
        pins: pads.map((p, i) => ({
          pin: p.num,
          net: i >= start && i < start + used ? upperNets[i - start] : null
        })),
        used,
        overflow: upperNets.slice(cap)
      };
    }

    if (conn.lower) {
      const pads = [...conn.lower.pads].sort((a, b) => pinNum(a) - pinNum(b));
      const grounds = [...new Set(fill.cells.map((c) => c.nets.gnd))].sort(natural);
      const shieldPins = new Set(pads.filter((p) => p.net === 'S').map((p) => p.num));
      // Ground slots, nearest the shield pins first.
      const gPins = pads.filter((p) => !shieldPins.has(p.num)).reverse();
      const assign = new Map();
      gPins.forEach((p, i) => { if (i < grounds.length) assign.set(p.num, grounds[i]); });
      out.lower = {
        ref: 'J2',
        footprint: conn.lower.footprint,
        pins: pads.map((p) => ({
          pin: p.num,
          net: shieldPins.has(p.num) ? 'S' : (assign.get(p.num) || null)
        })),
        used: shieldPins.size + Math.min(grounds.length, gPins.length),
        overflow: grounds.slice(gPins.length)
      };
    }

    return out;
  }

  // ---- Upper board wiring (capacitive step 2) -------------------------------
  //
  // In pads.kicad_pcb each comb electrode is two pieces per cell (row
  // electrodes: top and bottom triangle; column electrodes: left and right).
  // Neighbouring cells are joined by straight links (tpl.upper.links, taken
  // from one interior cell): per row, two In1 lines per row electrode (one
  // for the top pieces, one for the bottom pieces); per column, two lines
  // per column electrode (In2 for C..E1, F.Cu for C..E4), one each side.
  // stampUpperLinks adds them wherever the neighbour exists.
  //
  // With a cable edge, routeCapacitiveUpper closes and wires out the ends:
  //  - Rows: each row electrode's two lines must meet somewhere. One
  //    electrode is closed just past the cable-side cell (a short line
  //    across the gap there) and leaves from that closure; the other is
  //    closed past the far-end cell and leaves along its line that runs
  //    clear of the first closure. All on In1.
  //  - Columns: both electrodes are closed below the bottom cell and leave
  //    upwards from the top cell along their cable-side line, then along
  //    the top margin to the cable side (the column nearest the cable on the
  //    lane nearest the cells). C..E1 stays on In2, C..E4 on F.Cu.
  //  - All lines then bend 45 degrees into the neck, each on the y of its
  //    J1 finger (0.5 mm apart), take a via to F.Cu near the tail end where
  //    needed (two staggered via columns), and run onto the finger.
  // Rows or columns whose wires don't fit are left as ratsnest and listed.
  const UPPER = {
    width: 0.2,
    pitch: 0.3,          // closest centre-to-centre (0.2 mm wire + 0.1 mm gap)
    clearance: 0.1,
    edgeClearance: 0.3,  // min_copper_edge_clearance in generateKicadPro
    endGap: 4.0,         // row closures this far past the end cell's centre
    colClose: 4.0,       // first column closure below the bottom cell's centre
    colCloseStep: 0.6,
    colLane0: 4.2,       // first column lane above the top row's centre
    colLaneStep: 1.0,    // column lanes (>= their spacing in the neck)
    fingerPitch: 0.5,
    viaInset: 1.0,       // via columns, from the start of the tail end strip
    viaStep: 0.8
  };

  function linkSets(tpl) {
    const L = (tpl.upper && tpl.upper.links) || { right: [], down: [] };
    const by = (list, roles) => Object.fromEntries(roles.map((r) => [r, list.filter((l) => l.role === r)]));
    return { right: L.right, down: L.down, rows: by(L.right, ['rowA', 'rowB']), cols: by(L.down, ['colA', 'colB']) };
  }

  function cellGrid(fill) {
    const m = new Map(fill.cells.map((c) => [`${c.gx},${c.gy}`, c]));
    return (gx, gy) => m.get(`${gx},${gy}`);
  }

  // Straight links between neighbouring cells: [{ net, layer, w, a, b }].
  function stampUpperLinks(fill, tpl) {
    const L = linkSets(tpl);
    const at = cellGrid(fill);
    const P = tpl.pitch;
    const out = [];
    fill.cells.forEach((c) => {
      if (at(c.gx + 1, c.gy)) {
        L.right.forEach((l) => out.push({ net: c.nets[l.role], layer: l.layer, w: l.w,
          a: { x: c.x + l.a[0], y: c.y + l.a[1] }, b: { x: c.x + P + l.b[0], y: c.y + l.b[1] } }));
      }
      if (at(c.gx, c.gy + 1)) {
        L.down.forEach((l) => out.push({ net: c.nets[l.role], layer: l.layer, w: l.w,
          a: { x: c.x + l.a[0], y: c.y + l.a[1] }, b: { x: c.x + l.b[0], y: c.y + P + l.b[1] } }));
      }
    });
    return out;
  }

  function pointSegDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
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

  function segDist(a, b, c, d) {
    if (crosses(a, b, c, d)) return 0;
    return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
  }

  function insidePoly(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }

  // J1 pad centres along the tail end, top to bottom, with their pin numbers.
  function tailPads(tpl, tail) {
    const pads = (tpl.connectors && tpl.connectors.upper && tpl.connectors.upper.pads) || [];
    // Turned as in generateKicadPcb: right tail (x, y) -> (y, -x), left -> (-y, x).
    return pads.map((p) => ({ pin: p.num, y: tail.yc + (tail.dir > 0 ? -p.at[0] : p.at[0]) }))
      .sort((a, b) => a.y - b.y);
  }

  function routeCapacitiveUpper(fill, tpl, tail) {
    const L = linkSets(tpl);
    if (L.right.length < 4 || L.down.length < 4) {
      return { tracks: [], vias: [], pins: [], skipped: [], note: 'cell_template.js has no links (rerun tools/extract_template.py)' };
    }
    const P = tpl.pitch;
    const s = tail.dir;
    const u = (x) => s * x;
    const X = (uu) => s * uu;
    const at = cellGrid(fill);
    const via0 = (tpl.upper.vias && tpl.upper.vias[0]) || { size: 0.55, drill: 0.3, layers: ['F.Cu', 'B.Cu'] };
    const vr = via0.size / 2;
    const outline = tail.outline;
    const clean = (pts) => pts.filter((p, k) => k === 0 || Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) > 1e-6);

    // Row electrodes: which one closes at the cable end (X) and which at the
    // far end (Y). Y leaves along a line that misses X's closure.
    const ys = (role) => L.rows[role].map((l) => l.a[1]);
    let plan = null;
    for (const [cx, cy] of [['rowB', 'rowA'], ['rowA', 'rowB']]) {
      const lo = Math.min(...ys(cx));
      const hi = Math.max(...ys(cx));
      const free = L.rows[cy].find((l) => l.a[1] < lo - UPPER.pitch || l.a[1] > hi + UPPER.pitch);
      if (free) {
        // X leaves from its closure at the y farthest from Y's line.
        const xl = L.rows[cx].slice().sort((p, q) => Math.abs(q.a[1] - free.a[1]) - Math.abs(p.a[1] - free.a[1]))[0];
        plan = { X: cx, Y: cy, yLine: free, xLine: xl };
        break;
      }
    }
    // Dangling end of a right link in a cell with no neighbour on that side:
    // 'plus' (+x side missing) = its a-point, 'minus' = its b-point.
    const rowEnd = (cell, l, side) => ({ x: cell.x + (side === 'plus' ? l.a[0] : l.b[0]), y: cell.y + l.a[1] });
    const cableSide = s > 0 ? 'plus' : 'minus';
    const farSide = s > 0 ? 'minus' : 'plus';

    const rows = new Map();
    const cols = new Map();
    fill.cells.forEach((c) => {
      if (!rows.has(c.gy)) rows.set(c.gy, []);
      rows.get(c.gy).push(c);
      if (!cols.has(c.gx)) cols.set(c.gx, []);
      cols.get(c.gx).push(c);
    });
    const contiguous = (list, key) => list.every((c, i) => i === 0 || c[key] === list[i - 1][key] + 1);
    rows.forEach((cs) => cs.sort((a, b) => a.gx - b.gx));
    cols.forEach((cs) => cs.sort((a, b) => a.gy - b.gy));

    const skipped = new Map(); // 'r<gy>' / 'c<gx>' -> why
    rows.forEach((cs, gy) => { if (!contiguous(cs, 'gx')) skipped.set(`r${gy}`, 'the row has a gap in it'); });
    cols.forEach((cs, gx) => { if (!contiguous(cs, 'gy')) skipped.set(`c${gx}`, 'the column has a gap in it'); });
    if (!plan) rows.forEach((_, gy) => skipped.set(`r${gy}`, 'no way to close the row electrodes'));

    const U0 = Math.max(...fill.cells.map((c) => u(c.x))) + UPPER.endGap + 0.6;
    const topY = Math.min(...fill.cells.map((c) => c.y));
    const colRoles = ['colA', 'colB'].sort((p, q) => {
      const w = (r) => Math.max(...L.cols[r].map((l) => l.a[0])) - Math.min(...L.cols[r].map((l) => l.a[0]));
      return w(p) - w(q);
    });
    const layerOf = (role) => L.cols[role][0].layer;
    const links = stampUpperLinks(fill, tpl).map((l) => ({ net: l.net, layer: l.layer, pts: [l.a, l.b], fixed: true }));

    const build = () => {
      const tracks = [];
      const lines = []; // { owner, net, layer, head: [points], yh }

      rows.forEach((cs, gy) => {
        const key = `r${gy}`;
        if (skipped.has(key)) return;
        const byU = cs.slice().sort((a, b) => u(a.x) - u(b.x));
        const E = byU[byU.length - 1];
        const F = byU[0];
        const net = (role) => E.nets[role];
        // Closure of X past the cable-end cell; X leaves from it.
        const xc = E.x + s * UPPER.endGap;
        const [x1, x2] = L.rows[plan.X];
        const p1 = rowEnd(E, x1, cableSide);
        const p2 = rowEnd(E, x2, cableSide);
        tracks.push({ owner: key, net: net(plan.X), layer: x1.layer,
          pts: [p1, { x: xc, y: p1.y }, { x: xc, y: p2.y }, p2] });
        lines.push({ owner: key, net: net(plan.X), layer: x1.layer, yh: E.y + plan.xLine.a[1],
          head: [{ x: xc, y: E.y + plan.xLine.a[1] }] });
        // Y: closure past the far-end cell, and its free line leaves at the cable end.
        const xf = F.x - s * UPPER.endGap;
        const [y1, y2] = L.rows[plan.Y];
        const q1 = rowEnd(F, y1, farSide);
        const q2 = rowEnd(F, y2, farSide);
        tracks.push({ owner: key, net: net(plan.Y), layer: y1.layer,
          pts: [q1, { x: xf, y: q1.y }, { x: xf, y: q2.y }, q2] });
        lines.push({ owner: key, net: net(plan.Y), layer: plan.yLine.layer, yh: E.y + plan.yLine.a[1],
          head: [rowEnd(E, plan.yLine, cableSide)] });
      });

      // Columns: nearest the cable gets the lane nearest the cells.
      const colOrder = [...cols.keys()].filter((gx) => !skipped.has(`c${gx}`))
        .sort((a, b) => u(cols.get(b)[0].x) - u(cols.get(a)[0].x));
      colOrder.forEach((gx, k) => {
        const key = `c${gx}`;
        const cs = cols.get(gx);
        const T = cs[0];
        const B = cs[cs.length - 1];
        const lane = topY - UPPER.colLane0 - k * UPPER.colLaneStep;
        colRoles.forEach((role, i) => {
          const [l1, l2] = L.cols[role];
          const yb = B.y + UPPER.colClose + i * UPPER.colCloseStep;
          const p1 = { x: B.x + l1.a[0], y: B.y + l1.a[1] };
          const p2 = { x: B.x + l2.a[0], y: B.y + l2.a[1] };
          tracks.push({ owner: key, net: B.nets[role], layer: l1.layer,
            pts: [p1, { x: p1.x, y: yb }, { x: p2.x, y: yb }, p2] });
          // Leaves upwards from the top cell along its cable-side line.
          const up = [l1, l2].sort((p, q) => u(q.b[0]) - u(p.b[0]))[0];
          const q = { x: T.x + up.b[0], y: T.y + up.b[1] };
          lines.push({ owner: key, net: T.nets[role], layer: up.layer, yh: lane, head: [q, { x: q.x, y: lane }] });
          // The other line still runs up to the top of the cell, as the link
          // from a cell above would: the comb ends there join the line only
          // through it. It stops clear of the first lane.
          const other = up === l1 ? l2 : l1;
          const o = { x: T.x + other.b[0], y: T.y + other.b[1] };
          const top = T.y - (UPPER.colLane0 - UPPER.pitch - UPPER.width / 2 - 0.05);
          if (top < o.y) tracks.push({ owner: key, net: T.nets[role], layer: other.layer, pts: [o, { x: o.x, y: top }] });
        });
      });

      // Neck lanes: the J1 finger positions, centred, in top-to-bottom order.
      const order = { 'F.Cu': 0, 'In1.Cu': 1, 'In2.Cu': 2 };
      lines.sort((a, b) => a.yh - b.yh || order[a.layer] - order[b.layer]);
      const pads = tailPads(tpl, tail);
      const start = Math.floor((pads.length - lines.length) / 2);
      if (start < 0) return { tracks, vias: [], lines, pins: [], full: true };
      lines.forEach((ln, i) => { ln.pad = pads[start + i]; ln.yn = ln.pad.y; ln.index = i; });

      const uA = u(tail.flareEnd) + UPPER.viaInset;
      const uPad = u(tail.end) - CONNECTOR_INSET.upper;
      const vias = [];
      ['F.Cu', 'In1.Cu', 'In2.Cu'].forEach((layer) => {
        const ls = lines.filter((ln) => ln.layer === layer);
        if (!ls.length) return;
        const st = window.slantStarts(ls.map((ln) => ln.yh), ls.map((ln) => ln.yn), U0, UPPER.pitch);
        ls.forEach((ln, i) => {
          const d = Math.abs(ln.yn - ln.yh);
          const last = ln.head[ln.head.length - 1];
          const s0 = Math.max(st[i], u(last.x));
          ln.slantEnd = s0 + d;
          ln.limit = layer === 'F.Cu' ? uPad - 2.5 : uA - 0.6;
          const pts = [...ln.head, { x: X(s0), y: ln.yh }, { x: X(s0 + d), y: ln.yn }];
          if (layer === 'F.Cu') {
            pts.push({ x: X(uPad), y: ln.yn });
            tracks.push({ owner: ln.owner, net: ln.net, layer, pts: clean(pts), line: true });
          } else {
            const v = { x: X(uA + (ln.index % 2) * UPPER.viaStep), y: ln.yn };
            pts.push(v);
            tracks.push({ owner: ln.owner, net: ln.net, layer, pts: clean(pts), line: true });
            tracks.push({ owner: ln.owner, net: ln.net, layer: 'F.Cu', pts: [v, { x: X(uPad), y: ln.yn }] });
            vias.push({ ...v, net: ln.net, owner: ln.owner });
          }
        });
      });
      return { tracks, vias, lines };
    };

    // Fixed vias in the array: every template via of every cell.
    const cellVias = [];
    fill.cells.forEach((c) => (tpl.upper.vias || []).forEach((v) =>
      cellVias.push({ x: c.x + v.at[0], y: c.y + v.at[1], net: c.nets[v.role] })));

    const problem = ({ tracks, vias, lines, full }) => {
      if (full) {
        // More lines than J1 pins: drop the row or column farthest from the cable.
        const last = lines[lines.length - 1];
        return { owner: last.owner, why: 'J1 has no pin left' };
      }
      const tol = 1e-6;
      const blame = (t, why) => ({ owner: t.owner, why });
      // Each bend must finish before the via columns (or the finger).
      for (const ln of lines) {
        if (ln.slantEnd > ln.limit + tol) return { owner: ln.owner, why: 'the neck is too short for its bends' };
      }
      const segs = [];
      [...tracks, ...links].forEach((t) => t.pts.slice(1).forEach((b, k) => segs.push({ t, a: t.pts[k], b })));
      const allVias = [...cellVias, ...vias];
      for (const sg of segs) {
        if (sg.t.fixed) continue;
        for (const v of allVias) {
          if (v.net !== sg.t.net && pointSegDist(v, sg.a, sg.b) < vr + UPPER.clearance + UPPER.width / 2 - tol) {
            return blame(sg.t, 'its wire would run into a via');
          }
        }
        if (!insidePoly(sg.a, outline) || !insidePoly(sg.b, outline)) return blame(sg.t, 'no room inside the board outline (try a bigger Margin)');
        for (let k = 0; k < outline.length; k++) {
          if (segDist(sg.a, sg.b, outline[k], outline[(k + 1) % outline.length]) <
              UPPER.edgeClearance + UPPER.width / 2 - tol) {
            return blame(sg.t, 'too close to the board edge (try a bigger Margin)');
          }
        }
      }
      for (let i = 0; i < segs.length; i++) {
        const p = segs[i];
        for (let j = i + 1; j < segs.length; j++) {
          const q = segs[j];
          if (p.t.layer !== q.t.layer || p.t.net === q.t.net || (p.t.fixed && q.t.fixed)) continue;
          if (segDist(p.a, p.b, q.a, q.b) < UPPER.pitch - tol) {
            return blame(p.t.fixed ? q.t : p.t, 'no room for its wire next to the others');
          }
        }
      }
      return null;
    };

    let result;
    for (let guard = 0; guard < 200; guard++) {
      result = build();
      const bad = problem(result);
      if (!bad) break;
      skipped.set(bad.owner, bad.why);
      result = null;
    }
    if (!result) return { tracks: [], vias: [], pins: [], skipped: [], note: 'wiring failed' };

    const name = (key) => (key[0] === 'r' ? `row ${rows.get(+key.slice(1))[0].row}` : `column ${cols.get(+key.slice(1))[0].col}`);
    return {
      tracks: result.tracks.map(({ net, layer, pts }) => ({ net, layer, pts })),
      vias: result.vias.map(({ x, y, net }) => ({ x, y, net })),
      via: { size: via0.size, drill: via0.drill, layers: via0.layers },
      pins: result.lines.map((ln) => ({ pin: ln.pad.pin, net: ln.net })),
      skipped: [...skipped].map(([key, why]) => ({ what: name(key), why })),
      lanesAbove: UPPER.colLane0 + Math.max(0, cols.size - 1) * UPPER.colLaneStep + UPPER.width / 2 + UPPER.edgeClearance,
      below: UPPER.colClose + UPPER.colCloseStep + UPPER.width / 2 + UPPER.edgeClearance
    };
  }

  // One tail per board on the same cable edge (the two boards are the same
  // shape, stacked). Each neck carries that board's connector lines; the end
  // fits the connector. Returns the upper tail with the lower one in .lower,
  // or { error }. No wires yet.
  function buildCapacitiveTails(fill, tpl, edgeIndex, neckLength) {
    if (edgeIndex == null) return null;
    const po = (fill.pinout && fill.pinout.raw) || buildPinout(fill, tpl);
    const shape = (side, above, below) => {
      const pads = (tpl.connectors && tpl.connectors[side] && tpl.connectors[side].pads) || [];
      const half = pads.length
        ? Math.max(...pads.map((p) => Math.abs(p.at[0]) + p.size[0] / 2)) + CAP_TAIL.endSide : 0;
      const lines = po[side] ? po[side].used : 0;
      return window.buildTailShape({
        cells: fill.cells,
        poly: fill.poly,
        edgeIndex,
        above: above || tpl.pitch / 2,
        below: below || tpl.pitch / 2,
        neckWidth: Math.max(CAP_TAIL.minNeck,
          (lines - 1) * CAP_TAIL.pitch[side] + CAP_TAIL.traceWidth + 2 * CAP_TAIL.sideKeep),
        neckLength,
        endWidth: 2 * half,
        endLength: CAP_TAIL.endLength
      });
    };
    const colCount = new Set(fill.cells.map((c) => c.gx)).size;
    const upper = shape('upper',
      UPPER.colLane0 + Math.max(0, colCount - 1) * UPPER.colLaneStep + UPPER.width / 2 + UPPER.edgeClearance + 0.01,
      UPPER.colClose + UPPER.colCloseStep + UPPER.width / 2 + UPPER.edgeClearance + 0.01);
    if (!upper || upper.error) return upper;
    const lower = shape('lower');
    if (!lower || lower.error) return lower;
    const result = { ...upper, lower };
    result.wires = routeCapacitiveUpper(fill, tpl, upper);
    result.upperPinout = upperPinout(fill, tpl, po, result.wires);
    return result;
  }

  // J1 after wiring: each wired line on the finger it reaches; nets that
  // got no wire are listed as overflow ("No pin for").
  function upperPinout(fill, tpl, po, wires) {
    if (!po.upper || !wires || wires.note) return po.upper;
    const netOf = new Map(wires.pins.map((p) => [p.pin, p.net]));
    const wired = new Set(wires.pins.map((p) => p.net));
    const all = [];
    for (let c = 1; c <= fill.colCount; c++) all.push(`C${c}E1`, `C${c}E4`);
    for (let r = 1; r <= fill.rowCount; r++) all.push(`R${r}E2`, `R${r}E3`);
    const present = new Set(fill.cells.flatMap((c) => [c.nets.colA, c.nets.colB, c.nets.rowA, c.nets.rowB]));
    return {
      ...po.upper,
      pins: po.upper.pins.map((p) => ({ pin: p.pin, net: netOf.get(p.pin) || null })),
      used: wires.pins.length,
      overflow: all.filter((n) => present.has(n) && !wired.has(n))
    };
  }

  function generateKicadPcb(fill, tpl) {
    if (!fill || !fill.cells.length) throw new Error('Nothing to export: fill the outline first.');
    if (!tpl) throw new Error('cell_template.js is missing.');

    if (Math.abs(fill.params.pitch - tpl.pitch) > 1e-6) {
      throw new Error(
        `The cell template is drawn for a ${tpl.pitch} mm pitch, but the fill uses ` +
        `${fill.params.pitch} mm. Set Pitch to ${tpl.pitch} before exporting.`);
    }

    const xs = fill.poly.map((v) => v.x);

    // With a cable edge each board has its own tail (buildCapacitiveTails);
    // the outlines include them. Boards sit side by side at positive x.
    const tail = fill.tail && !fill.tail.error ? fill.tail : null;
    const shapes = { upper: tail ? tail.outline : fill.poly, lower: tail ? tail.lower.outline : fill.poly };
    const minX = (pts) => Math.min(...pts.map((v) => v.x));
    const maxX = (pts) => Math.max(...pts.map((v) => v.x));
    const upperOff = { x: PAGE_OFFSET.x - minX(shapes.upper), y: PAGE_OFFSET.y };
    const lowerOff = {
      x: upperOff.x + maxX(shapes.upper) + BOARD_GAP_MM - minX(shapes.lower),
      y: PAGE_OFFSET.y
    };

    // ---- nets -------------------------------------------------------------
    const netIds = new Map([['', 0]]);
    const net = (name) => {
      if (!netIds.has(name)) netIds.set(name, netIds.size);
      return netIds.get(name);
    };
    net('S');

    const items = [];

    const segment = (a, b, w, layer, netName) => items.push(
      `  (segment (start ${f(a.x)} ${f(a.y)}) (end ${f(b.x)} ${f(b.y)}) (width ${f(w)}) ` +
      `(layer ${q(layer)}) (net ${net(netName)}) (tstamp ${q(uuid())}))`);

    const via = (p, size, drill, layers, netName) => items.push(
      `  (via (at ${f(p.x)} ${f(p.y)}) (size ${f(size)}) (drill ${f(drill)}) ` +
      `(layers ${layers.map(q).join(' ')}) (net ${net(netName)}) (tstamp ${q(uuid())}))`);

    const line = (a, b, layer, w = EDGE_W) => items.push(
      `  (gr_line (start ${f(a.x)} ${f(a.y)}) (end ${f(b.x)} ${f(b.y)}) ` +
      `(stroke (width ${f(w)}) (type default)) (layer ${q(layer)}) (tstamp ${q(uuid())}))`);

    const rect = (a, b, layer, w = EDGE_W) => items.push(
      `  (gr_rect (start ${f(a.x)} ${f(a.y)}) (end ${f(b.x)} ${f(b.y)}) ` +
      `(stroke (width ${f(w)}) (type default)) (fill none) (layer ${q(layer)}) (tstamp ${q(uuid())}))`);

    const text = (s, p, layer, size = 1.5) => items.push(
      `  (gr_text ${q(s)} (at ${f(p.x)} ${f(p.y)}) (layer ${q(layer)}) (tstamp ${q(uuid())})\n` +
      `    (effects (font (size ${f(size)} ${f(size)}) (thickness ${f(size * 0.15)})) (justify left)))`);

    const outline = (off, shape) => {
      const pts = shape.map((v) => ({ x: v.x + off.x, y: v.y + off.y }));
      pts.forEach((p, i) => line(p, pts[(i + 1) % pts.length], 'Edge.Cuts'));
      return pts;
    };

    const stamp = (part, c, off, roles) => {
      const cx = c.x + off.x;
      const cy = c.y + off.y;
      const at = (p) => ({ x: cx + p[0], y: cy + p[1] });
      part.segments.forEach((s) => segment(at(s.a), at(s.b), s.w, s.layer, roles[s.role]));
      part.vias.forEach((v) => via(at(v.at), v.size, v.drill, v.layers, roles[v.role]));
    };

    // ---- upper board ------------------------------------------------------
    outline(upperOff, shapes.upper);
    text(`UPPER sensing layer · ${fill.rowCount}x${fill.colCount} grid · ${fill.cells.length} cells`,
      { x: upperOff.x, y: upperOff.y - 4 }, 'Cmts.User');

    const hp = tpl.pad / 2;
    fill.cells.forEach((c) => {
      stamp(tpl.upper, c, upperOff, {
        colA: c.nets.colA, colB: c.nets.colB, rowA: c.nets.rowA, rowB: c.nets.rowB
      });
      rect({ x: c.x + upperOff.x - hp, y: c.y + upperOff.y - hp },
           { x: c.x + upperOff.x + hp, y: c.y + upperOff.y + hp }, 'User.4');
    });

    // Links between neighbouring cells (straight, from pads.kicad_pcb).
    stampUpperLinks(fill, tpl).forEach((l) => segment(
      { x: l.a.x + upperOff.x, y: l.a.y + upperOff.y }, { x: l.b.x + upperOff.x, y: l.b.y + upperOff.y },
      l.w, l.layer, l.net));
    // Row and column ends, and the wires to J1.
    const wires = tail && tail.wires;
    if (wires) {
      wires.tracks.forEach((t) => t.pts.slice(1).forEach((b, k) => segment(
        { x: t.pts[k].x + upperOff.x, y: t.pts[k].y + upperOff.y }, { x: b.x + upperOff.x, y: b.y + upperOff.y },
        UPPER.width, t.layer, t.net)));
      wires.vias.forEach((v) => via({ x: v.x + upperOff.x, y: v.y + upperOff.y },
        wires.via.size, wires.via.drill, wires.via.layers, v.net));
    }

    // ---- lower board ------------------------------------------------------
    const lowerPts = outline(lowerOff, shapes.lower);
    text(`LOWER sensing layer · ground: ${fill.groundScheme}`,
      { x: lowerOff.x, y: lowerOff.y - 4 }, 'Cmts.User');

    const slotSeen = new Set();
    fill.cells.forEach((c) => {
      stamp(tpl.lower, c, lowerOff, { gnd: c.nets.gnd, shield: 'S' });
      rect({ x: c.x + lowerOff.x - hp, y: c.y + lowerOff.y - hp },
           { x: c.x + lowerOff.x + hp, y: c.y + lowerOff.y + hp }, 'User.4');

      // Neighbouring cells share the slot on the pitch line between them.
      (tpl.lower.slots || []).forEach((s) => {
        const a = { x: c.x + lowerOff.x + s.a[0], y: c.y + lowerOff.y + s.a[1] };
        const b = { x: c.x + lowerOff.x + s.b[0], y: c.y + lowerOff.y + s.b[1] };
        const key = [a.x, a.y, b.x, b.y].map((v) => v.toFixed(3)).join(',');
        if (slotSeen.has(key)) return;
        slotSeen.add(key);
        rect(a, b, 'Edge.Cuts');
      });
    });

    // Shield pour on In2 of the lower board, same as pads.kicad_pcb.
    // Not filled here: press B in KiCad to fill zones.
    items.push(
      `  (zone (net ${net('S')}) (net_name "S") (layer "In2.Cu") (tstamp ${q(uuid())}) (hatch edge 0.5)\n` +
      `    (connect_pads (clearance 0.2))\n` +
      `    (min_thickness 0.2) (filled_areas_thickness no)\n` +
      `    (fill yes (thermal_gap 0.5) (thermal_bridge_width 0.5))\n` +
      `    (polygon (pts ${lowerPts.map((p) => `(xy ${f(p.x)} ${f(p.y)})`).join(' ')}))\n` +
      `  )`);

    // ---- connectors -------------------------------------------------------
    // Rebuilt from the pad geometry of pads.kicad_pcb. With a cable edge each
    // sits at the end of its board's tail, turned so the fingers point along
    // the tail (a turn, not a mirror, so pin 1 keeps its physical side) and
    // CONNECTOR_INSET[side] from the tail end, as on pads.kicad_pcb. Without
    // one they sit just below each board's outline, centred.
    // script.js keeps buildPinout's result in fill.pinout.raw (fill.pinout
    // itself holds the tables for the pinout panel).
    const pinout = { ...((fill.pinout && fill.pinout.raw) || buildPinout(fill, tpl)) };
    if (tail && tail.upperPinout) pinout.upper = tail.upperPinout;
    const ys = fill.poly.map((v) => v.y);
    const below = Math.max(...ys) + 6;
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;

    const footprint = (side, off) => {
      const src = tpl.connectors && tpl.connectors[side];
      const po = pinout[side];
      if (!src || !po) return;
      const netOf = new Map(po.pins.map((p) => [p.pin, p.net]));
      const t = tail && (side === 'upper' ? tail : tail.lower);
      // Turn (x, y) from the template's "tail points down" to the tail's
      // direction: right turns it to (y, -x), left to (-y, x).
      const turn = !t ? (p) => p : t.dir > 0 ? (p) => ({ x: p.y, y: -p.x }) : (p) => ({ x: -p.y, y: p.x });
      const size = (s) => (t ? [s[1], s[0]] : s);
      const at = t
        ? { x: off.x + t.end - t.dir * CONNECTOR_INSET[side], y: off.y + t.yc }
        : { x: off.x + midX, y: off.y + below };
      const xsP = src.pads.map((p) => p.at[0]);
      const half = (Math.max(...xsP) - Math.min(...xsP)) / 2 + 1;
      const pads = src.pads.map((p) => {
        const n = netOf.get(p.num);
        const pp = turn({ x: p.at[0], y: p.at[1] });
        const sz = size(p.size);
        return `    (pad ${q(p.num)} ${p.type} ${p.shape} (at ${f(pp.x)} ${f(pp.y)}) ` +
          `(size ${f(sz[0])} ${f(sz[1])}) (layers ${p.layers.map(q).join(' ')})` +
          (n ? ` (net ${net(n)} ${q(n)})` : '') + ` (tstamp ${q(uuid())}))`;
      }).join('\n');
      const refAt = turn({ x: 0, y: -3 });
      const valAt = turn({ x: 0, y: 3 });
      const c0 = turn({ x: -half, y: -2.2 });
      const c1 = turn({ x: half, y: 2.2 });
      items.push(
        `  (footprint ${q(src.footprint)} (layer "F.Cu") (tstamp ${q(uuid())}) (at ${f(at.x)} ${f(at.y)})\n` +
        `    (fp_text reference ${q(po.ref)} (at ${f(refAt.x)} ${f(refAt.y)}) (layer "F.SilkS") (tstamp ${q(uuid())})\n` +
        `      (effects (font (size 1 1) (thickness 0.15))))\n` +
        `    (fp_text value ${q(src.footprint)} (at ${f(valAt.x)} ${f(valAt.y)}) (layer "F.Fab") (tstamp ${q(uuid())})\n` +
        `      (effects (font (size 1 1) (thickness 0.15))))\n` +
        `    (fp_rect (start ${f(Math.min(c0.x, c1.x))} ${f(Math.min(c0.y, c1.y))}) ` +
        `(end ${f(Math.max(c0.x, c1.x))} ${f(Math.max(c0.y, c1.y))}) ` +
        `(stroke (width 0.05) (type default)) (fill none) (layer "F.CrtYd") (tstamp ${q(uuid())}))\n` +
        pads + '\n  )');
    };
    footprint('upper', upperOff);
    footprint('lower', lowerOff);

    // ---- assemble ---------------------------------------------------------
    const nets = [...netIds.entries()].map(([name, id]) => `  (net ${id} ${q(name)})`);

    return [
      `(kicad_pcb (version ${VERSION}) (generator SensorFiller)`,
      `  (general (thickness 1.6))`,
      `  (paper "A3")`,
      LAYERS,
      `  (setup (pad_to_mask_clearance 0))`,
      ...nets,
      ...items,
      `)`,
      ''
    ].join('\n');
  }

  // Design rules matching the cell in pads.kicad_pcb, which is drawn at
  // 0.1 mm copper clearance (the KiCad default of 0.2 mm flags every comb).
  // The photodiode export uses the same file: the lab's boards keep 0.1 mm
  // to 0.18 mm gaps there too. KiCad reads these from the .kicad_pro next to
  // the .kicad_pcb.
  function generateKicadPro(baseName) {
    const pro = {
      board: {
        design_settings: {
          defaults: {},
          rules: {
            min_clearance: 0.1,
            min_copper_edge_clearance: 0.3,
            min_hole_clearance: 0.2,
            min_track_width: 0.1,
            min_via_diameter: 0.4,
            min_through_hole_diameter: 0.2
          }
        }
      },
      meta: { filename: `${baseName}.kicad_pro`, version: 1 },
      net_settings: {
        classes: [{
          name: 'Default',
          clearance: 0.1,
          track_width: 0.2,
          via_diameter: 0.55,
          via_drill: 0.3,
          microvia_diameter: 0.3,
          microvia_drill: 0.1,
          diff_pair_gap: 0.25,
          diff_pair_width: 0.2,
          diff_pair_via_gap: 0.25,
          wire_width: 6,
          bus_width: 12,
          line_style: 0,
          pcb_color: 'rgba(0, 0, 0, 0.000)',
          schematic_color: 'rgba(0, 0, 0, 0.000)',
          priority: 2147483647
        }],
        meta: { version: 3 }
      }
    };
    return JSON.stringify(pro, null, 2) + '\n';
  }

  window.generateKicadPcb = generateKicadPcb;
  window.buildPinout = buildPinout;
  window.buildCapacitiveTails = buildCapacitiveTails;
  window.generateKicadPro = generateKicadPro;
})();
