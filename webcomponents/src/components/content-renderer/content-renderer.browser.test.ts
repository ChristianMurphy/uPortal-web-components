import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { PROTOTYPES, TEMPLATE_CONTEXT, TEMPLATES } from '../../../e2e/support/templates';
import { axeViolations } from '../../test-support/axe';
import { FetchStub, json, text } from '../../test-support/fetch-stub';
import { cleanupFixtures, fixture } from '../../test-support/fixture';
import './index';
import type { PortletRenderer } from './portlet-renderer';
import { LIMITS, renderTemplate } from './template';
import type { WidgetRenderer } from './widget-renderer';

const PORTLET = '/news.html';
let server: FetchStub;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockReturnValue();
  server = new FetchStub()
    .on('GET', '/uPortal/api/v5-1/userinfo', text('token'))
    .on('GET', PORTLET, text('<h2 onclick="void 0">News</h2><script>void 0</script>'));
});
afterEach(() => {
  cleanupFixtures();
  logged.mockRestore();
});

const content = (element: Element) => element.shadowRoot!.querySelector('.content')?.innerHTML;
const alertOf = (element: Element) =>
  element.shadowRoot!.querySelector('[role=alert]')?.textContent.trim();

describe('renderTemplate', () => {
  const context = { $root: { tabContext: 'home' }, content: {}, config: TEMPLATE_CONTEXT.config };

  it.each([...TEMPLATES, ...PROTOTYPES])('fills %s', (template, expected) => {
    const container = document.createElement('div');
    container.innerHTML = renderTemplate(template, context);
    expect(container.innerHTML).toBe(expected);
  });

  it('gives nothing of a prototype to a function or a property that data names', () => {
    const config: unknown = JSON.parse('{"__proto__": {"a": 1}, "name": "constructor"}');
    const page = { config, run: () => 'ran' };
    const template = '[{{config.__proto__.a}}{{lookup config config.name}}{{lookup run "name"}}]';
    expect(renderTemplate(template, page)).toBe('[]');
  });

  it('logs what a template asks it to', () => {
    const info = vi.spyOn(console, 'info').mockReturnValue();
    expect(renderTemplate('{{log config.key 1 true null undefined}}', context)).toBe('');
    expect(info).toHaveBeenCalledWith('x', 1, true, null, undefined);
    info.mockRestore();
  });

  it.each([
    ['{{#if a}}', 'not one of Handlebars'],
    ['{{> partial}}', 'PartialStatement'],
    ['{{shout config.key}}', '"shout", which is no helper'],
    ['{{#shout config.key}}{{/shout}}', '"shout", which is no helper'],
    ['{{#each}}{{/each}}', '#each takes one value'],
    ['x'.repeat(LIMITS.template + 1), 'characters'],
    [`${'{{#if config.yes}}'.repeat(60)}x${'{{/if}}'.repeat(60)}`, 'blocks in one another'],
  ])('refuses %s', (template, reason) => {
    expect(() => renderTemplate(template, context)).toThrow(reason);
  });

  it('refuses to repeat or to grow without an end', () => {
    const list = Array.from({ length: 150 }, () => 'x'.repeat(100));
    const twice = '{{#each list}}{{#each ../list}}{{/each}}{{/each}}';
    expect(() => renderTemplate(twice, { list })).toThrow('repeats more than');
    const long = `{{#each list}}${'{{../list}}'.repeat(5)}{{/each}}`;
    expect(() => renderTemplate(long, { list })).toThrow('makes more than');
  });
});

describe('content-portlet-renderer', () => {
  const mount = (attributes = '') =>
    fixture<PortletRenderer>(
      `<content-portlet-renderer portlet-html-url="${PORTLET}" ${attributes}></content-portlet-renderer>`,
    );

  it('cleans the markup, unless the page wants it raw', async () => {
    const element = await mount();
    await vi.waitFor(() => {
      expect(content(element)).toBe('<h2>News</h2>');
    });
    element.rawMarkup = true;
    await element.updateComplete;
    expect(content(element)).toContain('onclick');
    element.rawMarkup = false;
    await element.updateComplete;
    expect(content(element)).toBe('<h2>News</h2>');
  });

  it('keeps what the user typed when something else changes', async () => {
    server.on('GET', PORTLET, text('<form action="/a"><input name="a"></form>'));
    const element = await mount();
    await vi.waitFor(() => {
      expect(element.shadowRoot!.querySelector('input')).not.toBeNull();
    });
    expect(element.shadowRoot!.querySelector('form')?.getAttribute('action')).toBe('/a');
    const field = element.shadowRoot!.querySelector('input');
    element.requestUpdate();
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector('input')).toBe(field);
  });

  it('takes content from another origin only when the page allows it', async () => {
    const url = 'https://content.example.edu/a.html';
    server.on('GET', url, text('<form><p>Other</p></form>'));
    const element = await mount();
    element.portletHtmlUrl = url;
    await vi.waitFor(() => {
      expect(alertOf(element)).toContain('could not be loaded');
    });
    expect(server.requestsTo(url)).toHaveLength(0);
    expect(await axeViolations(element)).toEqual([]);
    element.contentOrigins = 'https://content.example.edu';
    await vi.waitFor(() => {
      expect(content(element)).toBe('<p>Other</p>');
    });
    expect(server.requestsTo(url)[0]!.headers).toEqual({});
  });

  it('refuses what an address redirects to on another origin', async () => {
    server.on('GET', PORTLET, () => {
      const response = text('<p>Other</p>');
      Object.defineProperty(response, 'url', { value: 'https://other.example.org/a.html' });
      return response;
    });
    const element = await mount();
    await vi.waitFor(() => {
      expect(alertOf(element)).toContain('could not be loaded');
    });
  });

  it('can try again, and is empty without an address', async () => {
    server.on('GET', PORTLET, text('', 500));
    const element = await mount();
    await vi.waitFor(() => {
      expect(alertOf(element)).toBeDefined();
    });
    server.on('GET', PORTLET, text('<p>Back</p>'));
    element.shadowRoot!.querySelector<HTMLElement>('.retry')!.click();
    await vi.waitFor(() => {
      expect(content(element)).toBe('<p>Back</p>');
    });
    const empty = await fixture('<content-portlet-renderer></content-portlet-renderer>');
    expect(content(empty)).toBe('');
  });
});

describe('content-widget-renderer', () => {
  const mount = (attributes: string) =>
    fixture<WidgetRenderer>(`<content-widget-renderer ${attributes}></content-widget-renderer>`);

  it('takes its settings as JSON, and cleans what the template makes', async () => {
    const element = await mount(
      `template="{{{config.markup}}}<a href='{{config.link}}'>x</a>"
      config='{"markup": "<b onclick=\\"void 0\\">Bold</b>", "link": "javascript:void 0"}'`,
    );
    expect(content(element)).toBe('<b>Bold</b><a>x</a>');
    element.rawMarkup = true;
    await element.updateComplete;
    expect(content(element)).toContain('onclick');
  });

  it('has only links with an address that a link may have', async () => {
    const element = await mount('template="x"');
    element.config = {
      launchText: 'Go',
      links: [{ title: 'Bad', href: 'javascript:void 0' }, { href: '/map' }, 'no link'],
    };
    await element.updateComplete;
    const links = [...element.shadowRoot!.querySelectorAll('.links a')];
    expect(links.map((link) => [link.ariaLabel, link.getAttribute('href')])).toEqual([
      ['Launch Bad', null],
      [null, '/map'],
    ]);
  });

  it('says so when the template or its settings are wrong', async () => {
    const element = await mount('template="{{#if}}" config="{"');
    expect(alertOf(element)).toBe('This content could not be loaded.');
    expect(await axeViolations(element)).toEqual([]);
    expect(logged.mock.calls.map(String).join()).toContain('config is not JSON');
    element.template = 'Fine';
    element.config = '[]';
    await element.updateComplete;
    expect(content(element)).toBe('Fine');
  });

  it('reads its data by the same rules, and can try again', async () => {
    const url = 'https://content.example.edu/a.json';
    server.on('GET', url, json({ name: 'Other' }));
    const element = await mount(`template="Hello {{content.name}}" url="${url}"`);
    await vi.waitFor(() => {
      expect(alertOf(element)).toContain('could not be loaded');
    });
    expect(server.requestsTo(url)).toHaveLength(0);
    element.url = '/a.json';
    await vi.waitFor(() => {
      expect(server.requestsTo('/a.json')).toHaveLength(1);
    });
    server.on('GET', '/a.json', json({ name: 'Sam' }));
    await vi.waitFor(() => {
      expect(element.shadowRoot!.querySelector('.retry')).not.toBeNull();
    });
    element.shadowRoot!.querySelector<HTMLElement>('.retry')!.click();
    await vi.waitFor(() => {
      expect(content(element)).toBe('Hello Sam');
    });
    element.url = '';
    await element.updateComplete;
    expect(content(element)).toBe('Hello ');
  });
});
