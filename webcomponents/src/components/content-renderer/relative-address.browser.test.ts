import type { LitElement } from 'lit';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { card, layoutOf } from '../../../e2e/support/layout';
import { fullUrl } from '../../lib/parse-url';
import { FetchStub, json, text } from '../../test-support/fetch-stub';
import { cleanupFixtures, fixture } from '../../test-support/fixture';
import '../dashboard';
import './index';

const base = document.createElement('base');
let server: FetchStub;

beforeEach(() => {
  base.href = '/one/';
  document.head.append(base);
  server = new FetchStub().on('GET', '/uPortal/api/v5-1/userinfo', text('token'));
  for (const place of ['one', 'two']) {
    server
      .on('GET', `/${place}/a.html`, text(`<b>${place}</b>`))
      .on('GET', `/${place}/a.json`, json({ markup: `<b>${place}</b>` }))
      .on(
        'GET',
        `/${place}/layout.json`,
        json(layoutOf({ One: [card(place, place, { url: 'a.html' })] })),
      );
  }
});
afterEach(() => {
  cleanupFixtures();
  base.remove();
});

const shown = (element: Element): string | undefined =>
  (
    element.shadowRoot!.querySelector('content-portlet-renderer') ?? element
  ).shadowRoot!.querySelector('.foreign-content')?.innerHTML;

it.each([
  ['<content-portlet-renderer portlet-html-url="a.html"></content-portlet-renderer>'],
  [
    '<content-widget-renderer url="a.json" template="{{{content.markup}}}"></content-widget-renderer>',
  ],
  ['<dashboard-content-grid layout-api-url="layout.json"></dashboard-content-grid>'],
])('shows what its address gives where the page is now: %s', async (markup) => {
  const element = await fixture<LitElement>(markup);
  await vi.waitFor(() => {
    expect(shown(element)).toBe('<b>one</b>');
  });
  const before = server.requests.length;
  element.requestUpdate();
  await element.updateComplete;
  expect(server.requests).toHaveLength(before);
  base.href = '/two/';
  element.requestUpdate();
  await vi.waitFor(() => {
    expect(shown(element)).toBe('<b>two</b>');
  });
});

it('loads an address from the root of the site once, wherever the page goes', async () => {
  const element = await fixture<LitElement>(
    '<content-portlet-renderer portlet-html-url="/one/a.html"></content-portlet-renderer>',
  );
  await vi.waitFor(() => {
    expect(shown(element)).toBe('<b>one</b>');
  });
  base.href = '/two/';
  element.requestUpdate();
  await element.updateComplete;
  expect(server.requestsTo('/one/a.html')).toHaveLength(1);
});

it('leaves an address as it is when it is empty or is none', () => {
  expect([fullUrl(''), fullUrl('http://[')]).toEqual(['', 'http://[']);
});
