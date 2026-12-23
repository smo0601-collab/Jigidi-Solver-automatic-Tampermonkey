// Testlauf gegen den Nachbau: node test/run.mjs [script.user.js]
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright');
const here = new URL('.', import.meta.url);
const file = process.argv[2] || new URL('../jigidi-auto-solver.user.js', here);
const script = fs.readFileSync(file, 'utf8'), html = fs.readFileSync(new URL('mock.html', here), 'utf8');
const cases = {
    '12 Teile, grosse Teile': 'cols=3&rows=4&cw=284&ch=286&scale=.5',
    '208 Teile': 'cols=13&rows=16&cw=85&ch=85',
    '588 Teile, 90% verbunden (wie im Protokoll)': 'cols=21&rows=28&cw=52&ch=52&solved=.9&W=2880&H=1340',
    '588 Teile von null': 'cols=21&rows=28&cw=52&ch=52&W=2880&H=1340',
    'Bloecke bleiben oben (verdeckte Teile)': 'cols=10&rows=8&cw=80&ch=76&back=0',
    'Teil wird erst im naechsten Bild erkannt': 'cols=10&rows=8&lazy=1',
    'nicht quadratisch, CSS-Skalierung 0.8': 'cols=12&rows=7&cw=90&ch=60&css=.8',
    'Teile liegen richtig, haengen aber nicht fest': 'cols=10&rows=8&lose=.7',
    'enges Einrasten': 'cols=10&rows=8&cw=70&ch=70&snap=.08',
};
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let bad = 0;
for (const mode of (process.env.MODES || 'auto').split(',')) for (const [name, q] of Object.entries(cases)) {
    const page = await b.newPage({ viewport: { width: 2900, height: 1360 } });
    await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: html }));
    await page.addInitScript(`document.cookie='access-token=x';localStorage.setItem('jas_mode','"${mode}"');localStorage.setItem('jas_autosave','false');`);
    await page.addInitScript(script);
    await page.goto('https://www.jigidi.com/solve/test/x?' + q);
    await page.waitForSelector('#jas-go'); await page.waitForTimeout(300);
    const t = Date.now();
    await page.click('#jas-go');
    const lim = +(process.env.LIMIT || 180) * 1000;
    await page.waitForFunction(() => window.state().done || /^(Geloest|Fertig|Fehler|\d+\/\d+ Teile verb.*Nochmal)/.test(document.getElementById('jas-status').textContent), null, { timeout: lim }).catch(() => {});
    await page.waitForTimeout(500);
    const s = await page.evaluate(() => window.state());
    if (!s.done) bad++;
    console.log(`${s.done ? 'OK    ' : 'FEHLER'} ${mode.padEnd(10)} ${name}: ${((Date.now() - t) / 1000).toFixed(1)} s, ${s.downs} Zuege, ${s.groups} Bloecke uebrig, ${s.bg}x daneben gegriffen`);
    if (!s.done || process.env.V) console.log((await page.textContent('#jas-log')).split('\n').slice(process.env.V ? 0 : -14).join('\n'));
    await page.close();
}
await b.close();
process.exit(bad ? 1 : 0);
