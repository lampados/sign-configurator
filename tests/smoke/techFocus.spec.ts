import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

test('Tech: pointing at a parameter highlights its element in the preview', async ({ page }) => {
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  await expect(page.locator('#preview-status')).toContainText('LED');
  await page.locator('[data-tool="tech"]').click();
  const stage = page.locator('#stage');

  // Mouse over a field: the preview points at its element, and lets go when the mouse leaves.
  const channelW = page.locator('input[name="tech-CHANNEL_W"]');
  await channelW.scrollIntoViewIfNeeded();
  await channelW.hover();
  await expect(stage).toHaveAttribute('data-focus', 'channelWidth');
  await page.locator('input[name="tech-CHANNEL_DEPTH"]').hover();
  await expect(stage).toHaveAttribute('data-focus', 'channelDepth');
  await page.locator('input[name="tech-FLOOR"]').hover();
  await expect(stage).toHaveAttribute('data-focus', 'floor');
  await page.locator('input[name="tech-BED_W"]').hover();
  await expect(stage).toHaveAttribute('data-focus', 'cuts');
  await page.mouse.move(300, 300);
  await expect(stage).toHaveAttribute('data-focus', '');

  // Focus in a field does the same (a tap, on a phone).
  await page.locator('input[name="wallMm"]').focus();
  await expect(stage).toHaveAttribute('data-focus', 'housing');

  // The "LED strip" group points at nothing.
  await page.locator('select[name="tech-STRIP_ID"]').focus();
  await expect(stage).toHaveAttribute('data-focus', '');
  await page.locator('select[name="tech-STRIP_V"]').hover();
  await expect(stage).toHaveAttribute('data-focus', '');

  // The fields of the round holes and of the old slot are gone; the connector has its two measurements.
  for (const gone of ['WIRE_SLOT_W', 'SLOT_LIP_CHAMFER', 'WIRE_HOLE_D', 'PATH_HOLE_D', 'PATH_HOLE_PITCH']) {
    await expect(page.locator(`input[name="tech-${gone}"]`)).toHaveCount(0);
  }
  await expect(page.locator('input[name="tech-CONNECTOR_L"]')).toHaveValue('16');
  await expect(page.locator('input[name="tech-CONNECTOR_W"]')).toHaveValue('6');
  // The connector is the 3-pin clip: its measurements are set, not asked.
  for (const fixed of ['CONNECTOR_L', 'CONNECTOR_W', 'WIRE_SLOT_L']) await expect(page.locator(`input[name="tech-${fixed}"]`)).toBeHidden();
  await expect(page.locator('fieldset.tech-group', { hasText: 'Connectors' })).toBeHidden();

  // The measurements of the chamfer appear only with a chamfered edge.
  const chamfer = page.locator('input[name="tech-CHAMFER_SIZE"]');
  await expect(chamfer).toBeHidden();
  await page.locator('select[name="tech-EDGE_PROFILE"]').selectOption('outer');
  await expect(chamfer).toBeVisible();
  await expect(page.locator('input[name="tech-LAYER_STEP"]')).toBeVisible();
  await page.locator('select[name="tech-EDGE_PROFILE"]').selectOption('square');
  await expect(chamfer).toBeHidden();

  expectClean(track.problems);
});
