-- Apply to the private expense project. See README for linking and approval.
begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.grocery_phone_link_key (
  slot boolean primary key default true check (slot),
  secret bytea not null check (octet_length(secret) = 32)
);
alter table public.grocery_phone_link_key enable row level security;
revoke all on public.grocery_phone_link_key from public, anon, authenticated, service_role;

create table if not exists public.grocery_phone_ledger_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  catalog_actor uuid not null unique default gen_random_uuid()
);
alter table public.grocery_phone_ledger_accounts enable row level security;
revoke all on public.grocery_phone_ledger_accounts from public, anon, authenticated, service_role;

create or replace function public.grocery_phone_refresh_proof()
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  signing_key bytea;
  payload text;
begin
  select a.catalog_actor into actor
  from public.grocery_phone_ledger_accounts a join auth.users u on u.id = a.user_id
  where a.user_id = (select auth.uid()) and u.email_confirmed_at is not null;
  if actor is null then return null; end if;

  select secret into signing_key from public.grocery_phone_link_key where slot;
  if signing_key is null then return null; end if;

  payload := 'pocket-grocery-v1.' || actor || '.' || (floor(extract(epoch from clock_timestamp()))::bigint + 150);
  return payload || '.' || encode(extensions.hmac(convert_to(payload, 'UTF8'), signing_key, 'sha256'), 'hex');
end;
$$;

revoke execute on function public.grocery_phone_refresh_proof() from public, anon, authenticated, service_role;
grant execute on function public.grocery_phone_refresh_proof() to authenticated;

commit;
