// Cable tail outline, shared by both cell types.
//
// The tail leaves the outline from one left or right edge (the "cable
// edge"), narrows at 45 degrees into a long neck, widens again (the flare)
// and ends in a straight strip where the connector fingers sit. This is
// the LuxTac_4x4 shape; pads.kicad_pcb's tails are the same idea with a
// bend that only fits that board's page layout.
//
// buildTailShape works in outline coordinates (mm, y down). The caller
// gives the widths; it returns the tail polygon, the board outline with the
// tail spliced into the cable edge, and the x positions of each part, or
// { error } when the edge can't take a tail.

(function () {
  const MAX_TILT = 30; // degrees from upright the cable edge may lean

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

  // opts:
  //   cells       [{ x, y }] cell centres
  //   poly        drawn outline
  //   edgeIndex   cable edge: vertex edgeIndex to the next one
  //   above/below how far the taper reaches past the top/bottom cell centre
  //   neckWidth, neckLength, endWidth, endLength
  function buildTailShape(opts) {
    const { cells, poly, edgeIndex, neckWidth: neckW, neckLength, endWidth, endLength } = opts;
    const n = poly.length;
    if (edgeIndex == null || edgeIndex < 0 || edgeIndex >= n) return null;
    if (!cells.length) return { error: 'Fill the outline first.' };

    const A = poly[edgeIndex];
    const B = poly[(edgeIndex + 1) % n];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    if (Math.abs(dx) > Math.abs(dy) * Math.tan((MAX_TILT * Math.PI) / 180)) {
      return { error: `Pick a left or right edge (within ${MAX_TILT}° of upright): the wires run along the rows.` };
    }

    // Which way is outside?
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    const out = inside({ x: mid.x + 0.5, y: mid.y }, poly) ? -1 : 1;

    // The taper starts on the part of the edge that runs alongside the cells.
    const ys = cells.map((c) => c.y);
    const top = Math.max(Math.min(...ys) - opts.above, Math.min(A.y, B.y));
    const bot = Math.min(Math.max(...ys) + opts.below, Math.max(A.y, B.y));
    if (bot - top < 1) return { error: 'Pick an edge that runs alongside the cells.' };

    const xAt = (y) => A.x + (dx * (y - A.y)) / dy;
    const pTop = { x: xAt(top), y: top };
    const pBot = { x: xAt(bot), y: bot };
    const yc = (top + bot) / 2;
    const endW = Math.max(neckW, endWidth);

    const x0 = out > 0 ? Math.max(pTop.x, pBot.x) : Math.min(pTop.x, pBot.x);
    const taperL = Math.max(2, Math.abs(bot - top - neckW) / 2);
    const flareL = (endW - neckW) / 2;
    const x1 = x0 + out * taperL;
    const x2 = x1 + out * neckLength;
    const x3 = x2 + out * flareL;
    const x4 = x3 + out * endLength;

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

    return {
      edge: edgeIndex,
      side: out > 0 ? 'right' : 'left',
      tail,
      outline: board,
      neckWidth: neckW,
      neckLength,
      endWidth: endW,
      endLength,
      length: Math.abs(x4 - x0),
      dir: out,
      yc,
      neckStart: x1,
      neckEnd: x2,
      flareEnd: x3,
      end: x4
    };
  }

  // Wires keep the same top-to-bottom order from the head to the neck, so no
  // two wires on one layer cross.
  // 45 degree slants for a bus of wires that converges: wire i runs at
  // yFrom[i], bends, and continues at yTo[i] (yTo 0.3 mm apart, same order).
  // Returns, per wire, the u (distance along the direction of travel) where
  // it leaves yFrom; no slant starts before U0. Wires moving down bend from
  // the innermost one outwards, each outer wire later, so parallel slants
  // stay 0.3 mm apart; wires moving up mirror this.
  // pitch: the closest two neighbouring wires may be, centre to centre.
  function slantStarts(yFrom, yTo, U0, pitch) {
    const diag = pitch * Math.SQRT2;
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
        st = Math.max(U0, endDown + (pitch / 0.3) * 0.13 - (yFrom[innerUp] - yTo[innerUp]));
      }
      chain(up, -1, st);
    }
    return start;
  }

  window.buildTailShape = buildTailShape;
  window.slantStarts = slantStarts;
})();
