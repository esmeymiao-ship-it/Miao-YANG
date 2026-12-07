const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const p = await b.newPage({ viewport: { width: 900, height: 700 } });
  p.on('console', (m) => console.log(m.type(), m.text().slice(0, 200)));
  p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:8777/strata/src/bridge.html');
  await p.waitForTimeout(3000);
  await p.click('#go');
  await p.waitForTimeout(8000);
  await p.screenshot({ path: '/tmp/bridge.png' });
  console.log(await p.textContent('#status'), '|', await p.textContent('#link'));
  await b.close();
})();
