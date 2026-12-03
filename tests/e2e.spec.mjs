import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const tinyImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function accessibilityInsightsScan(page, testInfo) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  await testInfo.attach('accessibility-insights-automated-checks', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json',
  });
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.app-shell')).toBeVisible();
});

test('desktop layout fills viewport and keeps composer action visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.entries-panel')).toBeVisible();
  await expect(page.locator('.composer-panel')).toBeVisible();
  await expect(page.getByText(/^v1\.6\.1$/)).toBeVisible();
  const entries = await page.locator('.entries-panel').boundingBox();
  const composer = await page.locator('.composer-panel').boundingBox();
  const send = await page.getByRole('button', { name: 'Send entry' }).boundingBox();
  expect(entries.x).toBeLessThan(composer.x);
  expect(send.y + send.height).toBeLessThanOrEqual(900);
});

test('composer collapses horizontally and restores', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await page.locator('.entries-panel').boundingBox();
  await page.getByRole('button', { name: 'Collapse composer' }).click();
  await expect(page.locator('.composer-panel')).toHaveClass(/is-collapsed/);
  await page.waitForTimeout(400);
  const after = await page.locator('.entries-panel').boundingBox();
  expect(after.width).toBeGreaterThan(before.width);
  await page.getByRole('button', { name: 'Expand composer' }).click();
  await expect(page.locator('.composer-panel')).not.toHaveClass(/is-collapsed/);
});

test('creates, copies rich text with an image, and deletes an entry', async ({ page, context }) => {
  await page.evaluate(() => {
    const stored = { items: [] };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      write: async (items) => { stored.items = items; },
      read: async () => stored.items,
      readText: async () => (stored.items[0] ? stored.items[0].getType('text/plain').then((blob) => blob.text()) : ''),
    } });
    window.ClipboardItem = class ClipboardItem {
      constructor(items) { this.items = items; this.types = Object.keys(items); }
      getType(type) { return Promise.resolve(this.items[type]); }
    };
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const marker = `QA-${Date.now()}`;
  const editor = page.locator('.rich-editor');
  await editor.fill(marker);
  await page.evaluate(({ marker: value, image }) => {
    const target = document.querySelector('.rich-editor');
    target.innerHTML = `<p><strong>${value}</strong></p><p><img alt="Test pixel" src="${image}"></p>`;
    target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
  }, { marker, image: tinyImage });
  await page.getByRole('button', { name: 'Send entry' }).click();
  const card = page.locator('.entry-card', { hasText: marker });
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toBeVisible();
  await card.getByRole('button', { name: 'Copy entry' }).click();
  const clipboard = await page.evaluate(async () => ({
    text: await navigator.clipboard.readText(),
    types: (await navigator.clipboard.read())[0]?.types || [],
  }));
  expect(clipboard.text).toContain(marker);
  expect(clipboard.types).toContain('text/html');
  await card.getByRole('button', { name: 'Delete entry' }).click();
  await expect(card).toHaveCount(0);
});

test('mobile layout remains usable without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Send entry' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test('Accessibility Insights automated checks find no WCAG A/AA violations', async ({ page }, testInfo) => {
  await accessibilityInsightsScan(page, testInfo);
  await page.getByRole('button', { name: 'Collapse composer' }).click();
  await accessibilityInsightsScan(page, testInfo);
});

test('accessibility: User guide dialog and focus return', async ({ page }, testInfo) => {
  const guide = page.getByRole('button', { name: /guide/i }).first();
  await guide.click();
  await expect(page.getByRole('dialog', { name: 'User guide' })).toBeVisible();
  await accessibilityInsightsScan(page, testInfo);
  await page.keyboard.press('Escape');
  await expect(guide).toBeFocused();
});

test('Accessibility Insights tab-stop check has logical focus order and no traps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  const names = [];
  for (let index = 0; index < 200; index += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim() || document.activeElement?.className);
    names.push(name);
    if (names.includes('Collapse composer') && names.includes('Rich text editor') && names.includes('Bold')) break;
  }
  expect(names[0]).toContain('Skip to saved entries');
  expect(names).toContain('Collapse composer');
  expect(names).toContain('Rich text editor');
  expect(names).toContain('Bold');
  await expect(page.getByRole('button', { name: 'Send entry' })).toBeDisabled();
  expect(names).not.toContain('Send entry');
});

test('formatting toolbar works with keyboard activation', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Rich text editor' });
  await editor.fill('keyboard formatting');
  await editor.press('Control+A');
  const bold = page.getByRole('button', { name: 'Bold' });
  await bold.focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('b, strong')).toContainText('keyboard formatting');
});

test('200 percent zoom equivalent reflows without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 700 });
  await expect(page.getByRole('button', { name: 'Send entry' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test('search matches visible text after HTML entity decoding', async ({ page, request }) => {
  const marker = `entity-${Date.now()}`;
  const created = await request.post('/api/messages', {
    data: { text: `<p>${marker} Alpha &amp; Beta <strong>Needle</strong></p>` },
  });
  const entry = await created.json();
  try {
    await page.reload();
    await page.getByRole('searchbox', { name: 'Search entries' }).fill(`${marker} alpha & beta`);
    await expect(page.locator('.entry-card', { hasText: marker })).toBeVisible();
  } finally {
    await request.delete(`/api/messages/${entry.id}`);
  }
});

test('auto-refresh observes a remote pin change when ordering stays unchanged', async ({ page, request }) => {
  const marker = `pin-sync-${Date.now()}`;
  const older = await (await request.post('/api/messages', { data: { text: `${marker}-older` } })).json();
  const newest = await (await request.post('/api/messages', { data: { text: `${marker}-newest` } })).json();
  try {
    await page.reload();
    await page.getByRole('button', { name: /Auto-refresh/ }).click();
    const pinned = await request.patch(`/api/messages/${newest.id}`, { data: { is_pinned: true } });
    expect(pinned.status()).toBe(200);
    const newestCard = page.locator('.entry-card', { hasText: `${marker}-newest` });
    await expect(newestCard.getByRole('button', { name: 'Unpin' })).toBeVisible({ timeout: 5000 });
  } finally {
    await request.delete(`/api/messages/${newest.id}`);
    await request.delete(`/api/messages/${older.id}`);
  }
});

test('web addresses get an open-in-new-tab icon that keeps the visible text and its punctuation together', async ({ page, request }) => {
  const marker = `links-${Date.now()}`;
  const created = await request.post('/api/messages', {
    data: { text: `<p>${marker} see https://example.com/docs/page. Then (https://example.org/a_(b)), done</p><p>A <a href="https://example.net/rich">rich link</a>.</p><p>javascript:alert(1)</p>` },
  });
  const entry = await created.json();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    const content = page.locator('.entry-card', { hasText: marker }).locator('.entry-content');
    await expect(content).toBeVisible();
    const icons = content.locator('a.link-open');
    await expect(icons).toHaveCount(3);
    expect(await icons.evaluateAll((links) => links.map((link) => [link.getAttribute('href'), link.target, link.rel]))).toEqual([
      ['https://example.com/docs/page', '_blank', 'noopener noreferrer'],
      ['https://example.org/a_(b)', '_blank', 'noopener noreferrer'],
      ['https://example.net/rich', '_blank', 'noopener noreferrer'],
    ]);
    await expect(icons.first()).toHaveAccessibleName('Open link in a new tab');
    await expect(content.getByRole('link', { name: 'rich link' })).toHaveAttribute('target', '_blank');
    expect((await content.innerText()).replace(/\s+/g, ' ').trim())
      .toBe(`${marker} see https://example.com/docs/page. Then (https://example.org/a_(b)), done A rich link. javascript:alert(1)`);

    // At any width, the end of each address, its icon and the punctuation after it share one line.
    const splits = await content.evaluate((element) => {
      const overlap = (a, b) => a.top < b.bottom && b.top < a.bottom;
      const textRect = (node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
      let count = 0;
      for (let width = 140; width <= 640; width += 4) {
        element.style.width = `${width}px`;
        for (const tail of element.querySelectorAll('.link-tail')) {
          const icon = tail.querySelector('.link-open').getBoundingClientRect();
          const texts = [...tail.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
          if (texts.some((node) => !overlap(textRect(node), icon))) count += 1;
        }
      }
      element.style.width = '';
      return count;
    });
    expect(splits).toBe(0);
  } finally {
    await request.delete(`/api/messages/${entry.id}`);
  }
});

test('copying an entry gives the stored entry without link icons, also through the legacy copy fallback', async ({ page, request }) => {
  const marker = `copy-links-${Date.now()}`;
  const entry = await (await request.post('/api/messages', { data: { text: `<p>${marker} https://example.com/x.</p>` } })).json();
  try {
    await page.reload();
    const card = page.locator('.entry-card', { hasText: marker });
    await expect(card.locator('a.link-open')).toHaveCount(1);

    await page.evaluate(() => {
      window.copiedItems = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (items) => { window.copiedItems = items; } } });
      window.ClipboardItem = class ClipboardItem { constructor(items) { this.items = items; } };
    });
    await card.getByRole('button', { name: 'Copy entry' }).click();
    const modern = await page.evaluate(async () => (await window.copiedItems[0].items['text/html']).text());
    expect(modern).toContain(marker);
    expect(modern).not.toContain('link-open');

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      window.ClipboardItem = undefined;
      document.execCommand = (command) => {
        if (command === 'copy') {
          const box = document.createElement('div');
          box.append(window.getSelection().getRangeAt(0).cloneContents());
          window.legacyCopy = box.innerHTML;
        }
        return true;
      };
    });
    await card.getByRole('button', { name: 'Copy entry' }).click();
    const legacy = await page.evaluate(() => window.legacyCopy);
    expect(legacy).toContain(marker);
    expect(legacy).not.toContain('link-open');
  } finally {
    await request.delete(`/api/messages/${entry.id}`);
  }
});

test('a file attached in the composer is sent with the entry and can be downloaded', async ({ page, request }) => {
  const name = `notes-${Date.now()}.txt`;
  await expect(page.locator('.file-limits')).toContainText('64 KB');
  await page.locator('input[type="file"][multiple]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('lab notes') });
  await expect(page.locator('.composer-file', { hasText: name })).toHaveClass(/is-done/);
  await page.getByRole('button', { name: 'Send entry' }).click();
  const card = page.locator('.entry-card', { hasText: name });
  await expect(card.locator('.file-name')).toHaveText(name);
  const download = await request.get(await card.locator('.file-name').getAttribute('href'));
  expect(download.headers()['content-disposition']).toMatch(/^attachment;/);
  expect(await download.text()).toBe('lab notes');
  const id = (await card.locator('.entry-id').innerText()).replace('#', '');
  await request.delete(`/api/messages/${id}`);
});

test('removing queued and active chips advances only the remaining uploads', async ({ page }) => {
  const started = [];
  const held = new Map();
  await page.route('**/api/files/**', route => {
    if (route.request().method() !== 'PUT') return route.continue();
    const name = new URL(route.request().url()).pathname.split('/').pop();
    started.push(name);
    held.set(name, route); // Keep each PUT pending until cancelled or explicitly released.
  });
  const pick = page.locator('input[type="file"][multiple]');
  const file = name => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) });
  const send = page.locator('.send-button');
  await page.getByRole('textbox', { name: 'Rich text editor' }).fill('keep this draft');
  await pick.setInputFiles(['active.txt', 'skip.txt'].map(file));
  await expect.poll(() => started.slice()).toEqual(['active.txt']);
  await pick.setInputFiles(file('keep.txt')); // A second selection joins the same queue.
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: 'Remove skip.txt' }).click();
  await page.getByRole('button', { name: 'Remove active.txt' }).click();
  await expect.poll(() => started.slice()).toEqual(['active.txt', 'keep.txt']);
  await expect(send).toBeDisabled();
  await held.get('keep.txt').continue();
  await expect(page.locator('.composer-file.is-done')).toContainText('keep.txt');
  await expect(send).toBeEnabled();
  await page.getByRole('button', { name: 'Remove keep.txt' }).click();
});

test('a valid selection larger than shared staging is saved as one entry', async ({ page, request }) => {
  const files = ['first.bin', 'second.bin', 'third.bin'].map((name, i) => ({
    name, mimeType: 'application/octet-stream', buffer: Buffer.alloc(48 * 1024, i + 1),
  }));
  await expect(page.locator('.file-limits')).toContainText('64 KB');
  await page.locator('input[type="file"][multiple]').setInputFiles(files);
  await expect(page.locator('.composer-file.is-done')).toHaveCount(files.length);
  const saved = page.waitForResponse(r => r.url().endsWith('/api/messages') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send entry' }).click();
  const { id } = await (await saved).json();
  try {
    const links = page.locator('.entry-card', { hasText: files[0].name }).locator('.file-name');
    await expect(links).toHaveText(files.map(file => file.name));
    for (const [i, file] of files.entries()) {
      const response = await request.get(await links.nth(i).getAttribute('href'));
      expect(response.ok()).toBe(true);
      expect((await response.body()).equals(file.buffer)).toBe(true);
    }
  } finally {
    await request.delete(`/api/messages/${id}`);
  }
});

test('an entry with wide pasted content does not hide the buttons of any entry, at any width', async ({ page, request }) => {
  const marker = `wide-${Date.now()}`;
  const wide = await (await request.post('/api/messages', {
    data: { text: `<p>${marker} pasted from a mail</p><table style="width:1400px" border="1"><tr><td>Site</td><td>Status</td><td>Owner</td></tr></table><div style="width:1600px">fixed-width block</div>` },
  })).json();
  const plain = await (await request.post('/api/messages', { data: { text: `<p>${marker} plain entry</p>` } })).json();
  try {
    await page.reload();
    await expect(page.locator('.entry-card', { hasText: marker })).toHaveCount(2);
    // 1440 down to 900 CSS px wide is what browser zoom from about 100 % to 160 % does to the page.
    for (const width of [1440, 1280, 1100, 900]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate((value) => {
        const scroll = document.querySelector('.entries-scroll').getBoundingClientRect();
        return [...document.querySelectorAll('.entry-card')].filter((card) => card.textContent.includes(value)).map((card) => ({
          card: card.getBoundingClientRect().right,
          actions: card.querySelector('.entry-actions').getBoundingClientRect().right,
          scrollRight: scroll.right,
        }));
      }, marker);
      for (const { card, actions, scrollRight } of layout) {
        expect(card, `card inside the list at ${width}px`).toBeLessThanOrEqual(scrollRight);
        expect(actions, `buttons visible at ${width}px`).toBeLessThanOrEqual(scrollRight);
      }
      const wideCard = page.locator('.entry-card', { hasText: 'pasted from a mail' });
      await expect(wideCard.getByRole('button', { name: 'Delete entry' })).toBeInViewport();
      expect(await wideCard.locator('.entry-content').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    }
  } finally {
    await request.delete(`/api/messages/${wide.id}`);
    await request.delete(`/api/messages/${plain.id}`);
  }
});

test('"Show less" stays reachable while scrolling a long expanded entry, and collapsing returns to the entry', async ({ page, request }) => {
  const marker = `long-${Date.now()}`;
  const lines = Array.from({ length: 300 }, (_, index) => `line ${index + 1}: A:admin@pe1# show router interface detail`);
  const entry = await (await request.post('/api/messages', { data: { text: `<p>${marker}</p>${lines.join('<br>')}` } })).json();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    const card = page.locator('.entry-card', { hasText: marker });
    await card.getByRole('button', { name: 'Show more' }).click();
    const showLess = card.getByRole('button', { name: 'Show less' });
    await expect(showLess).toBeVisible();

    const scroller = page.locator('.entries-scroll');
    await scroller.evaluate((element, offset) => { element.style.scrollBehavior = 'auto'; element.scrollTop = offset; },
      await card.evaluate((element) => element.offsetTop + element.offsetHeight / 2));
    await expect(showLess).toBeInViewport();
    const [button, list] = await Promise.all([showLess.boundingBox(), scroller.boundingBox()]);
    expect(button.y + button.height).toBeLessThanOrEqual(list.y + list.height);
    expect(button.y + button.height).toBeGreaterThan(list.y + list.height - 60); // floating at the bottom of the list

    await showLess.click();
    await expect(card.getByRole('button', { name: 'Show more' })).toBeVisible();
    await expect(card.locator('.entry-id')).toBeInViewport();
  } finally {
    await request.delete(`/api/messages/${entry.id}`);
  }
});
