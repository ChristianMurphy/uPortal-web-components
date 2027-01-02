import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { card, layoutOf } from '../../../e2e/support/layout';
import { FetchStub, json, text } from '../../test-support/fetch-stub';
import { cleanupFixtures, fixture } from '../../test-support/fixture';
import '../dashboard';
import type { DashboardCarousel } from '../dashboard/dashboard-carousel';
import type { DashboardContentGrid } from '../dashboard/dashboard-content-grid';
import './index';
import type { PortletRenderer } from './portlet-renderer';
import type { WidgetRenderer } from './widget-renderer';

type Renderer = PortletRenderer | WidgetRenderer;

const NEWS = '<b onclick="void 0">News</b>';
const LIBRARY = '<i onclick="void 0">Library</i>';
const FORM =
  '<form action="https://forms.example.edu/a"><x-rating onclick="void 0">Form</x-rating></form>';
const PAGES = { news: NEWS, library: LIBRARY, form: FORM, search: '<input name="q">' };
type Page = keyof typeof PAGES;

let server: FetchStub;
let logged: ReturnType<typeof vi.spyOn>;
let observers: MutationObserver[];

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockReturnValue();
  observers = [];
  server = new FetchStub().on('GET', '/uPortal/api/v5-1/userinfo', text('token'));
  for (const [name, markup] of Object.entries(PAGES)) {
    server.on('GET', `/${name}.html`, text(markup)).on('GET', `/${name}.json`, json({ markup }));
  }
});
afterEach(() => {
  for (const observer of observers) {
    observer.disconnect();
  }
  cleanupFixtures();
  logged.mockRestore();
});

const content = (element: Element) =>
  element.shadowRoot!.querySelector('.foreign-content')?.innerHTML;
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Gives the text of everything that the elements show from now on. */
function watch(elements: readonly Element[]): () => string {
  const texts: (string | null)[] = [];
  const add = (records: MutationRecord[]) => {
    texts.push(
      ...records.flatMap(({ addedNodes }) => [...addedNodes].map((node) => node.textContent)),
    );
  };
  const own = elements.map((element) => {
    const observer = new MutationObserver(add);
    observer.observe(element.shadowRoot!, { childList: true, subtree: true });
    return observer;
  });
  observers.push(...own);
  return () => {
    for (const observer of own) {
      add(observer.takeRecords());
    }
    return texts.join(' ');
  };
}

const ask = (element: Renderer, page: Page) => {
  if ('portletHtmlUrl' in element) {
    element.portletHtmlUrl = `/${page}.html`;
  } else {
    element.url = `/${page}.json`;
  }
};
const requestsFor = (page: Page) => [
  ...server.requestsTo(`/${page}.html`),
  ...server.requestsTo(`/${page}.json`),
];

describe.each([
  ['content-portlet-renderer', ''],
  ['content-widget-renderer', 'template="{{{content.markup}}}"'],
])('%s in another place', (name, attributes) => {
  const mount = async (page: Page, more = '') => {
    const element = await fixture<Renderer>(`<${name} ${attributes} ${more}></${name}>`);
    ask(element, page);
    await vi.waitFor(() => {
      expect(content(element)).toBeTruthy();
    });
    const { parentElement } = element;
    return { element, parent: parentElement! };
  };

  it('shows its own portlet with its own settings after a move', async () => {
    const { element, parent } = await mount('news');
    expect(content(element)).toBe('<b>News</b>');
    const shown = watch([element]);
    element.remove();
    ask(element, 'library');
    element.rawMarkup = true;
    await element.updateComplete;
    await pause();
    parent.append(element);
    await vi.waitFor(() => {
      expect(content(element)).toBe(LIBRARY);
    });
    expect(shown()).toContain('Library');
    expect(shown()).not.toContain('News');
    expect(requestsFor('library')).toHaveLength(1);
  });

  it('shows its own portlet when it changes right before a move', async () => {
    const { element, parent } = await mount('news');
    const shown = watch([element]);
    ask(element, 'library');
    element.rawMarkup = true;
    element.remove();
    await element.updateComplete;
    parent.append(element);
    await vi.waitFor(() => {
      expect(content(element)).toBe(LIBRARY);
    });
    expect(shown()).not.toContain('News');
  });

  it('shows its own portlet after several moves at once', async () => {
    const { element, parent } = await mount('news');
    const shown = watch([element]);
    element.remove();
    parent.append(element);
    element.remove();
    ask(element, 'library');
    element.rawMarkup = true;
    parent.append(element);
    element.remove();
    await element.updateComplete;
    parent.append(element);
    element.remove();
    parent.append(element);
    await vi.waitFor(() => {
      expect(content(element)).toBe(LIBRARY);
    });
    expect(shown()).not.toContain('News');
  });

  it.each([
    ['raw-markup', FORM],
    ['form-origins', '<form action="https://forms.example.edu/a">Form</form>'],
    ['custom-elements', '<x-rating>Form</x-rating>'],
  ])('shows the same portlet with a new %s after a move', async (setting, expected) => {
    const values: Record<string, string> = {
      'form-origins': 'https://forms.example.edu',
      'custom-elements': 'x-rating',
    };
    const { element, parent } = await mount('form');
    expect(content(element)).toBe('Form');
    element.remove();
    element.setAttribute(setting, values[setting] ?? '');
    await element.updateComplete;
    parent.append(element);
    await element.updateComplete;
    expect(content(element)).toBe(expected);
    element.remove();
    element.removeAttribute(setting);
    await element.updateComplete;
    parent.append(element);
    await element.updateComplete;
    expect(content(element)).toBe('Form');
    expect(requestsFor('form')).toHaveLength(1);
  });

  it('shows its own portlet when another was still loading', async () => {
    const { element, parent } = await mount('form');
    let answer: (response: Response) => void = () => {};
    const later = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    server.on('GET', '/news.html', later).on('GET', '/news.json', later);
    ask(element, 'news');
    await vi.waitFor(() => {
      expect(requestsFor('news')).toHaveLength(1);
    });
    const shown = watch([element]);
    element.remove();
    ask(element, 'library');
    element.rawMarkup = true;
    await element.updateComplete;
    answer(name === 'content-portlet-renderer' ? text(NEWS) : json({ markup: NEWS }));
    parent.append(element);
    await vi.waitFor(() => {
      expect(content(element)).toBe(LIBRARY);
    });
    await pause();
    expect(content(element)).toBe(LIBRARY);
    expect(shown()).not.toContain('News');
  });

  it('goes back into the page without what it may not show any more', async () => {
    const { element, parent } = await mount('news', 'raw-markup');
    expect(content(element)).toBe(NEWS);
    element.remove();
    element.rawMarkup = false;
    await element.updateComplete;
    parent.append(element);
    expect(content(element)).not.toContain('onclick');
    await element.updateComplete;
    expect(content(element)).toBe('<b>News</b>');
  });

  it('tries again after a move', async () => {
    server.on('GET', '/news.html', text('', 500)).on('GET', '/news.json', text('', 500));
    const element = await fixture<Renderer>(`<${name} ${attributes}></${name}>`);
    const { parentElement: parent } = element;
    ask(element, 'news');
    const retry = () => element.shadowRoot!.querySelector('button');
    await vi.waitFor(() => {
      expect(retry()).not.toBeNull();
    });
    element.remove();
    await pause();
    parent!.append(element);
    await element.updateComplete;
    expect(requestsFor('news')).toHaveLength(1);
    server.on('GET', '/news.html', text(NEWS)).on('GET', '/news.json', json({ markup: NEWS }));
    retry()!.click();
    await vi.waitFor(() => {
      expect(content(element)).toBe('<b>News</b>');
    });
  });

  it('keeps what the user typed, and asks for nothing', async () => {
    const { element, parent } = await mount('search');
    const before = server.requests.length;
    const field = element.shadowRoot!.querySelector('input')!;
    field.value = 'maps';
    let renders = 0;
    element.addController({
      hostUpdated: () => {
        renders++;
      },
    });
    element.remove();
    parent.append(element);
    await pause();
    element.remove();
    await pause();
    parent.append(element);
    await pause();
    expect(element.shadowRoot!.querySelector('input')).toBe(field);
    expect(field.value).toBe('maps');
    expect(server.requests).toHaveLength(before);
    expect(renders).toBeLessThan(5);
  });

  it('shows its portlet when it was away before it showed anything', async () => {
    const { parent } = await mount('search');
    const element = document.createElement(name) as Renderer;
    if ('template' in element) {
      element.template = '{{{content.markup}}}';
    }
    ask(element, 'news');
    parent.append(element);
    element.remove();
    await pause();
    ask(element, 'library');
    element.rawMarkup = true;
    parent.append(element);
    await vi.waitFor(() => {
      expect(content(element)).toBe(LIBRARY);
    });
  });
});

describe('the template of a widget in another place', () => {
  it('keeps what the user typed, also when it renders while it is away', async () => {
    const element = await fixture<WidgetRenderer>(
      '<content-widget-renderer template="<input>"></content-widget-renderer>',
    );
    const { parentElement: parent } = element;
    const field = element.shadowRoot!.querySelector('input')!;
    field.value = 'maps';
    element.remove();
    element.debug = true;
    await element.updateComplete;
    parent!.append(element);
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector('input')).toBe(field);
    expect(field.value).toBe('maps');
  });

  it('is there again when a setting went back to what it was', async () => {
    const element = await fixture<WidgetRenderer>(
      '<content-widget-renderer template="<b>News</b>"></content-widget-renderer>',
    );
    const { parentElement: parent } = element;
    element.remove();
    for (const isRaw of [true, false]) {
      element.rawMarkup = isRaw;
      // oxlint-disable-next-line no-await-in-loop -- one render after the other
      await element.updateComplete;
    }
    parent!.append(element);
    await element.updateComplete;
    expect(content(element)).toBe('<b>News</b>');
  });

  it('is that of its own origin', async () => {
    const element = await fixture<WidgetRenderer>(
      '<content-widget-renderer></content-widget-renderer>',
    );
    element.templateOrigin = 'https://content.example.edu';
    element.template = '<form action="/a"><b>News</b></form>';
    await element.updateComplete;
    expect(content(element)).toBe('<b>News</b>');
    const { parentElement: parent } = element;
    const shown = watch([element]);
    element.remove();
    element.templateOrigin = '';
    element.template = '<form action="/b"><i>Library</i></form>';
    await element.updateComplete;
    parent!.append(element);
    await element.updateComplete;
    expect(content(element)).toBe('<form action="/b"><i>Library</i></form>');
    expect(shown()).not.toContain('News');
  });
});

describe('the styles of a portlet in another place', () => {
  const colorOf = (element: Element) =>
    getComputedStyle(element.shadowRoot!.querySelector('b')!).color;
  const mount = async () => {
    let answer: (response: Response) => void = () => {};
    server
      .on('GET', '/news.css', () => new Promise((resolve) => (answer = resolve)))
      .on('GET', '/styled.html', text('<link rel="stylesheet" href="/news.css"><b>News</b>'))
      .on('GET', '/plain.html', text('<b>Library</b>'));
    const element = await fixture<PortletRenderer>(
      '<content-portlet-renderer portlet-html-url="/styled.html"></content-portlet-renderer>',
    );
    await vi.waitFor(() => {
      expect(server.requestsTo('/news.css')).toHaveLength(1);
    });
    const { parentElement } = element;
    return {
      element,
      parent: parentElement!,
      answer: () => {
        answer(text('b { color: rgb(1, 2, 3) }'));
      },
    };
  };

  it('are there when they come while it is away', async () => {
    const { element, parent, answer } = await mount();
    element.remove();
    answer();
    await pause();
    parent.append(element);
    await vi.waitFor(() => {
      expect(colorOf(element)).toBe('rgb(1, 2, 3)');
    });
    expect(server.requestsTo('/news.css')).toHaveLength(1);
  });

  it('are not those of another portlet', async () => {
    const { element, parent, answer } = await mount();
    element.remove();
    element.portletHtmlUrl = '/plain.html';
    await element.updateComplete;
    parent.append(element);
    answer();
    await vi.waitFor(() => {
      expect(content(element)).toBe('<b>Library</b>');
    });
    await pause();
    expect(colorOf(element)).not.toBe('rgb(1, 2, 3)');
  });
});

describe.each(['dashboard-content-grid', 'dashboard-carousel'])('%s in another place', (name) => {
  const renderers = (element: Element) => [
    ...element.shadowRoot!.querySelectorAll('content-portlet-renderer, content-widget-renderer'),
  ];
  const mount = async () => {
    const widget = { widgetTemplate: '{{{content.markup}}}', widgetURL: '/news.json' };
    server
      .on(
        'GET',
        '/first.json',
        json(
          layoutOf({
            One: [card('news', 'News', { url: '/news.html' }), card('more', 'More', widget)],
          }),
        ),
      )
      .on(
        'GET',
        '/second.json',
        json(layoutOf({ One: [card('library', 'Library', { url: '/library.html' })] })),
      );
    const element = await fixture<DashboardContentGrid | DashboardCarousel>(
      `<${name} layout-api-url="/first.json"></${name}>`,
    );
    await vi.waitFor(() => {
      expect(renderers(element).map(content)).toEqual(['<b>News</b>', '<b>News</b>']);
    });
    const { parentElement } = element;
    return { element, parent: parentElement! };
  };

  it.each(['right away', 'at once', 'later'])(
    'shows the portlets of its own layout with its own settings, %s',
    async (when) => {
      const { element, parent } = await mount();
      const shown = watch(renderers(element));
      element.remove();
      element.layoutApiUrl = '/second.json';
      element.rawMarkup = true;
      if (when === 'later') {
        await pause();
      } else if (when === 'at once') {
        await Promise.resolve();
      }
      parent.append(element);
      await vi.waitFor(() => {
        expect(renderers(element).map(content)).toEqual([LIBRARY]);
      });
      expect(shown()).not.toContain('News');
    },
  );

  it('shows the same portlets with its own settings', async () => {
    const { element, parent } = await mount();
    const before = server.requests.length;
    element.remove();
    element.rawMarkup = true;
    await pause();
    parent.append(element);
    await vi.waitFor(() => {
      expect(renderers(element).map(content)).toEqual([NEWS, NEWS]);
    });
    expect(server.requests).toHaveLength(before);
  });
});
