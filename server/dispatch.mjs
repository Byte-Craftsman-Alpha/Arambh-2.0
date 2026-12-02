// Vercel packages the resource handlers and the admin handoff into one Node function.
// Keep imports static and allowlisted; client input never becomes an import path.
const routes=new Map([
  ['event',()=>import('../api/event.js')],
  ['session',()=>import('../api/session.js')],
  ['teams',()=>import('../api/teams.js')],
  ['participants',()=>import('../api/participants.js')],
  ['posts',()=>import('../api/posts.js')],
  ['results',()=>import('../api/results.js')],
  ['certificates',()=>import('../api/certificates.js')],
  ['source',()=>import('../api/source.js')],
  ['passes',()=>import('../api/passes.js')],
  ['designs',()=>import('../api/designs.js')],
  ['imports',()=>import('../api/imports.js')],
]);
export default async function dispatch(req,res){
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Aarambh-Runtime','shared-node');
  const url=new URL(req.url||'/', 'http://localhost');
  const path=url.pathname.match(/^\/api\/([a-z]+)\/?$/)?.[1];
  const name=routes.has(path)?path:req.query?.__resource||url.searchParams.get('__resource');
  const load=routes.get(name);
  if(!load)return res.status(404).json({error:'Unknown API resource.'});
  if(!['GET','POST','PUT','DELETE','OPTIONS'].includes(req.method))return res.status(405).json({error:'Method not allowed.'});
  if(Number(req.headers['content-length']||0)>4000000)return res.status(413).json({error:'Request exceeds the 4 MB application limit.'});
  try{
    if(req.method!=='GET'&&req.method!=='OPTIONS'&&req.body&&Buffer.byteLength(JSON.stringify(req.body))>4000000)return res.status(413).json({error:'Request exceeds the 4 MB application limit.'});
    if(!process.env.NEXT_PUBLIC_SUPABASE_URL||!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||!process.env.SUPABASE_SERVICE_ROLE_KEY)return res.status(503).json({error:'The event server is not configured. Check the server environment settings.'});
    const handler=(await load()).default;
    return await handler(req,res);
  }catch{
    // Never return environment values, request bodies, cookies, or stack traces.
    if(!res.headersSent)return res.status(500).json({error:'The event service could not complete this request.'});
    res.end();
  }
}
