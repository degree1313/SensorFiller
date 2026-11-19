#!/usr/bin/env python3
"""Build photodiode_template.js from the TCS34725 unit and array boards.

  singleunit_corner.kicad_pcb  one unit: U (TCS34725), C (0.1 uF), LED, R
  4b4TCS.kicad_pcb             the 4x4 array: pitch, stackup header, pours

Footprints are kept as KiCad 10 text with placeholders the web app fills in
per cell ({{AT}}, {{REF}}, {{UUID}}, net names). Positions are stored relative
to the sensor U, which is the cell centre.

  LuxTac_4x4.kicad_pcb         optional: the lab's flex with wired SC/SD
                               lines; gives the pad-to-via stubs ("signal")

Usage:
  python3 tools/extract_photodiode.py singleunit_corner.kicad_pcb 4b4TCS.kicad_pcb [LuxTac_4x4.kicad_pcb]
"""

import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_template import parse_sexpr, children, child, net_name  # noqa: E402


def blocks(text, keyword):
    """Top-level '\\t(keyword' blocks of a KiCad 10 file, as raw text."""
    out = []
    start = 0
    token = f"\n\t({keyword}"
    while True:
        i = text.find(token, start)
        if i < 0:
            return out
        depth = 0
        j = i + 1
        while True:
            ch = text[j]
            if ch == '"':
                j = text.index('"', j + 1)
                while text[j - 1] == "\\":
                    j = text.index('"', j + 1)
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        out.append(text[i + 2:j + 1])
        start = j


def first_at(fp_text):
    m = re.search(r"\n\t\t\(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)", fp_text)
    return float(m.group(1)), float(m.group(2)), float(m.group(3) or 0), m


def fp_ref(fp):
    return next(p[2] for p in children(fp, "property") if p[1] == "Reference")


def power_pads(board, nets=("3.3V", "GND")):
    """Absolute position and outline of every pad on the given nets.

    nets is a tuple of net names or a function net -> bool.

    Returns (footprint ref, pad number, net, x, y, half-width, half-height).
    """
    out = []
    for fp in children(board, "footprint"):
        at = child(fp, "at")
        fx, fy, frot = at[1], at[2], (at[3] if len(at) > 3 else 0)
        a = -math.radians(frot)  # KiCad is y-down; footprint angle turns the other way
        for p in children(fp, "pad"):
            n = net_name(p)
            if not (nets(n) if callable(nets) else n in nets):
                continue
            pa = child(p, "at")
            px, py = pa[1], pa[2]
            prot = pa[3] if len(pa) > 3 else 0
            w, h = child(p, "size")[1:3]
            if round(prot % 180) == 90:  # pad angle already includes the footprint's
                w, h = h, w
            x = fx + px * math.cos(a) - py * math.sin(a)
            y = fy + px * math.sin(a) + py * math.cos(a)
            out.append((fp_ref(fp), str(p[1]), n, x, y, w / 2, h / 2))
    return out


def dist_point_seg(p, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L))
    return math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)


def power_fanout(unit, array, ux, uy, nets=("3.3V", "GND"), norm=lambda n: n):
    """How the 4x4 board joins each power pad to a via (and so to the pours).

    The 4x4 board was routed by hand, so the wiring differs a little from
    sensor to sensor. For each power pad of the unit (U.1, U.3, C.1, C.2,
    R.1) we follow F.Cu traces from every copy of that pad on the 4x4 board
    to the first via on the same net, and keep the path used most often.
    Positions are relative to the cell's sensor U.

    The same walk serves the SC/SD stubs of LuxTac_4x4: there nets differ per
    sensor (/SC1, /SC2, ...), so norm() maps them to one name before matching.
    When no path repeats (every sensor wired differently), the one whose via
    sits closest to all the others is kept.
    """
    # Power pads of the single unit, relative to its U, labelled by role.
    roles = {"tcs:": "U", "Capacitor_SMD:": "C", "lled:": "LED", "Resistor_SMD:": "R"}
    unit_role = {fp_ref(fp): next(r for k, r in roles.items() if str(fp[1]).startswith(k))
                 for fp in children(unit, "footprint")}
    unit_pads = [(x - ux, y - uy, f"{unit_role[ref]}.{num}", net)
                 for ref, num, net, x, y, _, _ in power_pads(unit, nets)]

    def pad_role(x, y, net):
        """Role of a 4x4 pad if it sits where a unit pad sits relative to some sensor."""
        for sx, sy in sensors:
            for dx, dy, role, n in unit_pads:
                if norm(n) == norm(net) and abs(x - sx - dx) < 0.02 and abs(y - sy - dy) < 0.02:
                    return role, sx, sy
        return None

    sensors = [child(fp, "at")[1:3] for fp in children(array, "footprint")
               if str(fp[1]).startswith("tcs:")]
    vias = [(child(v, "at")[1:3], child(v, "size")[1] / 2, net_name(v)) for v in children(array, "via")]
    segs = [(child(s, "start")[1:3], child(s, "end")[1:3], child(s, "width")[1], net_name(s))
            for s in children(array, "segment") if child(s, "layer")[1] == "F.Cu"]

    def near(p, q, tol=0.005):
        return abs(p[0] - q[0]) < tol and abs(p[1] - q[1]) < tol

    def via_on_pad(x, y, hw, hh, net):
        for (vx, vy), r, vn in vias:
            if vn != net:
                continue
            cx = min(max(vx, x - hw), x + hw)
            cy = min(max(vy, y - hh), y + hh)
            if math.hypot(vx - cx, vy - cy) < r:
                return (vx, vy)
        return None

    def via_on_seg(s):
        a, b, w, net = s
        for (vx, vy), r, vn in vias:
            if vn == net and dist_point_seg((vx, vy), a, b) < r + w / 2:
                return (vx, vy)
        return None

    def walk(x, y, hw, hh, net, max_depth=4):
        """Shortest F.Cu path from the pad to a via: (via, [segments]) or None."""
        v = via_on_pad(x, y, hw, hh, net)
        if v:
            return v, []
        inside = lambda p: abs(p[0] - x) <= hw + 0.005 and abs(p[1] - y) <= hh + 0.005
        mine = [s for s in segs if s[3] == net]
        frontier = [(s, [s]) for s in mine if inside(s[0]) or inside(s[1])]
        seen = {id(s) for s, _ in frontier}
        for _ in range(max_depth):
            for s, path in frontier:
                v = via_on_seg(s)
                if v:
                    return v, path
            nxt = []
            for s, path in frontier:
                for t in mine:
                    if id(t) in seen:
                        continue
                    if any(near(e, f) for e in (s[0], s[1]) for f in (t[0], t[1])):
                        seen.add(id(t))
                        nxt.append((t, path + [t]))
            frontier = nxt
        return None

    found = {}  # role -> Counter of paths
    for ref, num, net, x, y, hw, hh in power_pads(array, nets):
        match = pad_role(x, y, net)
        if not match:
            continue  # pad of a part the unit doesn't have
        role, sx, sy = match
        res = walk(x, y, hw, hh, net)
        if not res:
            continue
        (vx, vy), path = res
        r6 = lambda v: round(v, 4)
        shape = ((r6(vx - sx), r6(vy - sy)),
                 tuple(((r6(a[0] - sx), r6(a[1] - sy)), (r6(b[0] - sx), r6(b[1] - sy)), w)
                       for a, b, w, _ in path))
        found.setdefault((role, norm(net)), Counter())[shape] += 1

    def medoid(counts):
        shapes = list(counts)
        return min(shapes, key=lambda s: sum(math.dist(s[0], t[0]) for t in shapes))

    fanout = []
    for (role, net), counts in sorted(found.items()):
        (via, path), n = max(counts.items(), key=lambda kv: (kv[1], -len(kv[0][1])))
        if n < 2:
            via, path = medoid(counts)
        fanout.append({"pad": role, "net": net, "via": list(via),
                       "segments": [{"a": list(a), "b": list(b), "w": w} for a, b, w in path],
                       "seenIn": n, "of": sum(counts.values())})
    return fanout


def main():
    unit_path, array_path = (Path(p) for p in sys.argv[1:3])
    lux_path = Path(sys.argv[3]) if len(sys.argv) > 3 else None
    out_path = Path(__file__).resolve().parent.parent / "photodiode_template.js"

    unit = unit_path.read_text(encoding="utf-8").replace("\r\n", "\n")
    array = array_path.read_text(encoding="utf-8").replace("\r\n", "\n")

    # ---- pitch from the array's sensor positions ---------------------------
    board = parse_sexpr(array)
    us = [child(fp, "at")[1:3] for fp in children(board, "footprint")
          if str(fp[1]).startswith("tcs:")]
    xs = sorted({round(p[0], 4) for p in us})
    ys = sorted({round(p[1], 4) for p in us})
    pitch_x = round((xs[-1] - xs[0]) / (len(xs) - 1), 4)
    pitch_y = round((ys[-1] - ys[0]) / (len(ys) - 1), 4)

    # ---- unit footprints, relative to U -------------------------------------
    fps = blocks(unit, "footprint")
    u_text = next(t for t in fps if t.startswith('(footprint "tcs:'))
    ux, uy, _, _ = first_at(u_text)

    roles = {"tcs:": "U", "Capacitor_SMD:": "C", "lled:": "LED", "Resistor_SMD:": "R"}
    footprints = []
    for t in fps:
        role = next(r for k, r in roles.items() if t.startswith(f'(footprint "{k}'))
        x, y, rot, m = first_at(t)
        ref = re.search(r'\(property "Reference" "([^"]+)"', t).group(1)
        body = t[:m.start()] + "\n\t\t{{AT}}" + t[m.end():]
        body = body.replace(f'(property "Reference" "{ref}"', '(property "Reference" "{{REF}}"', 1)
        body = re.sub(r'\(uuid "[^"]+"\)', '(uuid "{{UUID}}")', body)
        body = re.sub(r'\n\t\t\(path "[^"]*"\)', "", body)
        # Per-cell nets become placeholders; shared nets stay as they are.
        body = re.sub(r'\(net "/SC\d+"\)', '(net "{{SC}}")', body)
        body = re.sub(r'\(net "/SD\d+"\)', '(net "{{SD}}")', body)
        body = re.sub(r'\(net "Net-\(LED\d+-Pad2\)"\)', '(net "{{LEDNET}}")', body)
        body = re.sub(r'\(net "unconnected-\(U\d+-', '(net "unconnected-({{UREF}}-', body)
        footprints.append({"role": role, "dx": round(x - ux, 6), "dy": round(y - uy, 6),
                           "rot": rot, "text": body})

    # ---- copper inside the unit (LED-R link) ---------------------------------
    segments = []
    for s in children(parse_sexpr(unit), "segment"):
        n = net_name(s)
        role = "LEDNET" if n and n.startswith("Net-(LED") else n
        a, b = child(s, "start")[1:3], child(s, "end")[1:3]
        segments.append({"a": [round(a[0] - ux, 6), round(a[1] - uy, 6)],
                         "b": [round(b[0] - ux, 6), round(b[1] - uy, 6)],
                         "w": child(s, "width")[1], "layer": child(s, "layer")[1], "net": role})

    # ---- board-level text from the 4x4 array ---------------------------------
    header = array[:array.index("\n\t(footprint")] + "\n"
    zone = blocks(array, "zone")[0]
    zone = re.sub(r"\n\t\t\(filled_polygon.*?\n\t\t\)", "", zone, flags=re.S)
    zone = re.sub(r'\(uuid "[^"]+"\)', '(uuid "{{UUID}}")', zone, count=1)
    zone = re.sub(r'\(net "[^"]+"\)', '(net "{{NET}}")', zone, count=1)
    zone = re.sub(r'\(layer "[^"]+"\)', '(layer "{{LAYER}}")', zone, count=1)
    zone = re.sub(r"\(polygon\s*\(pts.*?\n\t\t\t\)\n\t\t\)", "(polygon\n\t\t\t(pts\n\t\t\t\t{{PTS}}\n\t\t\t)\n\t\t)",
                  zone, count=1, flags=re.S)
    pours = [{"net": net_name(z), "layer": child(z, "layer")[1]} for z in children(board, "zone")]

    # ---- power vias and traces (pads -> inner pours), from the 4x4 array -----
    power = power_fanout(parse_sexpr(unit), board, ux, uy)
    via = blocks(array, "via")[0]
    via = re.sub(r"\(at [-\d.]+ [-\d.]+\)", "{{AT}}", via, count=1)
    via = re.sub(r'\(net "[^"]+"\)', '(net "{{NET}}")', via, count=1)
    via = re.sub(r'\(uuid "[^"]+"\)', '(uuid "{{UUID}}")', via, count=1)

    # ---- SC/SD pad -> via stubs, from LuxTac_4x4 ------------------------------
    signal = []
    if lux_path:
        lux = parse_sexpr(lux_path.read_text(encoding="utf-8").replace("\r\n", "\n"))
        signal = power_fanout(parse_sexpr(unit), lux, ux, uy,
                              nets=lambda n: bool(n and re.fullmatch(r"/S[CD]\d+", n)),
                              norm=lambda n: {"/SC": "SC", "/SD": "SD"}[re.sub(r"\d+$", "", n)])
        # LuxTac's stubs touch the via at its rim (or the via overlaps the pad
        # edge). Join pad centre -> stub -> via centre so the copper overlaps
        # clearly; the joins lie along copper that is already there.
        pads = {f"U.{num}": (x - ux, y - uy) for ref, num, net, x, y, _, _ in power_pads(
            parse_sexpr(unit), lambda n: bool(n and re.fullmatch(r"/S[CD]\d+", n)))}
        for s in signal:
            pts = [list(pads[s["pad"]])] + [p for seg in s["segments"] for p in (seg["a"], seg["b"])]
            pts.append(s["via"])
            chain = [pts[0]]
            for q in pts[1:]:
                if math.dist(q, chain[-1]) > 0.001:
                    chain.append(q)
            s["segments"] = [{"a": [round(v, 4) for v in a], "b": [round(v, 4) for v in b], "w": 0.2}
                             for a, b in zip(chain, chain[1:])]

    tpl = {
        "source": f"{unit_path.name} + {array_path.name}" + (f" + {lux_path.name}" if lux_path else ""),
        "pitchX": pitch_x,
        "pitchY": pitch_y,
        "shared": ["3.3V", "GND", "/NMOS Cntrl"],
        "footprints": footprints,
        "segments": segments,
        "header": header,
        "zone": zone,
        "pours": pours,
        "power": power,
        "signal": signal,
        # LED pad on /NMOS Cntrl, relative to U (the LED sits at the corner).
        "nmosPad": next([round(x - ux, 4), round(y - uy, 4)]
                        for _, _, _, x, y, _, _ in power_pads(parse_sexpr(unit), ("/NMOS Cntrl",))),
        "via": via,
    }
    out_path.write_text(
        "// Generated by tools/extract_photodiode.py — do not edit by hand.\n"
        f"window.PHOTODIODE_TEMPLATE = {json.dumps(tpl)};\n", encoding="utf-8")
    print(f"{out_path.name}: pitch {pitch_x} x {pitch_y} mm, "
          + ", ".join(f"{f['role']}@({f['dx']:.3f},{f['dy']:.3f})" for f in footprints)
          + f", {len(segments)} segment(s), pours {pours}")
    for p in power + signal:
        print(f"  {'signal' if p in signal else 'power'} {p['pad']} {p['net']}: via ({p['via'][0]:.3f},{p['via'][1]:.3f}), "
              f"{len(p['segments'])} trace(s), used by {p['seenIn']} of {p['of']} pads")


if __name__ == "__main__":
    main()
