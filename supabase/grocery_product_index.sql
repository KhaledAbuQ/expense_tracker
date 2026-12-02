-- Apply after grocery_catalog.sql.
begin;

create table if not exists public.grocery_products (
  source text not null,
  product_key text not null,
  product_name text not null check (length(btrim(product_name)) > 0),
  source_url text not null check (source_url like 'https://fattuta.com/jo/en/product/%'),
  image_url text check (image_url is null or image_url like 'https://img.fattuta.com/p/%'),
  barcode text check (barcode ~ '^([0-9]{8}|[0-9]{12,14})$'),
  refreshed_at timestamptz,
  refresh_after timestamptz not null default '-infinity',
  primary key (source, product_key)
);

create index if not exists grocery_products_barcode_idx
  on public.grocery_products (barcode) where barcode is not null;

alter table public.grocery_products enable row level security;
revoke all on public.grocery_products from public, anon, authenticated;
grant select on public.grocery_products to authenticated;
grant select, insert, update on public.grocery_products to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public'
    and tablename = 'grocery_products' and policyname = 'Enrolled households can read grocery products') then
    create policy "Enrolled households can read grocery products"
      on public.grocery_products for select to authenticated
      using (exists (select 1 from public.grocery_catalog_households));
  end if;
end;
$$;

-- The same product can be opened on multiple devices. Lease the upstream fetch
-- once and leave the existing offers available while it is in progress.
create or replace function public.claim_grocery_price_refresh(p_product_key text)
returns timestamptz language sql set search_path = '' as $$
  update public.grocery_products
  set refresh_after = now() + interval '1 minute'
  where source = 'fattuta-jo' and product_key = p_product_key and refresh_after <= now()
  returning refresh_after;
$$;

create or replace function public.save_grocery_price_refresh(
  p_product_key text, p_claim timestamptz, p_name text, p_barcode text, p_offers jsonb
) returns timestamptz language plpgsql set search_path = '' as $$
declare
  checked timestamptz := now();
  product public.grocery_products%rowtype;
begin
  update public.grocery_products
  set product_name = p_name, barcode = coalesce(p_barcode, barcode),
      refreshed_at = checked, refresh_after = checked + interval '24 hours'
  where source = 'fattuta-jo' and product_key = p_product_key and refresh_after = p_claim
  returning * into product;

  if not found then return null; end if;

  insert into public.grocery_prices (
    source, product_key, store_key, product_name, store_name, pack_size, barcode,
    price_jod, in_stock, source_url, source_updated_on, checked_at
  )
  select product.source, product.product_key, offer.store_key, product.product_name,
         offer.store_name, offer.pack_size, product.barcode, offer.price_jod,
         offer.in_stock, product.source_url, offer.source_updated_on, checked
  from jsonb_to_recordset(p_offers) as offer (
    store_key text, store_name text, pack_size text, price_jod numeric,
    in_stock boolean, source_updated_on date
  )
  on conflict (source, product_key, store_key) do update set
    product_name = excluded.product_name, store_name = excluded.store_name,
    pack_size = excluded.pack_size, barcode = excluded.barcode,
    price_jod = excluded.price_jod, in_stock = excluded.in_stock,
    source_url = excluded.source_url, source_updated_on = excluded.source_updated_on,
    checked_at = excluded.checked_at;

  return checked;
end;
$$;

revoke execute on function public.claim_grocery_price_refresh(text) from public, anon, authenticated;
revoke execute on function public.save_grocery_price_refresh(text, timestamptz, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_grocery_price_refresh(text) to service_role;
grant execute on function public.save_grocery_price_refresh(text, timestamptz, text, text, jsonb) to service_role;

-- Products and their offers are read from the same committed refresh.
create or replace function public.grocery_price_snapshot(p_product_key text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'product_name', product.product_name, 'barcode', product.barcode,
    'refreshed_at', product.refreshed_at,
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'store_key', offer.store_key, 'store_name', offer.store_name,
        'price_jod', offer.price_jod, 'in_stock', offer.in_stock,
        'source_updated_on', offer.source_updated_on, 'checked_at', offer.checked_at
      ) order by offer.price_jod, offer.store_name)
      from public.grocery_prices offer
      where offer.source = product.source and offer.product_key = product.product_key
        and (product.refreshed_at is null or offer.checked_at = product.refreshed_at)
    ), '[]'::jsonb)
  )
  from public.grocery_products product
  where product.source = 'fattuta-jo' and product.product_key = p_product_key;
$$;

revoke execute on function public.grocery_price_snapshot(text) from public, anon;
grant execute on function public.grocery_price_snapshot(text) to authenticated;

commit;
