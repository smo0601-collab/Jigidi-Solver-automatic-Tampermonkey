// Viele zufaellige Puzzles: node test/zufall.mjs [Anzahl] [Startwert]
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright');
const here = new URL('.', import.meta.url);
const script = fs.readFileSync(new URL('../jigidi-auto-solver.user.js', here), 'utf8'), html = fs.readFileSync(new URL('mock.html', here), 'utf8');
const n = +(process.argv[2] || 30), s0 = +(process.argv[3] || 1);
const b = await chromium.launch(); let bad = 0, moves = 0, min = 0;
for (let i = s0; i < s0 + n; i++) {
    let x = i * 7919; const r = (a, c) => { x = (x * 1103515245 + 12345) % 2147483648; return a + x % (c - a + 1); };
    const q = `seed=${i}&cols=${r(3, 12)}&rows=${r(3, 11)}&cw=${r(48, 100)}&ch=${r(48, 100)}&margin=${r(0, 2)}&snap=${r(8, 30) / 100}&back=${r(0, 1)}&lazy=${r(0, 1)}&solved=${r(0, 6) / 10}&css=${[1, 1, .8, 1.25][r(0, 3)]}`;
    const mode = ['auto', 'turbo'][r(0, 1)];
    const page = await b.newPage({ viewport: { width: 1600, height: 1010 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route('**/*', t => t.fulfill({ contentType: 'text/html', body: html }));
    await page.addInitScript(`document.cookie='access-token=x';localStorage.setItem('jas_mode','"${mode}"');localStorage.setItem('jas_autosave','false')`);
    await page.addInitScript(script);
    await page.goto('https://www.jigidi.com/solve/test/x?' + q); await page.waitForTimeout(350);
    const g0 = (await page.evaluate(() => window.state())).groups;
    await page.evaluate(() => document.getElementById('jas-go').click());
    await page.waitForFunction(() => /^(Geloest|Fehler|.*Nochmal)/.test(document.getElementById('jas-status').textContent), null, { timeout: 60000 }).catch(() => {});
    const s = await page.evaluate(() => window.state());
    moves += s.downs; min += g0 - 1;
    if (!s.done || errs.length) { bad++; console.log('FEHLER', mode, q, JSON.stringify(s), errs); if (process.env.V) console.log((await page.textContent('#jas-log')).split('\n').slice(-16).join('\n')); }
    await page.close();
}
console.log(`${n - bad}/${n} geloest, ${moves} Zuege bei mindestens ${min} noetigen`);
await b.close(); process.exit(bad ? 1 : 0);
