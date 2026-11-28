import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

test('Tech: the strip menu rewrites the measurements', async ({ page }) => {
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');
  await page.locator('[data-tool="tech"]').click();

  const strip = page.locator('select[name="tech-STRIP_ID"]');
  const stripW = page.locator('input[name="tech-STRIP_W"]');
  const stripT = page.locator('input[name="tech-STRIP_T"]');
  const channelW = page.locator('input[name="tech-CHANNEL_W"]');
  const channelD = page.locator('input[name="tech-CHANNEL_DEPTH"]');
  const density = page.locator('select[name="tech-LED_PER_M"]');

  // The model is the first entry of the group, with the drawing of the strip right below.
  const group = page.locator('fieldset.tech-group', { has: strip });
  await expect(group.locator('input, select').first()).toHaveAttribute('name', 'tech-STRIP_ID');
  const figure = page.locator('#strip-figure svg');
  await expect(figure).toBeVisible();

  // The measurements of the strip come from the model: they are not fields to fill in, and no field
  // shows the name it has in the code.
  await expect(stripW).toBeHidden();
  await expect(stripT).toBeHidden();
  await expect(page.locator('.pane[data-pane="tech"] .tech-field small')).toHaveCount(0);

  // Nothing is left of the hinges: the strip stands on the channel wall and bends on its own.
  await expect(page.locator('input[name="tech-HINGE_PITCH"]')).toHaveCount(0);
  await expect(page.locator('input[name="tech-HINGE_MAX_DEG"]')).toHaveCount(0);

  // The 5 mm COB: a lower sign (the strip on its edge plus 3.2 mm), the same 10 mm channel, 160 LED/m
  // off the scale → the default stays.
  await strip.selectOption('cob-5mm');
  await expect(stripW).toHaveValue('5');
  await expect(stripT).toHaveValue('2');
  await expect(channelW).toHaveValue('10');
  await expect(channelD).toHaveValue('8.2');
  await expect(figure.locator('[data-led]')).toHaveCount(11);
  await expect(figure).toContainText('stands on the channel wall');

  // A normal WS2812B: 10 × 2, 60 LED/m. No strip says it is cut on bends any more.
  await strip.selectOption('ws2812b-60');
  await expect(stripW).toHaveValue('10');
  await expect(channelW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');
  await expect(density).toHaveValue('60');
  await expect(strip.locator('option[value="ws2812b-60"]')).not.toContainText('cut over');
  await expect(figure.locator('[data-led]')).toHaveCount(4);

  // On a cursive the strip is cut only where a piece ends: the summary counts the pieces and the time.
  const status = page.locator('#preview-status');
  await expect.poll(async () => Number(await status.getAttribute('data-pieces')), { timeout: 90_000 }).toBeGreaterThan(0);
  const pieces = Number(await status.getAttribute('data-pieces'));
  expect(pieces).toBeLessThan(12);
  await page.locator('#open-request').click();
  await expect(page.locator('#summary')).toContainText(`${pieces} strip piece`);
  await expect(page.locator('#summary')).toContainText('Assembly');
  await page.locator('[data-tool="tech"]').click();

  await page.locator('#tech-reset').click();
  await expect(strip).toHaveValue('ws2812b-144');
  await expect(stripW).toHaveValue('10');
  await expect(channelD).toHaveValue('13.2');

  expectClean(track.problems);
});
