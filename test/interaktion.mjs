// Stoppen/Fortsetzen, echte Maus waehrend des Laufs, Neustart nach Fertigstellung
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright');
const here = new URL('.', import.meta.url);
const script = fs.readFileSync(new URL('../jigidi-auto-solver.user.js', here), 'utf8'), html = fs.readFileSync(new URL('mock.html', here), 'utf8');
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1300, height: 820 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: html }));
await page.addInitScript(`document.cookie='access-token=x';localStorage.setItem('jas_autosave','false')`);
await page.addInitScript(script);
await page.goto('https://www.jigidi.com/solve/test/x?cols=14&rows=10&cw=70&ch=66');
await page.waitForTimeout(500);
const st = () => page.evaluate(() => ({ ...window.state(), text: document.getElementById('jas-status').textContent }));
await page.click('#jas-go'); await page.waitForTimeout(2000);
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
const a = await st(); console.log('nach Esc     ', JSON.stringify(a));
await page.waitForTimeout(700); const a2 = await st();
console.log('steht still  ', a.downs === a2.downs && a2.groups > 1);
await page.click('#jas-go');
for (let i = 0; i < 60; i++) { await page.mouse.move(200 + i * 9 % 600, 100 + i * 37 % 500); if (i % 6 === 0) { await page.mouse.down(); await page.mouse.up(); } await page.waitForTimeout(40); }
await page.waitForFunction(() => window.state().done, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(500);
const e = await st(); console.log('mit Mausstoerung', JSON.stringify(e));
if (!e.done || errs.length) console.log((await page.textContent('#jas-log')).slice(-1500), errs);
await b.close(); process.exit(e.done && !errs.length ? 0 : 1);
