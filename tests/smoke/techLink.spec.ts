import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

test('Tech: the channel depth follows the strip, and a channel that is too shallow says so', async ({ page }) => {
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');
  await page.locator('[data-tool="tech"]').click();

  const stripW = page.locator('input[name="tech-STRIP_W"]');
  const channelW = page.locator('input[name="tech-CHANNEL_W"]');
  const channelD = page.locator('input[name="tech-CHANNEL_DEPTH"]');
  await expect(channelW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');

  // The strip stands on the wall: a narrower one makes a shallower channel (its width plus 3.2 mm of air
  // and diffuser). The width of the channel does not depend on the strip.
  await stripW.fill('5');
  await expect(channelD).toHaveValue('8.2');
  await expect(channelW).toHaveValue('10');

  // Touched by hand, the depth stops following.
  await channelD.fill('7');
  await stripW.fill('8');
  await expect(channelD).toHaveValue('7');
  await expect(stripW).toHaveValue('8');

  // Now the strip does not fit under the diffuser: the page says so instead of accepting it silently.
  await expect(page.locator('#preview-status')).toContainText('too shallow for the LED strip', { timeout: 60_000 });

  // Reset: everything goes back to the profile values and the warning disappears.
  await page.locator('#tech-reset').click();
  await expect(stripW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');
  await expect(page.locator('#preview-status')).not.toContainText('too shallow', { timeout: 60_000 });

  expectClean(track.problems);
});
