-- Apply only on the shared Jordan catalog project, after grocery_product_index.sql.
begin;

grant select on public.grocery_products, public.grocery_prices to anon, authenticated;
grant execute on function public.grocery_price_snapshot(text) to anon;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'grocery_products' and policyname = 'Anyone can read Jordan grocery products') then
    create policy "Anyone can read Jordan grocery products" on public.grocery_products for select to anon, authenticated
      using (source = 'fattuta-jo');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'grocery_prices' and policyname = 'Anyone can read Jordan grocery prices') then
    create policy "Anyone can read Jordan grocery prices" on public.grocery_prices for select to anon, authenticated
      using (source = 'fattuta-jo');
  end if;
end;
$$;

create table if not exists public.grocery_refresh_windows (
  slot smallint primary key check (slot between 0 and 1439),
  window_started timestamptz not null,
  requests integer not null check (requests > 0)
);
alter table public.grocery_refresh_windows enable row level security;
revoke all on public.grocery_refresh_windows from public, anon, authenticated, service_role;
grant select, insert, update on public.grocery_refresh_windows to service_role;

-- Limit requests sent to Fattuta across all installs. Cached reads stay available.
create or replace function public.claim_grocery_price_refresh(p_product_key text)
returns timestamptz language plpgsql set search_path = '' as $$
declare
  lease timestamptz;
  bucket timestamptz;
  bucket_slot smallint;
begin
  perform pg_advisory_xact_lock(2370146);
  bucket := date_trunc('minute', clock_timestamp());
  bucket_slot := mod(floor(extract(epoch from bucket) / 60)::bigint, 1440)::smallint;
  if coalesce((select requests from public.grocery_refresh_windows where slot = bucket_slot and window_started = bucket), 0) >= 60
    or coalesce((select sum(requests) from public.grocery_refresh_windows where window_started > bucket - interval '24 hours'), 0) >= 1200 then
    return null;
  end if;
  update public.grocery_products
  set refresh_after = now() + interval '1 minute'
  where source = 'fattuta-jo' and product_key = p_product_key and refresh_after <= now()
  returning refresh_after into lease;
  if found then
    insert into public.grocery_refresh_windows (slot,window_started,requests) values (bucket_slot,bucket,1)
    on conflict (slot) do update set window_started = excluded.window_started,
      requests = case when public.grocery_refresh_windows.window_started = excluded.window_started
        then public.grocery_refresh_windows.requests + 1 else 1 end;
  end if;
  return lease;
end;
$$;

commit;
