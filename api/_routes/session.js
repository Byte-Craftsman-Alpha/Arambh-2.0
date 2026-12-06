import db from '../_lib/db-client.js';
import {randomUUID} from 'node:crypto';
import {cors,done,fail} from '../_lib/access.js';
import {checkPassword,resolveSession,issueSession,endSession,requireWriteOrigin} from '../_lib/portal-session.js';
export default async function handler(req,res){
 if(cors(req,res))return;
 try{
  if(req.method==='GET'){const a=await resolveSession(req);return res.json({user:a?.info||null,expiresAt:a?.expiresAt||0})}
  requireWriteOrigin(req);
  if(req.method==='DELETE'){await endSession(req,res);return res.json({user:null})}
  if(req.method==='POST'){
   const {username,password}=req.body||{};
   const {info,session}=await checkPassword(username,password);await issueSession(req,res,info,session);
   return res.json({user:info});
  }
  if(req.method==='PUT'){
   const a=await resolveSession(req);if(!a)fail(401,'Sign in to continue.');if(a.info.demo)fail(403,'The demo account is read-only.');
   const {currentPassword,password}=req.body||{};if(typeof password!=='string'||password.length<12||password.length>128)fail(400,'Choose a password with 12–128 characters.');
   await checkPassword(a.info.username,currentPassword);const {error}=await db.auth.admin.updateUserById(a.user.id,{password,app_metadata:{...a.user.app_metadata,aarambh_session_epoch:randomUUID()}});if(error)fail(400,'The new password could not be accepted.');
   await endSession(req,res);return res.json({user:null});
  }
  return res.status(405).json({error:'Method not allowed.'});
 }catch(e){done(res,e)}
}
