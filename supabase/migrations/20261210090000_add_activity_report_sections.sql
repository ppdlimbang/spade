-- Add structured report sections while retaining penerangan as the Objektif field.
alter table public.activities
  add column if not exists sasaran text not null default '',
  add column if not exists dapatan text not null default '',
  add column if not exists tindansusul text not null default '';

grant insert (tajuk, sektor, tempat, mula, tamat, tarikh, sasaran, penerangan, dapatan, tindansusul)
  on public.activities to anon, authenticated;
