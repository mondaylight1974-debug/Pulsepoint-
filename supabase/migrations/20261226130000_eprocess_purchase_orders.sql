-- Supplier-linked purchase orders with partial stock receiving.
create table if not exists public.eprocess_purchase_orders (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.eprocess_companies(id) on delete cascade,
 supplier_id uuid not null references public.eprocess_suppliers(id), purchase_number text not null,
 status text not null default 'draft' check(status in ('draft','ordered','partially_received','received','cancelled')),
 order_date date not null default current_date, expected_date date, notes text,
 subtotal numeric(14,2) not null default 0 check(subtotal>=0), created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(company_id,purchase_number), unique(company_id,id)
);
create table if not exists public.eprocess_purchase_order_items (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, purchase_order_id uuid not null,
 product_id uuid not null references public.eprocess_products(id),
 ordered_quantity numeric(14,3) not null check(ordered_quantity>0),
 received_quantity numeric(14,3) not null default 0 check(received_quantity>=0 and received_quantity<=ordered_quantity),
 unit_cost numeric(14,2) not null check(unit_cost>=0), created_at timestamptz not null default now(),
 foreign key(company_id,purchase_order_id) references public.eprocess_purchase_orders(company_id,id) on delete cascade
);
create index if not exists eprocess_purchase_orders_company_date_idx on public.eprocess_purchase_orders(company_id,created_at desc);
create index if not exists eprocess_purchase_items_order_idx on public.eprocess_purchase_order_items(company_id,purchase_order_id);
alter table public.eprocess_purchase_orders enable row level security;
alter table public.eprocess_purchase_order_items enable row level security;
revoke all on public.eprocess_purchase_orders,public.eprocess_purchase_order_items from anon,authenticated;
grant select on public.eprocess_purchase_orders,public.eprocess_purchase_order_items to authenticated;
drop policy if exists eprocess_purchase_orders_read on public.eprocess_purchase_orders;
create policy eprocess_purchase_orders_read on public.eprocess_purchase_orders for select to authenticated using(private.has_company_role(company_id,array['company_owner','company_admin','manager','inventory']));
drop policy if exists eprocess_purchase_orders_write on public.eprocess_purchase_orders;
drop policy if exists eprocess_purchase_items_read on public.eprocess_purchase_order_items;
create policy eprocess_purchase_items_read on public.eprocess_purchase_order_items for select to authenticated using(private.has_company_role(company_id,array['company_owner','company_admin','manager','inventory']));
drop policy if exists eprocess_purchase_items_write on public.eprocess_purchase_order_items;
create or replace function public.eprocess_create_purchase_order(p_company_id uuid,p_supplier_id uuid,p_items jsonb,p_expected_date date default null,p_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_id uuid; v_number text; v_line jsonb; v_product public.eprocess_products%rowtype; v_qty numeric; v_cost numeric; v_subtotal numeric:=0;
begin
 if v_uid is null or not private.has_company_role(p_company_id,array['company_owner','company_admin','manager','inventory']) then raise exception 'Purchasing permission required' using errcode='42501'; end if;
 if not exists(select 1 from public.eprocess_suppliers s where s.id=p_supplier_id and s.company_id=p_company_id and s.status='active') then raise exception 'Active supplier not found' using errcode='22023'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>100 then raise exception 'Add between 1 and 100 purchase items' using errcode='22023'; end if;
 v_number:='PO-'||to_char(now() at time zone 'utc','YYYYMMDD-HH24MISS')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,5));
 insert into public.eprocess_purchase_orders(company_id,supplier_id,purchase_number,expected_date,notes,created_by) values(p_company_id,p_supplier_id,v_number,p_expected_date,nullif(trim(coalesce(p_notes,'')),''),v_uid) returning id into v_id;
 for v_line in select value from jsonb_array_elements(p_items) loop
  select * into v_product from public.eprocess_products where id=(v_line->>'product_id')::uuid and company_id=p_company_id and is_active=true and item_type='product' for share;
  if not found then raise exception 'A selected product is unavailable' using errcode='22023'; end if;
  v_qty:=(v_line->>'quantity')::numeric; v_cost:=(v_line->>'unit_cost')::numeric;
  if v_qty<=0 or v_qty>10000000 or v_cost<0 or v_cost>100000000 then raise exception 'Invalid quantity or unit cost' using errcode='22023'; end if;
  insert into public.eprocess_purchase_order_items(company_id,purchase_order_id,product_id,ordered_quantity,unit_cost) values(p_company_id,v_id,v_product.id,v_qty,v_cost);
  v_subtotal:=v_subtotal+(v_qty*v_cost);
 end loop;
 update public.eprocess_purchase_orders set subtotal=v_subtotal where id=v_id; return v_id;
end; $$;
create or replace function public.eprocess_update_purchase_order(p_company_id uuid,p_purchase_order_id uuid,p_action text,p_receipts jsonb default '[]'::jsonb)
returns public.eprocess_purchase_orders language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_order public.eprocess_purchase_orders%rowtype; v_line jsonb; v_item public.eprocess_purchase_order_items%rowtype; v_qty numeric; v_remaining numeric; v_total int;
begin
 if v_uid is null or not private.has_company_role(p_company_id,array['company_owner','company_admin','manager','inventory']) then raise exception 'Purchasing permission required' using errcode='42501'; end if;
 select * into v_order from public.eprocess_purchase_orders where id=p_purchase_order_id and company_id=p_company_id for update;
 if not found then raise exception 'Purchase order not found' using errcode='P0002'; end if;
 if p_action='order' then
  if v_order.status<>'draft' then raise exception 'Only draft purchase orders can be ordered' using errcode='22023'; end if;
  update public.eprocess_purchase_orders set status='ordered',updated_at=now() where id=v_order.id returning * into v_order;
 elsif p_action='cancel' then
  if v_order.status not in ('draft','ordered') then raise exception 'This purchase order cannot be cancelled' using errcode='22023'; end if;
  update public.eprocess_purchase_orders set status='cancelled',updated_at=now() where id=v_order.id returning * into v_order;
 elsif p_action='receive' then
  if v_order.status not in ('ordered','partially_received') then raise exception 'Only ordered purchase orders can receive stock' using errcode='22023'; end if;
  if jsonb_typeof(p_receipts)<>'array' or jsonb_array_length(p_receipts)<1 then raise exception 'Enter received quantities' using errcode='22023'; end if;
  for v_line in select value from jsonb_array_elements(p_receipts) loop
   select * into v_item from public.eprocess_purchase_order_items where id=(v_line->>'item_id')::uuid and company_id=p_company_id and purchase_order_id=v_order.id for update;
   if not found then raise exception 'Purchase order item not found' using errcode='22023'; end if;
   v_qty:=(v_line->>'quantity')::numeric; v_remaining:=v_item.ordered_quantity-v_item.received_quantity;
   if v_qty<=0 or v_qty>v_remaining then raise exception 'Received quantity exceeds outstanding quantity' using errcode='22023'; end if;
   update public.eprocess_products set quantity_on_hand=quantity_on_hand+v_qty,cost_price=v_item.unit_cost,updated_at=now() where id=v_item.product_id and company_id=p_company_id and is_active=true;
   if not found then raise exception 'A linked product is no longer active' using errcode='22023'; end if;
   update public.eprocess_purchase_order_items set received_quantity=received_quantity+v_qty where id=v_item.id;
   insert into public.eprocess_stock_movements(company_id,product_id,movement_type,quantity_change,note,reference,created_by) values(p_company_id,v_item.product_id,'purchase',v_qty,'Purchase order stock received',v_order.purchase_number,v_uid);
  end loop;
  select count(*) filter(where received_quantity<ordered_quantity),count(*) into v_remaining,v_total from public.eprocess_purchase_order_items where purchase_order_id=v_order.id;
  update public.eprocess_purchase_orders set status=case when v_remaining=0 then 'received' else 'partially_received' end,updated_at=now() where id=v_order.id returning * into v_order;
 else raise exception 'Unsupported purchase order action' using errcode='22023';
 end if;
 return v_order;
end; $$;
revoke all on function public.eprocess_create_purchase_order(uuid,uuid,jsonb,date,text) from public;
revoke all on function public.eprocess_update_purchase_order(uuid,uuid,text,jsonb) from public,anon;
revoke all on function public.eprocess_update_purchase_order(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.eprocess_create_purchase_order(uuid,uuid,jsonb,date,text) to authenticated;
grant execute on function public.eprocess_update_purchase_order(uuid,uuid,text,jsonb) to authenticated;
