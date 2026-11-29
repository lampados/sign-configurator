import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

const PIECES = [
  { id: '#download-arcs', label: 'A' },
  { id: '#download-corners', label: 'B' },
] as const;

test('bend-test: the STLs of parts A and B are not empty', async ({ page }) => {
  const track = trackPage(page);
  await page.goto('bend-test.html', { waitUntil: 'load' });
  await expect(page.locator('#download-arcs')).toBeEnabled();
  await expect(page.locator('#download-corners')).toBeEnabled();
  expect(track.wasmOk(), 'manifold.wasm not loaded').toBe(true);

  for (const piece of PIECES) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(piece.id).click(),
    ]);
    const path = await download.path();
    expect(path, `STL ${piece.label} without a file`).toBeTruthy();
    const bytes = readFileSync(path!);
    expect(bytes.length, `STL ${piece.label} vuoto`).toBeGreaterThan(84);
    const triangles = bytes.readUInt32LE(80);
    expect(triangles, `STL ${piece.label} without triangles`).toBeGreaterThan(0);
    expect(bytes.length).toBe(84 + triangles * 50);
  }

  expectClean(track.problems);
});

test('bend-test: with the strip on the wall only parts A and B are generated', async ({ page }) => {
  const track = trackPage(page);
  await page.goto('bend-test.html', { waitUntil: 'load' });
  await expect(page.locator('#download-arcs')).toBeEnabled();

  await page.locator('select[name="STRIP_MOUNT"]').selectOption('wall');
  await expect(page.locator('#report')).toContainText('wall');
  await expect(page.locator('#download-arcs')).toBeEnabled();
  await expect(page.locator('#download-corners')).toBeEnabled();
  await expect(page.locator('#download-bank')).toBeDisabled();
  await expect(page.locator('#download-joints')).toBeDisabled();
  await expect(page.locator('#report')).not.toHaveClass(/error/);
  // The channel is proposed for the standing strip: deeper than the strip is wide.
  const depth = Number(await page.locator('input[name="CHANNEL_DEPTH"]').inputValue());
  const stripW = Number(await page.locator('input[name="STRIP_W"]').inputValue());
  expect(depth).toBeGreaterThan(stripW);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download-arcs').click()]);
  expect(download.suggestedFilename()).toContain('_wall_');

  // The rail that holds the foot of the strip is on, and can be switched off.
  await expect(page.locator('#report')).toContainText(/Binario: \d+ denti/);
  // The strip leans on its wedge, under the catches.
  await expect(page.locator('#report')).toContainText(/Striscia inclinata di 12°.* ganci, tenuta 0[.,]\d+ mm/);
  // Proposed low enough for the strip of the page: no warning about covered LEDs.
  await expect(page.locator('#report')).not.toContainText('cover the LEDs');
  const withRail = readFileSync((await download.path())!).readUInt32LE(80);
  await page.locator('input[name="RAIL_H"]').fill('0');
  await page.locator('#controls button[type="submit"]').click();
  await expect(page.locator('#report')).toContainText('Binario: nessuno');
  await expect(page.locator('#report')).not.toHaveClass(/error/);
  const [plain] = await Promise.all([page.waitForEvent('download'), page.locator('#download-arcs').click()]);
  expect(readFileSync((await plain.path())!).readUInt32LE(80)).toBeLessThan(withRail);

  // The wall mount comes with its diffuser, a second STL: a plain plate.
  await expect(page.locator('#report')).toContainText(/Diffusore A \(archi\): NoError · \d+ triangoli\n/);
  await expect(page.locator('#download-diffuser-arcs')).toBeEnabled();
  await expect(page.locator('#download-diffuser-corners')).toBeEnabled();
  const [diffuser] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-diffuser-arcs').click(),
  ]);
  expect(diffuser.suggestedFilename()).toContain('_wall-diffuser_');
  const bytes = readFileSync((await diffuser.path())!);
  expect(bytes.readUInt32LE(80)).toBeGreaterThan(0);

  await page.locator('select[name="STRIP_MOUNT"]').selectOption('floor');
  await expect(page.locator('#download-bank')).toBeEnabled();
  await expect(page.locator('#download-diffuser-arcs')).toBeDisabled();

  expectClean(track.problems);
});
