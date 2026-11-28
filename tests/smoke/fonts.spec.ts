import { expect, test } from '@playwright/test';
import { expectClean, trackPage } from './guard';

const NEW_FONTS = ['beon', 'pecita', 'compagnon-italic', 'primer-print', 'wire-one', 'comfortaa', 'poppins', 'kanit', 'playpen-arabic', 'varela-round', 'playpen-hebrew'];

test('fonts: the thumbnails use their own font and the new ones generate a sign', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');
  await page.locator('[data-tool="font"]').click();

  for (const id of NEW_FONTS) {
    const card = page.locator(`.font-card[data-font="${id}"]`);
    // The file has arrived and the thumbnail uses it: without it, the system font would show.
    await expect.poll(() => page.evaluate((family) => document.fonts.check(`20px "${family}"`), id)).toBe(true);
    const family = await card.locator('.font-sample').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(family).toContain(id);

    const before = await status.getAttribute('data-generation');
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => status.getAttribute('data-generation'), { timeout: 60_000 }).not.toBe(before);
    await expect(status).toContainText('LED');
  }
  expectClean(track.problems);
});

test('Cyrillic: a font without the letters says so, Comfortaa draws them', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');

  // Sacramento has no Cyrillic: neither an empty page nor "Could not build", but the invitation to change font.
  await page.locator('input[name="text"]').fill('Привет');
  await expect(status).toContainText('none of these letters');

  await page.locator('[data-tool="font"]').click();
  const card = page.locator('.font-card[data-font="comfortaa"]');
  // The thumbnail stays the Cyrillic sample, not the typed text.
  await expect(card.locator('.font-sample')).toHaveText('Привет');
  await card.click();
  await expect(status).toContainText('LED');
  await expect(status).not.toContainText('letters');

  // Mixed letters in a Latin-only font: the sign comes out with those that are there, and says so.
  await page.locator('.font-card[data-font="beon"]').click();
  await page.locator('input[name="text"]').fill('Ciao Привет');
  await expect(status).toContainText('lacks some of these letters');
  expectClean(track.problems);
});

test('Hindi: Poppins shapes the letters with harfbuzz, which arrives only when needed', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  const wasm: string[] = [];
  page.on('response', (response) => {
    if (/harfbuzz.*\.wasm/.test(response.url())) wasm.push(`${response.status()}`);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');

  // Sacramento has no Devanagari: it says so, and harfbuzz has not been downloaded.
  await page.locator('input[name="text"]').fill('नमस्ते');
  await expect(status).toContainText('none of these letters');
  expect(wasm).toEqual([]);

  await page.locator('[data-tool="font"]').click();
  const card = page.locator('.font-card[data-font="poppins"]');
  await expect(card.locator('.font-sample')).toHaveText('नमस्ते');
  await card.click();
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  expect(wasm).toEqual(['200']);

  // Hindi and Latin together, in the same font.
  await page.locator('input[name="text"]').fill('Ciao नमस्ते');
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  expectClean(track.problems);
});

test('Thai: Kanit places the marks with harfbuzz, and a font without Thai names it', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');

  // Sacramento has no Thai: it says so, and names the font that has it.
  await page.locator('input[name="text"]').fill('สวัสดี');
  await expect(status).toContainText('none of these letters');
  await expect(status).toContainText('Kanit has them all.');

  await page.locator('[data-tool="font"]').click();
  const card = page.locator('.font-card[data-font="kanit"]');
  await expect(card.locator('.font-sample')).toHaveText('สวัสดี');
  await expect(card.locator('.font-lacks')).toBeHidden();
  await expect(page.locator('.font-card[data-font="sacramento"] .font-lacks')).toHaveText('none of these letters');
  await card.click();
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');

  // Thai and Latin together, in the same font.
  await page.locator('input[name="text"]').fill('Ciao รัก');
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  expectClean(track.problems);
});

test('Turkish: a font without ğ says so on its card and leaves it out of the thumbnail', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');
  await page.locator('[data-tool="font"]').click();

  // "Ciao" is in every font: no card carries a note, and no font is set aside.
  await expect(page.locator('.font-lacks:visible')).toHaveCount(0);
  const away = page.locator('#fonts-away');
  await expect(away).toBeHidden();
  // Two groups: the Latin fonts, then the fonts of the other scripts.
  await expect(page.locator('#fonts-latin .font-card')).toHaveCount(9);
  await expect(page.locator('#fonts-scripts .font-card')).toHaveCount(8);
  await expect(page.locator('#fonts-scripts-title')).toHaveText('Other scripts');

  await page.locator('input[name="text"]').fill('ağaç');
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  const sacramento = page.locator('.font-card[data-font="sacramento"]');
  await expect(sacramento.locator('.font-sample')).toHaveText('ağaç');
  await expect(sacramento.locator('.font-lacks')).toBeHidden();

  // Wire One and Compagnon stop before ğ: they wait together in a closed row under the cards.
  await expect(away.locator('summary')).toHaveText('2 fonts without these letters');
  await expect(page.locator('.font-card[data-font="wire-one"]')).toBeHidden();
  await away.locator('summary').click();
  // The browser would draw the ğ in another font: the card leaves it out and says so.
  for (const id of ['wire-one', 'compagnon-italic']) {
    const card = page.locator(`.font-card[data-font="${id}"]`);
    await expect(card.locator('.font-lacks')).toHaveText('no ğ');
    await expect(card.locator('.font-sample')).toHaveText('aaç');
  }
  await expect(page.locator('.font-lacks:visible')).toHaveCount(2);

  // Still a choice: the sign comes out without the letter, and the note names a font that has it.
  await page.locator('.font-card[data-font="wire-one"]').click();
  await expect(status).toContainText('lacks some of these letters', { timeout: 60_000 });
  await expect(status).toContainText('Sacramento has them all.');
  // The chosen font comes back among the others; Compagnon stays aside.
  await expect(page.locator('#fonts-latin .font-card[data-font="wire-one"]')).toBeVisible();
  await expect(away.locator('summary')).toHaveText('1 font without these letters');

  // Back to a plain text: the notes go away.
  await page.locator('input[name="text"]').fill('Ciao');
  await expect(page.locator('.font-lacks:visible')).toHaveCount(0);
  await expect(away).toBeHidden();
  await expect(page.locator('#fonts-latin .font-card')).toHaveCount(9);
  expectClean(track.problems);
});

test('Arabic and Hebrew: right to left, in their fonts, and a font without them names one', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');
  const text = page.locator('input[name="text"]');
  // The field follows the direction of what is typed.
  await expect(text).toHaveAttribute('dir', 'auto');

  await text.fill('مرحبا');
  await expect(status).toContainText('none of these letters');
  await expect(status).toContainText('Playpen Sans Arabic has them all.');
  await page.locator('[data-tool="font"]').click();
  const arabic = page.locator('.font-card[data-font="playpen-arabic"]');
  await expect(arabic.locator('.font-sample')).toHaveText('مرحبا');
  await arabic.click();
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  // A number and a Latin word in the same line.
  await text.fill('مرحبا 2026 Ciao');
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');

  await text.fill('שלום');
  await expect(status).toContainText('none of these letters');
  await expect(status).toContainText('Varela Round has them all.');
  for (const id of ['varela-round', 'playpen-hebrew']) {
    const card = page.locator(`.font-card[data-font="${id}"]`);
    await expect(card.locator('.font-sample')).toHaveText('שלום');
    await expect(card.locator('.font-lacks')).toBeHidden();
    await card.click();
    await expect(status).toContainText('LED', { timeout: 60_000 });
    await expect(status).not.toContainText('letters');
  }
  expectClean(track.problems);
});

test('Greek: Comfortaa has it, its card shows the typed text, and a font without Greek names it', async ({ page }) => {
  test.setTimeout(240_000);
  const track = trackPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('index.html', { waitUntil: 'load' });
  const status = page.locator('#preview-status');
  await expect(status).toContainText('LED');
  await page.locator('[data-tool="font"]').click();
  const card = page.locator('.font-card[data-font="comfortaa"]');
  // With a Latin text the card keeps its sample, which says the font has another script.
  await expect(card.locator('.font-sample')).toHaveText('Привет');

  await page.locator('input[name="text"]').fill('Γειά σου');
  await expect(status).toContainText('none of these letters');
  await expect(status).toContainText('Comfortaa has them all.');
  // The font has the whole text: the card shows it, instead of the Cyrillic sample.
  await expect(card.locator('.font-sample')).toHaveText('Γειά σου');
  await expect(card.locator('.font-lacks')).toBeHidden();
  // A script font without Greek keeps its sample and says so.
  const kanit = page.locator('.font-card[data-font="kanit"]');
  await expect(kanit.locator('.font-sample')).toHaveText('สวัสดี');
  await expect(kanit.locator('.font-lacks')).toHaveText('none of these letters');
  // With a Greek text the choice is the few fonts that have it: the others are one closed row.
  await expect(page.locator('#fonts-away summary')).toHaveText(/^1\d fonts without these letters$/);
  await expect(kanit).toBeHidden();
  await expect(card).toBeVisible();

  await card.click();
  await expect(status).toContainText('LED', { timeout: 60_000 });
  await expect(status).not.toContainText('letters');
  expectClean(track.problems);
});
