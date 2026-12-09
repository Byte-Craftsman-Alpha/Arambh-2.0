import {mkdtemp,cp,readFile,readdir,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,relative,basename} from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));const temp=await mkdtemp(join(tmpdir(),'aarambh-source-'));const project=join(temp,'aarambh-vercel');
try{
 await mkdir(project);await mkdir(join(root,'artifacts'),{recursive:true});
 const entries=['api','server','scripts','src','public','supabase','package.json','package-lock.json','index.html','vite.config.ts','tsconfig.json','tsconfig.app.json','tsconfig.node.json','eslint.config.js','.gitignore','.vercelignore','.env.example','README.md','OPERATIONS.md','CREDENTIALS.md','CREDENTIAL-QA.md'];
 for(const name of entries){
   try{await cp(join(root,name),join(project,name),{recursive:true,filter:p=>basename(p)!=='.temp'&&(!/^\.env(?:\.|$)/.test(basename(p))||basename(p)==='.env.example')});}
   catch(error){
     // Some deployment uploaders omit ignore files. Preserve safe exclusions in the handoff.
     if(error.code!=='ENOENT'||!['.gitignore','.vercelignore'].includes(name))throw error;
     await writeFile(join(project,name),'.env\n.env.*\n!.env.example\n.vercel/\n.agon-env/\nnode_modules/\ndist/\nartifacts/\n*.pem\n*.key\n*.p12\n');
   }
 }
 // The managed workspace can contain platform-provided public bindings. Never export those bindings.
 const config=JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));delete config.env;delete config.build;
 await writeFile(join(project,'vercel.json'),JSON.stringify(config,null,2)+'\n');
 const template=join(project,'.env.example');
 await writeFile(template,(await readFile(template,'utf8')).replace(/^([A-Z][A-Z0-9_]*)=.*$/gm,'$1='));
 // Remove editor/recording instrumentation from the independent handoff, without changing the live layout.
 const html=await readFile(join(project,'index.html'),'utf8');await writeFile(join(project,'index.html'),html.replace(/\s*<script\b[^>]*\bdata-(?:arena-(?:recording|views)|element-picker)\b[^>]*>[\s\S]*?<\/script>/gi,''));
 const keys=['SUPABASE_SERVICE_ROLE_KEY','BOOTSTRAP_ORGANIZER_PASSWORD','BOOTSTRAP_DEMO_PASSWORD','NEXT_PUBLIC_SUPABASE_ANON_KEY','VITE_SUPABASE_ANON_KEY'];
 const secrets=keys.map(k=>process.env[k]).filter(v=>v&&v.length>7);
 async function inspect(dir){for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isSymbolicLink())throw Error('Unexpected source symlink: '+relative(project,p));if(e.isDirectory()){await inspect(p);continue}if((/^\.env($|\.)/.test(e.name)&&e.name!=='.env.example')||/\.(?:pem|p12|key)$/.test(e.name))throw Error('Private file in source export.');const buf=await readFile(p);if(secrets.some(s=>buf.includes(Buffer.from(s))))throw Error('Environment value detected in '+relative(project,p));}}
 await inspect(project);const target=join(root,'artifacts','aarambh-vercel-source.tar.gz');execFileSync('tar',['-czf',target,'-C',temp,'aarambh-vercel']);console.log('Created artifacts/aarambh-vercel-source.tar.gz (source and public seed only; no live credentials or private database rows).');
}finally{await rm(temp,{recursive:true,force:true});}
