const fs = require('fs'),
  z = require('zlib');
const O = process.argv[2];
const g = (f) => z.gzipSync(fs.readFileSync(f), { level: 9 }).length;
const P = {
  'waffle+carousel': ['waffle-menu', 'content-carousel'],
  'waffle+carousel+esco': ['waffle-menu', 'content-carousel', 'esco'],
  dashboard: ['dashboard'],
  'dashboard+waffle+profile': ['dashboard', 'waffle-menu', 'user-profile-menu'],
  esco: ['esco'],
  'waffle only': ['waffle-menu'],
  'eyebrow only': ['eyebrow-user-info'],
  'all eight': [
    'waffle-menu',
    'content-carousel',
    'esco',
    'dashboard',
    'content',
    'user-profile-menu',
    'eyebrow-user-info',
    'sidebar-nav',
  ],
};
const walk = (d, f, seen) => {
  if (seen.has(f)) return;
  seen.add(f);
  for (const m of fs.readFileSync(d + f, 'utf8').matchAll(/(?:from|import)"\.\/([^"]+)"/g))
    walk(d, m[1], seen);
};
for (const [n, fsn] of Object.entries(P)) {
  const now = fsn.reduce((s, f) => s + g(`build/${O}-full/${f}.js`), 0),
    x = fsn.reduce((s, f) => s + g(`build/${O}-full/${f}.js`) - g(`build/${O}-nox/${f}.js`), 0);
  const r = (k) => {
    const s = new Set();
    fsn.forEach((f) => walk(`build/${O}-${k}/`, f + '.js', s));
    return [[...s].reduce((a, f) => a + g(`build/${O}-${k}/${f}`), 0), s.size];
  };
  console.log(
    n.padEnd(26),
    'now',
    now,
    'of it xstate',
    x,
    '| split',
    ...r('split'),
    '| xstate+lit groups',
    ...r('group'),
  );
}
