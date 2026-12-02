// Explicit, trusted local maintenance only. Never called by a build or by an API route.
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import './check-env.mjs';
if(process.exitCode)process.exit(process.exitCode);
const id=process.env.AARAMBH_ORGANIZER_USER_ID;
const password=process.env.BOOTSTRAP_ORGANIZER_PASSWORD;
if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id||'')||!password||password.length<16||password.length>128){
  throw new Error('Set the verified administrator Auth UUID and a unique 16–128 character BOOTSTRAP_ORGANIZER_PASSWORD in your private .env.');
}
const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const [account,role]=await Promise.all([client.auth.admin.getUserById(id),client.from('ar_staff').select('user_id').eq('user_id',id).maybeSingle()]);
const user=account.data?.user;
if(account.error||role.error||!role.data||!user||user.id!==id||user.email!=='organizer@aarambh.events'||user.app_metadata?.aarambh_workspace){
  throw new Error('Administrator identity and staff assignment could not be verified. No password was changed.');
}
const updated=await client.auth.admin.updateUserById(id,{password,app_metadata:{...user.app_metadata,aarambh_session_epoch:randomUUID()}});
if(updated.error)throw new Error('Supabase did not accept the password change. Check the project and password policy.');
console.log('Administrator password updated. Existing portal sessions are invalidated. No credentials were printed.');
