// Is OPFS available? Ephemeral context against a persistent one, per engine.
import { chromium, firefox, webkit } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const probe = () => navigator.storage.getDirectory().then(
  async (d) => { const f = await d.getFileHandle('x.txt', { create: true }); return { ok: true, writable: 'createWritable' in f }; },
  (e) => ({ ok: false, error: `${e.name}: ${e.message}` }));
for (const [name, t] of Object.entries({ chromium, firefox, webkit })) {
  const b = await t.launch();
  const p = await (await b.newContext()).newPage();
  await p.goto('http://localhost:5190/');
  const eph = await p.evaluate(probe);
  await b.close();
  const ctx = await t.launchPersistentContext(mkdtempSync(join(tmpdir(), 'pw-')));
  const p2 = ctx.pages()[0] ?? (await ctx.newPage());
  await p2.goto('http://localhost:5190/');
  const per = await p2.evaluate(probe);
  await ctx.close();
  console.log(name, 'ephemeral', JSON.stringify(eph), 'persistent', JSON.stringify(per));
}
