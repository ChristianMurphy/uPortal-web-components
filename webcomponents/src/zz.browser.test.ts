import { it } from 'vite-plus/test';
import { cleanCss } from './lib/clean-css';
import './components/esco/esco-content-grid';
it('t', { timeout: 60000 }, async () => {
  const o: string[] = [];
  for (const part of ['a', 'a:b', '.a', ':is(a)', 'a,', '[a]']) {
    const css = `${part.repeat(100_000 / part.length)}a { color: red; }`;
    let s = performance.now(); const sheet = new CSSStyleSheet(); sheet.replaceSync(css); const native = performance.now() - s;
    s = performance.now(); const t = (sheet.cssRules[0] as CSSStyleRule | undefined)?.selectorText.length; const text = performance.now() - s;
    s = performance.now(); cleanCss(css, location.href, '.box', () => {});
    o.push(`#${part} native=${native.toFixed(0)} text=${text.toFixed(0)} len=${t} clean=${(performance.now() - s).toFixed(0)}`);
  }
  document.body.innerHTML = '<esco-content-grid portlet-api-url="/none" style="width: 400px"></esco-content-grid>';
  const e = document.querySelector('esco-content-grid')!;
  for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 300)); o.push(`#${i} inner=${innerWidth} w=${e.getBoundingClientRect().width} d=${getComputedStyle(e).display} class=${[...e.shadowRoot!.querySelectorAll('[class]')].slice(0, 4).map((x) => x.className).join('|')} toggle=${Boolean(e.shadowRoot!.querySelector('.filter-toggle'))}`); }
  throw new Error(o.join('\n'));
});
