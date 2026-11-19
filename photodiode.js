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

  // Tail end connector J1: one F.Cu finger per line, 0.5 mm apart, as on
  // LuxTac_4x4. LuxTac opens the solder mask over all fingers at once; here
  // each finger has its own opening, because KiCad flags one shared opening
  // as a solder mask bridge between nets. Pin 1 is the top finger.
  const TAIL_END = { length: 3, width: 0.3, pitch: 0.5 };

  function tailEndName(n) {
    return `SensorFiller:Tail_End_1x${String(n).padStart(2, '0')}_P0.5mm`;
  }

  // dir: +1 when the tail runs to the right (the neck is on the fingers' left).
  function tailEndFootprint(fingers, off, dir) {
    const cx = fingers[0].x + off.x;
    const cy = (fingers[0].y + fingers[fingers.length - 1].y) / 2 + off.y;
    const h = ((fingers.length - 1) * TAIL_END.pitch) / 2 + TAIL_END.width / 2;
    const L2 = TAIL_END.length / 2;
    // Labels go on the neck side of the fingers, upright along them: the
    // strip has only 1 mm beside the outer fingers.
    const lx = -dir * (L2 + 1.2);
    const prop = (name, value, y, layer, hide, size) =>
      `\t\t(property "${name}" "${value}"\n\t\t\t(at ${f(name === 'Reference' ? lx : 0)} ${f(y)} ${name === 'Reference' ? 90 : 0})\n\t\t\t(layer "${layer}")\n` +
      (hide ? '\t\t\t(hide yes)\n' : '') +
      `\t\t\t(uuid "${uuid()}")\n\t\t\t(effects\n\t\t\t\t(font\n\t\t\t\t\t(size ${size} ${size})\n` +
      `\t\t\t\t\t(thickness 0.1)\n\t\t\t\t)\n\t\t\t)\n\t\t)\n`;
    const rect = (x0, y0, x1, y1, layer, filled) =>
      `\t\t(fp_rect\n\t\t\t(start ${f(x0)} ${f(y0)})\n\t\t\t(end ${f(x1)} ${f(y1)})\n` +
      `\t\t\t(stroke\n\t\t\t\t(width ${filled ? 0 : 0.05})\n\t\t\t\t(type solid)\n\t\t\t)\n` +
      `\t\t\t(fill ${filled ? 'yes' : 'no'})\n\t\t\t(layer "${layer}")\n\t\t\t(uuid "${uuid()}")\n\t\t)\n`;
    const pads = fingers.map((p) =>
      `\t\t(pad "${p.pin}" smd rect\n\t\t\t(at 0 ${f(p.y + off.y - cy)})\n` +
      `\t\t\t(size ${TAIL_END.length} ${TAIL_END.width})\n\t\t\t(layers "F.Cu" "F.Mask" "F.Paste")\n` +
      `\t\t\t(net "${p.net}")\n\t\t\t(pintype "passive")\n\t\t\t(uuid "${uuid()}")\n\t\t)\n`).join('');
    return `(footprint "${tailEndName(fingers.length)}"\n\t\t(layer "F.Cu")\n\t\t(uuid "${uuid()}")\n` +
      `\t\t(at ${f(cx)} ${f(cy)})\n` +
      '\t\t(descr "Tail end fingers, 0.5 mm pitch, as on LuxTac_4x4 (made by SensorFiller)")\n' +
      prop('Reference', 'J1', 0, 'F.SilkS', false, 0.8) +
      prop('Value', `Tail end ${fingers.length} lines`, h + 0.6, 'F.Fab', true, 0.5) +
      prop('Datasheet', '', 0, 'F.Fab', true, 1) +
      prop('Description', 'Flex tail contact fingers', 0, 'F.Fab', true, 1) +
      '\t\t(attr smd)\n' +
      rect(-L2 - 0.3, -h - 0.4, L2 + 0.3, h + 0.4, 'F.CrtYd', false) +
      pads +
      '\t\t(embedded_fonts no)\n\t)';
  }

  // Pinout. With a cable edge, the tail end connector J1 (pin 1 at the top);
  // nets that didn't get a wire are listed as not on the tail. Without one,
  // numbered readout lines: shared nets first, then each sensor's I2C pair.
  function buildPhotodiodePinout(fill) {
    const tpl = window.PHOTODIODE_TEMPLATE;
    const wires = fill.tail && !fill.tail.error && fill.tail.wires;
    if (wires && wires.fingers && wires.fingers.length) {
      const pins = wires.fingers.map((p) => ({ pin: String(p.pin), net: p.net }));
      const onTail = new Set(pins.map((p) => p.net));
      const overflow = [];
      fill.cells.forEach((c) => [c.nets.sc, c.nets.sd].forEach((n) => { if (!onTail.has(n)) overflow.push(n); }));
      if (fill.ledCount && !onTail.has('/NMOS Cntrl')) overflow.push('/NMOS Cntrl');
      return {
        tables: [{
          key: 'tail',
          title: 'Tail end',
          ref: 'J1',
          footprint: tailEndName(pins.length),
          pins,
          used: pins.length,
          overflow
        }]
      };
    }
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
      neckEnd: x2,
      flareEnd: x3,
      end: x4
    };
    result.wires = routePhotodiodeWires(fill, result, tpl);
    return result;
  }

  // ---- Wires from the sensors to the tail end, after LuxTac_4x4 ------------
  //
  // Head: each sensor has a short F.Cu stub from its SC and SD pads to a via
  // (tpl.signal, copied from LuxTac). From the via the wire drops straight
  // down into the via-free strip under its sensor row and runs along the row
  // to the cable side: SC on In2.Cu, SD on B.Cu, 0.2 mm wide, 0.3 mm apart.
  // The sensor nearest the cable takes the top lane of the strip, the next one
  // the lane below, and so on, so no two wires on a layer cross. Past the
  // sensors every wire bends 45 degrees into its neck lane; the neck lanes
  // keep the same top-to-bottom order (row 1 first).
  //
  // Tail end: like LuxTac, a row of F.Cu fingers (J1) 0.5 mm apart:
  // 3 x 3.3V, 3 x GND, then SC/SD for each wired sensor in neck order, then
  // the LED control line. In the flare each wire spreads out to its finger's
  // line, a via takes it up to F.Cu (vias in two staggered columns), and a
  // short F.Cu trace reaches the finger. Power fingers get a via down to
  // their pour.
  //
  // LED control (/NMOS Cntrl): a via under each LED's control pad, joined
  // along each LED row on In1.Cu (in the strip, which In1 doesn't otherwise
  // use), the rows joined by a line down the cable side, then one line along
  // the middle of the neck to the last finger.
  const WIRE = {
    width: 0.2,
    pitch: 0.3,         // centre-to-centre, so 0.1 mm gaps (the .kicad_pro rule)
    clearance: 0.1,
    edgeClearance: 0.3, // min_copper_edge_clearance in generateKicadPro
    layers: { sc: 'In2.Cu', sd: 'B.Cu', nmos: 'In1.Cu' },
    power: ['3.3V', '3.3V', '3.3V', 'GND', 'GND', 'GND'],
    fingerLength: 3,    // LuxTac: 3 x 0.3 mm fingers, 0.405 mm from the end
    fingerWidth: 0.3,
    fingerInset: 0.405,
    viaInset: 1.0,      // first via column, from the start of the end strip
    viaStep: 0.8        // second via column (neighbouring lines alternate)
  };

  function viaRadius(tpl) {
    const m = /\(size ([\d.]+)\)/.exec(tpl.via);
    return m ? parseFloat(m[1]) / 2 : 0.3;
  }

  // All vias of one cell, relative to its sensor, with their nets. Without
  // a cell the R via is included too (it only exists where the cell has an LED).
  function cellVias(tpl, cell) {
    return [...(tpl.power || []), ...(tpl.signal || [])]
      .filter((p) => !cell || cell.led || !p.pad.startsWith('R.'))
      .map((p) => ({
        x: p.via[0],
        y: p.via[1],
        net: !cell ? p.net : p.net === 'SC' ? cell.nets.sc : p.net === 'SD' ? cell.nets.sd : p.net
      }));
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

  // 45 degree slants for a bus of wires that converges: wire i runs at
  // yFrom[i], bends, and continues at yTo[i] (yTo 0.3 mm apart, same order).
  // Returns, per wire, the u (distance along the direction of travel) where
  // it leaves yFrom; no slant starts before U0. Wires moving down bend from
  // the innermost one outwards, each outer wire later, so parallel slants
  // stay 0.3 mm apart; wires moving up mirror this.
  function slantStarts(yFrom, yTo, U0) {
    const diag = WIRE.pitch * Math.SQRT2;
    const start = yFrom.map(() => U0);
    const down = [];
    const up = [];
    yFrom.forEach((y, i) => {
      if (yTo[i] > y + 1e-9) down.push(i);
      else if (yTo[i] < y - 1e-9) up.push(i);
    });
    const chain = (idx, sign, innerStart) => {
      // idx: innermost first. Diagonal: y*sign = u + c.
      let prev = null;
      idx.forEach((i, n) => {
        const y = yFrom[i] * sign;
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
        // Keep the two innermost slants apart where they meet.
        const endDown = start[innerDown] + (yTo[innerDown] - yFrom[innerDown]);
        st = Math.max(U0, endDown + 0.13 - (yFrom[innerUp] - yTo[innerUp]));
      }
      chain(up, -1, st);
    }
    return start;
  }

  function routePhotodiodeWires(fill, tail, tpl) {
    if (!tpl.signal || tpl.signal.length < 2) {
      return {
        tracks: [], vias: [], fingers: [], wired: [], skipped: [], lanes: 0,
        note: 'photodiode_template.js has no SC/SD stubs (rerun the extractor with LuxTac_4x4.kicad_pcb)'
      };
    }
    const s = tail.dir;               // +1: cable on the right, -1: on the left
    const u = (x) => s * x;           // distance towards the cable
    const X = (uu) => s * uu;         // back to x
    const stub = Object.fromEntries(tpl.signal.map((p) => [p.net.toLowerCase(), p]));
    const lanes = laneOffsets(tpl);
    const vr = viaRadius(tpl);
    const U0 = Math.max(...fill.cells.map((c) => u(c.x))) + tpl.pitchX / 2; // past every sensor
    const clean = (pts) => pts.filter((p, k) => k === 0 || Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) > 1e-6);

    // Tail end positions (u): via columns and the finger centres.
    const uA = u(tail.flareEnd) + WIRE.viaInset;
    const uB = uA + WIRE.viaStep;
    const uFinger = u(tail.end) - WIRE.fingerInset - WIRE.fingerLength / 2;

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

    // LEDs: control pad, the via under it (just below the strip) and the
    // In1 line along the LED row (middle of the strip).
    const leds = fill.cells.filter((c) => c.led).map((c) => ({
      cell: c,
      pad: { x: c.x + tpl.nmosPad[0], y: c.y + tpl.nmosPad[1] },
      via: { x: c.x + tpl.nmosPad[0], y: c.y + lanes[lanes.length - 1] + vr + WIRE.clearance + WIRE.width / 2 + 0.01 },
      chainY: c.y + lanes[Math.floor(lanes.length / 2)]
    }));
    let nmosWhy = !leds.length ? 'no LEDs on this board' : !tpl.nmosPad ? 'template has no LED pad' : null;

    // Fixed copper the wires must clear: every via in the sensor area.
    const cellViaList = [];
    fill.cells.forEach((c) => cellVias(tpl, c).forEach((v) =>
      cellViaList.push({ x: c.x + v.x, y: c.y + v.y, net: v.net })));
    const outline = tail.outline;

    const build = (cells, withNmos) => {
      // Bus order: rows top to bottom, then lane order inside the row.
      const bus = cells.slice().sort((a, b) => a.gy - b.gy || rank.get(a) - rank.get(b));
      const M = bus.length;
      const yh = bus.map((c) => c.y + lanes[rank.get(c)]);
      const yn = bus.map((_, j) => tail.yc + (j - (M - 1) / 2) * WIRE.pitch);

      // Finger lines, top to bottom.
      const nets = [...WIRE.power];
      bus.forEach((c) => nets.push(c.nets.sc, c.nets.sd));
      if (withNmos) nets.push('/NMOS Cntrl');
      const L = nets.length;
      const yf = (p) => tail.yc + (p - (L - 1) / 2) * 0.5;
      const col = (p) => (p % 2 === 0 ? uA : uB);

      const tracks = [];
      const vias = [];
      const fingers = nets.map((net, p) => ({ pin: p + 1, net, x: X(uFinger), y: yf(p) }));
      const endOf = (p, owner) => {
        // Via on line p and the F.Cu trace from it to the finger.
        const v = { x: X(col(p)), y: yf(p) };
        vias.push({ ...v, net: nets[p] });
        tracks.push({ ...owner, net: nets[p], layer: 'F.Cu', pts: [v, { x: X(uFinger), y: yf(p) }] });
        return v;
      };
      WIRE.power.forEach((_, p) => endOf(p, { kind: 'power', fixed: true }));

      // Head slants (towards the neck) and end slants (out to the finger lines,
      // worked out backwards from the via columns so they converge too).
      const headStart = slantStarts(yh, yn, U0);
      const endLines = { sc: bus.map((_, j) => 6 + 2 * j), sd: bus.map((_, j) => 7 + 2 * j) };
      ['sc', 'sd'].forEach((kind) => {
        const back = slantStarts(endLines[kind].map(yf), yn, -(uA - 0.6));
        bus.forEach((c, i) => {
          const p = endLines[kind][i];
          const v = { x: c.x + stub[kind].via[0], y: c.y + stub[kind].via[1] };
          const dHead = Math.abs(yn[i] - yh[i]);
          const dEnd = Math.abs(yf(p) - yn[i]);
          const owner = { cell: c, kind };
          const end = endOf(p, owner);
          tracks.push({
            ...owner,
            net: c.nets[kind],
            layer: WIRE.layers[kind],
            pts: clean([v, { x: v.x, y: yh[i] }, { x: X(headStart[i]), y: yh[i] },
              { x: X(headStart[i] + dHead), y: yn[i] }, { x: X(-(back[i] + dEnd)), y: yn[i] },
              { x: X(-back[i]), y: yf(p) }, end])
          });
        });
      });

      if (withNmos) {
        const owner = { kind: 'nmos', nmos: true };
        const net = '/NMOS Cntrl';
        const uSpine = U0 + 0.5;
        const byRow = new Map();
        leds.forEach((l) => {
          if (!byRow.has(l.cell.gy)) byRow.set(l.cell.gy, []);
          byRow.get(l.cell.gy).push(l);
          vias.push({ ...l.via, net });
          tracks.push({ ...owner, net, layer: 'F.Cu', pts: [l.pad, l.via], stub: true });
          tracks.push({ ...owner, net, layer: WIRE.layers.nmos, pts: [l.via, { x: l.via.x, y: l.chainY }] });
        });
        const ys = [tail.yc];
        byRow.forEach((ls) => {
          const far = ls.reduce((a, b) => (u(a.via.x) < u(b.via.x) ? a : b));
          tracks.push({ ...owner, net, layer: WIRE.layers.nmos, pts: [{ x: far.via.x, y: far.chainY }, { x: X(uSpine), y: far.chainY }] });
          ys.push(far.chainY);
        });
        tracks.push({ ...owner, net, layer: WIRE.layers.nmos, pts: [{ x: X(uSpine), y: Math.min(...ys) }, { x: X(uSpine), y: Math.max(...ys) }] });
        // Along the neck centre, then down to the last line before the vias.
        const p = L - 1;
        const D = yf(p) - tail.yc;
        const uSlant = Math.min(u(tail.neckEnd) - tail.neckWidth / 2 + 1.0, uA - 0.6 - D);
        const end = endOf(p, owner);
        tracks.push({
          ...owner, net, layer: WIRE.layers.nmos,
          pts: clean([{ x: X(uSpine), y: tail.yc }, { x: X(uSlant), y: tail.yc }, { x: X(uSlant + D), y: yf(p) }, end])
        });
      }
      return { tracks, vias, fingers };
    };

    // Check the wires against each other, the vias and the board edge. A
    // sensor whose wire doesn't fit is left as ratsnest and everything is
    // rebuilt; if the LED control line doesn't fit, it is left out.
    const problem = ({ tracks, vias }) => {
      const tol = 1e-6;
      const blame = (t, why) => (t.nmos ? { nmos: true, why } : { cell: t.cell, why });
      const segs = [];
      tracks.forEach((t) => t.pts.slice(1).forEach((b, k) => segs.push({ t, a: t.pts[k], b })));
      const allVias = [...cellViaList, ...vias];
      // Wires must keep heading towards the tail end after their drop (the
      // neck must be long enough for both sets of bends).
      for (const t of tracks) {
        if (t.fixed || t.stub || t.layer === 'F.Cu') continue;
        for (let k = 2; k < t.pts.length; k++) {
          if (u(t.pts[k].x) < u(t.pts[k - 1].x) - tol) return blame(t, 'the neck is too short for its bends');
        }
      }
      for (const sg of segs) {
        if (sg.t.stub || sg.t.fixed) continue; // fixed pattern, checked by DRC
        for (const v of allVias) {
          if (v.net !== sg.t.net && pointSegDist(v, sg.a, sg.b) < vr + WIRE.clearance + WIRE.width / 2 - tol) {
            return blame(sg.t, 'its wire would run into a via');
          }
        }
        if (!inside(sg.a, outline) || !inside(sg.b, outline)) return blame(sg.t, 'no room inside the board outline');
        for (let k = 0; k < outline.length; k++) {
          const e1 = outline[k];
          const e2 = outline[(k + 1) % outline.length];
          if (segDist(sg.a, sg.b, e1, e2) < WIRE.edgeClearance + WIRE.width / 2 - tol) {
            return blame(sg.t, 'too close to the board edge (try a bigger Margin)');
          }
        }
      }
      for (let i = 0; i < segs.length; i++) {
        for (let j = i + 1; j < segs.length; j++) {
          const p = segs[i];
          const q = segs[j];
          if (p.t.layer !== q.t.layer || p.t.net === q.t.net || p.t.fixed && q.t.fixed) continue;
          if (segDist(p.a, p.b, q.a, q.b) < WIRE.pitch - tol) {
            const why = 'no room for its wire next to the others';
            if (p.t.nmos || q.t.nmos) return { nmos: true, why };
            if (p.t.fixed) return blame(q.t, why);
            if (q.t.fixed) return blame(p.t, why);
            const far = rank.get(p.t.cell) >= rank.get(q.t.cell) ? p.t : q.t;
            return blame(far, why);
          }
        }
      }
      return null;
    };

    let result;
    for (;;) {
      const cells = fill.cells.filter((c) => !skipped.has(c));
      result = build(cells, !nmosWhy);
      const bad = problem(result);
      if (!bad) break;
      if (bad.nmos) nmosWhy = bad.why;
      else skipped.set(bad.cell, bad.why);
    }

    return {
      tracks: result.tracks.map(({ net, layer, pts, kind }) => ({ net, layer, kind, pts })),
      vias: result.vias,
      fingers: result.fingers,
      wired: fill.cells.filter((c) => !skipped.has(c)).map((c) => c.ref),
      skipped: [...skipped].map(([c, why]) => ({ ref: c.ref, why })),
      nmos: nmosWhy ? { wired: false, why: nmosWhy } : { wired: true, leds: leds.length },
      lanes: lanes.length
    };
  }

  function generatePhotodiodePcb(fill, tpl) {
    if (!fill || !fill.cells.length) throw new Error('Nothing to export: fill the outline first.');
    if (!tpl) throw new Error('photodiode_template.js is missing.');

    // Keep the whole board (a left-hand tail too) at positive coordinates.
    const minX = Math.min(...(fill.tail && !fill.tail.error ? fill.tail.outline : fill.poly).map((v) => v.x));
    const off = { x: PAGE_OFFSET.x - Math.min(0, minX), y: PAGE_OFFSET.y };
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
    // Positions match within 0.01 mm: neighbouring cells reach the same via
    // from two sides, and their float positions can differ in the 4th
    // decimal. (Rounding to a 0.01 mm key failed when a position sat right on
    // a rounding boundary, so each lookup checks the neighbouring grid cells.)
    const placed = new Map(); // grid key -> [{ kind, net, pts }]
    const near = (p, q) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
    const seen = (kind, net, pts) => {
      const gx = Math.round(pts[0].x * 100);
      const gy = Math.round(pts[0].y * 100);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const hit = (placed.get(`${gx + i},${gy + j}`) || []).some((e) => e.kind === kind && e.net === net &&
            pts.length === e.pts.length &&
            (pts.every((p, k) => near(p, e.pts[k])) || pts.every((p, k) => near(p, e.pts[pts.length - 1 - k]))));
          if (hit) return true;
        }
      }
      // Store under every endpoint so a reversed segment is found too.
      pts.forEach((p) => {
        const k = `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
        placed.set(k, [...(placed.get(k) || []), { kind, net, pts }]);
      });
      return false;
    };
    const via = (p, net) => {
      if (seen('v', net, [p])) return;
      items.push('\t' + tpl.via
        .replace('{{AT}}', `(at ${f(p.x)} ${f(p.y)})`)
        .replace('{{NET}}', net)
        .replace('{{UUID}}', uuid()));
    };
    const powerSegment = (a, b, w, net) => {
      if (seen('s', net, [a, b])) return;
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

    // Wires from the sensors to the tail end, their vias, and the fingers.
    if (wires) {
      wires.tracks.forEach((t) => t.pts.slice(1).forEach((b, k) => segment(
        { x: t.pts[k].x + off.x, y: t.pts[k].y + off.y }, { x: b.x + off.x, y: b.y + off.y }, 0.2, t.layer, t.net)));
      (wires.vias || []).forEach((v) => via({ x: v.x + off.x, y: v.y + off.y }, v.net));
      if (wires.fingers && wires.fingers.length) items.push('\t' + tailEndFootprint(wires.fingers, off, tail.dir));
    }

    // Stiffener outlines for the flex maker, as on LuxTac_4x4: filled shapes
    // on User.5, which the board header (from 4b4TCS) names
    // "BottomStiffenerLayer_pib_0.2" (0.2 mm polyimide on the back). Not
    // copper. One under the drawn outline (the sensor head; the bendable
    // neck starts at the cable edge), and with a tail one under the fingers:
    // full end-strip width, STIFFENER_END mm from the tail end (LuxTac's size).
    const STIFFENER_END = 6.29;
    const stiffener = (poly) => items.push(
      `\t(gr_poly\n\t\t(pts\n\t\t\t${poly.map((p) => `(xy ${f(p.x + off.x)} ${f(p.y + off.y)})`).join(' ')}\n\t\t)\n` +
      `\t\t(stroke\n\t\t\t(width 0)\n\t\t\t(type solid)\n\t\t)\n\t\t(fill yes)\n` +
      `\t\t(layer "User.5")\n\t\t(uuid "${uuid()}")\n\t)`);
    stiffener(fill.poly);
    if (tail) {
      const xEnd = tail.end;
      const xIn = tail.end - tail.dir * STIFFENER_END;
      const y0 = tail.yc - tail.endWidth / 2;
      const y1 = tail.yc + tail.endWidth / 2;
      stiffener([{ x: xEnd, y: y0 }, { x: xIn, y: y0 }, { x: xIn, y: y1 }, { x: xEnd, y: y1 }]);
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
        (wires ? ` · SC/SD wired for ${wires.wired.length} of ${fill.cells.length} sensors to J1` +
          ` · LED control ${wires.nmos && wires.nmos.wired ? 'wired' : 'not wired'}` : '')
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
