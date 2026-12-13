// Disegna map/world.svg, il planisfero della mappa «Dove è successo».
// Serve solo quando si vuole rifare il disegno: l'app usa il file già pronto.
//   npm i --no-save world-atlas@2 topojson-client@3
//   node scripts/make_world_map.js
// Proiezione equirettangolare: x = lon + 180, y = 90 - lat (gradi), ritagliata
// tra 75° N e 58° S. Le coordinate dei luoghi in facts.json usano la stessa formula.
const fs = require('fs');
const path = require('path');
const { feature } = require('topojson-client');
const topo = require('world-atlas/land-50m.json');

const TOP = 75, BOTTOM = -58, STEP = 0.25;
const land = feature(topo, topo.objects.land);
const r = v => Math.round(v * 10) / 10;
let d = '';
for (const poly of land.features.flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) {
  for (const ring of poly) {
    const pts = [];
    for (const [lon, lat] of ring) {
      const p = [r(lon + 180), r(90 - Math.max(BOTTOM - 2, Math.min(TOP + 2, lat)))];
      const last = pts[pts.length - 1];
      // tiene un punto ogni STEP gradi circa: basta per lo schermo di un telefono
      if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) >= STEP) pts.push(p);
    }
    if (pts.length < 4) continue;
    // scarta le isole minuscole: area sotto 0,05 gradi quadrati
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      area += x1 * y2 - x2 * y1;
    }
    if (Math.abs(area) / 2 < 0.05) continue;
    d += 'M' + pts.map(p => p.join(' ')).join('L') + 'Z';
  }
}
const h = TOP - BOTTOM;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${90 - TOP} 360 ${h}">` +
  `<path class="land" d="${d}"/></svg>\n`;
const out = path.join(__dirname, '..', 'map', 'world.svg');
fs.writeFileSync(out, svg);
console.log(`${out}: ${(svg.length / 1024).toFixed(0)} KB`);
