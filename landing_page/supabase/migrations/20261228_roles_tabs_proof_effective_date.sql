-- QuantLensAI roles & tabs migration (28 Dec 2026)
-- Run this once in the Supabase SQL Editor before using the new
-- First-Time Investor role, Baseline form, and proof uploads.
--
-- What it does:
-- 1. Allows profiles.client_type = 'first_time_investor'
--    ('viewer' = Visitor, 'first_time_investor' = First-Time Investor,
--     'investor' = Investor).
-- 2. Adds proof + effective-date columns to capital_requests.
-- 3. Creates the private 'capital-proofs' storage bucket with policies:
--    a user can upload/read only files in their own folder; admin can read all.
-- 4. Ensures approving an initial (baseline) deposit promotes the person to
--    Investor, with investment_start_date = effective date (1st of next month).
--
-- It does not delete or change existing user data.

begin;

-- 1. client_type: allow the new value -------------------------------------
alter table public.profiles
  add column if not exists client_type text default 'viewer';

update public.profiles
set client_type = 'viewer'
where client_type is null;

-- Drop any existing CHECK constraint that mentions client_type, then add ours.
do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'profiles'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%client_type%'
  loop
    execute format('alter table public.profiles drop constraint %I', con.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_client_type_check
  check (client_type in ('viewer', 'first_time_investor', 'investor'));

-- 2. capital_requests: proof + effective date ------------------------------
alter table public.capital_requests
  add column if not exists is_initial boolean not null default false,
  add column if not exists effective_date date,
  add column if not exists proof_file_path text,
  add column if not exists proof_file_name text,
  add column if not exists proof_content_type text,
  add column if not exists proof_file_size bigint;

comment on column public.capital_requests.effective_date is
  'Date the money is added to the investor account (1st of next month after receipt).';
comment on column public.capital_requests.proof_file_path is
  'Path in the private capital-proofs storage bucket, e.g. <user_id>/<file>.';

-- 3. Private proof bucket + storage policies --------------------------------
-- Enforce PNG/JPG/PDF and the 10 MB limit in storage itself, not only in
-- the browser form, so the rule cannot be bypassed by a direct upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'capital-proofs',
  'capital-proofs',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "capital proofs: owner upload" on storage.objects;
create policy "capital proofs: owner upload"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'capital-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "capital proofs: owner or admin read" on storage.objects;
create policy "capital proofs: owner or admin read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'capital-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'admin'
      )
    )
  );

-- 4. Promote to Investor when an initial deposit is approved ----------------
-- Keeps the existing trigger name if present; replaces its function so the
-- effective date (1st of next month) becomes the investment start date,
-- which is also the date the 12-month withdrawal lock is counted from.
create or replace function public.promote_viewer_to_investor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'approved'
     and new.request_type = 'deposit'
     and coalesce(new.is_initial, false) then
    update public.profiles
    set client_type = 'investor',
        initial_capital = coalesce(nullif(initial_capital, 0), new.amount),
        capital = coalesce(nullif(capital, 0), new.amount),
        investment_start_date = coalesce(
          investment_start_date,
          new.effective_date,
          new.settled_date,
          new.replay_date,
          current_date
        ),
        investment_unit_price = coalesce(
          nullif(investment_unit_price, 0),
          new.settled_unit_price,
          new.unit_price,
          1
        ),
        investment_after_trade_num = coalesce(
          nullif(investment_after_trade_num, 0),
          new.settled_after_trade_num,
          new.after_trade_num,
          0
        )
    where id = new.user_id
      and coalesce(role, 'client') <> 'admin';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auto_promote_viewer_to_investor on public.capital_requests;
create trigger trg_auto_promote_viewer_to_investor
  after insert or update of status on public.capital_requests
  for each row
  execute function public.promote_viewer_to_investor();

commit;
