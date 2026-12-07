const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 600 } });
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  const J = { pelvis: [-30, 0, 84], shoulders: [11, 0, 116], head: [27, 0, 131], headPitch: -8, shoulder: [9, 19, 114], grip: [51, 30, 62], hip: [-28, 11, 82], ankle: [-18, 17, 33] };
  const V = [[3.2, 0.8, 0.2], [1.4, 1.7, 3.2]];
  await p.goto('http://localhost:8765/tools/rider_preview.html#' + encodeURIComponent(JSON.stringify(Object.assign({ J, V }, JSON.parse(process.argv[2] || '{}')))));
  await p.waitForFunction(() => window.done, null, { timeout: 120000 });
  await p.screenshot({ path: '/tmp/rider_prev.png' });
  await b.close();
})();
