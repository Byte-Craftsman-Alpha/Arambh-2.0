// Reads only local/process environment. Never prints a value or contacts a service.
const names=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY'];
const missing=names.filter(k=>!process.env[k]?.trim());
if(missing.length){console.error('Missing server settings: '+missing.join(', '));process.exitCode=1;}
else{
  let valid=false;try{valid=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).protocol==='https:'}catch{}
  if(!valid||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY===process.env.SUPABASE_SERVICE_ROLE_KEY){console.error('Use an HTTPS project URL and distinct public/server keys.');process.exitCode=1;}
  else console.log('Required Supabase server settings are present; values are not displayed.');
}
