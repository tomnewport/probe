const { chromium } = require('playwright');
const OUT = __dirname + '/shots', URL = 'http://localhost:4176/';
(async () => {
  const b = await chromium.launch();
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); const errs = [];
    p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', e => errs.push(String(e)));
    await p.goto(URL, { waitUntil: 'networkidle' });
    await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
    const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
    await p.reload({ waitUntil: 'networkidle' });
    await ctx.setOffline(true);
    let offline;
    try { await p.reload({ waitUntil: 'load' }); offline = 'ok: ' + (await p.title()) + ' / ' + (await p.locator('body').innerText()).slice(0, 80).replace(/\n/g, ' | '); await p.screenshot({ path: `${OUT}/${name}-offline.png`, fullPage: true }); }
    catch (e) { offline = 'FAIL ' + e.message.split('\n')[0]; }
    console.log(JSON.stringify({ name, sw, offline, errs }));
    await ctx.close();
  }
  await b.close();
})();
