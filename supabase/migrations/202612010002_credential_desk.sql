-- Credential desk additions. Apply after 202612010001_event_console.sql.
begin;
create table if not exists public.ar_team_codes (code text primary key, workspace_id uuid not null references public.ar_teams(user_id) on delete cascade);
create unique index if not exists ar_team_codes_workspace on public.ar_team_codes(workspace_id);
insert into public.ar_team_codes(code,workspace_id) select 'AR2-'||upper(left(replace(t.user_id::text,'-',''),12)),t.user_id from public.ar_teams t where not exists(select 1 from public.ar_team_codes r where r.workspace_id=t.user_id) on conflict do nothing;
create table if not exists public.ar_passes (owner uuid primary key, team_id uuid not null references public.ar_teams(user_id) on delete cascade,payload text not null);
create table if not exists public.ar_designs (id text primary key,payload text not null,revision text not null);
do $$ declare t text;begin foreach t in array array['ar_team_codes','ar_passes','ar_designs'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all privileges on table public.%I from public, anon, authenticated',t);
 execute format('grant select, insert, update, delete on table public.%I to service_role',t);
 execute format('drop policy if exists aarambh_credential_server_only on public.%I',t);
 execute format('create policy aarambh_credential_server_only on public.%I as restrictive for all to anon, authenticated using(false) with check(false)',t);
end loop;end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('aarambh-secure-files','aarambh-secure-files',false,3000000,array['application/octet-stream']) on conflict(id) do update set public=false,file_size_limit=3000000,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists aarambh_sealed_files on storage.objects;
create policy aarambh_sealed_files on storage.objects as restrictive for all to anon,authenticated using(bucket_id<>'aarambh-secure-files') with check(bucket_id<>'aarambh-secure-files');
commit;
