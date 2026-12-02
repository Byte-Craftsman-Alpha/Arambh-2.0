import {randomBytes,createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import db from '../db-client.js';
import {open,seal,storeTeam} from './vault.js';

const COOKIE='__Host-aarambh';
const uuidOrNull=(v)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim())?v.trim():null;
export const DEMO_ID=uuidOrNull(process.env.AARAMBH_DEMO_USER_ID);
export const STAFF_ID=uuidOrNull(process.env.AARAMBH_ORGANIZER_USER_ID);
// Login labels are configurable; the underlying Auth identities and staff checks do not change.
export const ADMIN_USERNAME=(process.env.AARAMBH_ADMIN_USERNAME||'admin').trim().toLowerCase();
export const DEMO_USERNAME=(process.env.AARAMBH_DEMO_USERNAME||'demo').trim().toLowerCase();
if(![ADMIN_USERNAME,DEMO_USERNAME].every(v=>/^[a-z0-9][a-z0-9._-]{2,31}$/.test(v))||ADMIN_USERNAME===DEMO_USERNAME)throw new Error('Configure two distinct, valid portal usernames.');
const deny=(status,message)=>{throw Object.assign(new Error(message),{status})};
const checked=r=>{if(r.error)throw r.error;return r.data};
const digest=s=>createHash('sha256').update(s).digest('hex');
export const cookieId=req=>{const s=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);return s&&/^[a-f0-9]{64}$/.test(s)?digest(s):null};
function cookie(res,value,age){res.setHeader('Set-Cookie',`${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${age}`)}
function identity(u){
 if(DEMO_ID&&u?.id===DEMO_ID)return {id:u.id,username:DEMO_USERNAME,demo:true};
 if(STAFF_ID&&u?.id===STAFF_ID)return {id:u.id,username:ADMIN_USERNAME,demo:false};
 if(['organizer@aarambh.events','demo@aarambh.events'].includes(u?.email))return null;
 if(u?.app_metadata?.aarambh_role==='demo')return null;
 const handle=u?.app_metadata?.aarambh_username;
 if(u?.app_metadata?.aarambh_access===true&&typeof handle==='string'&&/^[a-z0-9][a-z0-9._-]{2,31}$/.test(handle)&&u.email===handle+'@aarambh.events')return {id:u.id,username:handle,demo:false};
 return null;
}
export function requireWriteOrigin(req){
 if(req.headers['x-aarambh-request']!=='portal'||!String(req.headers['content-type']||'').startsWith('application/json'))deny(403,'Use the event portal for this request.');
 // Compatibility mode skips only the origin checks, not the portal request requirements.
 const setting=(process.env.AARAMBH_VERIFY_REQUEST_ORIGIN||'false').trim().toLowerCase();
 if(setting==='false')return;
 if(req.headers['sec-fetch-site']==='cross-site')deny(403,'Cross-site request rejected.');
 if(req.headers.origin){let host;try{host=new URL(req.headers.origin).host}catch{}if(!host||host!==req.headers.host)deny(403,'Cross-site request rejected.')}
}
async function assignedIdentity(u){
 const info=identity(u),workspace=u?.app_metadata?.aarambh_workspace;
 if(!info||!workspace)return info;
 if(info.demo||u.app_metadata.aarambh_role!=='participant'||(DEMO_ID&&workspace===DEMO_ID))return null;
 const row=checked(await db.from('ar_teams').select('members').eq('user_id',workspace).maybeSingle());
 if(!row)return null;
 const members=open(row.members,'team/'+workspace+'/members');
 return members.some(m=>m.id===u.id)?{...info,individual:true}:null;
}
export async function resolveSession(req){
 const id=cookieId(req);if(!id)return null;
 const row=checked(await db.from('ar_portal_sessions').select('payload').eq('id',id).maybeSingle());if(!row)return null;
 let grant;try{grant=open(row.payload,'portal-session/'+id)}catch{return null}
 if(!Number.isFinite(grant.until)||grant.until<=Date.now())return null;
 const {data,error}=await db.auth.getUser(grant.accessToken);if(error||data.user?.id!==grant.owner)return null;
 const info=await assignedIdentity(data.user);if(!info||info.username!==grant.username||grant.epoch!==(data.user.app_metadata?.aarambh_session_epoch||0))return null;
 return {user:data.user,info,sessionId:id,expiresAt:grant.until};
}
export async function checkPassword(username,password){
 const bad=()=>deny(401,'Incorrect username or password.');
 if(typeof username!=='string'||typeof password!=='string'||!password||password.length>256)bad();
 const handle=username.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(handle))bad();
 const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const account=handle===ADMIN_USERNAME?'organizer':handle===DEMO_USERNAME?'demo':handle;
 if((account==='organizer'&&handle!==ADMIN_USERNAME)||(account==='demo'&&handle!==DEMO_USERNAME))bad();
 const {data,error}=await client.auth.signInWithPassword({email:account+'@aarambh.events',password});
 if(error?.status===429)deny(429,'Too many sign-in attempts. Please wait and try again.');
 if(error||!data.session)bad();const info=await assignedIdentity(data.user);if(!info||info.username!==handle)bad();
 return {info,session:data.session};
}
export async function issueSession(req,res,info,session){
 // Only this already-provisioned demo identity receives this fixed fictional fixture.
 if(DEMO_ID&&info.id===DEMO_ID){
  const existing=checked(await db.from('ar_teams').select('user_id').eq('user_id',DEMO_ID).maybeSingle());
  if(!existing){const row={user_id:DEMO_ID,email:'demo captain',name:'Nightwatch / Demo squad',college:'Meridian Institute · Demo campus',track_id:3,members:[{name:'Ari Vale',year:'2'},{name:'Mira Sol',year:'1'},{name:'Dev Rowan',year:'2'},{name:'Nia Hale',year:'1'},{name:'Theo Moss',year:'2'}],project:'Beacon Relay is a fictional offline-first message board for campus emergencies. Five devices exchange short status updates and relay help requests whenever a nearby connection becomes available.',deck:'/documents/nightwatch-demo.pdf',video:'',status:'Shortlisted'};
   const saved=await db.from('ar_teams').insert(storeTeam(row,DEMO_ID)).select('user_id').single();if(saved.error&&saved.error.code!=='23505')throw saved.error;
  }
 }
 const old=cookieId(req);if(old)checked(await db.from('ar_portal_sessions').delete().eq('id',old));
 const token=randomBytes(32).toString('hex'),id=digest(token),until=Math.min(Date.now()+60*60*1000,session.expires_at*1000);
 const payload=seal({owner:info.id,username:info.username,accessToken:session.access_token,until,epoch:session.user.app_metadata?.aarambh_session_epoch||0},'portal-session/'+id);
 checked(await db.from('ar_portal_sessions').delete().lt('expires_at',new Date().toISOString()));
 checked(await db.from('ar_portal_sessions').insert({id,payload,expires_at:new Date(until).toISOString()}).select('id').single());
 cookie(res,token,Math.max(0,Math.floor((until-Date.now())/1000)));
}
export async function endSession(req,res){const id=cookieId(req);if(id)checked(await db.from('ar_portal_sessions').delete().eq('id',id));cookie(res,'',0)}
