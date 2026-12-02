-- One current, signed certificate per immutable recipient. The key is an opaque HMAC.
-- The API adopts the newest valid prior certificate for each owner on first access.
begin;
create table if not exists public.ar_award_slots (
 id text primary key,
 cert_id text not null references public.ar_certs(id) on delete cascade,
 proof text not null
);
alter table public.ar_award_slots enable row level security;
revoke all privileges on table public.ar_award_slots from public,anon,authenticated;
grant select,insert,update,delete on table public.ar_award_slots to service_role;
drop policy if exists aarambh_award_slot_server_only on public.ar_award_slots;
create policy aarambh_award_slot_server_only on public.ar_award_slots as restrictive for all to anon,authenticated using(false) with check(false);
commit;
