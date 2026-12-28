-- QuantLensAI welcome email once-per-user migration (28 Dec 2026)
-- Run this once in the Supabase SQL Editor BEFORE deploying the
-- welcome-email-once code. Until it is run, the code fails closed and
-- sends no welcome emails (it never falls back to emailing every login).
--
-- What it does:
-- 1. Adds profiles.welcome_email_sent_at (timestamptz, null = not sent yet).
-- 2. Backfills every EXISTING profile to now(), so existing users and the
--    admin never receive the welcome email again on login.
-- New signups after this migration start with null, and the server
-- atomically claims the column (update only where null) before sending,
-- so exactly one welcome email is ever sent per user.
--
-- Safe to re-run: the backfill only happens when the column is first
-- added, so re-running never marks a genuinely new user as already
-- welcomed. It does not delete or change any other user data.

begin;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'welcome_email_sent_at'
  ) then
    alter table public.profiles
      add column welcome_email_sent_at timestamptz;

    -- Existing users (including admin) have already been welcomed /
    -- must not be emailed again on login.
    update public.profiles
    set welcome_email_sent_at = now()
    where welcome_email_sent_at is null;
  end if;
end $$;

comment on column public.profiles.welcome_email_sent_at is
  'When the one-time welcome email was claimed/sent. Null only for new signups not yet welcomed; existing users backfilled 2026-12-28.';

commit;
