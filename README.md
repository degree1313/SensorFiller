# SensorFiller

Draw an outline, fill it with sensor cells, export a KiCad board.

Two cell types (the **Cell** dropdown):

- **Photodiode (TCS34725)**, the default: the unit from `singleunit_corner.kicad_pcb`
  on the pitch of `4b4TCS.kicad_pcb`.
- **Capacitive (CoinFT comb)**: the cell from `pads.kicad_pcb`.

## Photodiode cells

Each cell is U (TCS34725) + C (0.1 µF), on a 4.415 × 4.796 mm pitch, numbered
row-major from the top-left (U1, U2, …) like the 4×4 board. The LED + 100 Ω
resistor sit on the corner shared by four sensors, so a cell gets them only
when its right, lower and lower-right neighbours exist (a 4×4 has 9 LEDs).

The TCS34725 has a fixed I2C address, so every sensor has its own `/SCn` and
`/SDn`; `3.3V`, `GND` and `/NMOS Cntrl` are shared. Wires to the readout:
2 × cells + 3. The Pinout panel lists them as numbered lines; there is no
connector part yet.

**Export KiCad** writes one board in **KiCad 10 format**: the outline, every
cell's footprints copied from `singleunit_corner.kicad_pcb` (refs renumbered,
nets assigned), the LED–R trace, and the GND (In1) and 3.3V (In2) pours from
the 4×4 board. The rest is ratsnest. A 4×4 fill reproduces `4b4TCS.kicad_pcb`'s
placement exactly.

To rebuild the template after changing the unit:

```
python3 tools/extract_photodiode.py singleunit_corner.kicad_pcb 4b4TCS.kicad_pcb
```

## Capacitive cells

Open `index.html` in a browser (no server or install needed).

## Workflow

1. Set **Zoom** (px/mm) to taste; the scale bar bottom-left shows 10 mm. Zoom
   only changes the view: the outline and the cells keep their size in mm.
2. Click to place vertices; click the green first vertex to close the shape.
3. Press **Fill outline**. Cells are placed
   wherever their full pitch square fits inside the outline. The grid is slid
   across one pitch in both axes and the offset that fits the most cells wins.
4. Hover a cell to see its nets. The status bar warns when a notch splits a row
   or column into separate pieces.
5. Open **Pinout** under the canvas to see which net is on which connector
   pin (and download it as CSV).
6. **Export JSON** for cell positions, nets and pinout, or **Export KiCad** for a board.

The unit cell is fixed: 8 mm pitch, 6.5 mm sensing area, taken from
`cell_template.js`. It is not a setting; change the cell in KiCad and rerun
the extractor instead.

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

## Pinout

Both connectors come from `pads.kicad_pcb`:

| Board | Connector | Assignment |
|---|---|---|
| Upper | J1, Hirose FH28D 50-pin | The 2R + 2C electrode nets on a centred block of pins: all `C*E4`, then each row's `E2`/`E3` pair from the last row up, then all `C*E1`. Other pins NC (on `pads.kicad_pcb` they carry the separate pressure-matrix rows/cols, which this tool doesn't place). |
| Lower | J2, 28-pin FPC | Pins 25–28 stay `S`. Grounds fill pins 24, 23, … 1 starting with `G1`, as on `pads.kicad_pcb`. |

If a shape has more nets than a connector has pins, the Pinout panel lists the
nets with no pin. With **Individual** grounds the 28-pin lower connector holds
24 cells at most; use **Diagonal bus** or a bigger connector for larger shapes.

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
- J1 and J2 placed just below each board with the pinout's nets on their pads,
  so the ratsnest runs from the cells to the connector. They're rebuilt from pad
  geometry only, so KiCad DRC warns that the footprint isn't in a library; use
  **Change Footprint** to swap in the library part if you want its graphics.

**Not generated:** the links between neighbouring cells and the escape routes to a
connector. Cells on the same net show as ratsnest lines; route them by hand or
with an autorouter. The file uses the KiCad 7 format so KiCad 7–10 all open it.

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
