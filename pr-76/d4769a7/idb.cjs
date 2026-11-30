const { chromium } = require('playwright');
const OUT = __dirname + '/shots';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = []; p.on('console', m => m.type()==='error' && errs.push(m.text())); p.on('pageerror', e => errs.push(String(e)));
  const R = {};
  await p.goto('http://localhost:5176/');
  R.write = await p.evaluate(async () => {
    const m = await import('/src/learner/idb.ts');
    const r = await m.openLearnerRepository();
    const t0 = Date.now();
    const pr = await r.putProgress({ id: 'lesson.ankommen-1', status: 'completed', completedAt: t0 });
    await r.putReview({ id: 'w1:de-en', due: t0 - 1000, reps: 1, lapses: 0, params: { ease: 2.5, interval: 1 } });
    await r.putReview({ id: 'w2:de-en', due: t0 - 5000, reps: 0, lapses: 0, params: {} });
    await r.putReview({ id: 'w3:de-en', due: t0 + 86400000, reps: 3, lapses: 1, params: { stability: 4 } });
    const a1 = await r.addAttempt({ itemId: 'w1', exerciseType: 'flashcard-de-en', correct: true, answer: 'Hallo', responseMs: 1234, at: t0 - 2000 });
    await r.addAttempt({ itemId: 'w2', exerciseType: 'listening', correct: false, responseMs: 4321, at: t0 - 1000 });
    await r.setSetting('sound', false); await r.setSetting('rate', 0.9); await r.setSetting('voice', null);
    r.close();
    return { pr, a1, t0 };
  });
  await p.reload();
  R.afterReload = await p.evaluate(async (t0) => {
    const m = await import('/src/learner/idb.ts');
    const r = await m.openLearnerRepository();
    const out = {
      progress: await r.listProgress(),
      reviews: await r.listReviews(),
      due: (await r.listDueReviews(t0)).map(x => x.id),
      attempts: await r.listAttempts(),
      attemptsRange: (await r.listAttempts({ from: t0 - 1500, to: t0 })).map(a => a.itemId),
      settings: await r.listSettings(),
      sound: await r.getSetting('sound'), missing: await r.getSetting('nope'),
    };
    r.close();
    // raw IndexedDB check
    const db = await new Promise((res, rej) => { const q = indexedDB.open('probe-learner'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    out.version = db.version; out.stores = [...db.objectStoreNames];
    const tx = db.transaction(out.stores);
    out.indexes = Object.fromEntries(out.stores.map(s => [s, [...tx.objectStore(s).indexNames]]));
    out.allHaveIdUpdatedAt = true;
    for (const s of out.stores) {
      const all = await new Promise(res => { const q = tx.objectStore(s).getAll(); q.onsuccess = () => res(q.result); });
      out[s + 'Count'] = all.length;
      for (const rec of all) if (typeof rec.id !== 'string' || typeof rec.updatedAt !== 'number') out.allHaveIdUpdatedAt = false;
    }
    db.close();
    out.dbs = (await indexedDB.databases()).map(d => d.name + '@' + d.version);
    return out;
  }, R.write.t0);
  // Migration: open with an extra v2 migration that rewrites records, then reload and reopen with v2
  await p.reload();
  R.migrate = await p.evaluate(async () => {
    const m = await import('/src/learner/idb.ts');
    const v2 = (db, tx) => {
      tx.objectStore('progress').createIndex('status', 'status');
      const s = tx.objectStore('settings');
      s.openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { c.update({ ...c.value, migrated: true }); c.continue(); } };
    };
    const r = await m.openLearnerRepository({ migrations: [...m.MIGRATIONS, v2] });
    const settings = await r.listSettings();
    const progress = await r.listProgress();
    r.close();
    const db = await new Promise(res => { const q = indexedDB.open('probe-learner'); q.onsuccess = () => res(q.result); });
    const v = db.version; const idx = [...db.transaction('progress').objectStore('progress').indexNames]; db.close();
    return { version: v, progressIndexes: idx, settingsMigrated: settings.every(s => s.migrated === true), progressKept: progress.length };
  });
  await p.reload();
  R.downgrade = await p.evaluate(async () => {
    const m = await import('/src/learner/idb.ts');
    try { const r = await m.openLearnerRepository(); r.close(); return 'opened (unexpected)'; } catch (e) { return 'rejected: ' + e.name; }
  });
  // versionchange: tab A open at v2, tab B upgrades to v3 -> should not block
  R.versionchange = await p.evaluate(async () => {
    const m = await import('/src/learner/idb.ts');
    const noop = () => {};
    const v2 = (db, tx) => {};
    const a = await m.openLearnerRepository({ migrations: [...m.MIGRATIONS, v2] });
    const t = Date.now();
    const b2 = await Promise.race([
      m.openLearnerRepository({ migrations: [...m.MIGRATIONS, v2, noop] }).then(() => 'upgraded in ' + (Date.now() - t) + 'ms'),
      new Promise(res => setTimeout(() => res('BLOCKED >3s'), 3000)),
    ]);
    return b2;
  });
  await p.goto('about:blank');
  await p.setContent('<pre id=o style="font:12px monospace;white-space:pre-wrap"></pre>');
  await p.evaluate(t => document.getElementById('o').textContent = t, JSON.stringify(R.afterReload, null, 1).slice(0, 6000));
  await p.screenshot({ path: OUT + '/idb-after-reload.png', fullPage: true });
  R.errors = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
