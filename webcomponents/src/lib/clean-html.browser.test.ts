import { describe, expect, it, vi } from 'vite-plus/test';
import { cleanHtml, type CleanHtmlOptions } from './clean-html';

const PORTLET: CleanHtmlOptions = { profile: 'portlet' };

function cleaned(html: string, options = PORTLET): string {
  const container = document.createElement('div');
  container.append(cleanHtml(html, options));
  return container.innerHTML;
}

const KEPT = [
  '<h2 class="title" id="news">News</h2><p>Pay <strong>today</strong><br>or later</p>',
  '<ul><li>One</li></ul><table><tbody><tr><td colspan="2">Two</td></tr></tbody></table>',
  '<a href="/uPortal/p/news">More</a> <a href="mailto:help@example.edu">Mail</a>',
  '<a href="https://library.example.edu/" target="_blank" rel="noopener noreferrer">Library</a>',
  '<img src="/logo.png" alt="Logo"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="">',
  '<div role="status" aria-live="polite" aria-label="News" tabindex="0">Text</div>',
  '<p style="color: red; text-align: center; width: 90%; float: left;">Text</p>',
  '<form action="/answer" method="POST"><label for="why">Why</label><input id="why" name="why"></form>',
  '<form action="/answer" target="_self"><button name="matches" value="1">Go</button></form>',
  '<p data-a="b" class="c">Text</p>',
  '<a href="/a.pdf" download="" title="a --&gt; b">Text</a>',
  '5 &lt; 6 &amp; 7',
];

const CHANGED = [
  ['a script', '<script>void 0</script>Text', 'Text'],
  [
    'a style sheet',
    '<style>p { color: red }</style><link rel="stylesheet" href="/a.css">Text',
    'Text',
  ],
  [
    'a frame, a drawing and a comment',
    '<iframe src="/a"></iframe><svg><a></a></svg><!-- a -->Text',
    'Text',
  ],
  [
    'event handlers',
    '<p onclick="void 0">Text</p><img src="/a.png" onerror="void 0">',
    '<p>Text</p><img src="/a.png">',
  ],
  ['the address of a script', '<a href="java&#10;script:void 0">Text</a>', '<a>Text</a>'],
  ['data in place of an image', '<img src="data:text/html,Text">', '<img>'],
  [
    'the action of a form',
    '<form action="javascript:void 0"><input name="getAttribute"></form>',
    '<form><input name="getAttribute"></form>',
  ],
  [
    'an action of a button',
    '<button formaction="javascript:void 0">Go</button>',
    '<button>Go</button>',
  ],
  [
    'the relation of a link',
    '<a href="/a" rel="opener" target="x">Text</a>',
    '<a href="/a" target="x" rel="noopener noreferrer">Text</a>',
  ],
  ['the window of a form', '<form target="x"></form>', '<form target="_blank"></form>'],
  [
    'a place over the page',
    '<p style="color: red; position: fixed; inset: 0; z-index: 9; margin-top: -9em; --a: 1">Text</p>',
    '<p style="color: red;">Text</p>',
  ],
  [
    'an image in a style',
    '<p style="background: url(/a.png) red">Text</p>',
    '<p style="background-color: red;">Text</p>',
  ],
  [
    'a style with nothing left',
    '<p style="position: absolute; color: var(--a)">Text</p>',
    '<p>Text</p>',
  ],
  [
    'only the tag of an unknown element',
    '<p>Read <o:p>this</o:p> <x-note>now</x-note></p>',
    '<p>Read this now</p>',
  ],
] as const;

describe.each(['the Sanitizer API', 'DOMPurify'])('cleanHtml with %s', (cleaner) => {
  const useCleaner = () => {
    if (cleaner === 'DOMPurify') {
      vi.stubGlobal('Sanitizer', undefined);
    } else {
      expect(window).toHaveProperty('Sanitizer');
    }
  };

  it.each(KEPT)('keeps %s', (html) => {
    useCleaner();
    expect(cleaned(html)).toBe(html);
  });

  it.each(CHANGED)('removes %s', (_name, html, expected) => {
    useCleaner();
    expect(cleaned(html)).toBe(expected);
  });

  it('keeps less in the strict profile', () => {
    useCleaner();
    const strict: CleanHtmlOptions = { profile: 'strict' };
    const html = `<p class="a" role="note" data-b="c" aria-label="d" id="e"
      style="color: red; padding: 1px; width: 9px">Text</p><img src="/a.png" style="width: 40px;">`;
    expect(cleaned(html, strict)).toBe(
      '<p id="e" style="color: red;">Text</p><img src="/a.png" style="width: 40px;">',
    );
  });

  it('can leave out a form and keep its fields', () => {
    useCleaner();
    const html = '<form action="/a">Name <input name="a"></form>';
    expect(cleaned(html, { ...PORTLET, fieldsOnly: true })).toBe('Name <input name="a">');
  });

  it('keeps the elements that are asked for, with addresses of the page only', () => {
    useCleaner();
    const options = { ...PORTLET, keepsElement: (name: string) => name === 'x-listed' };
    const other = `<x-listed messages="[]" api-url="https://other.example/a" b="//other.example"
      c="\\\\other.example" d=" https:other.example" token-origins="a" onclick="void 0"></x-listed>`;
    expect(cleaned(other, options)).toBe('<x-listed></x-listed>');
    const own = `<x-listed api-url="/a" b="${location.origin}/b" c="Read: this" d="data:image/gif,a"></x-listed>`;
    expect(cleaned(own, options)).toBe(own);
  });

  it('gives plain elements, also when the markup asks for a special one', () => {
    useCleaner();
    const name = `x-button-${cleaner === 'DOMPurify' ? 'a' : 'b'}`;
    class Special extends HTMLButtonElement {}
    customElements.define(name, Special, { extends: 'button' });
    const container = document.createElement('div');
    container.append(
      document.importNode(
        cleanHtml(`<button is="${name}" class="a"><b>Go</b></button>`, PORTLET),
        true,
      ),
    );
    expect(container.innerHTML).toBe('<button class="a"><b>Go</b></button>');
    expect(container.firstChild).not.toBeInstanceOf(Special);
    const form = '<form is="x-form" action="/a"><input name="localName"></form>Text';
    expect(cleaned(form)).toMatch(/Text$/);
  });

  it('is fast with many elements and names', () => {
    useCleaner();
    const html = Array.from({ length: 5000 }, (_, index) => `<x-a a${index}></x-a>`).join('');
    const start = performance.now();
    cleaned(html, { ...PORTLET, keepsElement: () => true });
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('gives nodes that are not part of the page yet, so no image loads', () => {
    useCleaner();
    expect(cleanHtml('<img src="/a.png">', PORTLET).ownerDocument).not.toBe(document);
  });
});
