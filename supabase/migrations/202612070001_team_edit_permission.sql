-- Allow organizers to explicitly allow or lock team dossier editing per team.
begin;
alter table public.ar_teams
  add column if not exists can_edit boolean default null;
commit;
