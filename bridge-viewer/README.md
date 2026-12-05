# Bridge viewer: LiDAR digital twin with risk points

A single-file 3D viewer for bridge **C-01-039** (Route 3 NB / Memorial Drive over the Charles River, Cambridge MA).

- **Real geometry:** USGS 3DEP airborne LiDAR (MA Central-Eastern 2021), about 471,000 points.
- **Real colours:** the browser colours each point from the Esri World Imagery satellite photo.
- **Risk points:** 8 findings from the 2024 inspection report plus 2 from the element condition data. Each has GPS coordinates, span and pier, side, station, elevation, access notes, a Google Maps directions link and a copyable work order.

## Just open it

Open `dist/bridge-viewer-en.html` (English) or `dist/bridge-viewer-es.html` (Spanish) in a browser. No server is needed. The satellite colours need an internet connection; offline, the page shows laser intensity in black and white.

## Rebuild it from scratch

Requirements: Python 3.10+ and Node.js 18+.

```bash
pip install -r requirements.txt
npm install
```

1. Download the LiDAR (about 3 million points, roughly 1 minute):

   ```bash
   python scripts/fetch_lidar.py MA_CentralEastern_1_2021 42.360881 -71.079839 220
   ```

2. Find the bridge deck, measure its centreline, and pack the points into `data/`:

   ```bash
   python scripts/prepare_points.py
   ```

3. Bundle three.js and the viewer code into `build/bundle.js`:

   ```bash
   npm run build
   ```

4. Write `dist/bridge-viewer-en.html`. The argument is the path to the hackathon data folder:

   ```bash
   python scripts/make_page.py ../data/bridges
   ```

## Files

| Path | What it is |
|---|---|
| `scripts/fetch_lidar.py` | Downloads USGS LiDAR (EPT format on public AWS S3) around a lat/lon and converts it to local metres. |
| `scripts/prepare_points.py` | Isolates the bridge (ASPRS class 17, bridge deck), fits the real centreline, and thins and packs the points. |
| `scripts/make_page.py` | Reads the NBI CSVs, defines the risk points, and embeds everything into one HTML file. |
| `src/main.js` | The viewer: three.js point cloud, satellite colouring, risk markers, coordinates, work orders. |
| `data/` | The packed points and centreline used by the built page. |
| `dist/` | The finished pages. |

## Limitations

- **Marker positions are estimates.** The inspection report names the component but not the span, so each marker sits on the right component at an estimated position. Confirm every finding on site.
- **Piers and abutments are drawn from the NBI span count**, assuming equal spans. Airborne LiDAR cannot see under the deck.
- **Bridge length:** the LiDAR measures 185 m and the NBI lists 156.1 m. Check against the satellite view.
- **The 2024 inspection report is simulated** (hackathon dataset). The NBI ratings and element data are real.
- **To use another bridge,** pick the right LiDAR dataset, plot the class-17 points, and replace the `SEED` polyline in `prepare_points.py` and the risk list in `make_page.py`.

Coordinates are WGS84. Elevations are NAVD88.
