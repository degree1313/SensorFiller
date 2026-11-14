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
// often for it, so the pads reach the pours. Everything else stays as ratsnest.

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

    // Outline.
    const pts = fill.poly.map((v) => ({ x: v.x + off.x, y: v.y + off.y }));
    pts.forEach((p, i) => line(p, pts[(i + 1) % pts.length]));

    // Power vias and short F.Cu traces joining the 3.3V/GND pads to the inner
    // pours, as drawn on the 4x4 board. Neighbouring cells share some of these
    // (the R trace ends on the next sensor's 3.3V via), so each via or trace
    // is written once.
    const placed = new Set();
    const key = (...v) => v.map((n) => n.toFixed(4)).join(',');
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

    // Cells.
    let cIndex = 0;
    fill.cells.forEach((c) => {
      const at = { x: c.x + off.x, y: c.y + off.y };
      place('U', at, c.ref, { SC: c.nets.sc, SD: c.nets.sd, UREF: c.ref });
      place('C', at, `C${++cIndex}`, {});
      power(at, 'U');
      power(at, 'C');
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
    items.push(
      `\t(gr_text "SensorFiller · ${fill.cells.length} TCS34725 cells · ${fill.ledCount} LEDs"\n` +
      `\t\t(at ${f(off.x)} ${f(off.y - 4)} 0)\n\t\t(layer "Cmts.User")\n\t\t(uuid "${uuid()}")\n` +
      `\t\t(effects\n\t\t\t(font\n\t\t\t\t(size 1.5 1.5)\n\t\t\t\t(thickness 0.2)\n\t\t\t)\n` +
      `\t\t\t(justify left)\n\t\t)\n\t)`);

    return tpl.header + items.join('\n') + '\n\t(embedded_fonts no)\n)\n';
  }

  window.buildPhotodiodePinout = buildPhotodiodePinout;
  window.generatePhotodiodePcb = generatePhotodiodePcb;
})();
