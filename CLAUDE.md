# SensorFiller

Browser tool for the MARS Lab TacSkin project: draw an outline, fill it with
sensor cells, export a KiCad board.

No build step and no dependencies. Open `index.html` in a browser.

## Working rules

- Explain what you plan to change and wait for a yes before editing. Do not
  start changing things unasked.
- Work locally only. Do not push to GitHub or open pull requests; the team
  no longer uses the GitHub repo for this.
- The unit cell dimension must never change (mentor's rule). Pitch comes from
  the cell templates, not from a user setting. Zoom only changes the view.
- Every exported board needs a pinout (mentor's rule).
- Keep explanations simple. Aaron is new to parts of this (pinouts, KiCad export).
- Routing is on hold until Aaron asks for it.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css` | UI |
| `script.js` | drawing, fill, cell types, pinout panel, JSON export |
| `photodiode.js` | photodiode pinout and KiCad 10 export |
| `photodiode_template.js` | generated: photodiode unit footprints, pitch, header, pours |
| `kicad.js` | capacitive pinout and KiCad 7-format export |
| `tail.js` | cable tail outline shared by both cell types (`buildTailShape`) |
| `cell_template.js` | generated: capacitive cell copper and connectors |
| `tools/extract_photodiode.py` | rebuilds `photodiode_template.js` |
| `tools/extract_template.py` | rebuilds `cell_template.js` |

The two `*_template.js` files are generated. Never edit them by hand; rerun
the extractor (Python standard library only):

```
python3 tools/extract_photodiode.py singleunit_corner.kicad_pcb 4b4TCS.kicad_pcb LuxTac_4x4.kicad_pcb
python3 tools/extract_template.py pads.kicad_pcb
```

The source `.kicad_pcb` files (`singleunit_corner`, `4b4TCS`,
`LuxTac_4x4`, `pads`, `single_cell`) are in this folder next to `index.html`. Treat them as
read-only snapshots of the lab's boards: never edit them. If a board changes,
Aaron copies in a new version.

## Fill algorithm (`script.js`)

- A cell is kept only if its whole pitch rectangle (plus margin) is inside the
  outline: all corners inside, no outline vertex inside the rectangle, no edge
  crossings. This handles concave outlines.
- The grid is slid over one pitch in both axes (16 x 16 offsets). The offset
  with the most cells wins; ties go to the most centred.
- Coordinates are mm, y down (KiCad convention), relative to the outline's
  bounding-box top-left.

## Cell type 1: photodiode (default, current focus)

Source files: `singleunit_corner.kicad_pcb` (one unit) and `4b4TCS.kicad_pcb`
(the lab's 4x4 array).

- Unit: U (TCS34725 colour sensor, I2C), C (0.1 uF), LED, R (100 ohm).
- Pitch: 4.415 mm x 4.796 mm.
- Sensors numbered row-major from the top-left: U1, U2, ...
- Nets per cell: `/SC<n>`, `/SD<n>`. Shared: `3.3V`, `GND`, `/NMOS Cntrl`.
- LED rule: the LED and R sit on the corner shared by four sensors, so a cell
  gets them only when its right, lower and lower-right neighbours exist.
  A 4x4 has 9 LEDs. LED net is `Net-(LED<k>-Pad2)`.
- The TCS34725 has a fixed I2C address, so every sensor has its own SC/SD
  pair. Wires to the readout = 2 x cells + 3 (35 for the 4x4).
- Export is KiCad 10 format, 4 layers: outline, footprints copied from the
  unit with refs renumbered and nets assigned, the LED-R trace, GND pour on
  In1.Cu, 3.3V pour on In2.Cu, and power vias with short F.Cu traces so
  every 3.3V/GND pad reaches its pour. Everything else is ratsnest.
  A `sensor_fill.kicad_pro` with 0.1 mm clearance rules (the same file as
  the capacitive export, `generateKicadPro` in `kicad.js`) is saved next to
  it. Mentor's decision: keep the lab's spacing (0.18 mm pads, 0.1-0.125 mm
  vias). KiCad only reads the `.kicad_pro` if its name matches the
  `.kicad_pcb`, so rename if the browser adds "(5)" to one of them.
- Power vias: the unit file has none, so the extractor takes them from
  `4b4TCS.kicad_pcb`. That board was routed by hand and differs a little
  per sensor, so for each power pad (U.1, U.3, C.1, C.2, R.1) the extractor
  follows F.Cu traces to the first via and keeps the path used most often.
  The R.1 trace ends on the right-hand sensor's 3.3V via; duplicates are
  written once (positions matched within 0.01 mm by distance; matching to
  0.0001 mm let float error through and KiCad flagged "holes co-located",
  and rounding to a 0.01 mm key failed for positions on a rounding
  boundary).
- Pinout panel: without a cable edge, numbered readout lines (the 4x4 board
  has no connector). With a cable edge, the tail end connector J1 with real
  pin numbers; nets that got no wire show as "No pin for".
- Tail (step 1 of 3, 2026-11-18): "Cable edge" button, then click an
  outline edge. Left or right edges only (within 30 degrees of upright),
  because the wires will run along the sensor rows. `buildPhotodiodeTail`
  in `photodiode.js` adds a LuxTac-style tail outside the outline: 45 degree
  taper, neck (width from sensor count at 0.3 mm track pitch + 1 mm each
  side, length from the Neck setting, default 60 mm), flare, 10 mm end strip
  wide enough for 2 x sensors + 1 + 6 lines at 0.5 mm. Edge.Cuts and both
  pours follow the outline with the tail. Refuses edges that are not
  upright, not beside the sensors, or where the tail would cross the
  outline.
- SC/SD wires (step 2 of 3, 2026-11-19), `routePhotodiodeWires` in
  `photodiode.js`, only when a cable edge is set:
  - Stubs: the extractor reads `LuxTac_4x4.kicad_pcb` (third argument) and
    keeps each sensor's F.Cu pad-to-via stub as `signal` in the template.
    SD: via at (+1.201, -0.650) from the sensor centre, used by 8 of 16
    LuxTac sensors (3 more within 0.001 mm). SC: every LuxTac sensor differs, so the one whose via is
    closest to all the others is kept (via at (-1.584, -0.212)). Stubs are
    joined pad centre to via centre.
  - Lanes: the via-free strip under each sensor row (computed from the
    template's vias, 0.1 mm clearance) holds 5 lanes, 0.3 mm apart, from
    1.49 mm to 2.69 mm below the sensor centre. SC on In2.Cu, SD on B.Cu.
    The sensor nearest the cable takes the top lane, so drops never cross.
    A 6th sensor or deeper in a row is not wired (warning).
  - From each via the wire drops straight down to its lane, runs along the
    row past the last sensor, then bends 45 degrees into its neck lane
    (0.3 mm pitch, centred, row 1 at the top). Outer wires bend later so
    parallel slants stay 0.3 mm apart (`slantStarts`).
  - Every wire is checked against the others, all vias and the board edge
    (0.3 mm copper-to-edge, the `.kicad_pro` rule). A sensor that fails is
    left as ratsnest (no stub either) and listed in the status line with the
    reason; the canvas shows wires and rings the unwired sensors.
  - The bottom row's lanes sit below its cells, so the taper starts that
    much lower. They need Margin of about 0.7 mm: with Margin 0 only one
    bottom-row sensor of a 4x4 gets wires.
- Tail end (step 3 of 3, 2026-11-19), also in `routePhotodiodeWires`:
  - J1 (`SensorFiller:Tail_End_1x<n>_P0.5mm`, made by `tailEndFootprint`):
    F.Cu fingers 3 x 0.3 mm, 0.5 mm apart, 0.405 mm from the tail end, as on
    LuxTac. Pin 1 is the top finger. Each finger has its own solder-mask
    opening; LuxTac uses one opening over all fingers, but KiCad flags that
    as a solder mask bridge between nets.
  - Pin order: 3.3V x 3, GND x 3, then SC/SD of each wired sensor in neck
    order (row 1 first, nearest the cable first within a row), then
    `/NMOS Cntrl`. With the cable on the left this is U1, U2, ... in order;
    on the right each row runs backwards. Not numeric order, because
    numeric order would make the wires cross; the pinout table gives the
    mapping.
  - In the flare each wire slants out to its finger's line (worked out
    backwards from the vias, so the same converging-bus rule applies), a
    via takes it to F.Cu (two staggered via columns 0.8 mm apart, 1 mm into
    the end strip), and a short F.Cu trace runs to the finger. Neighbouring
    lines pass a via at exactly the 0.1 mm clearance; DRC passes.
  - Power fingers: F.Cu trace to a via, which meets the In2 (3.3V) or In1
    (GND) pour.
  - LED control: a via 0.51 mm below the lowest lane under each LED's control
    pad (pad at (+2.2075, +2.558) from the sensor, `nmosPad` in the
    template), F.Cu stub pad to via, In1.Cu stub up to a line along the LED
    row in the middle of the strip, the rows joined by a vertical line
    0.5 mm past the sensors on the cable side, then along the neck centre
    on In1 and down to the last finger. In1 is the GND pour; the cuts leave
    it connected (no isolated copper in DRC). If the line can't be placed,
    it is left as ratsnest and the status line says why.
  - The board is shifted so a left-hand tail stays at positive coordinates.
- Stiffener (2026-11-19): with a tail, a filled rectangle on User.5 under
  the fingers, as on LuxTac_4x4. The header (from 4b4TCS) names User.5
  "BottomStiffenerLayer_pib_0.2" (0.2 mm polyimide on the back). Full
  end-strip width, 6.29 mm from the tail end (LuxTac's size), so the end is
  thick and stiff enough for a flex connector. Not copper; DRC unchanged.

### Tail and routing plan (agreed 2026-11-18)

1. Done: duplicate-via fix, cable-edge picker, tail outline.
2. Done (2026-11-19): SC/SD stubs from LuxTac and row/neck wires.
3. Done (2026-11-19): tail end fingers J1, vias to F.Cu, power fingers,
   LED control chain on In1, pinout from J1.
Defaults until John/mentor answer: own SCL per sensor, no pull-ups on the
flex, 0.5 mm end spacing, finger tail end like LuxTac (what it plugs into
is still open).

### Readout: no mux, multi-bit banging (mentor, 2026-11-18)

The lab's current design is `LuxTac_4x4.kicad_pcb` (from John; in this
folder since 2026-11-19). "Try to follow that." It is a
0.2 mm polyimide flex, same stackup as `4b4TCS`:

- Head: the same 16-sensor array as `4b4TCS`, at the same positions.
- Neck: 8.3 mm wide, about 67 mm long, carrying all 32 SC/SD lines (B.Cu and
  In2.Cu), power (In1.Cu) and `/NMOS Cntrl`.
- Mux paddle: two TCA9548A (U17, U18) plus 32 x 4.7k pull-ups.
- Tail: 7.3 mm wide, ending in 12 lines at 0.5 mm spacing (3.3V x3, GND x3,
  SCL0/SDA0, SCL1/SDA1, `/R` mux reset, `/NMOS Cntrl`).

The mentor is removing the mux. The microcontroller will bit-bang all
sensors at once ("multi-bit banging"), so each sensor's lines run straight
down the tail, which makes routing simple. The tool's nets (own SC/SD per
sensor) already fit this. Still to confirm with John or the mentor: shared
SCL or one per sensor (17 vs 32 signal lines), whether the 4.7k pull-ups
stay on the flex, and what the tail end plugs into.

## Cell type 2: capacitive (earlier work, still supported)

Source file: `pads.kicad_pcb` (3 x 8 array). Works like the CoinFT paper
(arXiv 2503.19225): two stacked boards, comb electrodes above, ground and
shield below.

`pads.kicad_pcb` also holds a 12 x 16 row/column pressure grid
(`Sensor:Pressure_Row_*`, `Sensor:Pressure_Column_*`, nets `rows<n>`,
`cols<n>`), OpenTac-style. The tool ignores it. Lab boards are small: 24
capacitive cells here, 16 sensors on the photodiode 4x4.

- Pitch 8 mm, sensing area 6.5 mm.
- Upper board nets: `C<c>E1`, `C<c>E4` shared down a column; `R<r>E2`,
  `R<r>E3` shared along a row. Channels = 2 x rows + 2 x columns.
- Lower board: ground per the Ground setting, plus shared shield `S` with an
  S pour on In2.Cu and Edge.Cuts slots between cells.
- Ground schemes: individual (`G<n>` per cell, as on the source board, and
  the default), diagonal bus (`G<r+c-1>`), common (`G`). The lab uses
  individual; diagonal bus and common were the tool's own ideas, untested.
- Connectors: J1 Hirose FH28D 50-pin (upper), J2 28-pin FPC (lower, pins
  25-28 are S). On the source board J1 is full: 12 pressure columns +
  16 pressure rows + 6 `C<c>E<n>` + 16 `R<r>E<n>`; J2 carries G1-G24 + 4 S. Nets that do not fit are listed as a warning. With individual
  grounds J2 holds 24 cells at most.
- Export is KiCad 7 format (opens in KiCad 7 to 10) plus a `.kicad_pro`
  carrying 0.1 mm clearance rules, because the cell is drawn at 0.1 mm.
- Known issue in the source cell, not the tool: one G-to-S clearance of
  0.0989 mm on B.Cu of the lower cell, so DRC shows one error per cell.
- Tails (capacitive step 1 of 3, 2026-11-19): the same "Cable edge" button
  and Neck setting as the photodiode. `buildCapacitiveTails` in `kicad.js`
  gives each board its own tail on that edge (shape from `tail.js`), sized
  from `pads.kicad_pcb`: neck = connector lines at 0.6 mm (upper, F.Cu
  there) or 0.46 mm (lower, B.Cu there) + 1 mm each side; end as wide as
  the connector + 0.325 mm each side (J1 25.5 mm, J2 14.5 mm), 8 mm long.
  J1 and J2 sit at the tail ends, turned so the fingers run along the tail
  (a turn, not a mirror: pin 1 is at the bottom for a right-hand tail, at
  the top for a left one), pad centres 2.228 mm (J1) and 2.473 mm (J2) from
  the end as on `pads.kicad_pcb`. The S pour follows the lower outline with
  its tail. `pads.kicad_pcb`'s tails bend 90 degrees; ours are straight.
  No wires yet. DRC on 3x8 (right) and 4x2 (left) boards: same counts as
  without tails (24 or 8 known cell clearance errors, ratsnest), nothing new.

### Capacitive wiring plan (agreed 2026-11-19), from `pads.kicad_pcb`

1. Done: tails and connectors (above).
2. Done (2026-11-19): upper board, see "Upper board wiring" below.
3. Next: lower board. Each cell's own `G<n>` runs along the gap between rows
   (In1/In2, about 3 per gap) to the cable side, then down a B.Cu bus along
   the edge into the tail to J2, with S. Warn when a row is too long or J2
   is full; renumber J2.
The pressure grid (`rows<n>`, `cols<n>`) stays out; its J1 pins stay empty.

### Upper board wiring (capacitive step 2)

How `pads.kicad_pcb` is built (studied 2026-11-19): each cell has four comb
triangles. Top and bottom are the row electrodes (`R<r>E2`, `R<r>E3`
interleaved), left and right the column electrodes (`C<c>E1`, `C<c>E4`).
So each electrode is two pieces per cell. Neighbouring cells are joined by
single straight segments: per row, two In1 lines per row electrode (one
chains the top pieces, one the bottom pieces); per column, one line each
side per column electrode (`E1` on In2, `E4` on F.Cu). Pieces are joined
only at the row/column ends. The board is hand-routed: edge cells and the
ends differ a little, so only the interior links are copied.

- Extractor: `links(...)` in `tools/extract_template.py` takes the segments
  crossing from the template cell to its right and lower neighbour and
  stores them as `upper.links.right/down` (`a` in this cell, `b` in the
  neighbour; each checked against its partner from the other side). The
  rest of the template is unchanged.
- `stampUpperLinks` (kicad.js) adds every link whose neighbour exists, with
  or without a cable edge.
- `routeCapacitiveUpper` (with a cable edge):
  - Rows: one row electrode is closed by a short In1 line 4 mm past the
    cable-side cell and leaves from it; the other is closed 4 mm past the
    far-end cell and leaves along its line that misses the first closure
    (rowB closes at the cable end, rowA at the far end, chosen from the
    link positions). Two In1 lines per row reach the cable side.
  - Columns: both electrodes closed below the bottom cell (In2 at +4.0 mm,
    F.Cu at +4.6 mm from its centre); both leave upwards from the top cell
    along their cable-side line to a lane above the cells (first lane
    4.2 mm above the top row's centre, 1 mm per column, nearest the cable
    lowest), then along it to the cable side. The other line is carried up
    to the top of the top cell too: comb ends there join it only through
    the link from above.
  - All lines bend 45 degrees (`slantStarts`, now shared in `tail.js`) onto
    the y of their J1 finger, take a via near the tail end (In1/In2 lines;
    two via columns 0.8 mm apart, template via 0.55 mm) and run on F.Cu to
    the finger. J1 is renumbered to the wiring (`upperPinout`); unwired
    nets show as "No pin for".
  - Every new wire is checked against the other wires, the links, all vias
    and the board edge; a row or column that fails is left as ratsnest and
    named in the status line.
- Room needed: about 0.5 mm Margin at the far end for the row closures,
  about 1 mm below the bottom row for the column closures, and above the
  top row 0.6 mm + 1 mm per column (3 columns: Margin 3 works; 4 columns
  needs a bit more). With Margin 0 nothing on the upper board is wired.
- Verified 2026-11-19 with kicad-cli DRC on 3x8 (cable right and left),
  4x3 and 2x2: every `R`/`C` net connected, no clearance errors on them.
  Left: the known lower-cell clearance errors, the lower board's unrouted
  G/S (step 3), and "track dangling" on the comb finger tips, which
  `pads.kicad_pcb` itself also shows. Photodiode exports unchanged
  (byte-identical). Not yet opened in KiCad by Aaron.

## What has been verified

- Photodiode: a 4x4 fill reproduces the parts of `4b4TCS.kicad_pcb` exactly
  (same 50 parts, same relative positions and rotations, same nets on every
  sensor). It does not reproduce that board's 88 vias (see below).
  Output checked for balanced brackets, unique UUIDs, no leftover
  placeholders.
- Photodiode: export opens in KiCad 10 and both pours fill (checked by Aaron,
  2026-11-13, on a board of about 100 sensors).
- Capacitive: export loaded in KiCad 7, zone filled, DRC run. No errors from
  stamping cells next to each other.
- UI: tested headless with Playwright for both cell types (earlier; no
  longer installed). Since 2026-11-18 tested by driving headless Edge over
  the DevTools protocol from a Node script (no installs needed).
- KiCad DRC can be run here: `C:/Program Files/KiCad/10.0/bin/kicad-cli.exe
  pcb drc --refill-zones --severity-all -o out.rpt board.kicad_pcb` (put
  the `.kicad_pro` next to it with the same name). On 2026-11-18 a 40-sensor
  photodiode export with the 0.1 mm `.kicad_pro` had 0 clearance errors
  (279 without it). 4x4 with tail, left and right: no errors except the 8
  unrouted LED-control links.
- Full tail wiring (2026-11-19), DRC with kicad-cli on 4x4 (Margin 0.7,
  cable left and right), 4x4 at Margin 0, 5x3, 7x3 (cable right), 5x8,
  3x1 (no LEDs) and 12x10: no errors, no unconnected items, no dangling
  tracks or vias, no isolated pour copper. Only cosmetic warnings remain:
  the lab footprints' labels over pads or each other, and the missing
  `tcs`/`lled` libraries. Unwired sensors (too deep in their row, or no
  room at the edge) have no stub, so their nets show nothing in KiCad;
  the pinout lists them. A 120-sensor board routes in well under a second.
  UI checked in headless Edge: status line, pinout table and CSV show J1,
  no page errors. Not yet opened in KiCad by Aaron.

## What has NOT been verified

- KiCad 10 DRC lists at most 499 items of a kind. Counts of exactly 499
  are a cut-off list, not the real total (a 585-sensor board showed 499
  NMOS errors for 532 LEDs). This explains the earlier "GND puzzle".
- Photodiode DRC is not clean. History:
  - First DRC (2026-11-13, 252 sensors, before the via fix): 1021 issues,
    listed below.
  - After the via fix (2026-11-13, 585 sensors, errors only): power pads
    all connect (KiCad shows no 3.3V/GND missing connections; script check
    of the same file: 2872 of 2872 power pads reach a via). Remaining:
    missing `/NMOS Cntrl` links between LEDs (routing, on hold), and one
    clearance error per cell: its 3.3V and GND vias are 0.1251 mm apart
    against the 0.2 mm default (same spacing on the lab's 4x4 board; ask
    mentor along with the pad gap below).
  - The 0.18 mm pad errors below are still there but were cut off by the
    499 limit: all clearance errors share one list, and the ~585 via errors
    filled it. The footprints did not change.
- First DRC details:
  - 499 missing connections on 3.3V (list cut off at 499) plus "isolated
    copper fill" on both pours. Cause: `singleunit_corner.kicad_pcb` has no
    vias, so the export had none. Fixed by the power vias (see Cell type 1).
  - 468 clearance errors, each one the 0.18 mm gap between the two pads of
    one 0201 C or R, against KiCad's default 0.2 mm rule. Comes from the
    footprint, not from stamping. Since 2026-11-18 the export ships a
    `.kicad_pro` with 0.1 mm rules, which should clear these and the via
    gaps. Not yet re-run in KiCad.
  - 352 silkscreen warnings (labels over pads or each other): cosmetic.
  - 199 warnings that the `tcs` and `lled` libraries are not installed:
    harmless, the footprints are stored in the board.

## Open decisions (need Aaron's mentor)

1. Photodiode tail details (see "Readout" above): shared SCL or not,
   pull-ups on the flex or not, what the tail plugs into.

Answered:
- Readout: no mux, multi-bit banging, follow `LuxTac_4x4` (2026-11-18).
- Clearance: keep the lab's distances; exports carry 0.1 mm rules.
- Capacitive ground: individual per cell (from `pads.kicad_pcb`).
- Cable exit edge is Aaron's choice per outline, not a mentor question.

## Not done yet

- Capacitive lower board wiring (step 3 of the plan in Cell type 2): the
  lower board's G/S wires to J2. The upper board is wired. An earlier
  session started on a flex tail plus Freerouting autoroute for that
  board, but that code was never delivered and is lost. The approach was:
  split the two-board file by the gap between outlines, lock the stamped cell
  copper, export Specctra DSN from pcbnew, run `freerouting.jar` headless
  (`-Djava.awt.headless=true --gui.enabled=false -de in.dsn -do out.ses`),
  import the session, merge new tracks back. It was not confirmed working.
- OpenTac (github.com/opentac/opentac, MIT) was reviewed as a reference. Its
  router assumes one row net and one column net per taxel, so it cannot be
  forked directly. Its net segmentation, DRC, DXF import and Gerber export
  are reusable ideas.
- Head stiffener. LuxTac_4x4 also stiffens the sensor head (User.5, a
  rectangle a few mm past the sensors, inside its ring of holes). Tried
  2026-11-19 as a shape under the whole drawn outline (commit 623ee59) and
  taken out: Aaron didn't like the look, and it stops the head bending.
  Open question for the mentor: should the head be stiff, or must it bend?
  LuxTac's 0.4 mm stiffener (User.6) was under the mux paddle, so it is
  not needed.
- Mounting holes (LuxTac has 4 x 2.2 mm corner holes and 11 x 1.24 mm
  holes in a border around the head), typed-in dimensions or DXF import
  for exact outlines.
