# measure.sh <out>
O=$1; rm -rf build/$O-full build/$O-nox build/$O-split build/$O-group
for c in waffle-menu content-carousel esco dashboard content user-profile-menu eyebrow-user-info sidebar-nav; do
 COMPONENT=$c OUT=build/$O-full npx vp build -c measure.config.ts >/dev/null 2>$O.err || tail -5 $O.err
 COMPONENT=$c ESM= EXTERNAL=xstate OUT=build/$O-nox npx vp build -c measure.config.ts >/dev/null 2>$O.err || tail -5 $O.err
done
SHARED=1 OUT=build/$O-group npx vp build -c measure.config.ts >/dev/null 2>$O.err || tail -5 $O.err
OUT=build/$O-split npx vp build -c measure.config.ts >/dev/null 2>$O.err || tail -5 $O.err
node - $O <<'N'
const fs=require('fs'),z=require('zlib'),O=process.argv[2];
const sz=f=>{const b=fs.readFileSync(f);return [b.length,z.gzipSync(b,{level:9}).length,z.brotliCompressSync(b).length]};
console.log('file'.padEnd(20),'min/gzip/brotli','| without xstate','| xstate gzip, brotli');
for(const f of fs.readdirSync(`build/${O}-full`).filter(f=>f.endsWith('.js'))){const a=sz(`build/${O}-full/${f}`),b=sz(`build/${O}-nox/${f}`);console.log(f.padEnd(24),a.join('/'),'|',b.join('/'),'|',a[1]-b[1],a[2]-b[2])}
for(const k of ['split','group']){console.log('--',k);for(const f of fs.readdirSync(`build/${O}-${k}`).filter(f=>f.endsWith('.js'))){console.log(f.padEnd(34),sz(`build/${O}-${k}/${f}`).join('/'),(fs.readFileSync(`build/${O}-${k}/${f}`,'utf8').match(/from"\.\/[^"]+"|import"\.\/[^"]+"/g)||[]).join(' '))}}
N
