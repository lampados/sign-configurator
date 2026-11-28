import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

/** Width of the whole sign in cm, from "Whole sign: 18.6 × 12.9 cm". */
const widthOf = (text: string | null): number => Number(/([\d.]+) ×/.exec(text ?? '')?.[1] ?? Number.NaN);

test('letter spacing: joined fonts only tighten, the others go both ways, and the design keeps it', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');
  const spacing = page.locator('input[name="tracking"]');
  const wider = page.locator('[data-tracking-step="1"]');
  const tighter = page.locator('[data-tracking-step="-1"]');
  const overall = page.locator('#size-overall');
  const generation = () => status.getAttribute('data-generation');

  // Sacramento joins its letters: no wider spacing, and the page says why.
  await expect(spacing).toHaveValue('0');
  await expect(page.locator('#tracking-note')).toBeVisible();
  await expect(wider).toBeDisabled();
  await expect(tighter).toBeEnabled();
  const joinedWidth = widthOf(await overall.textContent());
  let before = await generation();
  await tighter.click();
  await tighter.click();
  await expect(spacing).toHaveValue('-2');
  await expect.poll(generation, { timeout: 60_000 }).not.toBe(before);
  await expect(status).toContainText('LED');
  expect(widthOf(await overall.textContent())).toBeLessThan(joinedWidth);
  // A value typed beyond the limit comes back inside it.
  await spacing.fill('15');
  await spacing.dispatchEvent('change');
  await expect(spacing).toHaveValue('0');

  // Comfortaa does not join: both ways, and the note goes away.
  await page.locator('[data-tool="font"]').click();
  before = await generation();
  await page.locator('.font-card[data-font="comfortaa"]').click();
  await expect.poll(generation, { timeout: 60_000 }).not.toBe(before);
  await expect(page.locator('#tracking-note')).toBeHidden();
  await expect(wider).toBeEnabled();
  const plainWidth = widthOf(await overall.textContent());
  before = await generation();
  for (let k = 0; k < 5; k++) await wider.click();
  await expect(spacing).toHaveValue('5');
  await expect.poll(generation, { timeout: 60_000 }).not.toBe(before);
  // "Ciao" at 12 cm: three gaps of 5 % of the height, 1.8 cm in all.
  await expect.poll(async () => widthOf(await overall.textContent())).toBeCloseTo(plainWidth + 1.8, 0);

  // The Order summary says it.
  await page.locator('#open-request').click();
  await expect(page.locator('#summary')).toContainText('Letter spacing');
  await expect(page.locator('#summary')).toContainText('+5 %');

  // The design keeps it across a reload.
  await page.reload({ waitUntil: 'load' });
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(spacing).toHaveValue('5');

  // Back to a joined font: the wider spacing is dropped.
  await page.locator('[data-tool="font"]').click();
  await page.locator('.font-card[data-font="sacramento"]').click();
  await expect(spacing).toHaveValue('0');
  await expect(status).toContainText('LED', { timeout: 60_000 });
  expectClean(track.problems);
});
