import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer, request as proxyRequest } from 'node:http';

const clipByFile = (page, name) => page.locator(`.clip:has(video[poster$="/${name}.jpg"])`);

test.beforeEach(async ({ page }) => {
  page.runtimeErrors = [];
  page.on('pageerror', error => page.runtimeErrors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  expect(await page.evaluate(() => document.hidden)).toBe(false);
  await expect(page.locator('.clip-preview')).toHaveCount(22);
});

test.afterEach(async ({ page }) => { expect(page.runtimeErrors).toEqual([]); });

test('label toggle shows stable group numbers and video filenames', async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => Number(new URL(location.href).searchParams.get('random'));
  });
  await page.goto('/?random=0.99', { waitUntil: 'domcontentloaded' });
  const headings = page.locator('.group h2');
  const toggleLabels = page.locator('#toggle-labels');
  await expect(headings).toHaveText(Array(4).fill('Группа'), { useInnerText: true });
  await expect(page.locator('.clip-label:visible')).toHaveCount(0);
  await expect(toggleLabels).toHaveText('Показать подписи');
  await toggleLabels.click();
  await expect(headings).toHaveText(['Группа 01', 'Группа 02', 'Группа 03', 'Группа 04'], { useInnerText: true });
  await page.goto('/?random=0', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.clip-label:visible')).toHaveCount(0);
  await toggleLabels.click();
  await expect(headings).toHaveText(['Группа 02', 'Группа 03', 'Группа 04', 'Группа 01'], { useInnerText: true });
  for (const [number, filename, count] of [['01', '47_fg_1', 8], ['02', '28_fg_4', 5], ['03', '51_fg_1', 4], ['04', '26_dg_2', 5]]) {
    const group = page.getByRole('region', { name: `Группа ${number}`, exact: true });
    await expect(clipByFile(group, filename)).toBeVisible();
    const filenames = await group.locator('video').evaluateAll(videos => videos.map(video => video.getAttribute('poster').split('/').pop().replace(/\.jpg$/, '')));
    expect(filenames).toHaveLength(count);
    await expect(group.locator('.clip-label:visible')).toHaveText(filenames);
  }
  await expect(page.locator('.clip video[poster]:is([poster*="/23_"], [poster*="/54_"], [poster*="/2_"], [poster*="/4_"])')).toHaveCount(0);
  await page.locator('.emotion[data-emotion="fear"]').click();
  await page.locator('.slot').first().click();
  await expect(page.locator('.emotion-location:visible')).toHaveText('Страх · группа 02');
  await expect(toggleLabels).toHaveText('Скрыть подписи');
  await toggleLabels.click();
  await expect(headings).toHaveText(Array(4).fill('Группа'), { useInnerText: true });
  await expect(page.locator('.clip-label:visible')).toHaveCount(0);
  await expect(page.locator('.emotion-location:visible')).toHaveText('Страх');
});

test('selection, replacement, swapping, completion and reset', async ({ page }) => {
  const slots = page.locator('.slot');
  await page.locator('.emotion[data-emotion="fear"]').click();
  await slots.nth(0).click();
  await page.locator('.emotion[data-emotion="love"]').click();
  await slots.nth(1).click();
  await slots.nth(0).click();
  await slots.nth(1).click();
  await expect(slots.nth(0)).toHaveAttribute('data-emotion', 'love');
  await expect(slots.nth(1)).toHaveAttribute('data-emotion', 'fear');
  await page.locator('.emotion[data-emotion="calm"]').click();
  await slots.nth(0).click();
  await expect(page.locator('.emotion[data-emotion="love"]')).toBeVisible();
  await page.locator('.emotion[data-emotion="love"]').click();
  await slots.nth(2).click();
  await page.locator('.emotion[data-emotion="arousal"]').click();
  await slots.nth(3).click();
  await expect(page.locator('#progress')).toHaveText('Все варианты распределены');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#progress')).toHaveText('Распределено 0 из 4');
  await page.locator('.emotion[data-emotion="fear"]').click();
  await slots.nth(0).click();
  await page.locator('#reset').click();
  await expect(page.locator('.slot.assigned')).toHaveCount(0);
  await expect(page.locator('.emotion:visible')).toHaveCount(4);
});

test('pointer drag, outside release, Escape and interruption', async ({ page }) => {
  const source = page.locator('.emotion[data-emotion="fear"]');
  const target = page.locator('.slot').first();
  await source.dragTo(target);
  await expect(target).toHaveAttribute('data-emotion', 'fear');
  await page.locator('.emotion[data-emotion="love"]').dragTo(page.locator('h1'));
  await expect(page.locator('.slot.assigned')).toHaveCount(1);
  const box = await page.locator('.emotion[data-emotion="love"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x, box.y - 30, { steps: 4 });
  await expect(page.locator('.drag-ghost')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.drag-ghost')).toHaveCount(0);
  await expect(page.locator('.slot.assigned')).toHaveCount(1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x, box.y - 30, { steps: 4 });
  await page.dispatchEvent('body', 'pointercancel', { pointerId: 1 });
  await page.mouse.up();
  await expect(page.locator('.drag-ghost')).toHaveCount(0);
  await expect(page.locator('.slot.assigned')).toHaveCount(1);
});

test('proximity grows a card and moves neighbours without moving the slot', async ({ page }) => {
  const group = page.locator('.group').filter({ has: page.locator('.clip:nth-child(8)') });
  const slot = group.locator('.slot');
  const before = await slot.boundingBox();
  const card = group.locator('.clip').nth(1);
  const box = await card.boundingBox();
  const neighbour = group.locator('.clip').first();
  const initial = await neighbour.getAttribute('style');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(card).toHaveAttribute('data-active', 'true');
  await expect.poll(async () => (await card.boundingBox()).width).toBeGreaterThan(box.width * 1.5);
  await expect.poll(() => neighbour.getAttribute('style')).not.toBe(initial);
  expect((await slot.boundingBox()).y).toBe(before.y);
  await page.mouse.move(5, 5);
  await expect(card).toHaveAttribute('data-active', 'false');
});

test('all cards can be inspected with keyboard and pause remains authoritative', async ({ page }) => {
  for (const card of await page.locator('.clip-preview').all()) {
    await card.focus();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
  }
  await page.locator('#playback').click();
  await expect(page.locator('#playback')).toHaveText('Включить видео');
  await page.locator('.slot').last().scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('video').evaluateAll(videos => videos.every(video => video.paused))).toBe(true);
});

test('responsive widths, target sizes, text zoom and accessibility', async ({ page }) => {
  await page.locator('#playback').click();
  for (const width of [280, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), { message: `No horizontal overflow at ${width}px` }).toBe(true).catch(async error => {
      console.log(await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, outside: Array.from(document.querySelectorAll('body *')).filter(node => { const r = node.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }).map(node => ({ tag: node.tagName, class: String(node.className), rect: node.getBoundingClientRect().toJSON() })).slice(0, 8) })));
      throw error;
    });
    const slots = await page.locator('.slot').evaluateAll(nodes => nodes.map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
    expect(slots.every(slot => slot.width >= 44 && slot.height >= 44)).toBe(true);
    if (width < 720) expect(await page.locator('.answer-tray').evaluate(node => getComputedStyle(node).position)).toBe('fixed');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.documentElement.style.fontSize = '125%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => document.documentElement.style.fontSize = '');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('reduced motion starts paused and supports explicit inspection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#playback')).toHaveText('Включить видео');
  expect(await page.locator('video').evaluateAll(videos => videos.every(video => video.paused))).toBe(true);
  const card = page.locator('#clip-1-1 .clip-preview');
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(card).toHaveAttribute('aria-pressed', 'false');
});

test('mobile tap, fixed tray and touch transfer', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  const card = page.locator('#clip-1-2 .clip-preview');
  await card.tap();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await page.touchscreen.tap(8, 8);
  await expect(card).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.emotion[data-emotion="fear"]').tap();
  await page.locator('.slot').first().tap();
  await expect(page.locator('.slot').first()).toHaveAttribute('data-emotion', 'fear');
  await page.locator('.slot').last().scrollIntoViewIfNeeded();
  await page.locator('.emotion[data-emotion="love"]').tap();
  await page.locator('.slot').last().tap();
  await expect(page.locator('.slot').last()).toHaveAttribute('data-emotion', 'love');
  await context.close();
});

test('each original clip reveals its own related group without moving slots', async ({ page }) => {
  const panel = page.locator('#related-videos');
  await expect(panel).toBeHidden();
  await expect(page.locator('.gallery .clip')).toHaveCount(22);
  const before = await page.locator('.slot').first().boundingBox();
  for (const [name, count] of [['21_fg_2', 3], ['8_fg_1', 4], ['1_fg_4', 5]]) {
    const source = clipByFile(page, name).locator('.clip-preview');
    await source.focus();
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    await expect(panel).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.related-clip')).toHaveCount(count);
    const posters = await panel.locator('video').evaluateAll(videos => videos.map(video => video.getAttribute('poster').split('/').at(-1)));
    expect(posters.every(poster => poster.startsWith(`${name.split('_')[0]}_`) && poster !== `${name}.jpg`)).toBe(true);
    await expect(source).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.gallery .clip')).toHaveCount(22);
    expect((await page.locator('.slot').first().boundingBox()).y).toBe(before.y);
    await expect(panel.locator('.clip-preview').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(source).toBeFocused();
    await expect(page.locator('video')).toHaveCount(22);
  }
  const previous = clipByFile(page, '1_fg_4');
  await previous.locator('.clip-preview').focus();
  await page.keyboard.press('Space');
  await expect(panel).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).include('#related-videos').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await clipByFile(page, '18_fg_1').locator('.clip-preview').focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('.related-clip')).toHaveCount(3);
  await expect(previous.locator('.clip-preview')).toHaveAttribute('aria-expanded', 'false');
  await expect(previous).toHaveAttribute('data-active', 'false');
});

test('hover only enlarges while clicks open, switch and dismiss related groups', async ({ page }) => {
  // Keep group 01 on the left so its popover opens away from the first card.
  await page.addInitScript(() => { Math.random = () => 0.99; });
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#toggle-labels').click();
  const source = page.locator('#clip-1-2 .clip-preview');
  const panel = page.locator('#related-videos');
  await source.hover();
  await expect(page.locator('#clip-1-2')).toHaveAttribute('data-active', 'true');
  await expect(panel).toBeHidden();
  await expect(source).toHaveAttribute('aria-expanded', 'false');
  await source.click();
  await expect(panel.locator('.related-clip').first()).toBeVisible();
  await page.locator('#clip-1-1 .clip-preview').hover();
  await page.waitForTimeout(350);
  await expect(page.locator('#clip-1-1')).toHaveAttribute('data-active', 'true');
  await expect(panel).toBeVisible();
  const sourceName = await source.locator('.clip-label').textContent();
  await expect(panel.locator('.related-caption')).toContainText(sourceName);
  await expect(page.locator('#related-videos:visible')).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect(panel).toBeVisible();
  const other = page.locator('#clip-4-2 .clip-preview');
  await other.click();
  await expect(panel.locator('.related-caption')).toContainText('группа 04');
  const relatedNames = await panel.locator('video').evaluateAll(videos => videos.map(video => video.getAttribute('poster').split('/').pop().replace(/\.jpg$/, '')));
  await expect(panel.locator('.clip-label:visible')).toHaveText(relatedNames);
  await expect(source).toHaveAttribute('aria-expanded', 'false');
  await other.click();
  await expect(panel).toBeHidden();
  await source.click();
  await expect(panel).toBeVisible();
  await page.locator('h1').click();
  await expect(panel).toBeHidden();
  await expect(page.locator('video')).toHaveCount(22);
});

test('related groups stay inside the mobile viewport and respect video pause', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  await page.locator('#playback').tap();
  for (const width of [280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const source = clipByFile(page, '1_fg_4').locator('.clip-preview');
    await source.evaluate(button => button.scrollIntoView({ block: 'center' }));
    await source.tap();
    const panel = page.locator('#related-videos');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.related-clip')).toHaveCount(5);
    await expect(panel.locator('.optional-label:visible')).toHaveCount(0);
    const box = await panel.boundingBox();
    const tray = await page.locator('.answer-tray').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(tray.y);
    expect(await panel.locator('video').evaluateAll(videos => videos.every(video => video.paused))).toBe(true);
    await panel.locator('.clip-preview').last().focus();
    await expect(panel.locator('.related-close')).toBeInViewport();
    const close = await panel.locator('.related-close').boundingBox();
    await page.touchscreen.tap(close.x + close.width / 2, close.y + close.height / 2);
    await expect(panel).toBeHidden();
  }
  await context.close();
});

test('media loads as silent looping video and errors offer retry', async ({ page, browserName, playwright }) => {
  test.setTimeout(90000);
  await page.close();
  // Isolate the native decoder pool from media pipelines used by earlier cases.
  const browser = await playwright[browserName].launch(browserName === 'webkit'
    ? { env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/proxy/i.test(key))) }
    : {});
  const mediaPage = await browser.newPage();
  const mediaErrors = [];
  mediaPage.on('pageerror', error => mediaErrors.push(error.message));
  await mediaPage.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  await mediaPage.bringToFront();
  const video = mediaPage.locator('video').first();
  await expect.poll(() => video.evaluate(node => node.readyState), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  expect(await video.evaluate(node => node.muted && node.loop && node.hasAttribute('playsinline') && Number.isFinite(node.duration) && node.duration > 0)).toBe(true);
  await mediaPage.close();
  const context = await browser.newContext();
  const broken = await context.newPage();
  broken.on('pageerror', error => mediaErrors.push(error.message));
  let unavailable = true;
  // A real HTTP failure also exercises WebKit's native media network stack.
  const proxy = createServer((incoming, response) => {
    if (unavailable && incoming.url.startsWith('/pedfe/') && incoming.url.endsWith('.mp4')) {
      response.writeHead(503, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    const upstream = proxyRequest({ hostname: '127.0.0.1', port: 4173, path: incoming.url, headers: incoming.headers }, result => {
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    });
    upstream.on('error', () => response.destroy());
    incoming.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    await broken.goto(`http://127.0.0.1:${proxy.address().port}`, { waitUntil: 'domcontentloaded' });
    await broken.bringToFront();
    expect(await broken.evaluate(() => document.hidden)).toBe(false);
    const card = broken.locator('#clip-1-1');
    const retry = card.locator('.clip-retry');
    await expect(retry).toBeVisible();
    unavailable = false;
    await card.locator('.clip-preview').focus();
    await retry.click();
    await expect.poll(() => card.locator('video').evaluate(node => node.readyState), { timeout: 20000 }).toBeGreaterThanOrEqual(2);
  } finally {
    await context.close();
    await browser.close();
    proxy.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
  }
  expect(mediaErrors).toEqual([]);
});

test('touch drag and automatic edge scrolling', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Touch movement injection uses Chromium CDP; tap parity is tested in every engine.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  const slot = page.locator('.slot').first();
  await slot.scrollIntoViewIfNeeded();
  const source = await page.locator('.emotion[data-emotion="fear"]').boundingBox();
  const target = await slot.boundingBox();
  const session = await context.newCDPSession(page);
  const point = (x, y) => ({ x, y, id: 1, force: 1 });
  const startX = source.x + source.width / 2;
  const startY = source.y + source.height / 2;
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(startX, startY)] });
  for (let step = 1; step <= 8; step++) {
    const t = step / 8;
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(startX + (target.x + target.width / 2 - startX) * t, startY + (target.y + target.height / 2 - startY) * t)] });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(slot).toHaveAttribute('data-emotion', 'fear');
  const next = await page.locator('.emotion[data-emotion="love"]').boundingBox();
  const before = await page.evaluate(() => scrollY);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(next.x + next.width / 2, next.y + next.height / 2)] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(195, 836)] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
  await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect(page.locator('.drag-ghost')).toHaveCount(0);
  await expect(page.locator('.slot.assigned')).toHaveCount(1);
  await context.close();
});
