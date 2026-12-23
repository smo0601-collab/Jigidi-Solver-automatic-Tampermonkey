// Protokoll darf nur auf Wunsch heruntergeladen werden
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(process.env.PW || import.meta.url)('playwright');
const here = new URL('.', import.meta.url);
const script = fs.readFileSync(new URL('../jigidi-auto-solver.user.js', here), 'utf8'), html = fs.readFileSync(new URL('mock.html', here), 'utf8');
const b = await chromium.launch(), page = await b.newPage();
let n = 0; page.on('download', () => n++);
await page.route('**/*', r => r.fulfill({ contentType: 'text/html', body: html }));
await page.addInitScript(`document.cookie='access-token=x'`); await page.addInitScript(script);
const lauf = async () => {
    await page.goto('https://www.jigidi.com/solve/test/x?cols=4&rows=3'); await page.waitForTimeout(400);
    return async () => { await page.click('#jas-go'); await page.waitForFunction(() => /^Geloest/.test(document.getElementById('jas-status').textContent), null, { timeout: 20000 }); await page.waitForTimeout(500); };
};
const soll = [];
await (await lauf())(); soll.push(['Standard: kein Download', n === 0]);
await page.click('#jigidi-auto-solver summary'); await page.click('#jas-save'); await page.waitForTimeout(500); soll.push(['Knopf: ein Download', n === 1]);
const go = await lauf(); await page.click('#jigidi-auto-solver summary'); await page.check('#jas-auto'); await go(); soll.push(['Haekchen: automatisch', n === 2]);
for (const [t, ok] of soll) console.log(ok ? 'OK    ' : 'FEHLER', t);
await b.close(); process.exit(soll.every(x => x[1]) ? 0 : 1);
