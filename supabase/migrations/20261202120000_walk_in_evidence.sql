-- Walk-in parcel evidence (2026-12-02).
-- Every barcode scan is recorded as an audit row. Camera scans also keep a
-- private image in Supabase Storage so staff can retrieve proof later.

create table if not exists public.walk_in_evidence (
  id              uuid primary key default gen_random_uuid(),
  shipment_id     uuid not null references public.shipments(id) on delete restrict,
  transaction_id  uuid references public.walk_in_transactions(id) on delete set null,
  evidence_type   text not null check (evidence_type in ('camera_scan', 'scan_payload')),
  capture_method  text not null check (capture_method in ('camera', 'physical', 'manual')),
  scan_reference  text,
  storage_path    text,
  mime_type       text,
  file_size       integer,
  sha256          text,
  metadata        jsonb not null default '{}'::jsonb,
  captured_by     uuid references public.profiles(id) on delete set null,
  captured_at    timestamptz not null default now()
);

create index if not exists walk_in_evidence_shipment_idx
  on public.walk_in_evidence (shipment_id, captured_at desc);
create index if not exists walk_in_evidence_transaction_idx
  on public.walk_in_evidence (transaction_id, captured_at desc);

alter table public.walk_in_evidence enable row level security;

drop policy if exists "walk-in evidence: ops read" on public.walk_in_evidence;
create policy "walk-in evidence: ops read" on public.walk_in_evidence
  for select using (public.is_ops());

drop policy if exists "walk-in evidence: booking insert" on public.walk_in_evidence;
create policy "walk-in evidence: booking insert" on public.walk_in_evidence
  for insert
  with check (public.is_walk_in_booking_staff() and captured_by = auth.uid());

insert into storage.buckets (id, name, public)
values ('parcel-evidence', 'parcel-evidence', false)
on conflict (id) do update set public = false;

drop policy if exists "parcel evidence objects: ops read" on storage.objects;
create policy "parcel evidence objects: ops read" on storage.objects
  for select
  using (bucket_id = 'parcel-evidence' and public.is_ops());

drop policy if exists "parcel evidence objects: booking insert" on storage.objects;
create policy "parcel evidence objects: booking insert" on storage.objects
  for insert
  with check (bucket_id = 'parcel-evidence' and public.is_walk_in_booking_staff());

drop trigger if exists trg_audit_walk_in_evidence on public.walk_in_evidence;
create trigger trg_audit_walk_in_evidence
after insert or update or delete on public.walk_in_evidence
for each row execute function public.log_audit();

comment on table public.walk_in_evidence is
  'Audit record for every walk-in scan; camera scans may include a private image proof.';
comment on column public.walk_in_evidence.storage_path is
  'Private parcel-evidence bucket path. Never expose this path as a public URL.';
