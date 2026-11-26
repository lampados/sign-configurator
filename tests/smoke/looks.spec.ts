import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

test('wall and scale reference: one tap each, remembered at the next visit, out of the order', async ({ page }) => {
  const track = trackPage(page);
  await page.goto('index.html', { waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');

  const wall = page.locator('#wall-cycle');
  const scale = page.locator('#scale-cycle');
  await expect(wall).toHaveAttribute('data-wall', 'plain');
  await expect(scale).toHaveAttribute('data-scale', 'none');
  await expect(scale).toHaveAttribute('aria-pressed', 'false');

  await wall.click();
  await expect(wall).toHaveAttribute('data-wall', 'plaster');
  await expect(wall).toHaveAttribute('aria-label', /White plaster/);
  // White plaster in daylight is the only wall that turns the texts over the preview dark.
  await expect(page.locator('#stage')).toHaveAttribute('data-tone', 'dark');
  await page.locator('input[name="mode"][value="spenta"]').check({ force: true });
  await expect(page.locator('#stage')).toHaveAttribute('data-tone', 'light');

  await scale.click();
  await expect(scale).toHaveAttribute('data-scale', 'banana');
  await expect(scale).toHaveAttribute('aria-pressed', 'true');
  await scale.click();
  await expect(scale).toHaveAttribute('data-scale', 'hand');

  // Looks of the preview only: the shared link does not carry them.
  expect(await page.evaluate(() => window.location.hash)).not.toMatch(/plaster|hand/);

  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');
  await expect(page.locator('#wall-cycle')).toHaveAttribute('data-wall', 'plaster');
  await expect(page.locator('#scale-cycle')).toHaveAttribute('data-scale', 'hand');

  await page.locator('#scale-cycle').click();
  await expect(page.locator('#scale-cycle')).toHaveAttribute('data-scale', 'none');
  await expect(page.locator('#scale-cycle')).toHaveAttribute('aria-pressed', 'false');
  expectClean(track.problems);
});
