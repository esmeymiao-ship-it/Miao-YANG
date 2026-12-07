const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 600 } });
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  
  
  await p.goto('http://localhost:8765/tools/skel_preview.html#' + encodeURIComponent(JSON.stringify(JSON.parse(process.argv[2] || '{}'))));
  await p.waitForFunction(() => window.done, null, { timeout: 120000 });
  await p.screenshot({ path: '/tmp/rider_prev.png' });
  await b.close();
})();
