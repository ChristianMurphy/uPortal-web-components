import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { withDashboard } from './support/dashboard';
import { withPortlets } from './support/esco';
import { LAYOUT, REGISTRY, type Portal } from './support/portal';
import { expect, test } from './support/test';

const ALL = 'site-components';
const script = (file: string, attributes = 'defer') =>
  `<script ${attributes} src="/dist/${file}.js"></script>`;

/** A page with an element of each file, and something of each that is there once it works. */
const PAGE = `
  <header style="background: #333">
    <waffle-menu></waffle-menu>
    <eyebrow-user-info display-name="Sam"></eyebrow-user-info>
    <user-profile-menu></user-profile-menu>
  </header>
  <content-carousel type="portlet" source="${REGISTRY}"></content-carousel>
  <esco-content-grid></esco-content-grid>
  <dashboard-content-grid></dashboard-content-grid>
  <content-portlet-renderer portlet-html-url="/news.html"></content-portlet-renderer>
  <sidebar-nav link-data-url="/links.json"></sidebar-nav>`;

const SHOWN = [
  'waffle-menu button',
  'eyebrow-user-info button',
  'user-profile-menu button',
  'content-carousel a',
  'esco-content-grid .portlet-card-title',
  'dashboard-content-grid h2',
  'content-portlet-renderer a',
  'sidebar-nav button',
];

function withAll(portal: Portal): void {
  withPortlets(portal);
  withDashboard(portal)
    .on('GET', '/news.html', { contentType: 'text/html', body: '<a href="/news">News</a>' })
    .on('GET', '/links.json', { json: { topics: [{ title: 'Staff', links: [] }] } });
}

async function expectAllWork(page: Page): Promise<void> {
  for (const part of SHOWN) {
    await expect(page.locator(part).first(), part).toBeVisible();
  }
  const waffle = page.locator('waffle-menu').getByRole('button');
  await waffle.click();
  await expect(waffle).toHaveAttribute('aria-expanded', 'true');
}

/** The names of the elements that a page defines, in the order of the alphabet. */
async function definedBy(page: Page, portal: Portal, files: string[]): Promise<string[]> {
  await portal.open({
    html: '',
    bundle: '',
    scripts: `<script>
      globalThis.defined = [];
      const define = customElements.define;
      customElements.define = function (name, ...more) {
        defined.push(name);
        define.call(this, name, ...more);
      };
    </script>${files.map((file) => script(file)).join('')}`,
  });
  return page.evaluate(() =>
    (globalThis as unknown as { defined: string[] }).defined.toSorted((a, b) => a.localeCompare(b)),
  );
}

test('the combined file defines the same elements as the single files', async ({
  page,
  portal,
}) => {
  const files = readdirSync(join(import.meta.dirname, '..', 'build', 'dist'))
    .filter((file) => file.endsWith('.js') && file !== `${ALL}.js`)
    .map((file) => file.slice(0, -'.js'.length));
  expect(files).toContain('waffle-menu');
  const single = await definedBy(page, portal, files);
  expect(single.length).toBeGreaterThanOrEqual(files.length);
  expect(await definedBy(page, portal, [ALL])).toEqual(single);
});

for (const [name, scripts] of [
  ['as a module', script(ALL, 'type="module"')],
  ['as a plain script', script(ALL)],
  ['twice', script(ALL).repeat(2)],
  ['before single files', [ALL, 'waffle-menu', 'esco', 'dashboard'].map((f) => script(f)).join('')],
  ['after single files', ['waffle-menu', 'esco', 'dashboard', ALL].map((f) => script(f)).join('')],
] as const) {
  test(`every component works with the combined file ${name}`, async ({ page, portal }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().includes('404')) {
        errors.push(message.text());
      }
    });
    withAll(portal);
    await portal.open({ html: PAGE, bundle: ALL, scripts });
    await expectAllWork(page);
    expect(errors).toEqual([]);
    expect(portal.requestsTo(LAYOUT).length).toBeGreaterThan(0);
  });
}

test('the combined file is a plain script on a page with another encoding too', async ({
  page,
  portal,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  withAll(portal);
  await portal.open({ html: PAGE, bundle: ALL, charset: 'windows-1252', scripts: script(ALL) });
  await expectAllWork(page);
  await expect(page.locator('esco-content-grid')).not.toContainText('â€');
  expect(errors).toEqual([]);
});
