-- Fresh-project schema, or a non-destructive access-hardening migration for this app's tables.
-- Execute from a trusted Supabase migration session, never from a browser.
begin;
create table if not exists public.ar_event (id integer primary key, info jsonb not null);
create table if not exists public.ar_tracks (id integer primary key,title text not null,subtitle text,body text,tag text,color text,image text);
create table if not exists public.ar_posts (id serial primary key,kind text not null,title text not null,body text not null,image text,link text,created_at timestamptz default now());
create table if not exists public.ar_staff (user_id uuid primary key);
create table if not exists public.ar_signer (id integer primary key,public_key text not null,private_key text not null);
create table if not exists public.ar_teams (user_id uuid primary key,name text not null,college text not null,email text not null,track_id integer not null references public.ar_tracks(id) on delete restrict,members jsonb not null,project text not null,deck text not null,video text,status text default 'Under review',created_at timestamptz default now());
create table if not exists public.ar_results (rank integer primary key,team_id uuid not null references public.ar_teams(user_id) on delete cascade,project text not null);
create table if not exists public.ar_certs (id text primary key,team_id uuid not null references public.ar_teams(user_id) on delete cascade,recipient text not null,title text not null,digest text not null,signature text not null,path text not null,revoked boolean default false,created_at timestamptz default now());
create table if not exists public.ar_portal_sessions (id text primary key,payload text not null,expires_at timestamptz not null);
create index if not exists ar_certs_team_idx on public.ar_certs(team_id);
create index if not exists ar_teams_track_idx on public.ar_teams(track_id);
create index if not exists ar_sessions_expiry_idx on public.ar_portal_sessions(expires_at);
-- The site uses its own authorized server API for every database operation, including public reads.
-- Restrictive policies also protect deployments with older permissive policies.
do $$ declare t text; begin
 foreach t in array array['ar_event','ar_tracks','ar_posts','ar_staff','ar_signer','ar_teams','ar_results','ar_certs','ar_portal_sessions'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all privileges on table public.%I from public, anon, authenticated',t);
  execute format('grant select,insert,update,delete on table public.%I to service_role',t);
  execute format('drop policy if exists aarambh_server_api_only on public.%I',t);
  execute format('create policy aarambh_server_api_only on public.%I as restrictive for all to anon,authenticated using(false) with check(false)',t);
 end loop;
end $$;
grant usage,select on sequence public.ar_posts_id_seq to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('aarambh-media','aarambh-media',true,2500000,array['image/jpeg','image/png']),
 ('aarambh-certificates','aarambh-certificates',false,2500000,array['application/pdf'])
on conflict(id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- Public image URLs remain available from the public bucket. No direct client listing or writes.
drop policy if exists aarambh_app_bucket_boundary on storage.objects;
create policy aarambh_app_bucket_boundary on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id not in ('aarambh-media','aarambh-certificates'))
 with check(bucket_id not in ('aarambh-media','aarambh-certificates'));
commit;
