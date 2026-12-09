-- Lock team detail editing by default and lock all existing teams.
begin;
alter table public.ar_teams
  alter column can_edit set default false;
update public.ar_teams
  set can_edit = false
  where can_edit is distinct from false;
commit;
