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
| `cell_template.js` | generated: capacitive cell copper and connectors |
| `tools/extract_photodiode.py` | rebuilds `photodiode_template.js` |
| `tools/extract_template.py` | rebuilds `cell_template.js` |

The two `*_template.js` files are generated. Never edit them by hand; rerun
the extractor (Python standard library only):

```
python3 tools/extract_photodiode.py singleunit_corner.kicad_pcb 4b4TCS.kicad_pcb
python3 tools/extract_template.py pads.kicad_pcb
```

The source `.kicad_pcb` files (`singleunit_corner`, `4b4TCS`, `pads`,
`single_cell`) are in this folder next to `index.html`. Treat them as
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
- Power vias: the unit file has none, so the extractor takes them from
  `4b4TCS.kicad_pcb`. That board was routed by hand and differs a little
  per sensor, so for each power pad (U.1, U.3, C.1, C.2, R.1) the extractor
  follows F.Cu traces to the first via and keeps the path used most often.
  The R.1 trace ends on the right-hand sensor's 3.3V via; duplicates are
  written once.
- Pinout panel lists numbered readout lines, not connector pins: the 4x4
  board has no connector.

## Cell type 2: capacitive (earlier work, still supported)

Source file: `pads.kicad_pcb` (3 x 8 array). Works like the CoinFT paper
(arXiv 2503.19225): two stacked boards, comb electrodes above, ground and
shield below.

- Pitch 8 mm, sensing area 6.5 mm.
- Upper board nets: `C<c>E1`, `C<c>E4` shared down a column; `R<r>E2`,
  `R<r>E3` shared along a row. Channels = 2 x rows + 2 x columns.
- Lower board: ground per the Ground setting, plus shared shield `S` with an
  S pour on In2.Cu and Edge.Cuts slots between cells.
- Ground schemes: individual (`G<n>` per cell, as on the source board),
  diagonal bus (`G<r+c-1>`), common (`G`). Diagonal bus is an untested idea;
  whether the readout tolerates it has not been checked with the lab.
- Connectors: J1 Hirose FH28D 50-pin (upper), J2 28-pin FPC (lower, pins
  25-28 are S). Nets that do not fit are listed as a warning. With individual
  grounds J2 holds 24 cells at most.
- Export is KiCad 7 format (opens in KiCad 7 to 10) plus a `.kicad_pro`
  carrying 0.1 mm clearance rules, because the cell is drawn at 0.1 mm.
- Known issue in the source cell, not the tool: one G-to-S clearance of
  0.0989 mm on B.Cu of the lower cell, so DRC shows one error per cell.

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
- UI: tested headless with Playwright for both cell types.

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
  - The 0.18 mm pad errors below did not appear in the second report. Not
    known why (Aaron may have changed a setting); check before relying on it.
- First DRC details:
  - 499 missing connections on 3.3V (list cut off at 499) plus "isolated
    copper fill" on both pours. Cause: `singleunit_corner.kicad_pcb` has no
    vias, so the export had none. Fixed by the power vias (see Cell type 1).
  - 468 clearance errors, each one the 0.18 mm gap between the two pads of
    one 0201 C or R, against KiCad's default 0.2 mm rule. Comes from the
    footprint, not from stamping. The export ships no `.kicad_pro`; the right
    clearance depends on the fab (ask mentor). Not yet checked whether
    `4b4TCS.kicad_pcb` itself shows the same errors.
  - 352 silkscreen warnings (labels over pads or each other): cosmetic.
  - 199 warnings that the `tcs` and `lled` libraries are not installed:
    harmless, the footprints are stored in the board.

## Open decisions (need Aaron's mentor)

1. How the photodiode sensors connect to the readout. Options: I2C
   multiplexers (e.g. TCA9548A), shared SCL with separate SDA lines, or
   capping board size at what one connector carries.
2. Which connector the photodiode board uses, and a flex tail off a chosen
   outline edge.
3. Capacitive ground scheme.

## Not done yet

- Routing. Nothing routes cell-to-cell links or escape traces. An earlier
  session started on a flex tail plus Freerouting autoroute for the capacitive
  board, but that code was never delivered and is lost. The approach was:
  split the two-board file by the gap between outlines, lock the stamped cell
  copper, export Specctra DSN from pcbnew, run `freerouting.jar` headless
  (`-Djava.awt.headless=true --gui.enabled=false -de in.dsn -do out.ses`),
  import the session, merge new tracks back. It was not confirmed working.
- OpenTac (github.com/opentac/opentac, MIT) was reviewed as a reference. Its
  router assumes one row net and one column net per taxel, so it cannot be
  forked directly. Its net segmentation, DRC, DXF import and Gerber export
  are reusable ideas.
- Mounting holes, typed-in dimensions or DXF import for exact outlines.
