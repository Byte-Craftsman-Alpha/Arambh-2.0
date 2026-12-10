-- Private storage bucket for team PPT/PPTX/PDF presentation decks (up to 100 MB).
begin;
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'aarambh-presentations',
  'aarambh-presentations',
  false,
  104857600,
  array[
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict(id) do update set
  public = false,
  file_size_limit = 104857600,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists aarambh_presentations_server_only on storage.objects;
create policy aarambh_presentations_server_only on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'aarambh-presentations')
  with check (bucket_id <> 'aarambh-presentations');
commit;
