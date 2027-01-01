import { it } from 'vite-plus/test';
import { cleanCss } from './lib/clean-css';
it('t', { timeout: 110000 }, () => {
  const o: string[] = [];
  const shapes: [string, (n: number) => string][] = [
    ['descendant', (n) => `${'.a '.repeat(n / 3)}b`], ['child', (n) => `${'.a>'.repeat(n / 3)}b`], ['adjacent', (n) => `${'.a+'.repeat(n / 3)}b`], ['sibling', (n) => `${'.a~'.repeat(n / 3)}b`],
    ['tags', (n) => `${'b '.repeat(n / 2)}b`], ['quoted', (n) => `b${'[a="b"]'.repeat(n / 7)}`], ['quoted long', (n) => `b${'[a="bcdefghijklmnop"]'.repeat(n / 21)}`], ['quoted one', (n) => `b[a="${'x'.repeat(n)}"]`],
    ['quoted space', (n) => `b${'[a="b c"]'.repeat(n / 9)}`], ['list of classes', (n) => `${'.a,'.repeat(n / 3)}b`], ['not', (n) => `b${':not(.a)'.repeat(n / 8)}`], ['not list', (n) => `b:not(${'.a,'.repeat(n / 3)}b)`], ['is list', (n) => `b:is(${'.a,'.repeat(n / 3)}b)`],
    ['999 parts each', (n) => Array.from({ length: n / 2000 }, () => '.a'.repeat(990)).join(',')], ['comments', (n) => `${'.a/**/'.repeat(n / 6)}`], ['escapes', (n) => `${'.\\61 '.repeat(n / 5)}b`], ['spaced compound', (n) => `b${'[a = b]'.repeat(n / 7)}`], ['classic', (n) => '.a{top:0}'.repeat(n / 9)],
  ];
  for (const [name, make] of shapes) for (const n of [25000, 100000]) {
    const css = name === 'classic' ? make(n) : `${make(n)}{color:red}`;
    let s = performance.now(); const sheet = new CSSStyleSheet(); sheet.replaceSync(css); const native = performance.now() - s;
    s = performance.now(); let r = 'ok'; try { cleanCss(css, location.href, '.box', () => {}); } catch (e) { r = String(e).slice(-22); }
    o.push(`#${name} ${n} native=${native.toFixed(0)} clean=${(performance.now() - s).toFixed(0)} ${r}`);
  }
  throw new Error(o.join('\n'));
});
