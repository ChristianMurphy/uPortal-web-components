import { withPortlets } from './support/esco';
import { REGISTRY } from './support/portal';
import { expect, test } from './support/test';

const LINKS = '/links.json';

for (const [bundle, html] of [
  ['waffle-menu', '<waffle-menu></waffle-menu>'],
  ['content-carousel', `<content-carousel type="portlet" source="${REGISTRY}"></content-carousel>`],
  ['esco', '<esco-content-grid></esco-content-grid>'],
  ['user-profile-menu', '<user-profile-menu></user-profile-menu>'],
  ['eyebrow-user-info', '<eyebrow-user-info display-name="Sam"></eyebrow-user-info>'],
  ['sidebar-nav', `<sidebar-nav link-data-url="${LINKS}"></sidebar-nav>`],
] as const) {
  for (const [name, attributes] of [
    ['module', 'type="module"'],
    ['plain script', 'defer'],
  ]) {
    test(`${bundle}.js works as a ${name}, also twice`, async ({ page, portal }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      withPortlets(portal).on('GET', LINKS, { json: { topics: [{ title: 'Staff', links: [] }] } });
      await portal.open({
        html: `<div style="padding: 20px; background: #333">${html}</div>`,
        bundle,
        scripts: `<script ${attributes} src="/dist/${bundle}.js"></script>`.repeat(2),
      });
      await expect(page.locator(':is(a, button)').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
