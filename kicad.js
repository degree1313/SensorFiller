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
// with its connector, J1 or J2, at the end. The links between cells and the
// wires to the connectors are NOT generated yet: cells on the same net show
// up as ratsnest lines in KiCad, ready to route.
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

  // One tail per board on the same cable edge (the two boards are the same
  // shape, stacked). Each neck carries that board's connector lines; the end
  // fits the connector. Returns the upper tail with the lower one in .lower,
  // or { error }. No wires yet.
  function buildCapacitiveTails(fill, tpl, edgeIndex, neckLength) {
    if (edgeIndex == null) return null;
    const po = (fill.pinout && fill.pinout.raw) || buildPinout(fill, tpl);
    const shape = (side) => {
      const pads = (tpl.connectors && tpl.connectors[side] && tpl.connectors[side].pads) || [];
      const half = pads.length
        ? Math.max(...pads.map((p) => Math.abs(p.at[0]) + p.size[0] / 2)) + CAP_TAIL.endSide : 0;
      const lines = po[side] ? po[side].used : 0;
      return window.buildTailShape({
        cells: fill.cells,
        poly: fill.poly,
        edgeIndex,
        above: tpl.pitch / 2,
        below: tpl.pitch / 2,
        neckWidth: Math.max(CAP_TAIL.minNeck,
          (lines - 1) * CAP_TAIL.pitch[side] + CAP_TAIL.traceWidth + 2 * CAP_TAIL.sideKeep),
        neckLength,
        endWidth: 2 * half,
        endLength: CAP_TAIL.endLength
      });
    };
    const upper = shape('upper');
    if (!upper || upper.error) return upper;
    const lower = shape('lower');
    if (!lower || lower.error) return lower;
    return { ...upper, lower };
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
    const pinout = (fill.pinout && fill.pinout.raw) || buildPinout(fill, tpl);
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
