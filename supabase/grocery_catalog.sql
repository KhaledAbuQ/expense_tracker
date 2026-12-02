-- Apply after schema.sql in the Supabase project used by the household.
begin;

create table if not exists public.grocery_catalog_households (
  household_id uuid primary key references public.households(id) on delete cascade
);

alter table public.grocery_catalog_households enable row level security;
revoke all on public.grocery_catalog_households from public, anon, authenticated;
grant select on public.grocery_catalog_households to authenticated;

drop policy if exists "Members can see their catalog enrollment" on public.grocery_catalog_households;
create policy "Members can see their catalog enrollment"
  on public.grocery_catalog_households for select to authenticated
  using (public.is_household_member((select auth.uid()), household_id));

create table if not exists public.grocery_prices (
  source text not null,
  product_key text not null,
  store_key text not null,
  product_name text not null check (length(btrim(product_name)) > 0),
  store_name text not null check (length(btrim(store_name)) > 0),
  pack_size text,
  barcode text check (barcode ~ '^[0-9]{8,14}$'),
  price_jod numeric(10, 3) not null check (price_jod >= 0),
  in_stock boolean,
  source_url text not null check (source_url like 'https://%'),
  source_updated_on date,
  checked_at timestamptz not null,
  primary key (source, product_key, store_key)
);

create index if not exists grocery_prices_barcode_idx
  on public.grocery_prices (barcode) where barcode is not null;

alter table public.grocery_prices enable row level security;
revoke all on public.grocery_prices from public, anon, authenticated, service_role;
grant select on public.grocery_prices to authenticated;
grant select, insert, update on public.grocery_prices to service_role;

drop policy if exists "Household members can read grocery prices" on public.grocery_prices;
create policy "Household members can read grocery prices"
  on public.grocery_prices for select to authenticated
  using (exists (select 1 from public.grocery_catalog_households));

commit;
