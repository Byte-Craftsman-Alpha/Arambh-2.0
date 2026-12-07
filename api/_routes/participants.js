import db from '../_lib/db-client.js';
import { randomUUID } from 'node:crypto';
import { auth,cors,done,fail,take,text } from '../_lib/access.js';
import { invalidate, invalidatePrefix } from '../_lib/cache.js';
import { readTeam,storeTeam } from '../_lib/vault.js';
import { DEMO_ID, ADMIN_USERNAME, DEMO_USERNAME } from '../_lib/portal-session.js';
import {addRef,fallbackCode,cleanCode,codeValid} from '../_lib/credentials.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const participant=(b)=>{
 const name=text(b.name,101),year=String(b.year||'');
 if(!name||name.length>100||!['1','2'].includes(year))fail(400,'Enter a full name and BTech year 1 or 2.');
 return {name,year};
};
async function roster(id){
 if(!uuid(id)||(DEMO_ID&&id===DEMO_ID))fail(400,'Choose a live team. The demo workspace cannot be changed.');
 const raw=take(await db.from('ar_teams').select('*').eq('user_id',id).maybeSingle());
 if(!raw)fail(404,'This team no longer exists.');return {raw,team:readTeam(raw)};
}
async function saveMembers(raw,members){
 const updated=take(await db.from('ar_teams').update(storeTeam({members,email:members[0]?.username?members[0].username+'@aarambh.events':members.length?readTeam(raw).email:'',status:'Under review'},raw.user_id)).eq('user_id',raw.user_id).eq('members',JSON.stringify(raw.members)).select('user_id').maybeSingle());
 if(!updated)fail(409,'The roster changed in another session. Refresh it before trying again.');
}
function uniqueName(members,name,except=-1){if(members.some((m,i)=>i!==except&&m.name.toLowerCase()===name.toLowerCase()))fail(409,'That name is already on this team. Use a distinct full name.');}
function validPassword(p){if(typeof p!=='string'||p.length<12||p.length>128)fail(400,'Use a password between 12 and 128 characters.');}
async function managedAccount(m,teamId){
 if(!m.id)return null;
 const {data,error}=await db.auth.admin.getUserById(m.id);
 if(error||!data.user)fail(409,'The assigned account could not be located.');
 const u=data.user;
 if(u.app_metadata?.aarambh_workspace!==teamId||u.app_metadata?.aarambh_role!=='participant'||(DEMO_ID&&u.id===DEMO_ID)||take(await db.from('ar_staff').select('user_id').eq('user_id',u.id).maybeSingle()))fail(403,'Only participant accounts assigned to this workspace may be managed here.');
 return u;
}
export default async function handler(req,res){
 if(cors(req,res))return;
 try{
  await auth(req,true);const b=req.body||{};
  if(!['POST','PUT','DELETE'].includes(req.method))return res.status(405).json({error:'Method not allowed.'});
  if(req.method==='POST'){
   const m=participant(b);const username=String(b.username||'').trim().toLowerCase();
   if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)||[ADMIN_USERNAME,DEMO_USERNAME,'admin','organizer','demo','staff'].includes(username))fail(400,'Choose a non-reserved username: 3–32 lowercase letters, numbers, dots, dashes or underscores.');
   validPassword(b.password);
   const fresh=b.team_id==='new';const id=fresh?randomUUID():b.team_id;
   const teamCode=fresh?(cleanCode(b.team_code)||fallbackCode(id)):'';
   if(fresh&&!codeValid(teamCode))fail(400,'Use a team ID of 3–32 letters, numbers, dashes or underscores.');
   const current=fresh?null:await roster(id);
   if(current){if(current.team.members.length>=5)fail(409,'This team already has five participants.');uniqueName(current.team.members,m.name);}
   const name=text(b.team_name,80),college=text(b.college,200),track_id=Number(b.track_id);
   if(fresh&&(!name||!college||!Number.isInteger(track_id)||!take(await db.from('ar_tracks').select('id').eq('id',track_id).maybeSingle())))fail(400,'Enter a team name, institution, and valid track.');
   const email=username+'@aarambh.events';
   const created=await db.auth.admin.createUser({email,password:b.password,email_confirm:true,app_metadata:{aarambh_username:username,aarambh_access:true,aarambh_workspace:id,aarambh_role:'participant'}});
   if(created.error){if(['email_exists','user_already_exists'].includes(created.error.code)||created.error.message.toLowerCase().includes('already'))fail(409,'This username is in use. Choose another.');fail(400,'The participant login could not be created. Check the username and password.');}
   const member={...m,id:created.data.user.id,username};
   try{
    if(fresh){take(await db.from('ar_teams').insert(storeTeam({user_id:id,name,college,email,track_id,members:[member],project:'',deck:'',video:'',status:'Under review'},id)).select('user_id').single());try{await addRef(id,teamCode)}catch(e){await db.from('ar_teams').delete().eq('user_id',id);throw e}}
    else await saveMembers(current.raw,[...current.team.members,member]);
    invalidate('team:'+id);invalidatePrefix('scanner:');
   }catch(e){await db.auth.admin.deleteUser(member.id);throw e}
   return res.status(201).json({team_id:id,member});
  }
  const {raw,team}=await roster(b.team_id);
  const idx=b.member_id?team.members.findIndex(m=>m.id===b.member_id):Number(b.index);
  if(!Number.isInteger(idx)||idx<0||idx>=team.members.length)fail(404,'Participant not found.');
  const old=team.members[idx];if(old.name!==b.original_name||old.year!==b.original_year||((old.id||null)!==(b.member_id||null)))fail(409,'This participant changed. Refresh the directory before continuing.');
  const account=await managedAccount(old,team.user_id);
  if(req.method==='DELETE'){
   // Removing membership first revokes portal access, even before Auth cleanup completes.
   await saveMembers(raw,team.members.filter((_,i)=>i!==idx));
   if(old.id)take(await db.from('ar_passes').delete().eq('owner',old.id));
   if(account){const r=await db.auth.admin.deleteUser(account.id);if(r.error)console.error('Removed roster membership; Auth cleanup requires operator attention.');}
   invalidate('team:'+team.user_id);invalidatePrefix('scanner:');
   return res.json({ok:true});
  }
  const m=participant(b);uniqueName(team.members,m.name,idx);
  if(b.password){validPassword(b.password);if(!account)fail(400,'This legacy roster entry has no assigned login.');}
  const next=team.members.map((v,i)=>i===idx?{...v,...m}:v);
  await saveMembers(raw,next);
  invalidate('team:'+team.user_id);invalidatePrefix('scanner:');
  if(b.password){const r=await db.auth.admin.updateUserById(account.id,{password:b.password,app_metadata:{...account.app_metadata,aarambh_session_epoch:randomUUID()}});if(r.error)fail(400,'The profile was updated, but the password reset was not accepted.');}
  return res.json({team_id:team.user_id,member:next[idx]});
 }catch(e){done(res,e)}
}
