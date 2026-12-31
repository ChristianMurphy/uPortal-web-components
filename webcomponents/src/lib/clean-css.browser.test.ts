import { describe, expect, it } from 'vite-plus/test';
import { cleanCss } from './clean-css';

const BASE = `${location.origin}/news/css/news.css`;

function cleaned(css: string, base = BASE): string {
  return Array.from(cleanCss(css, base, '.box').cssRules, ({ cssText }) => cssText)
    .join(' ')
    .replaceAll(/\s+/g, ' ');
}

describe('cleanCss', () => {
  it.each([
    ['a { color: red; }', '.box a { color: red; }'],
    ['a, b:is(i, u)::before { color: red; }', '.box a, .box b:is(i, u)::before { color: red; }'],
    ['[title="a,b)"], i { color: red; }', '.box [title="a,b)"], .box i { color: red; }'],
    [':host { color: red; }', '.box :host { color: red; }'],
    ['@media print { a { color: red; } }', '@media print { .box a { color: red; } }'],
    [
      '@supports (color: red) { a { color: red; } }',
      '@supports (color: red) { .box a { color: red; } }',
    ],
    ['@keyframes b { 0% { color: red; } }', '@keyframes b { 0% { color: red; } }'],
    ['a { margin: var(--b); --b: 1px; }', '.box a { margin: var(--b); --b: 1px; }'],
    ['a { position: absolute; z-index: 9; }', '.box a { position: absolute; z-index: 9; }'],
  ])('keeps %s', (css, expected) => {
    expect(cleaned(css)).toBe(expected);
  });

  it.each([
    ['@import url("/a.css"); a { color: red; }', '.box a { color: red; }'],
    ['@font-face { font-family: a; src: url("/a.woff"); }', ''],
    ['a { position: fixed; color: red; }', '.box a { color: red; }'],
    ['a { position: var(--b); }', '.box a { }'],
    ['a { background-image: url("https://other.example/a.png"); }', '.box a { }'],
    [
      'a { background-image: url("//other.example/a.png"), none; color: red; }',
      '.box a { color: red; }',
    ],
    ['a { background-image: url("data:text/html,b"); }', '.box a { }'],
    ['a { background-image: image-set("https://other.example/a.png" 1x); }', '.box a { }'],
    ['a { --b: url(https://other.example/a.png); }', '.box a { }'],
    ['a { --b: u\\72l(https://other.example/a.png); }', '.box a { }'],
    [
      '@keyframes b { 0% { background-image: url("https://other.example/a"); } }',
      '@keyframes b { 0% { } }',
    ],
  ])('removes what is not wanted in %s', (css, expected) => {
    expect(cleaned(css)).toBe(expected);
  });

  it('removes an address behind a variable', () => {
    expect(cleaned('a { background: var(--b) url(https://other.example/a.png); }')).not.toContain(
      'other',
    );
  });

  it('takes the images of its own origin from where the sheet is', () => {
    const [image, data] = ['../img/a.png', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='];
    expect(cleaned(`a { background-image: url(${image}); }`)).toContain(
      `url("${location.origin}/news/img/a.png")`,
    );
    expect(cleaned(`a { background-image: url("${data}"); }`)).toContain(data);
  });

  it('cleans the rules inside a rule', () => {
    const css = 'a { & b { position: fixed; color: red; } }';
    expect(cleaned(css)).toBe('.box a { & b { color: red; } }');
  });
});
