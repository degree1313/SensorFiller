# SensorFiller

Draw an outline, fill it with capacitive sensor cells, export a KiCad board.

Open `index.html` in a browser (no server or install needed).

## Workflow

1. Set **Scale** (px/mm) so the outline comes out at the right size; the scale bar
   bottom-left shows 10 mm.
2. Click to place vertices; click the green first vertex to close the shape.
3. Press **Fill outline**. Cells (8 mm pitch, 6.5 mm sensing area) are placed
   wherever their full pitch square fits inside the outline. The grid is slid
   across one pitch in both axes and the offset that fits the most cells wins.
4. Hover a cell to see its nets. The status bar warns when a notch splits a row
   or column into separate pieces.
5. **Export JSON** for cell positions and nets, or **Export KiCad** for a board.

Undo removes the fill first, then edits the outline.

## Nets

Same naming as `pads.kicad_pcb`:

| Board | Nets |
|---|---|
| Upper | `C<c>E1`, `C<c>E4` (shared down a column), `R<r>E2`, `R<r>E3` (shared along a row) |
| Lower | ground per the **Ground** setting, shield `S` |

Ground schemes for the lower board:

- **Individual**: `G<n>` per cell, numbered row-major (as in `pads.kicad_pcb`).
- **Diagonal bus**: `G<r+c-1>`. Cells in the same row or column always get
  different grounds, so an electrode shared along a row or column still sees a
  unique ground per cell. Needs R + C − 1 ground nets instead of R × C.
  Whether the readout tolerates this has not been checked.
- **Common**: one `G` for all cells.

Channel count shown in the bottom bar: 2 × rows + 2 × columns, plus grounds and S.

## KiCad export

Downloads `sensor_fill.kicad_pcb` and `sensor_fill.kicad_pro`. Keep them in the
same folder: the project file holds the design rules (0.1 mm clearance, which
is what the cell is drawn at).

The board file contains both sensing boards side by side, same outline:

- **Upper**: every cell's comb electrodes, nets renamed by row and column.
- **Lower**: every cell's ground/shield electrodes, the Edge.Cuts slots between
  cells (shared slots written once), and the `S` pour on In2 (press **B** in
  KiCad to fill it).
- User.4 rectangles mark each 6.5 mm sensing area.

**Not generated:** the links between neighbouring cells and the escape routes to a
connector. Cells on the same net show as ratsnest lines; route them by hand or
with an autorouter. The file uses the KiCad 7 format so KiCad 7–10 all open it.

The export only works at the template's pitch (8 mm).

## Cell template

`cell_template.js` is one interior cell (column 2, row 4) cut out of
`pads.kicad_pcb`: only copper on that cell's own nets inside its 8 mm square, so
other cells' escape routes are left behind. If the cell design changes,
regenerate it:

```
python3 tools/extract_template.py path/to/pads.kicad_pcb
```

Standard library only. `--col` / `--row` pick a different (0-based) source cell.

## Known issue in the cell itself

KiCad DRC on an exported board reports one clearance error per cell: a `G`
trace and an `S` trace on B.Cu of the lower cell are 0.0989 mm apart against the
0.1 mm rule. It comes straight from the source cell, not from the stamping
(a 3 × 3 export has exactly 9, a 39-cell export exactly 39). Nudge that trace in
`pads.kicad_pcb` and rerun the extractor.
