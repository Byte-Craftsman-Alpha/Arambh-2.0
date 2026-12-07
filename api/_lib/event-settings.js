import {randomUUID} from 'node:crypto';
import db from './db-client.js';
import {fail,take} from './access.js';
import {invalidate} from './cache.js';
const fields={title:48,tagline:120,description:600,organizer:180,venue:180,day:80,fee:100,brief:6000,eligibility:4000,shortlisting:5000,rewards:4000,contact:120,email:254,phone:32,unstop:1800,deadline:80};
const clean=(v,n,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>n)fail(400,`Enter a valid ${label} (up to ${n} characters).`);return v.trim()};
export async function updateEvent(b){
 const current=take(await db.from('ar_event').select('info').eq('id',1).single()).info;
 if((b.revision||'')!==(current._revision||''))fail(409,'Another administrator updated these details. Reload the editor before saving.');
 if(!b.info||typeof b.info!=='object')fail(400,'Event details are required.');
 const out={...current};for(const [field,max] of Object.entries(fields))out[field]=clean(b.info[field],max,field);
 if(!/^\S+@\S+\.\S+$/.test(out.email))fail(400,'Enter a valid contact email.');
 if(!/^[+\d() .-]{6,32}$/.test(out.phone))fail(400,'Enter a valid contact phone number.');
 let url;try{url=new URL(out.unstop)}catch{}if(!url||url.protocol!=='https:'||url.username||url.password)fail(400,'The official listing must use a valid HTTPS URL.');
 if(!Number.isFinite(Date.parse(out.deadline))||!/(Z|[+-]\d{2}:\d{2})$/.test(out.deadline))fail(400,'Enter a deadline with a timezone.');
 const steps=b.info.timeline;if(!Array.isArray(steps)||steps.length<1||steps.length>15)fail(400,'Provide between 1 and 15 timeline stages.');
 out.timeline=steps.map(p=>({title:clean(p?.title,160,'stage title'),date:clean(p?.date,80,'stage date'),time:clean(p?.time,80,'stage time'),body:clean(p?.body,1600,'stage description')}));
 if(!Array.isArray(b.info.awards)||b.info.awards.length!==3)fail(400,'All three podium titles are required.');out.awards=b.info.awards.map(x=>clean(x,100,'podium title'));
 out._revision=randomUUID();let q=db.from('ar_event').update({info:out}).eq('id',1);
 q=current._revision?q.eq('info->>_revision',current._revision):q.is('info->>_revision',null);
 const row=take(await q.select('info').maybeSingle());if(!row)fail(409,'Event details changed. Reload the editor to see the latest version.');invalidate('event:meta');return row;
}
