-- Apply after schema.sql in the project's private expense database.
begin;

create table if not exists public.expense_receipts (
  expense_id uuid primary key references public.expenses(id) on delete cascade,
  merchant text not null check (length(btrim(merchant)) between 1 and 160),
  purchased_on date not null,
  total_jod numeric(10, 3) not null check (total_jod > 0),
  revision integer not null default 1 check (revision > 0),
  last_request_id uuid not null
);

create table if not exists public.expense_receipt_items (
  expense_id uuid not null references public.expense_receipts(expense_id) on delete cascade,
  line_number integer not null check (line_number between 1 and 100),
  description text not null check (length(btrim(description)) between 1 and 250),
  quantity numeric(10, 3) not null check (quantity > 0),
  line_total_jod numeric(10, 3) not null check (line_total_jod >= 0),
  discount_jod numeric(10, 3) check (discount_jod >= 0),
  pack_size text check (length(pack_size) <= 60),
  barcode text check (barcode ~ '^([0-9]{8}|[0-9]{12,14})$'),
  product_key text check (product_key ~ '^fs[a-z0-9]{6,24}$'),
  primary key (expense_id, line_number)
);

create index if not exists expense_receipts_purchased_on_idx on public.expense_receipts(purchased_on desc, expense_id);

-- The catalog key can point to a product in the shared Supabase project.
alter table public.expense_receipt_items
  drop constraint if exists expense_receipt_items_product_source_product_key_fkey;

alter table public.expense_receipts enable row level security;
alter table public.expense_receipt_items enable row level security;
revoke all on public.expense_receipts, public.expense_receipt_items from public, anon, authenticated;
grant select on public.expense_receipts, public.expense_receipt_items to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'expense_receipts' and policyname = 'Visible expenses have visible receipts') then
    create policy "Visible expenses have visible receipts" on public.expense_receipts for select to authenticated
      using (exists (select 1 from public.expenses e where e.id = expense_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'expense_receipt_items' and policyname = 'Visible receipts have visible items') then
    create policy "Visible receipts have visible items" on public.expense_receipt_items for select to authenticated
      using (exists (select 1 from public.expense_receipts r where r.expense_id = expense_receipt_items.expense_id));
  end if;
end;
$$;

-- Only the scanner function reads or writes these encrypted, account-specific keys.
create table if not exists public.receipt_scan_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ciphertext text not null,
  iv text not null
);
alter table public.receipt_scan_keys enable row level security;
revoke all on public.receipt_scan_keys from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.receipt_scan_keys to service_role;

create or replace function public.save_expense_receipt(
  p_request_id uuid, p_expense_id uuid, p_revision integer,
  p_merchant text, p_purchased_on date, p_total_jod numeric, p_items jsonb,
  p_account_type text, p_visibility text, p_category_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  member public.members%rowtype;
  expense public.expenses%rowtype;
  receipt public.expense_receipts%rowtype;
  target_id uuid := coalesce(p_expense_id, p_request_id);
begin
  select * into member from public.members where user_id = caller;
  if not found then raise exception 'A household member is required' using errcode = '42501'; end if;
  if p_request_id is null or p_purchased_on is null or p_total_jod is null or p_total_jod <= 0
    or p_merchant is null or length(btrim(p_merchant)) not between 1 and 160
    or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'A merchant, date, total and receipt items are required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'A receipt must contain between 1 and 100 items' using errcode = '22023';
  end if;

  if p_expense_id is null then
    if p_account_type not in ('bank','cash') or p_account_type is null
      or p_visibility not in ('private','household') or p_visibility is null then
      raise exception 'Choose an account and visibility' using errcode = '22023';
    end if;
    if p_category_id is not null and not exists (
      select 1 from public.categories c where c.id = p_category_id
        and c.category_type in ('expense','both')
        and ((c.user_id is null and c.is_default) or c.user_id = caller or c.household_id = member.household_id)
    ) then raise exception 'The category is unavailable' using errcode = '42501'; end if;

    insert into public.expenses (id,member_id,amount,description,date,category_id,account_type,visibility)
    values (target_id,member.id,p_total_jod,btrim(p_merchant),p_purchased_on,p_category_id,p_account_type,p_visibility)
    on conflict (id) do nothing;
  end if;

  select * into expense from public.expenses e where e.id = target_id and e.member_id = member.id for update;
  if not found then raise exception 'Only the expense owner can attach a receipt' using errcode = '42501'; end if;
  select * into receipt from public.expense_receipts r where r.expense_id = target_id;
  if receipt.last_request_id = p_request_id then
    return jsonb_build_object('expense_id',target_id,'revision',receipt.revision);
  end if;
  if receipt.revision is distinct from p_revision then
    raise exception 'This receipt changed. Reopen it before saving.' using errcode = '40001';
  end if;

  if exists (select 1 from jsonb_array_elements(p_items) item(value)
      where nullif(item.value->>'product_key','') !~ '^fs[a-z0-9]{6,24}$') then
    raise exception 'A matched catalog product is invalid' using errcode = '22023';
  end if;

  insert into public.expense_receipts (expense_id, merchant, purchased_on, total_jod, revision, last_request_id)
    values (target_id,btrim(p_merchant),p_purchased_on,p_total_jod,1,p_request_id)
    on conflict (expense_id) do update set
      merchant = excluded.merchant, purchased_on = excluded.purchased_on, total_jod = excluded.total_jod,
      revision = public.expense_receipts.revision + 1, last_request_id = excluded.last_request_id
    returning * into receipt;

  delete from public.expense_receipt_items where expense_id = target_id;
  insert into public.expense_receipt_items (
    expense_id, line_number, description, quantity, line_total_jod, discount_jod, pack_size, barcode, product_key
  ) select target_id, item.ordinality, btrim(item.value->>'description'), (item.value->>'quantity')::numeric,
    (item.value->>'line_total_jod')::numeric, nullif(item.value->>'discount_jod','')::numeric,
    nullif(btrim(item.value->>'pack_size'),''), nullif(item.value->>'barcode',''), nullif(item.value->>'product_key','')
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);

  return jsonb_build_object('expense_id',target_id,'revision',receipt.revision);
end;
$$;
revoke execute on function public.save_expense_receipt(uuid,uuid,integer,text,date,numeric,jsonb,text,text,uuid) from public, anon;
grant execute on function public.save_expense_receipt(uuid,uuid,integer,text,date,numeric,jsonb,text,text,uuid) to authenticated;

create or replace function public.receipt_spending_insights(p_from date,p_to date,p_scope text)
returns jsonb language sql stable set search_path = '' as $$
  with receipts as (
    select r.expense_id,r.purchased_on,r.total_jod,e.created_at
    from public.expense_receipts r join public.expenses e on e.id = r.expense_id
    where r.purchased_on <= p_to and (
      (p_scope = 'personal' and e.member_id in (select m.id from public.members m where m.user_id = (select auth.uid())))
      or (p_scope = 'household' and e.visibility = 'household')
    )
  ), items as (
    select i.*,r.purchased_on,r.created_at from public.expense_receipt_items i join receipts r on r.expense_id = i.expense_id
  ), spend as (
    select coalesce(i.product_key,lower(i.description)||'|'||coalesce(lower(i.pack_size),'')) as item_key,
      min(i.description) as name,sum(i.line_total_jod) as amount,
      count(distinct i.expense_id) as purchases
    from items i
    where i.purchased_on >= p_from group by 1 order by amount desc,name limit 10
  ), per_receipt as (
    select product_key,expense_id,purchased_on,created_at, sum(line_total_jod)/sum(quantity) as unit_price,
      min(description) as name
    from items where product_key is not null and purchased_on >= p_from - 365
    group by product_key,expense_id,purchased_on,created_at having bool_and(quantity = trunc(quantity))
  ), ranked as (
    select *, row_number() over recent as purchase_rank,lead(unit_price) over recent as previous_price
    from per_receipt window recent as (partition by product_key order by purchased_on desc,created_at desc,expense_id desc)
  ), increases as (
    select r.product_key,r.name,round(r.previous_price,3) as previous_price,
      round(r.unit_price,3) as current_price, round(r.unit_price-r.previous_price,3) as increase
    from ranked r
    where r.purchase_rank = 1 and r.purchased_on >= p_from and round(r.unit_price-r.previous_price,3) > 0
    order by increase desc,name limit 10
  )
  select jsonb_build_object(
    'receipt_count',(select count(*) from receipts where purchased_on >= p_from),
    'receipt_total',(select coalesce(sum(total_jod),0) from receipts where purchased_on >= p_from),
    'top_items',coalesce((select jsonb_agg(to_jsonb(spend) order by amount desc,name) from spend),'[]'::jsonb),
    'price_increases',coalesce((select jsonb_agg(to_jsonb(increases) order by increase desc,name) from increases),'[]'::jsonb)
  );
$$;
revoke execute on function public.receipt_spending_insights(date,date,text) from public, anon;
grant execute on function public.receipt_spending_insights(date,date,text) to authenticated;

commit;
