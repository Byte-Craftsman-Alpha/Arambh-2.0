import {build} from 'esbuild';
import {cp,mkdir,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=join(root,'.vercel/output'),fn=join(out,'functions/api/console.func');
const json=(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n');
await rm(out,{recursive:true,force:true});await mkdir(fn,{recursive:true});
await cp(join(root,'dist'),join(out,'static'),{recursive:true});
const archive=join(root,'artifacts/aarambh-vercel-source.tar.gz');
assert((await stat(archive)).size<4194304,'Source archive exceeds the safe 4 MiB response budget.');
await mkdir(join(fn,'handoff'),{recursive:true});
await cp(archive,join(fn,'handoff/aarambh-vercel-source.tar.gz'));
for(const name of ['art/pass-template.jpg','art/certificate-template.jpg','art/certificate-1st.jpg','art/certificate-2nd.jpg','art/certificate-3rd.jpg','fonts/spacebold.ttf','fonts/mono.ttf','fonts/jersey.ttf','fonts/serif.ttf']){const folder=name.split('/')[0];await mkdir(join(fn,'render-assets',folder),{recursive:true});await cp(join(root,'public',name),join(fn,'render-assets',name));}
await build({absWorkingDir:root,entryPoints:['server/dispatch.mjs'],outfile:join(fn,'handler.cjs'),bundle:true,platform:'node',target:'node22',format:'cjs',minify:true,sourcemap:false,legalComments:'none',footer:{js:'module.exports = module.exports.default;'}});
await json(join(fn,'.vc-config.json'),{runtime:'nodejs22.x',launcherType:'Nodejs',handler:'handler.cjs',shouldAddHelpers:true,maxDuration:30});
// Only the listed URLs reach the function. Internal helpers never become routes.
await json(join(out,'config.json'),{version:3,routes:[
  {src:'^/(.*)$',headers:{'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Permissions-Policy':'camera=(self), microphone=(), geolocation=()'},continue:true},
  {src:'^/assets/(.*)$',headers:{'Cache-Control':'public, max-age=31536000, immutable'},continue:true},
  {src:'^/(art|fonts|documents)/(.*)$',headers:{'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400'},continue:true},
  {src:'^/api/(event|session|teams|participants|posts|results|certificates|source|passes|designs|imports|scanner|screen|leaderboard)/?$',dest:'/api/console?__resource=$1'},
  {src:'^/api/.*$',status:404},
  {src:'^/(?:\\.env(?:\\..*)?|\\.git(?:/.*)?|server(?:/.*)?|supabase(?:/.*)?|scripts(?:/.*)?|vercel\\.json)$',status:404},
  {handle:'filesystem'}
]});
async function size(dir){let total=0;for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);total+=e.isDirectory()?await size(p):(await stat(p)).size;}return total}
const fsize=await size(fn),ssize=await size(join(out,'static'));
assert(fsize<10000000,'Function exceeded the conservative 10 MB project budget.');
assert(ssize<15000000,'Static output exceeded the 15 MB project budget.');
assert.deepEqual(await readdir(join(out,'functions/api')),['console.func']);
const manifest=JSON.parse(await readFile(join(fn,'.vc-config.json'),'utf8'));assert(!manifest.environment,'Do not embed secrets in the function manifest.');
console.log(`Vercel output verified: 1 Node function (${(fsize/1e6).toFixed(2)} MB), ${(ssize/1e6).toFixed(2)} MB static, 30s timeout, no cron jobs.`);
