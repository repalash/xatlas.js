// Runs test/browser.html in headless Chromium (playwright must be installed, it is not a dependency).
// Usage: npm run test:browser
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {serve} from './static-server.mjs';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const server = await serve(root);
const browser = await chromium.launch();
const errors = [];
let failed = false;
try {
    const page = await browser.newPage();
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.on('response', r => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });
    await page.goto(`${server.url}/test/browser.html`);
    const results = await page.waitForFunction(() => window.results, null, {timeout: 30000}).then(h => h.jsonValue());
    for (const [name, r] of Object.entries(results)) {
        const ok = !r.error && r.mesh === 'grid' && r.vertexCount > 0 && r.indexCount === 8 * 8 * 6 && r.width > 0;
        if (!ok) failed = true;
        console.log(`${ok ? 'ok' : 'not ok'} - ${name}: ${JSON.stringify(r)}`);
    }
} catch (e) {
    failed = true;
    console.log('not ok -', e.message);
} finally {
    await browser.close();
    await server.close();
}
for (const e of errors) console.log(e);
if (errors.length) failed = true;
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
