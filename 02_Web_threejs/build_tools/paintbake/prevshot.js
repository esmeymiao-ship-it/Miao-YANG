const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 560 } });
  p.on('console', (m) => console.log(m.type(), m.text().slice(0, 300)));
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:8765/tools/' + process.argv[2]);
  await p.waitForFunction(() => window.done, null, { timeout: 60000 });
  await p.screenshot({ path: process.argv[3] });
  await b.close();
})();
