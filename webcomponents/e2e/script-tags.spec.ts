import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { withDashboard } from './support/dashboard';
import { withPortlets } from './support/esco';
import { REGISTRY } from './support/portal';
import { expect, test } from './support/test';

const LINKS = '/links.json';

/** What UTF-8 looks like to a page that reads it as windows-1252: "é" and "…" begin with these. */
const GARBLED = /[\u00C2\u00C3]|\u00E2\u20AC/;

/** What an element shows or tells a screen reader, shadow roots included. */
const textsOf = (page: Page) =>
  page.evaluate(() => {
    const texts: string[] = [];
    const read = (root: Document | ShadowRoot): void => {
      for (const element of root.querySelectorAll(':not(script, style)')) {
        for (const node of element.childNodes) {
          texts.push(node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : '');
        }
        for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
          texts.push(element.getAttribute(name) ?? '');
        }
        if (element.shadowRoot) {
          read(element.shadowRoot);
        }
      }
    };
    read(document);
    return texts.map((text) => text.trim()).filter((text) => text !== '');
  });

for (const [bundle, html] of [
  ['waffle-menu', '<waffle-menu></waffle-menu>'],
  ['content-carousel', `<content-carousel type="portlet" source="${REGISTRY}"></content-carousel>`],
  ['esco', '<esco-content-grid></esco-content-grid>'],
  ['user-profile-menu', '<user-profile-menu></user-profile-menu>'],
  ['eyebrow-user-info', '<eyebrow-user-info display-name="Sam"></eyebrow-user-info>'],
  ['dashboard', '<dashboard-content-grid></dashboard-content-grid>'],
  [
    'content',
    `<content-portlet-renderer portlet-html-url="/news.html"></content-portlet-renderer>`,
  ],
  ['sidebar-nav', `<sidebar-nav link-data-url="${LINKS}"></sidebar-nav>`],
] as const) {
  for (const [name, attributes] of [
    ['module', 'type="module"'],
    ['plain script', 'defer'],
  ]) {
    test(`${bundle}.js works as a ${name}, also twice`, async ({ page, portal }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      withPortlets(portal);
      withDashboard(portal)
        .on('GET', '/news.html', { contentType: 'text/html', body: '<a href="/news">News</a>' })
        .on('GET', LINKS, { json: { topics: [{ title: 'Staff', links: [] }] } });
      await portal.open({
        html: `<div style="padding: 20px; background: #333">${html}</div>`,
        bundle,
        scripts: `<script ${attributes} src="/dist/${bundle}.js"></script>`.repeat(2),
      });
      await expect(page.locator(':is(a, button)').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test(`${bundle}.js works as a plain script on a page that is not UTF-8`, async ({
    page,
    portal,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    withPortlets(portal);
    withDashboard(portal)
      .on('GET', '/news.html', { contentType: 'text/html', body: '<a href="/news">News</a>' })
      .on('GET', LINKS, { json: { topics: [{ title: 'Staff', links: [] }] } });
    await portal.open({
      html: `<div style="padding: 20px; background: #333">${html}</div>`,
      bundle,
      lang: 'fr',
      charset: 'windows-1252',
      scripts: `<script defer src="/dist/${bundle}.js"></script>`,
    });
    await expect(page.locator(':is(a, button)').first()).toBeVisible();
    expect(await page.evaluate(() => document.characterSet)).toBe('windows-1252');
    await expect.poll(async () => (await textsOf(page)).length).toBeGreaterThan(0);
    expect((await textsOf(page)).filter((text) => GARBLED.test(text))).toEqual([]);
    const bytes = readFileSync(join(import.meta.dirname, '..', 'build', 'dist', `${bundle}.js`));
    expect(bytes.subarray(0, 3).toString('hex'), 'the byte order mark').toBe('efbbbf');
    expect(errors).toEqual([]);
  });
}
