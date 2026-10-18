-- Private bucket for processed player photos. Objects are named {league_id}/{child_id}/{uuid}.webp.
-- The app uploads with the service role after server-side validation (sharp) and serves images through
-- an authorised route (short-lived signed URLs); these policies are defence in depth.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-photos', 'player-photos', false, 5242880, array['image/webp'])
on conflict (id) do update set public = false;

create or replace function photo_child(p_name text) returns uuid language sql immutable as $$
  select nullif(split_part(p_name, '/', 2), '')::uuid
$$;
create or replace function photo_league(p_name text) returns uuid language sql immutable as $$
  select nullif(split_part(p_name, '/', 1), '')::uuid
$$;

create policy "photos: members read approved, owners/admins read all" on storage.objects for select
  using (bucket_id = 'player-photos' and is_member(photo_league(name)) and (
    is_admin(photo_league(name))
    or manages_child(photo_child(name))
    or exists (select 1 from children c where c.id = photo_child(name) and c.approved_photo_path = name)));

create policy "photos: owner or admin upload" on storage.objects for insert
  with check (bucket_id = 'player-photos' and (manages_child(photo_child(name)) or is_admin(photo_league(name))));

create policy "photos: owner or admin delete" on storage.objects for delete
  using (bucket_id = 'player-photos' and (manages_child(photo_child(name)) or is_admin(photo_league(name))));
