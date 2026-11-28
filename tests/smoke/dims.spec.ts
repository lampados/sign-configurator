import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const) {
  test(`footprint at ${viewport.width}×${viewport.height}: arrows on the preview, summary and Size tool`, async ({ page }) => {
    const track = trackPage(page);
    await page.setViewportSize(viewport);
    await page.goto('index.html', { waitUntil: 'load' });
    await expect(page.locator('#preview-status')).toContainText('LED');

    // "Ciao" at 12 cm is almost 29 cm wide: the chosen size is the height of the letters.
    await expect(page.locator('#dim-w')).toHaveText(/^width 2[89](\.\d)? cm$/);
    await expect(page.locator('#dim-h')).toHaveText(/^height 12(\.\d)? cm$/);
    await expect(page.locator('#dims')).toBeVisible();

    // The arrows are as long as the sign looks, not as the preview: "Ciao" is more than twice as wide
    // as it is tall, and so are they. The measure of the height is written above its arrow.
    const arrows = async () =>
      page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const stage = box('.stage-wrap');
        return { w: box('.dim-w .dim-line').width, h: box('.dim-h .dim-line').height, stageH: stage.height, labelBottom: box('#dim-h').bottom, lineTop: box('.dim-h .dim-line').top };
      });
    await expect.poll(async () => (await arrows()).h).toBeGreaterThan(20);
    const drawn = await arrows();
    expect(drawn.w / drawn.h).toBeGreaterThan(1.8);
    expect(drawn.w / drawn.h).toBeLessThan(2.8);
    expect(drawn.h).toBeLessThan(drawn.stageH * 0.75);
    expect(drawn.labelBottom).toBeLessThanOrEqual(drawn.lineTop + 1);

    await page.locator('[data-tool="size"]').click();
    await expect(page.locator('#size-overall')).toHaveText(/^Whole sign: 2[89](\.\d)? × 12(\.\d)? cm$/);
    // The letter height is typed in centimetres, like every other size of the page.
    const height = page.locator('input[name="heightCm"]');
    await expect(height).toHaveValue('12');
    await expect(page.locator('input[name="heightMm"]')).toBeHidden();
    await height.fill('12.5');
    await height.dispatchEvent('change');
    await expect(page.locator('input[name="heightMm"]')).toHaveValue('125');
    await page.locator('[data-height-step="-10"]').click();
    await expect(height).toHaveValue('11.5');
    await height.fill('12');
    await height.dispatchEvent('change');
    await expect(page.locator('input[name="heightMm"]')).toHaveValue('120');
    await expect(page.locator('#size-overall')).toHaveText(/^Whole sign: 2[89](\.\d)? × 12(\.\d)? cm$/);

    await page.locator('#open-request').click();
    await expect(page.locator('#summary')).toContainText(/2[89](\.\d)? × 12(\.\d)? cm/);
    await expect(page.locator('#summary')).toContainText('Letter height');
    await expect(page.locator('#summary')).toContainText('12 cm');

    expectClean(track.problems);
  });
}
