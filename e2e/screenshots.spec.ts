import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';

const SHOTS = join(__dirname, 'screenshots');
const DESTINATION = '/Users/demo/Pictures/Compressed';

interface FileEntry {
  path: string;
  size: number;
}

declare global {
  interface Window {
    __TAURI_MOCK__: {
      written(): FileEntry[];
      sources(): Promise<FileEntry[]>;
      calls(): string[];
    };
  }
}

async function shot(page: Page, scheme: string, name: string): Promise<void> {
  await page.screenshot({
    path: join(SHOTS, `${name}.${scheme}.png`),
    animations: 'disabled',
    caret: 'hide',
  });
}

async function setRange(page: Page, value: string): Promise<void> {
  await page.getByLabel('Quality').fill(value);
}

async function setLimit(page: Page, label: string, value: string): Promise<void> {
  await page.getByLabel(label).fill(value);
}

/** Parses "1.2 MB" / "340 KB" / "512 B" into bytes. */
function parseSize(text: string): number {
  const match = /([\d.]+)\s*(B|KB|MB|GB)/i.exec(text);
  if (!match) throw new Error(`Cannot parse size: ${text}`);
  const unit = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[match[2].toUpperCase() as 'B'];
  return Number(match[1]) * unit;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screenshots flow (${scheme})`, async ({ page }) => {
    await page.addInitScript({ path: join(__dirname, 'tauri-mock.init.js') });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const style = document.createElement('style');
      style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
      document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
    });

    await page.goto('/');

    // 01 empty state
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compress' })).toBeDisabled();
    await shot(page, scheme, '01-empty');

    // 02 files added: the three generated images are listed
    await page.getByRole('button', { name: 'Add images' }).click();
    const items = page.getByTestId('file-item');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('sunset-mountains.jpg');
    await expect(items.nth(1)).toContainText('poster-graphic.png');
    await expect(items.nth(2)).toContainText('glacier-valley.webp');
    // No destination yet: Compress stays disabled and explains why.
    await expect(page.getByRole('button', { name: 'Compress' })).toBeDisabled();
    await expect(page.getByTestId('compress-hint')).toContainText('destination');
    await shot(page, scheme, '02-files-added');

    // 03 preview at high quality on the first image
    await items.nth(0).getByRole('button', { name: 'sunset-mountains.jpg', exact: true }).click();
    await setRange(page, '0.9');
    await expect(page.getByAltText('Original image')).toBeVisible();
    await expect(page.getByAltText('Compressed image')).toBeVisible();
    await expect(page.getByTestId('saved-percent')).toContainText('saved');
    const highSize = parseSize((await page.getByTestId('compressed-size').innerText()) || '');
    await shot(page, scheme, '03-preview-high-quality');

    // 04 low quality and resized
    await setRange(page, '0.3');
    await setLimit(page, 'Max width (px)', '1000');
    await setLimit(page, 'Max height (px)', '700');
    await expect
      .poll(async () => parseSize(await page.getByTestId('compressed-size').innerText()))
      .toBeLessThan(highSize);
    await expect(page.getByAltText('Compressed image')).toBeVisible();
    await expect(page.getByTestId('saved-percent')).toContainText('saved');
    await shot(page, scheme, '04-preview-low-quality-resized');

    // 05 choose destination, compress, summary
    await page.getByRole('button', { name: 'Choose folder' }).click();
    await expect(page.getByTestId('destination')).toHaveText(DESTINATION);
    const compress = page.getByRole('button', { name: 'Compress' });
    await expect(compress).toBeEnabled();
    await compress.click();
    const summary = page.getByTestId('summary');
    await expect(summary).toContainText('3 done');
    await expect(page.getByTestId('file-status')).toHaveText(['Done', 'Done', 'Done']);
    await expect(page.getByRole('button', { name: 'Open folder' })).toBeVisible();
    await shot(page, scheme, '05-after-compress-summary');

    // The virtual file system holds the three outputs with the right extensions and smaller sizes.
    const written = await page.evaluate(() => window.__TAURI_MOCK__.written());
    const sources = await page.evaluate(() => window.__TAURI_MOCK__.sources());
    expect(written.map((f) => f.path).sort()).toEqual([
      `${DESTINATION}/glacier-valley.webp`,
      `${DESTINATION}/poster-graphic.png`,
      `${DESTINATION}/sunset-mountains.jpg`,
    ]);
    for (const out of written) {
      const source = sources.find((s) => s.path.endsWith(out.path.split('/').pop() ?? ''));
      expect(source, out.path).toBeDefined();
      expect(out.size).toBeGreaterThan(0);
      expect(out.size).toBeLessThanOrEqual(source?.size ?? 0);
    }
    // Source files are never touched: no write targets the Pictures folder itself.
    expect(written.every((f) => f.path.startsWith(`${DESTINATION}/`))).toBe(true);
  });
}
