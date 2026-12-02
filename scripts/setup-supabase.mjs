import {createClient} from '@supabase/supabase-js';
import {readFile} from 'node:fs/promises';
import './check-env.mjs';
if(process.exitCode)process.exit(process.exitCode);
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const take=r=>{if(r.error)throw new Error('Supabase setup failed ('+(r.error.code||r.error.status||'database')+'). Verify the migration and project settings.');return r.data};
const seed=JSON.parse(await readFile(new URL('../supabase/public-content.json',import.meta.url),'utf8'));
// Seed only empty resources. Never overwrite an organizer's event edits or publish private records.
for(const [table,rows] of [['ar_event',seed.event],['ar_tracks',seed.tracks],['ar_posts',seed.posts]]){
 if(!take(await db.from(table).select('id').limit(1)).length){take(await db.from(table).insert(rows).select('id'));console.log('Seeded '+table);}
}
if(process.argv.includes('--accounts')){
 for(const [name,pwKey,idKey] of [['organizer','BOOTSTRAP_ORGANIZER_PASSWORD','AARAMBH_ORGANIZER_USER_ID'],['demo','BOOTSTRAP_DEMO_PASSWORD','AARAMBH_DEMO_USER_ID']]){
  let id=process.env[idKey];
  if(id){const {user}=take(await db.auth.admin.getUserById(id));if(user?.email!==name+'@aarambh.events')throw new Error(idKey+' does not match the intended account.');}
  else {
   const password=process.env[pwKey];if(!password||password.length<16)throw new Error('Fresh setup requires a unique password (16+ characters) in '+pwKey+'.');
   const {user}=take(await db.auth.admin.createUser({email:name+'@aarambh.events',password,email_confirm:true,app_metadata:{aarambh_access:true,aarambh_username:name,aarambh_role:name==='organizer'?'organizer':'demo'}}));id=user.id;
  }
  if(name==='organizer')take(await db.from('ar_staff').upsert({user_id:id}).select('user_id'));
  console.log(idKey+'='+id+' (non-secret account ID; set this in .env and Vercel)');
 }
}
console.log('Setup complete. Existing data and existing passwords were not changed.');
