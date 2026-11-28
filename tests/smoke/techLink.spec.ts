import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

test('Tech: the channel depth follows the strip, and a channel that is too shallow says so', async ({ page }) => {
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');
  await page.locator('[data-tool="tech"]').click();

  const strip = page.locator('select[name="tech-STRIP_ID"]');
  const stripW = page.locator('input[name="tech-STRIP_W"]');
  const channelW = page.locator('input[name="tech-CHANNEL_W"]');
  const channelD = page.locator('input[name="tech-CHANNEL_DEPTH"]');
  await expect(channelW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');

  // The strip stands on the wall: a narrower one makes a shallower channel (its width plus 3.2 mm of air
  // and diffuser). The width of the channel does not depend on the strip.
  await strip.selectOption('cob-5mm');
  await expect(stripW).toHaveValue('5');
  await expect(channelD).toHaveValue('8.2');
  await expect(channelW).toHaveValue('10');

  // Back to a 10 mm strip: the depth follows again. Then a depth typed by hand is taken as it is,
  // even when it is less than the strip needs.
  await strip.selectOption('ws2812b-60');
  await expect(stripW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');
  await channelD.fill('7');
  await expect(channelD).toHaveValue('7');

  // Now the strip does not fit under the diffuser: the page says so instead of accepting it silently.
  await expect(page.locator('#preview-status')).toContainText('too shallow for the LED strip', { timeout: 60_000 });

  // Reset: everything goes back to the profile values and the warning disappears.
  await page.locator('#tech-reset').click();
  await expect(stripW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');
  await expect(page.locator('#preview-status')).not.toContainText('too shallow', { timeout: 60_000 });

  expectClean(track.problems);
});
