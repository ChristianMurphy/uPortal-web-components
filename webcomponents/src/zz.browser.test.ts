import { it } from 'vite-plus/test';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const frame = () => new Promise((done) => requestAnimationFrame(done));
it('t', { timeout: 110000 }, async () => {
  const o: string[] = [];
  const ways: [string, (l: HTMLElement) => void][] = [
    ['nothing', () => {}],
    ['scrollBy 0 instant', (l) => l.scrollBy({ left: 0, behavior: 'instant' })],
    ['scrollTo same instant', (l) => l.scrollTo({ left: l.scrollLeft, behavior: 'instant' })],
    ['scrollLeft same', (l) => { l.scrollLeft = l.scrollLeft; }],
    ['scrollBy 0 smooth', (l) => l.scrollBy({ left: 0, behavior: 'smooth' })],
    ['nudge', (l) => { const at = l.scrollLeft; l.scrollLeft = at + 1; if (l.scrollLeft === at) l.scrollLeft = at - 1; l.scrollLeft = at; }],
    ['overflow', (l) => { l.style.overflow = 'hidden'; void l.scrollLeft; l.style.overflow = 'auto'; }],
  ];
  for (const from of [0, 300, 1400]) for (const when of ['at once', 'next frame', '50ms']) for (const [name, way] of ways) {
    const l = document.createElement('div'); l.style.cssText = 'width:600px;height:50px;overflow:auto';
    l.innerHTML = '<div style="width:2000px;height:20px"></div>'; document.body.append(l); l.scrollLeft = from; await wait(60);
    let ends = 0; l.addEventListener('scrollend', () => { ends += 1; });
    l.scrollBy({ left: from === 1400 ? -600 : 600, behavior: 'smooth' });
    if (when === 'next frame') await frame(); if (when === '50ms') await wait(50);
    const at = l.scrollLeft; way(l); const after = l.scrollLeft; await wait(700);
    o.push(`#${from} ${when}, ${name}: at ${at} after ${after} end ${l.scrollLeft} scrollends ${ends}`); l.remove();
  }
  throw new Error(`${navigator.userAgent}\n${o.join('\n')}`);
});
