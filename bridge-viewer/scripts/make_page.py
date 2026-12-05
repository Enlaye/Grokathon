import base64, json, csv, sys
"""Build the single-file viewer: bridge data + LiDAR points + JS bundle -> one HTML page.

Usage: python scripts/make_page.py <path to Grokathon/data/bridges> [output.html]
Needs data/points.bin and data/centerline.json (from prepare_points.py) and build/bundle.js (npm run build).
"""
import os
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
D = sys.argv[1].rstrip('/') + '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else HERE + 'dist/bridge-viewer-en.html'

row = next(r for r in csv.DictReader(open(D + 'DERIVED_bridges.csv')) if r['STRUCTURE_NUMBER_008'] == 'C010394DNDOTNBI')
def dms(v, neg):
    v = v.strip().zfill(9 if neg else 8)
    d, m, s = (int(v[:3]), int(v[3:5]), int(v[5:]) / 100) if neg else (int(v[:2]), int(v[2:4]), int(v[4:]) / 100)
    x = d + m / 60 + s / 3600
    return -x if neg else x
lat, lon = dms(row['LAT_016'], False), dms(row['LONG_017'], True)

hist = {}
for r in csv.DictReader(open(D + 'DERIVED_rating_history.csv')):
    if r['CURRENT_STRUCTURE_NUMBER_008'] == 'C010394DNDOTNBI':
        hist[int(r['NBI_YEAR'])] = [int(r['DECK_COND_058']), int(r['SUPERSTRUCTURE_COND_059']), int(r['SUBSTRUCTURE_COND_060'])]

URG = {'ASAP': 'ASAP (within weeks)', 'Prioritize': 'Prioritize (next cycle)', 'Schedule': 'Schedule (routine)'}
REP = 'Report 2024-06-03'
risks = [
  dict(loc='wearing', access='deck', component='Deck: wearing surface', short='Potholes', desc='Potholes and delaminated patches', qty='410 SF', severity='Severe', urgency='ASAP', source=REP),
  dict(loc='joint', access='deck', component='Deck: joints', short='Torn joint', desc='Joint seal torn and debris-filled; leaking onto bearings', qty='563 LF', severity='Severe', urgency='ASAP', source=REP),
  dict(loc='underside', access='under', component='Deck: underside', short='Cracking', desc='Map cracking and efflorescence on the underside', qty='176 SF', severity='Severe', urgency='ASAP', source=REP),
  dict(loc='railing', access='rail', component='Metal railing: coating', short='Railing coating', desc='55% of the coating in condition state 4 (severe): 1,422 of 2,586 SF', qty='1,422 SF', severity='Severe', urgency='ASAP', source='Element data'),
  dict(loc='diaphragm', access='under', component='Superstructure: diaphragms', short='Bolts', desc='Diaphragm connections with rusted-through bolts', qty='21 EA', severity='Moderate', urgency='Prioritize', source=REP),
  dict(loc='fascia', access='under', component='Superstructure: fascia beams', short='Beam corrosion', desc='Paint system failed; active corrosion at fascia beams', qty='441 LF', severity='Moderate', urgency='Prioritize', source=REP),
  dict(loc='bearing', access='under', component='Bearings', short='Bearings', desc='46% of bearings in poor condition (77 of 169)', qty='169 EA', severity='Moderate', urgency='Prioritize', source='Element data'),
  dict(loc='piercap', access='under', component='Substructure: pier caps', short='Exposed rebar', desc='Pier cap spalling with exposed rebar', qty='464 SF', severity='Moderate', urgency='Prioritize', source=REP),
  dict(loc='abutment', access='bank', component='Substructure: abutment', short='Abutment cracks', desc='Vertical cracks with efflorescence at the abutment stem', qty='276 LF', severity='Moderate', urgency='Prioritize', source=REP),
  dict(loc='debris', access='water', component='Channel', short='Debris', desc='Debris accumulation at the upstream face', qty='14 EA', severity='Minor', urgency='Schedule', source=REP),
]
for r in risks: r['urgencyText'] = URG[r['urgency']]

bridge = dict(lat=lat, lon=lon, spans=int(row['MAIN_UNIT_SPANS_045']) + int(row['APPR_SPANS_046']),
              deckWidth=float(row['DECK_WIDTH_MT_052']), risks=risks, id='C-01-039 (BIN 4DN)', name='Route 3 NB / Memorial Drive over the Charles River, Cambridge MA')
cl = json.load(open(HERE + 'data/centerline.json'))
pts = base64.b64encode(open(HERE + 'data/points.bin', 'rb').read()).decode()
bundle = open(HERE + 'build/bundle.js').read().replace('</script', '<\\/script')

years = sorted(hist)
def spark(idx, color):
    w, h = 280, 70
    xs = [10 + (y - years[0]) / (years[-1] - years[0]) * (w - 20) for y in years]
    ys = [h - 8 - (hist[y][idx] - 2) / 7 * (h - 16) for y in years]
    return '<polyline fill="none" stroke="%s" stroke-width="2" points="%s"/>' % (color, ' '.join('%.1f,%.1f' % p for p in zip(xs, ys)))
chart = ('<svg viewBox="0 0 280 70" class="chart">' + ''.join(
    '<line x1="10" x2="270" y1="%.1f" y2="%.1f" stroke="#30363d"/><text x="0" y="%.1f">%d</text>' % (70 - 8 - (v - 2) / 7 * 54, 70 - 8 - (v - 2) / 7 * 54, 70 - 8 - (v - 2) / 7 * 54 + 3, v) for v in (3, 5, 7, 9))
    + spark(2, '#8b949e') + spark(1, '#58a6ff') + spark(0, '#ff6b5e') + '</svg>')

gm = f'https://www.google.com/maps/@{lat:.6f},{lon:.6f},120m/data=!3m1!1e3'
sv = f'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={lat:.6f},{lon:.6f}'
ge = f'https://earth.google.com/web/@{lat:.6f},{lon:.6f},5a,250d,35y,0h,60t,0r'
rep = 'https://github.com/Enlaye/Grokathon/blob/main/data/bridges/docs/SIMULATED_inspection_reports/C-01-039_4DN_Cambridge_routine_2024-06-03.pdf'

html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bridge C-01-039 · LiDAR digital twin</title>
<style>
*{{box-sizing:border-box}} body{{margin:0;font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d1117;color:#e6edf3;display:flex;height:100vh;overflow:hidden}}
aside{{width:380px;flex:none;overflow-y:auto;border-right:1px solid #30363d;padding:16px 16px 40px}}
main{{flex:1;position:relative;min-width:0}} #view{{position:absolute;inset:0}} #markers{{position:absolute;inset:0;pointer-events:none;overflow:hidden}}
h1{{font-size:18px;margin:0 0 2px}} h2{{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#8b949e;margin:18px 0 8px}}
.sub{{color:#8b949e;font-size:13px}} a{{color:#58a6ff}}
.ratings{{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px}}
.r{{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:6px 8px}} .r b{{font-size:22px;display:block}} .r span{{font-size:11px;color:#8b949e}}
.poor b{{color:#ff6b5e}} .fair b{{color:#ffb340}}
ul{{list-style:none;margin:0;padding:0}} #riskList li{{display:flex;gap:10px;padding:8px;border-radius:8px;cursor:pointer;border:1px solid transparent}}
#riskList li:hover{{background:#161b22}} #riskList li.sel{{background:#161b22;border-color:var(--c)}}
.num{{flex:none;width:24px;height:24px;border-radius:50%;background:var(--c);color:#000;font-weight:700;display:grid;place-items:center;font-size:12px}}
.t{{font-weight:600}} .d{{font-size:13px}} .m{{font-size:12px;color:#8b949e}} .sev{{color:var(--c);font-weight:600}}
.links a{{display:inline-block;margin:0 10px 6px 0}}
.chart{{width:100%;height:auto;font-size:8px;fill:#8b949e}} .legend span{{margin-right:10px;font-size:12px}} .legend i{{display:inline-block;width:10px;height:3px;vertical-align:middle;margin-right:4px}}
.note{{font-size:12px;color:#8b949e;background:#161b22;border:1px solid #30363d;border-radius:8px;padding:8px 10px;margin-top:8px}}
.bar{{position:absolute;top:12px;left:12px;right:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;pointer-events:none}}
.grp{{pointer-events:auto;background:rgba(13,17,23,.85);border:1px solid #30363d;border-radius:8px;padding:4px;display:flex;gap:4px;align-items:center;backdrop-filter:blur(4px)}}
.grp button{{background:none;border:0;color:#e6edf3;padding:5px 9px;border-radius:6px;cursor:pointer;font:inherit;font-size:13px}}
.grp button:hover{{background:#21262d}} .grp button.on{{background:#1f6feb}} .grp label{{font-size:13px;padding:0 6px;display:flex;gap:5px;align-items:center}}
#photoStatus{{position:absolute;left:12px;bottom:12px;font-size:12px;color:#8b949e;background:rgba(13,17,23,.85);padding:4px 8px;border-radius:6px}}
.help{{position:absolute;right:12px;bottom:12px;font-size:12px;color:#8b949e;background:rgba(13,17,23,.85);padding:4px 8px;border-radius:6px}}
.pin{{position:absolute;left:0;top:0;pointer-events:auto;cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(13,17,23,.9);border:2px solid var(--c);border-radius:14px;padding:2px 8px 2px 2px;font-size:12px;white-space:nowrap}}
.pin b{{background:var(--c);color:#000;border-radius:50%;width:20px;height:20px;display:grid;place-items:center;font-size:11px}}
.pin.sel{{background:var(--c);color:#000;z-index:2}} .pin.sel b{{background:#000;color:var(--c)}}
.loc{{font-size:12px;color:#c9d1d9;margin-top:3px}} .mono{{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}}
#card{{position:absolute;right:12px;top:64px;width:min(380px,calc(100% - 24px));background:rgba(13,17,23,.95);border:1px solid var(--c);border-radius:10px;padding:12px 14px;box-shadow:0 8px 30px rgba(0,0,0,.5);max-height:calc(100% - 120px);overflow:auto}}
#card .x{{position:absolute;right:6px;top:4px;background:none;border:0;color:#8b949e;font-size:20px;cursor:pointer}}
#card .ct{{font-weight:600;display:flex;gap:8px;align-items:center;margin-bottom:4px;padding-right:20px}} #card .ct .num{{width:22px;height:22px}}
#card dl{{display:grid;grid-template-columns:96px 1fr;gap:4px 10px;margin:10px 0;font-size:13px}} #card dt{{color:#8b949e}} #card dd{{margin:0}}
.acts{{display:flex;flex-wrap:wrap;gap:6px}} .btn{{background:#21262d;border:1px solid #30363d;color:#e6edf3;border-radius:6px;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer;text-decoration:none}} .btn:hover{{background:#30363d}}
.warn{{font-size:12px;color:#ffb340;margin-top:8px}}
@media (max-width:800px){{body{{flex-direction:column-reverse;overflow:auto;height:auto}} aside{{width:auto;border:0}} main{{height:70vh;flex:none}}}}
</style></head><body>
<aside>
  <h1>Bridge C-01-039 · Cambridge, MA</h1>
  <div class="sub">Route 3 NB / Memorial Drive over the Charles River, next to the Longfellow Bridge · built 1956 · 14 spans, prestressed-concrete girders · 18,750 vehicles/day</div>
  <div class="ratings">
    <div class="r poor"><b>4</b><span>Deck · poor</span></div>
    <div class="r fair"><b>5</b><span>Superstructure · fair</span></div>
    <div class="r fair"><b>5</b><span>Substructure · fair</span></div>
  </div>
  <h2>Risk points ({len(risks)})</h2><button class="btn" id="csvBtn" style="margin-bottom:8px">Copy all as CSV (field sheet)</button>
  <ul id="riskList"></ul>
  <div class="note">Click a risk to get its coordinates, span and pier, side, height, access and a directions link. The inspection report says <b>what</b> is damaged and how much, but not <b>which span</b>, so each marker sits on the right component at an estimated position. The 2024 report is simulated (hackathon dataset); the NBI ratings and element data are real.</div>
  <h2>NBI rating history ({years[0]}–{years[-1]})</h2>
  {chart}
  <div class="legend"><span><i style="background:#ff6b5e"></i>Deck</span><span><i style="background:#58a6ff"></i>Superstructure</span><span><i style="background:#8b949e"></i>Substructure</span></div>
  <h2>See the real bridge</h2>
  <div class="links"><a href="{ge}" target="_blank" rel="noopener">Google Earth 3D</a><a href="{sv}" target="_blank" rel="noopener">Street View</a><a href="{gm}" target="_blank" rel="noopener">Satellite</a><a href="{rep}" target="_blank" rel="noopener">Report (PDF)</a></div>
  <h2>Where the 3D comes from</h2>
  <div class="note" style="margin-top:0"><b>Real LiDAR</b> point cloud from USGS 3DEP (MA Central-Eastern 2021 survey): {len(pts)*3//4//8:,} points over 400 × 320 m. The bridge deck is what the LiDAR classifies as "bridge deck" at the NBI coordinate (tinted red = deck rated 4, poor). Length measured in the LiDAR: {cl["s"][-1]:.0f} m (NBI: {row["STRUCTURE_LEN_MT_049"]} m). Colours: Esri World Imagery satellite photo, loaded by your browser. The grey piers and abutments are <b>estimated</b>: airborne LiDAR cannot see under the deck. Coordinates are WGS84; elevations NAVD88.</div>
</aside>
<main>
  <div id="view"></div><div id="markers"></div>
  <div class="bar">
    <div class="grp"><button data-mode="photo">Satellite photo</button><button data-mode="intensity">Laser (B/W)</button><button data-mode="class">Classes</button></div>
    <div class="grp"><button data-view="overview">Overview</button><button data-view="top">Top</button><button data-view="side">Side</button><button data-view="under">Under deck</button></div>
    <div class="grp"><label><input type="checkbox" id="riskToggle" checked>Risks</label><label><input type="checkbox" id="subToggle" checked>Estimated piers</label><label>Point <input type="range" id="sizeRange" min="0.3" max="2" step="0.05" value="0.75" style="width:70px"></label></div>
  </div>
  <div id="photoStatus">Loading…</div><div id="card" hidden></div>
  <div class="help">Drag to rotate · right-drag to pan · scroll to zoom</div>
</main>
<script>window.BRIDGE={json.dumps(bridge, ensure_ascii=False)};window.CENTERLINE={json.dumps(cl)};</script>
<script type="application/octet-stream" id="pts">{pts}</script>
<script>{bundle}</script>
</body></html>'''
open(OUT, 'w').write(html)
print('written', OUT, len(html) // 1024, 'KB', 'lat', lat, 'lon', lon)
