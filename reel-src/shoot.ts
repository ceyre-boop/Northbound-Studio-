// Turns each sample design in reel-src/ into brand/reel/<name>.webp for the
// homepage reel. Run: bun reel-src/shoot.ts (needs cwebp).
import { chromium } from '@playwright/test';
import { readdirSync } from 'fs';
import { join } from 'path';
const dir = import.meta.dir, out = join(dir, '..', 'brand', 'reel');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 640, height: 900 } });
for (const f of readdirSync(dir).filter(f => f.endsWith('.html'))) {
  const name = f.replace('.html', '');
  await page.goto('file://' + join(dir, f));
  const png = join(dir, name + '.png');
  await page.screenshot({ path: png, fullPage: true });
  Bun.spawnSync(['cwebp', '-quiet', '-q', '78', png, '-o', join(out, name + '.webp')]);
  Bun.spawnSync(['rm', png]);
  console.log(name);
}
await browser.close();
