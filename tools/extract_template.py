#!/usr/bin/env python3
"""Extract one cell of the sensor array as a reusable template.

Reads an array board (pads.kicad_pcb), takes one interior cell of the upper
sensing layer and the matching cell of the lower sensing layer, and writes
cell_template.js for the web app. Everything is stored relative to the cell
centre, with nets replaced by roles so the generator can rename them:

  upper:  colA = C<c>E1, colB = C<c>E4, rowA = R<r>E2, rowB = R<r>E3
  lower:  gnd  = G<n>,   shield = S

Only copper on the cell's own nets inside one pitch square is kept, so
escape routes of other cells that pass through the window are dropped.

Usage:
  python3 tools/extract_template.py pads.kicad_pcb [--col 1 --row 3]

Standard library only.
"""

import argparse
import json
import re
from pathlib import Path

# Array geometry of pads.kicad_pcb: centre of cell (0, 0) on each layer.
UPPER_ORIGIN = (45.91325, 28.239253)
LOWER_ORIGIN = (179.53, 45.107247)
PITCH = 8.0
PAD = 6.5


def parse_sexpr(text):
    """Tiny s-expression parser: lists, quoted strings, bare atoms."""
    tokens = re.findall(r'\(|\)|"(?:\\.|[^"\\])*"|[^\s()"]+', text)
    stack = [[]]
    for tok in tokens:
        if tok == "(":
            stack.append([])
        elif tok == ")":
            done = stack.pop()
            stack[-1].append(done)
        elif tok.startswith('"'):
            stack[-1].append(tok[1:-1])
        else:
            try:
                stack[-1].append(float(tok))
            except ValueError:
                stack[-1].append(tok)
    return stack[0][0]


def children(node, name):
    return [c for c in node if isinstance(c, list) and c and c[0] == name]


def child(node, name):
    found = children(node, name)
    return found[0] if found else None


def net_name(node):
    n = child(node, "net")
    if n is None:
        return None
    # KiCad 10 writes (net "NAME"); older versions write (net 3 "NAME").
    return n[-1] if isinstance(n[-1], str) else None


def extract(board, col, row):
    segs, vias, rects = [], [], []
    for s in children(board, "segment"):
        segs.append({
            "layer": child(s, "layer")[1],
            "net": net_name(s),
            "a": child(s, "start")[1:3],
            "b": child(s, "end")[1:3],
            "w": child(s, "width")[1],
        })
    for v in children(board, "via"):
        vias.append({
            "at": child(v, "at")[1:3],
            "net": net_name(v),
            "size": child(v, "size")[1],
            "drill": child(v, "drill")[1],
            "layers": child(v, "layers")[1:],
        })
    for r in children(board, "gr_rect"):
        rects.append({
            "layer": child(r, "layer")[1],
            "a": child(r, "start")[1:3],
            "b": child(r, "end")[1:3],
        })

    h = PITCH / 2 + 1e-6

    def take(cx, cy, roles):
        def rel(p):
            return [round(p[0] - cx, 5), round(p[1] - cy, 5)]

        def inside(p):
            return abs(p[0] - cx) <= h and abs(p[1] - cy) <= h

        out_s = [
            {"layer": s["layer"], "role": roles[s["net"]],
             "a": rel(s["a"]), "b": rel(s["b"]), "w": s["w"]}
            for s in segs
            if s["net"] in roles and inside(s["a"]) and inside(s["b"])
        ]
        out_v = [
            {"role": roles[v["net"]], "at": rel(v["at"]), "size": v["size"],
             "drill": v["drill"], "layers": v["layers"]}
            for v in vias
            if v["net"] in roles and inside(v["at"])
        ]
        return out_s, out_v, rel

    def links(cx, cy, roles):
        """Straight segments joining this cell to its right and lower neighbours.

        In pads.kicad_pcb every link between neighbouring cells is one straight
        segment that starts inside this cell and ends inside the neighbour
        (rows on In1, columns on In2 and F.Cu). `a` is relative to this cell,
        `b` relative to the neighbour. Each is checked against the matching
        segment arriving from the left / upper neighbour, so the same link
        repeats along the row or column.
        """
        def rel(p, ox=0.0, oy=0.0):
            return [round(p[0] - cx - ox, 5), round(p[1] - cy - oy, 5)]

        def inside(p):
            return abs(p[0] - cx) <= h and abs(p[1] - cy) <= h

        out = {"right": [], "down": []}
        for s in segs:
            if s["net"] not in roles:
                continue
            ins = [p for p in (s["a"], s["b"]) if inside(p)]
            outs = [p for p in (s["a"], s["b"]) if not inside(p)]
            if len(ins) != 1:
                continue
            o = outs[0]
            if o[0] - cx > h and abs(o[1] - cy) <= h:
                d, off = "right", (PITCH, 0.0)
            elif o[1] - cy > h and abs(o[0] - cx) <= h:
                d, off = "down", (0.0, PITCH)
            else:
                continue  # arrives from the left / upper neighbour
            link = {"role": roles[s["net"]], "layer": s["layer"], "w": s["w"],
                    "a": rel(ins[0]), "b": rel(o, *off)}
            # The same link arriving from the other side must end at `b`.
            back = [t for t in segs if t["net"] == s["net"] and t["layer"] == s["layer"]
                    and any(abs(q[0] - cx - link["b"][0]) < 0.05 and abs(q[1] - cy - link["b"][1]) < 0.05
                            for q in (t["a"], t["b"]))
                    and sum(inside(q) for q in (t["a"], t["b"])) == 1]
            link["checked"] = bool(back)
            out[d].append(link)
        return out

    ux = UPPER_ORIGIN[0] + PITCH * col
    uy = UPPER_ORIGIN[1] + PITCH * row
    lx = LOWER_ORIGIN[0] + PITCH * col
    ly = LOWER_ORIGIN[1] + PITCH * row

    # Net names of the chosen cell in pads.kicad_pcb (1-based numbering).
    c1, r1 = col + 1, row + 1
    n_cols = 3
    g = row * n_cols + col + 1
    upper_roles = {f"C{c1}E1": "colA", f"C{c1}E4": "colB",
                   f"R{r1}E2": "rowA", f"R{r1}E3": "rowB"}
    lower_roles = {f"G{g}": "gnd", "S": "shield"}

    us, uv, _ = take(ux, uy, upper_roles)
    ulinks = links(ux, uy, upper_roles)
    ls, lv, lrel = take(lx, ly, lower_roles)

    # Lower-board cutouts around the cell (Edge.Cuts slots on the pitch lines).
    slots = []
    for r in rects:
        if r["layer"] != "Edge.Cuts":
            continue
        mx = (r["a"][0] + r["b"][0]) / 2
        my = (r["a"][1] + r["b"][1]) / 2
        if abs(mx - lx) <= PITCH / 2 + 0.6 and abs(my - ly) <= PITCH / 2 + 0.6:
            slots.append({"a": lrel(r["a"]), "b": lrel(r["b"])})

    return {
        "source": f"pads.kicad_pcb cell col {c1}, row {r1}",
        "connectors": extract_connectors(board),
        "pitch": PITCH,
        "pad": PAD,
        "upper": {"segments": us, "vias": uv, "links": ulinks},
        "lower": {"segments": ls, "vias": lv, "slots": slots},
    }


# Connectors on pads.kicad_pcb, by footprint name. The generator rebuilds
# them from pad geometry (KiCad 10 footprint syntax doesn't load in KiCad 7),
# so in KiCad use "Change Footprint" to swap in the library part if you want
# the full silkscreen/fab graphics back.
CONNECTORS = {
    "upper": "Hirose_FH28D_50_Straight_Flex_Tail",
    "lower": "UART Conn:28FPC_Common_Shield",
}


def extract_connectors(board):
    out = {}
    for side, name in CONNECTORS.items():
        fp = next((f for f in children(board, "footprint") if f[1] == name), None)
        if fp is None:
            continue
        ref = next((p[2] for p in children(fp, "property") if p[1] == "Reference"), "J")
        pads = []
        for p in children(fp, "pad"):
            pads.append({
                "num": str(p[1]).replace(".0", ""),
                "type": p[2],
                "shape": p[3],
                "at": child(p, "at")[1:3],
                "size": child(p, "size")[1:3],
                "layers": child(p, "layers")[1:],
                "net": net_name(p) if child(p, "net") else None,
            })
        out[side] = {"footprint": name, "ref": ref, "pads": pads}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("board")
    ap.add_argument("--col", type=int, default=1, help="0-based column (default 1)")
    ap.add_argument("--row", type=int, default=3, help="0-based row (default 3)")
    ap.add_argument("-o", "--out", default=str(Path(__file__).resolve().parent.parent / "cell_template.js"))
    args = ap.parse_args()

    board = parse_sexpr(Path(args.board).read_text(encoding="utf-8"))
    tpl = extract(board, args.col, args.row)
    Path(args.out).write_text(
        "// Generated by tools/extract_template.py — do not edit by hand.\n"
        f"window.CELL_TEMPLATE = {json.dumps(tpl, separators=(',', ':'))};\n",
        encoding="utf-8")
    print(f"{args.out}: upper {len(tpl['upper']['segments'])} segs / {len(tpl['upper']['vias'])} vias, "
          f"lower {len(tpl['lower']['segments'])} segs / {len(tpl['lower']['vias'])} vias / "
          f"{len(tpl['lower']['slots'])} slots, links right "
          f"{len(tpl['upper']['links']['right'])} / down {len(tpl['upper']['links']['down'])}, connectors: "
          + ", ".join(f"{k}={v['footprint']} ({len(v['pads'])} pins)" for k, v in tpl["connectors"].items()))


if __name__ == "__main__":
    main()
