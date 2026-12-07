const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('http://localhost:8765/index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(3000);
  const url = await p.evaluate(async () => {
    await document.fonts.ready;
    const m = await import('/src/decals.js');
    const t = m.createDecalAtlas();
    return { atlas: t.image.toDataURL('image/png'), names: m.DECALS.map((d) => d.name) };
  });
  fs.writeFileSync('/home/claude/paintbake/DecalAtlas.png', Buffer.from(url.atlas.split(',')[1], 'base64'));
  console.log(url.names);
  await b.close();
})();
