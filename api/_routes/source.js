import '../_lib/db-client.js';
import {auth,cors,done,fail} from '../_lib/access.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

// This is a build-time, credential-free snapshot, never an archive of the live filesystem.
export default async function handler(req,res){
  if(cors(req,res))return;
  try{
    if(req.method!=='GET')return res.status(405).json({error:'Method not allowed.'});
    await auth(req,true);
    const name='aarambh-vercel-source.tar.gz';
    const location=typeof __dirname==='string'?join(__dirname,'handoff',name):join(process.cwd(),'artifacts',name);
    let archive;
    try{archive=await readFile(location)}catch{fail(503,'The source package is unavailable. Rebuild this deployment to regenerate it.')}
    if(archive.length>4000000)fail(413,'The source package exceeds the application download limit.');
    res.setHeader('Content-Type','application/gzip');
    res.setHeader('Content-Disposition',`attachment; filename="${name}"`);
    res.setHeader('X-Content-Type-Options','nosniff');
    return res.status(200).send(archive);
  }catch(e){done(res,e)}
}
