const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 560, height: 315 } });
  p.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 200)); });
  await p.goto('http://localhost:8765/race.html?nointro', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__race && window.__race.S, null, { timeout: 240000 });
  await p.waitForTimeout(4000);
  await p.addStyleTag({ content: '*:not(html):not(body){visibility:hidden !important} html body canvas.x, html body canvas:not(.zz){visibility:visible !important}' });
  for (const s of process.argv.slice(2).map(Number)) {
    await p.evaluate((s) => { const R = window.__race; R.S.s = s; R.S.lat = 0; R.snap(); }, s);
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `/tmp/web_${s}.png`, timeout: 180000 });
    console.log('shot', s);
  }
  await b.close();
})();
