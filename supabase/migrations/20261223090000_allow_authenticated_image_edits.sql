-- Allow signed-in accounts to add/remove images when editing an activity.
grant update (pic, media) on public.activities to authenticated;

-- Allow signed-in accounts to remove image files from the spade-media bucket
-- (needed when an image is deleted from an activity during edit).
drop policy if exists spade_media_staff_delete on storage.objects;
drop policy if exists spade_media_authenticated_delete on storage.objects;
create policy spade_media_authenticated_delete on storage.objects for delete to authenticated
  using (bucket_id = 'spade-media' and auth.uid() is not null);
