-- Apply after public_grocery_catalog.sql on the shared catalog project.
begin;

create table if not exists public.grocery_phone_importers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz,
  pending_product_key text,
  pending_ticket uuid
);
alter table public.grocery_phone_importers enable row level security;
revoke all on public.grocery_phone_importers from public, anon, authenticated;

create or replace function public.can_import_grocery_prices_from_phone()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.grocery_phone_importers where user_id = (select auth.uid()));
$$;

create or replace function public.begin_grocery_phone_import(p_product_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  importer public.grocery_phone_importers%rowtype;
  product public.grocery_products%rowtype;
  ticket uuid := gen_random_uuid();
  started timestamptz := clock_timestamp();
begin
  select * into importer from public.grocery_phone_importers where user_id = (select auth.uid()) for update;
  if not found then raise exception 'This account cannot refresh the shared catalog' using errcode = '42501'; end if;
  if importer.requested_at > started - interval '1 minute' then
    return jsonb_build_object('status', 'busy');
  end if;

  select * into product from public.grocery_products where source = 'fattuta-jo' and product_key = p_product_key;
  if not found then raise exception 'Product is unavailable in the catalog' using errcode = '22023'; end if;

  update public.grocery_phone_importers set requested_at = started, pending_product_key = product.product_key, pending_ticket = ticket
    where user_id = importer.user_id;
  return jsonb_build_object('status', 'ready', 'source_url', product.source_url, 'ticket', ticket);
end;
$$;

-- Both catalog accounts and linked ledger accounts publish through this internal function.
create or replace function public.apply_grocery_phone_offers(
  p_product_key text, p_requested_at timestamptz, p_name text, p_barcode text, p_offers jsonb
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  product public.grocery_products%rowtype;
  refreshed timestamptz;
  lease timestamptz := clock_timestamp() + interval '1 minute';
begin
  if p_name is null or length(btrim(p_name)) not between 1 and 250
    or (p_barcode is not null and p_barcode !~ '^([0-9]{8}|[0-9]{12,14})$')
    or jsonb_typeof(p_offers) is distinct from 'array' then
    raise exception 'The product page could not be validated' using errcode = '22023';
  end if;
  if jsonb_array_length(p_offers) not between 1 and 100 or exists (
    select 1 from jsonb_to_recordset(p_offers) as offer (
      store_key text, store_name text, pack_size text, price_jod numeric, in_stock boolean, source_updated_on date
    ) where offer.store_key is null or offer.store_key !~ '^[a-z0-9_-]{1,80}$'
      or offer.store_name is null or length(btrim(offer.store_name)) not between 1 and 120
      or length(offer.pack_size) > 60 or offer.price_jod is null
      or offer.price_jod not between 0 and 9999999.999 or offer.price_jod <> round(offer.price_jod,3)
      or offer.source_updated_on > (clock_timestamp() at time zone 'Asia/Amman')::date
  ) then
    raise exception 'One or more store prices could not be validated' using errcode = '22023';
  end if;

  select * into product from public.grocery_products where source = 'fattuta-jo' and product_key = p_product_key for update;
  if not found then raise exception 'Product is unavailable in the catalog' using errcode = '22023'; end if;
  if product.refreshed_at >= p_requested_at then
    refreshed := product.refreshed_at;
  else
    -- The existing save function owns the atomic snapshot and invalidates any older cloud lease.
    update public.grocery_products set refresh_after = lease where source = product.source and product_key = product.product_key;
    refreshed := public.save_grocery_price_refresh(product.product_key, lease, btrim(p_name), p_barcode, p_offers);
    if refreshed is null then raise exception 'The price snapshot could not be saved'; end if;
  end if;
  return refreshed;
end;
$$;

create or replace function public.finish_grocery_phone_import(
  p_ticket uuid, p_product_key text, p_name text, p_barcode text, p_offers jsonb
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  importer public.grocery_phone_importers%rowtype;
  refreshed timestamptz;
begin
  select * into importer from public.grocery_phone_importers where user_id = (select auth.uid()) for update;
  if not found then raise exception 'This account cannot refresh the shared catalog' using errcode = '42501'; end if;
  if p_ticket is null or p_product_key is null or importer.pending_ticket is distinct from p_ticket
    or importer.pending_product_key is distinct from p_product_key or importer.requested_at < clock_timestamp() - interval '2 minutes' then
    raise exception 'The phone refresh expired. Start again.' using errcode = '22023';
  end if;
  refreshed := public.apply_grocery_phone_offers(p_product_key, importer.requested_at, p_name, p_barcode, p_offers);
  update public.grocery_phone_importers set pending_product_key = null, pending_ticket = null where user_id = importer.user_id;
  return refreshed;
end;
$$;

revoke execute on function public.apply_grocery_phone_offers(text,timestamptz,text,text,jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.can_import_grocery_prices_from_phone() from public, anon, authenticated;
revoke execute on function public.begin_grocery_phone_import(text) from public, anon, authenticated;
revoke execute on function public.finish_grocery_phone_import(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.can_import_grocery_prices_from_phone() to authenticated;
grant execute on function public.begin_grocery_phone_import(text) to authenticated;
grant execute on function public.finish_grocery_phone_import(uuid,text,text,text,jsonb) to authenticated;

commit;
