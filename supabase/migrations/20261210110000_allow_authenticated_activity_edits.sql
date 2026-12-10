-- Allow any signed-in account to edit activity details; deletion remains staff-only.
drop policy if exists activities_staff_update on public.activities;
drop policy if exists activities_authenticated_update on public.activities;
create policy activities_authenticated_update on public.activities for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

revoke update on public.activities from authenticated;
grant update (tajuk, sektor, tempat, mula, tamat, tarikh, sasaran, penerangan, dapatan, tindansusul, updated_at)
  on public.activities to authenticated;
