import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { expectClean, trackPage } from './guard';

async function inViewport(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  const viewport = page.viewportSize();
  expect(box, selector).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
}

const MOUNT_FILES = ['mount-wall.stl', 'mount-skadis.stl', 'mount-magnet.stl', 'mounting-sheet-skadis.svg', 'README.txt'].map((file) => `mounts/${file}`);

/** File names of a ZIP without compression, read from the central directory. */
function zipNames(bytes: Buffer): string[] {
  const names: string[] = [];
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50);
    const length = bytes.readUInt16LE(at + 28);
    names.push(bytes.subarray(at + 46, at + 46 + length).toString('utf8'));
    at += 46 + length + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return names;
}

async function bytesOf(download: Download): Promise<number> {
  const path = await download.path();
  expect(path).toBeTruthy();
  const data = await readFile(path!);
  return data.byteLength;
}

test('index: Download STL of Ciao Torino, housing and diffuser', async ({ page }) => {
  const track = trackPage(page);
  await page.goto('index.html', { waitUntil: 'load' });
  const button = page.locator('#download-stl');
  // Wide bed: "Ciao Torino" stays in one piece (splitting has its own test, split.spec.ts).
  await page.locator('[data-tool="tech"]').click();
  await page.locator('input[name="tech-BED_W"]').fill('1000');
  await page.locator('[data-tool="text"]').click();
  await page.locator('input[name="text"]').fill('Ciao Torino');
  await page.locator('#open-request').click();
  await expect(button).toHaveAttribute('data-ready', 'ciao-torino-120mm-housing.stl');
  await expect(button).toHaveAttribute('data-parts', '1');
  await expect(button).toBeEnabled();
  await expect(button).toHaveText('Download STL');
  await inViewport(page, '#download-stl');
  await page.setViewportSize({ width: 390, height: 844 });
  await inViewport(page, '#download-stl');
  await page.setViewportSize({ width: 1280, height: 720 });

  // One archive with everything: housing, diffuser, mount heads and notes.
  const downloads: Download[] = [];
  page.on('download', (download) => {
    downloads.push(download);
  });
  await button.click();
  await expect.poll(() => downloads.length).toBe(1);
  expect(downloads[0]!.suggestedFilename()).toBe('ciao-torino-120mm.zip');
  const names = zipNames(await readFile((await downloads[0]!.path())!));
  expect(names).toEqual([
    'ciao-torino-120mm-housing.stl',
    'ciao-torino-120mm-diffuser.stl',
    ...MOUNT_FILES,
    'README.txt',
  ]);
  expect(await bytesOf(downloads[0]!)).toBeGreaterThan(10_000);
  expectClean(track.problems);
});

test('index: with the backdrop the download adds the plate as STL and the laser cut as SVG', async ({ page }) => {
  const track = trackPage(page);
  await page.goto('index.html', { waitUntil: 'load' });
  const button = page.locator('#download-stl');
  await page.locator('[data-tool="plate"]').click();
  await page.locator('input[name="plateShape"][value="rect"]').check({ force: true });
  await page.locator('input[name="plateMaterial"][value="wood"]').check({ force: true });
  await expect(page.locator('#plate-size')).toContainText('holes');
  await page.locator('#open-request').click();
  await expect(page.locator('#summary')).toContainText('Wood');
  await expect(button).toBeEnabled();

  const downloads: Download[] = [];
  page.on('download', (download) => {
    downloads.push(download);
  });
  await button.click();
  await expect.poll(() => downloads.length).toBe(1);
  expect(downloads[0]!.suggestedFilename()).toBe('ciao-120mm.zip');
  const bytes = await readFile((await downloads[0]!.path())!);
  expect(zipNames(bytes)).toEqual([
    'ciao-120mm-housing.stl',
    'ciao-120mm-diffuser.stl',
    'ciao-120mm-backdrop.stl',
    'ciao-120mm-backdrop.svg',
    ...MOUNT_FILES,
    'README.txt',
  ]);
  // Stored without compression: the laser SVG is readable inside the archive.
  const text = bytes.toString('latin1');
  expect(text).toContain('<svg');
  expect(text).toMatch(/width="[\d.]+mm"/);
  expectClean(track.problems);
});
