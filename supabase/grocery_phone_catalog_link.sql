-- Apply to the shared catalog after the updated grocery_phone_import.sql.
begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.grocery_phone_link_key (
  slot boolean primary key default true check (slot),
  secret bytea not null check (octet_length(secret) = 32)
);
alter table public.grocery_phone_link_key enable row level security;
revoke all on public.grocery_phone_link_key from public, anon, authenticated, service_role;

create table if not exists public.grocery_phone_ledger_imports (
  actor uuid primary key,
  requested_at timestamptz not null,
  pending_product_key text,
  pending_ticket uuid
);
alter table public.grocery_phone_ledger_imports enable row level security;
revoke all on public.grocery_phone_ledger_imports from public, anon, authenticated, service_role;

create or replace function public.verify_grocery_phone_refresh_proof(p_proof text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  parts text[];
  signing_key bytea;
  now_epoch bigint := floor(extract(epoch from clock_timestamp()))::bigint;
  expected_mac bytea;
begin
  if p_proof is null or length(p_proof) > 140 then return null; end if;
  parts := regexp_match(p_proof, '^(pocket-grocery-v1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9]{10,12}))\.([0-9a-f]{64})$');
  if parts is null or parts[3]::bigint not between now_epoch and now_epoch + 150 then return null; end if;

  select secret into signing_key from public.grocery_phone_link_key where slot;
  if signing_key is null then return null; end if;
  expected_mac := extensions.hmac(convert_to(parts[1], 'UTF8'), signing_key, 'sha256');
  -- Compare MACs of the values so byte comparison cannot leak information about the valid signature.
  if extensions.hmac(expected_mac, signing_key, 'sha256') <>
    extensions.hmac(decode(parts[4], 'hex'), signing_key, 'sha256') then return null; end if;
  return parts[2]::uuid;
end;
$$;

create or replace function public.can_linked_grocery_phone_import(p_proof text)
returns boolean language sql security definer set search_path = '' as $$
  select public.verify_grocery_phone_refresh_proof(p_proof) is not null;
$$;

create or replace function public.begin_linked_grocery_phone_import(p_proof text, p_product_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  importer uuid := public.verify_grocery_phone_refresh_proof(p_proof);
  source_url text;
  ticket uuid := gen_random_uuid();
  started timestamptz := clock_timestamp();
begin
  if importer is null then raise exception 'This account cannot refresh the shared catalog' using errcode = '42501'; end if;
  select p.source_url into source_url from public.grocery_products p
  where p.source = 'fattuta-jo' and p.product_key = p_product_key;
  if not found then raise exception 'Product is unavailable in the catalog' using errcode = '22023'; end if;

  insert into public.grocery_phone_ledger_imports as state (actor, requested_at, pending_product_key, pending_ticket)
  values (importer, started, p_product_key, ticket)
  on conflict (actor) do update set requested_at = excluded.requested_at,
    pending_product_key = excluded.pending_product_key, pending_ticket = excluded.pending_ticket
  where state.requested_at <= started - interval '1 minute';
  if not found then return jsonb_build_object('status', 'busy'); end if;

  return jsonb_build_object('status', 'ready', 'source_url', source_url, 'ticket', ticket);
end;
$$;

create or replace function public.finish_linked_grocery_phone_import(
  p_proof text, p_ticket uuid, p_product_key text, p_name text, p_barcode text, p_offers jsonb
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  importer uuid := public.verify_grocery_phone_refresh_proof(p_proof);
  state public.grocery_phone_ledger_imports%rowtype;
  refreshed timestamptz;
begin
  if importer is null then raise exception 'This account cannot refresh the shared catalog' using errcode = '42501'; end if;
  select * into state from public.grocery_phone_ledger_imports where actor = importer for update;
  if not found or p_ticket is null or state.pending_ticket is distinct from p_ticket
    or p_product_key is null or state.pending_product_key is distinct from p_product_key
    or state.requested_at < clock_timestamp() - interval '2 minutes' then
    raise exception 'The phone refresh expired. Start again.' using errcode = '22023';
  end if;

  refreshed := public.apply_grocery_phone_offers(p_product_key, state.requested_at, p_name, p_barcode, p_offers);
  update public.grocery_phone_ledger_imports set pending_product_key = null, pending_ticket = null where actor = importer;
  return refreshed;
end;
$$;

revoke execute on function public.verify_grocery_phone_refresh_proof(text) from public, anon, authenticated, service_role;
revoke execute on function public.can_linked_grocery_phone_import(text) from public, anon, authenticated, service_role;
revoke execute on function public.begin_linked_grocery_phone_import(text,text) from public, anon, authenticated, service_role;
revoke execute on function public.finish_linked_grocery_phone_import(text,uuid,text,text,text,jsonb) from public, anon, authenticated, service_role;
-- Catalog callers use the public client. The RPCs require the signed ledger proof for every operation.
grant execute on function public.can_linked_grocery_phone_import(text) to anon;
grant execute on function public.begin_linked_grocery_phone_import(text,text) to anon;
grant execute on function public.finish_linked_grocery_phone_import(text,uuid,text,text,text,jsonb) to anon;

commit;
