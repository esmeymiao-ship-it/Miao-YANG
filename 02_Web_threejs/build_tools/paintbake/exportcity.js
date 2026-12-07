const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('console', (m) => console.log('LOG', m.text().slice(0, 300)));
  p.on('pageerror', (e) => console.log('PERR', e.message));
  await p.goto('http://localhost:8765/tools/export_city.html');
  await p.waitForFunction(() => document.title === 'done', null, { timeout: 300000 });
  const d = await p.evaluate(() => JSON.stringify(window.__city));
  fs.writeFileSync('/home/claude/mapue/city_dump.json', d);
  console.log('bytes', d.length);
  await b.close();
})();
