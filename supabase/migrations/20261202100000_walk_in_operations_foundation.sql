-- Walk-in freight processing foundation.
-- This migration is additive. Seller and legacy shipment rows are preserved;
-- new operational records are created through the secured walk-in RPCs below.

create sequence if not exists public.walk_in_transaction_ref_seq start 1;
create sequence if not exists public.receipt_ref_seq start 1;

create or replace function public.next_walk_in_transaction_reference()
returns text
language sql
security definer
set search_path = public
as $$
  select 'WKT-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.walk_in_transaction_ref_seq')::text, 6, '0');
$$;

create or replace function public.next_receipt_reference()
returns text
language sql
security definer
set search_path = public
as $$
  select 'OR-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.receipt_ref_seq')::text, 6, '0');
$$;

create table if not exists public.walk_in_transactions (
  id                    uuid primary key default gen_random_uuid(),
  reference             text not null unique default public.next_walk_in_transaction_reference(),
  idempotency_key       text not null,
  shipment_id           uuid unique,
  branch_id             uuid references public.hubs(id) on delete set null,
  branch_name           text not null,
  employee_id           uuid not null references public.profiles(id) on delete restrict,
  scan_reference        text,
  scan_method           text not null default 'manual'
    check (scan_method in ('camera', 'physical', 'manual')),
  transaction_status    text not null default 'open'
    check (transaction_status in ('open', 'completed', 'on_hold', 'voided')),
  transaction_at        timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (employee_id, idempotency_key)
);

alter table public.shipments
  add column if not exists branch_id uuid references public.hubs(id) on delete set null,
  add column if not exists walk_in_transaction_id uuid,
  add column if not exists processing_department text
    check (processing_department in ('Fleet Operations', 'Customer Service', 'Manual Destination Review')),
  add column if not exists workflow_state text not null default 'REGISTERED',
  add column if not exists routing_reason text,
  add column if not exists length_cm numeric(10,2),
  add column if not exists width_cm numeric(10,2),
  add column if not exists height_cm numeric(10,2);

alter table public.shipments
  drop constraint if exists shipments_workflow_state_check;
alter table public.shipments
  add constraint shipments_workflow_state_check check (workflow_state in (
    'REGISTERED', 'PAYMENT_PENDING', 'PAID', 'ROUTED_TO_FLEET',
    'ROUTED_TO_CUSTOMER_SERVICE', 'PROCESSING', 'READY_FOR_DISPATCH',
    'DISPATCHED', 'HANDED_OVER_TO_COURIER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY',
    'DELIVERED', 'ON_HOLD', 'FAILED_DELIVERY', 'RETURNED', 'CANCELLED'
  ));

alter table public.shipments
  drop constraint if exists shipments_walk_in_transaction_fkey;
alter table public.shipments
  add constraint shipments_walk_in_transaction_fkey
  foreign key (walk_in_transaction_id) references public.walk_in_transactions(id) on delete set null;

create table if not exists public.parcel_scan_references (
  id                    uuid primary key default gen_random_uuid(),
  normalized_reference  text not null unique,
  raw_value             text not null,
  scan_payload          jsonb not null default '{}'::jsonb,
  scan_method           text not null check (scan_method in ('camera', 'physical', 'manual')),
  shipment_id           uuid references public.shipments(id) on delete set null,
  scanned_by            uuid not null references public.profiles(id) on delete restrict,
  scanned_at            timestamptz not null default now()
);

create table if not exists public.shipping_rate_rules (
  id                    uuid primary key default gen_random_uuid(),
  rule_code             text not null unique,
  rule_name             text not null,
  service_type          text not null default 'Standard',
  destination_zone      text not null default 'DEFAULT',
  base_rate             numeric(12,2) not null check (base_rate >= 0),
  included_weight_kg   numeric(10,2) not null default 1 check (included_weight_kg > 0),
  additional_rate_per_kg numeric(12,2) not null default 0 check (additional_rate_per_kg >= 0),
  volumetric_divisor    numeric(10,2) not null default 5000 check (volumetric_divisor > 0),
  weight_rounding_kg    numeric(10,2) not null default 0.5 check (weight_rounding_kg > 0),
  surcharge_amount      numeric(12,2) not null default 0 check (surcharge_amount >= 0),
  special_handling_fee  numeric(12,2) not null default 0 check (special_handling_fee >= 0),
  currency              text not null default 'PHP',
  active                boolean not null default true,
  effective_from        timestamptz not null default now(),
  effective_until       timestamptz,
  created_by            uuid references public.profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (effective_until is null or effective_until > effective_from)
);

create table if not exists public.shipment_price_snapshots (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null unique references public.shipments(id) on delete restrict,
  transaction_id        uuid references public.walk_in_transactions(id) on delete set null,
  rate_rule_id          uuid references public.shipping_rate_rules(id) on delete restrict,
  actual_weight_kg      numeric(10,2) not null,
  volumetric_weight_kg  numeric(10,2) not null,
  chargeable_weight_kg  numeric(10,2) not null,
  base_shipping_fee     numeric(12,2) not null,
  additional_charges    jsonb not null default '{}'::jsonb,
  total_shipping_fee    numeric(12,2) not null,
  currency              text not null default 'PHP',
  calculation_version   text not null,
  finalized_by          uuid references public.profiles(id) on delete set null,
  finalized_at          timestamptz not null default now()
);

create table if not exists public.shipment_payments (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null references public.shipments(id) on delete restrict,
  transaction_id        uuid references public.walk_in_transactions(id) on delete set null,
  amount                numeric(12,2) not null check (amount >= 0),
  currency              text not null default 'PHP',
  method                text not null check (method in ('cash', 'gcash', 'card', 'bank_transfer', 'unpaid')),
  status                text not null check (status in ('pending', 'paid', 'failed', 'refunded')),
  receipt_reference     text unique,
  received_by           uuid references public.profiles(id) on delete set null,
  received_at           timestamptz,
  notes                 text,
  created_at            timestamptz not null default now()
);

create table if not exists public.courier_partners (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  name                  text not null,
  contact_name          text,
  contact_phone         text,
  tracking_url_template text,
  api_status            text not null default 'manual'
    check (api_status in ('manual', 'planned', 'active')),
  is_active              boolean not null default true,
  created_by            uuid references public.profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.external_courier_shipments (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null unique references public.shipments(id) on delete restrict,
  courier_partner_id    uuid not null references public.courier_partners(id) on delete restrict,
  external_tracking_number text,
  handover_status       text not null default 'pending'
    check (handover_status in ('pending', 'prepared', 'handed_over', 'failed', 'completed')),
  handover_at           timestamptz,
  handed_over_by        uuid references public.profiles(id) on delete set null,
  last_tracking_update  timestamptz,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.fleet_assignments (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null unique references public.shipments(id) on delete restrict,
  delivery_person_id    uuid not null references public.profiles(id) on delete restrict,
  assigned_by           uuid not null references public.profiles(id) on delete restrict,
  assigned_at           timestamptz not null default now(),
  assignment_status     text not null default 'assigned'
    check (assignment_status in ('assigned', 'ready', 'dispatched', 'completed', 'failed')),
  notes                 text,
  updated_at            timestamptz not null default now()
);

-- This is the handoff queue consumed by Fleet or the future external delivery
-- subsystem. A pending row means the walk-in desk completed its work and the
-- next system can fetch the complete parcel payload.
create table if not exists public.shipment_dispatches (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null references public.shipments(id) on delete restrict,
  dispatch_target       text not null check (dispatch_target in ('FLEET', 'EXTERNAL_SUBSYSTEM')),
  target_code           text not null,
  dispatch_status       text not null default 'PENDING'
    check (dispatch_status in ('PENDING', 'SENT', 'ACKNOWLEDGED', 'FAILED', 'CANCELLED')),
  payload               jsonb not null default '{}'::jsonb,
  external_reference    text,
  last_error            text,
  created_by            uuid references public.profiles(id) on delete set null,
  sent_at               timestamptz,
  acknowledged_at       timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (shipment_id, dispatch_target)
);

-- Events received back from Fleet or the future external delivery subsystem.
-- external_event_id makes webhook retries safe to process more than once.
create table if not exists public.shipment_external_tracking_events (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null references public.shipments(id) on delete restrict,
  dispatch_id           uuid references public.shipment_dispatches(id) on delete set null,
  source_system         text not null,
  external_event_id     text,
  external_tracking_number text,
  event_type            text not null,
  status                text not null,
  message               text,
  location              text,
  occurred_at           timestamptz not null default now(),
  received_at           timestamptz not null default now(),
  raw_payload           jsonb not null default '{}'::jsonb,
  unique (source_system, external_event_id)
);

create index if not exists shipments_workflow_state_idx on public.shipments(workflow_state, created_at desc);
create index if not exists shipments_department_idx on public.shipments(processing_department, workflow_state, created_at desc);
create index if not exists walk_in_transactions_branch_idx on public.walk_in_transactions(branch_id, transaction_at desc);
create index if not exists payments_created_idx on public.shipment_payments(created_at desc);
create index if not exists shipment_dispatches_queue_idx on public.shipment_dispatches(dispatch_target, dispatch_status, created_at);
create index if not exists external_tracking_lookup_idx on public.shipment_external_tracking_events(external_tracking_number, occurred_at desc);

-- Database-side role helpers. These are the second security layer behind the
-- application's permission checks.
create or replace function public.is_ops()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor', 'PickupCoordinator',
    'IntakeClerk', 'OrderProcessor', 'Dispatcher', 'HandoverOfficer',
    'ExceptionOfficer', 'FinanceOps', 'DocumentOfficer', 'CarrierRelations',
    'BookingPersonnel', 'FleetPersonnel', 'CustomerServicePersonnel'
  ), false);
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$ select public.is_ops() or public.current_role() = 'Courier'; $$;

create or replace function public.is_walk_in_booking_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor', 'BookingPersonnel',
    'IntakeClerk', 'Dispatcher'
  ), false);
$$;

create or replace function public.is_fleet_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor', 'FleetPersonnel', 'Courier'
  ), false);
$$;

create or replace function public.is_fleet_management_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor', 'FleetPersonnel'
  ), false);
$$;

create or replace function public.is_customer_service_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor', 'CustomerServicePersonnel',
    'CarrierRelations'
  ), false);
$$;

-- Seller records remain for historical reporting, but self-service seller
-- creation and pickup scheduling are no longer part of the business model.
create or replace function public.can_manage_sellers()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.current_role() in ('SuperAdmin', 'Admin'), false); $$;

create or replace function public.can_manage_pickups()
returns boolean language sql stable security definer set search_path = public
as $$ select false; $$;

create or replace function public.can_resolve_destination_routing()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_walk_in_booking_staff() or public.is_customer_service_staff() or public.is_fleet_management_staff();
$$;

alter table public.walk_in_transactions enable row level security;
alter table public.parcel_scan_references enable row level security;
alter table public.shipping_rate_rules enable row level security;
alter table public.shipment_price_snapshots enable row level security;
alter table public.shipment_payments enable row level security;
alter table public.courier_partners enable row level security;
alter table public.external_courier_shipments enable row level security;
alter table public.fleet_assignments enable row level security;
alter table public.shipment_dispatches enable row level security;
alter table public.shipment_external_tracking_events enable row level security;

create policy "walk-in transactions: ops read" on public.walk_in_transactions
  for select using (public.is_ops());
create policy "walk-in transactions: employee insert" on public.walk_in_transactions
  for insert with check (public.is_walk_in_booking_staff() and employee_id = auth.uid());
create policy "walk-in transactions: admin update" on public.walk_in_transactions
  for update using (public.is_admin_or_above()) with check (public.is_admin_or_above());

create policy "scan references: ops read" on public.parcel_scan_references
  for select using (public.is_ops());
create policy "scan references: booking insert" on public.parcel_scan_references
  for insert with check (public.is_walk_in_booking_staff() and scanned_by = auth.uid());

create policy "rate rules: ops read" on public.shipping_rate_rules
  for select using (public.is_ops());
create policy "rate rules: admin manage" on public.shipping_rate_rules
  for all using (public.is_admin_or_above()) with check (public.is_admin_or_above());

create policy "price snapshots: ops read" on public.shipment_price_snapshots
  for select using (public.is_ops());
create policy "payments: finance and booking read" on public.shipment_payments
  for select using (public.is_ops());
create policy "payments: admin manage" on public.shipment_payments
  for all using (public.is_admin_or_above()) with check (public.is_admin_or_above());

create policy "courier partners: ops read" on public.courier_partners
  for select using (public.is_ops());
create policy "courier partners: admin manage" on public.courier_partners
  for all using (public.is_admin_or_above()) with check (public.is_admin_or_above());

create policy "external shipments: customer service read" on public.external_courier_shipments
  for select using (public.is_customer_service_staff());
create policy "external shipments: customer service manage" on public.external_courier_shipments
  for all using (public.is_customer_service_staff()) with check (public.is_customer_service_staff());

create policy "fleet assignments: fleet read" on public.fleet_assignments
  for select using (public.is_fleet_staff());
create policy "fleet assignments: fleet manage" on public.fleet_assignments
  for all using (public.is_fleet_management_staff()) with check (public.is_fleet_management_staff());

create policy "dispatch queue: operations read" on public.shipment_dispatches
  for select using (public.is_ops());

create policy "external tracking: operations read" on public.shipment_external_tracking_events
  for select using (public.is_ops());

create or replace function public.calculate_shipping_quote(
  p_service_type text,
  p_destination_zone text,
  p_weight_kg numeric,
  p_length_cm numeric default null,
  p_width_cm numeric default null,
  p_height_cm numeric default null,
  p_special_handling boolean default false
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_rule public.shipping_rate_rules%rowtype;
  v_actual numeric := greatest(coalesce(p_weight_kg, 0), 0);
  v_volume numeric := 0;
  v_volumetric numeric := 0;
  v_chargeable numeric := 0;
  v_rounded numeric := 0;
  v_additional numeric := 0;
  v_special numeric := 0;
  v_total numeric := 0;
begin
  if not public.is_walk_in_booking_staff() then
    return jsonb_build_object('ok', false, 'error', 'Booking personnel access is required');
  end if;
  if v_actual <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Parcel weight must be greater than zero');
  end if;

  select * into v_rule
    from public.shipping_rate_rules
   where active = true
     and lower(service_type) = lower(coalesce(nullif(trim(p_service_type), ''), 'Standard'))
     and upper(destination_zone) = upper(coalesce(nullif(trim(p_destination_zone), ''), 'DEFAULT'))
     and effective_from <= now()
     and (effective_until is null or effective_until > now())
   order by effective_from desc, created_at desc
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'No active pricing rule exists for this service and destination zone');
  end if;

  if coalesce(p_length_cm, 0) > 0 and coalesce(p_width_cm, 0) > 0 and coalesce(p_height_cm, 0) > 0 then
    v_volume := (p_length_cm * p_width_cm * p_height_cm) / 1000000;
    v_volumetric := (p_length_cm * p_width_cm * p_height_cm) / v_rule.volumetric_divisor;
  end if;
  v_chargeable := greatest(v_actual, v_volumetric);
  v_rounded := ceil(v_chargeable / v_rule.weight_rounding_kg) * v_rule.weight_rounding_kg;
  v_additional := greatest(v_rounded - v_rule.included_weight_kg, 0) * v_rule.additional_rate_per_kg;
  v_special := case when coalesce(p_special_handling, false) then v_rule.special_handling_fee else 0 end;
  v_total := v_rule.base_rate + v_additional + v_rule.surcharge_amount + v_special;

  return jsonb_build_object(
    'ok', true,
    'rate_rule_id', v_rule.id,
    'rule_code', v_rule.rule_code,
    'currency', v_rule.currency,
    'actual_weight_kg', round(v_actual, 2),
    'volumetric_weight_kg', round(v_volumetric, 2),
    'chargeable_weight_kg', round(v_rounded, 2),
    'volume_cbm', round(v_volume, 4),
    'base_shipping_fee', round(v_rule.base_rate, 2),
    'additional_weight_fee', round(v_additional, 2),
    'surcharge_amount', round(v_rule.surcharge_amount, 2),
    'special_handling_fee', round(v_special, 2),
    'total_shipping_fee', round(v_total, 2),
    'calculation_version', 'walk-in-v1'
  );
end;
$$;

create or replace function public.lookup_parcel_by_scan(p_scan_reference text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_shipment public.shipments%rowtype;
begin
  if not public.is_walk_in_booking_staff() then
    return jsonb_build_object('ok', false, 'error', 'Booking personnel access is required');
  end if;
  select * into v_shipment
    from public.shipments
   where lower(reference) = lower(trim(p_scan_reference))
      or lower(coalesce(tracking_number, '')) = lower(trim(p_scan_reference))
      or lower(coalesce(external_tracking_number, '')) = lower(trim(p_scan_reference))
   order by created_at desc
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'found', false, 'scan_reference', trim(p_scan_reference));
  end if;
  return jsonb_build_object(
    'ok', true, 'found', true,
    'shipment_id', v_shipment.id,
    'reference', v_shipment.reference,
    'tracking_number', v_shipment.tracking_number,
    'shipper', v_shipment.shipper,
    'origin', v_shipment.origin,
    'consignee', v_shipment.consignee,
    'recipient_phone', v_shipment.recipient_phone,
    'destination', v_shipment.destination,
    'description', v_shipment.description,
    'weight_kg', v_shipment.weight_kg,
    'dimensions', v_shipment.dimensions,
    'service_type', v_shipment.service_type,
    'shipping_fee', v_shipment.shipping_fee,
    'status', v_shipment.status,
    'workflow_state', v_shipment.workflow_state,
    'scan_reference', trim(p_scan_reference)
  );
end;
$$;

drop function if exists public.create_walk_in_transaction(text, uuid, text, text, text, uuid, text, text, text, text, text, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, boolean, text, text, text);

create or replace function public.create_walk_in_transaction(
  p_idempotency_key text,
  p_branch_id uuid,
  p_branch_name text,
  p_scan_reference text,
  p_scan_method text,
  p_existing_shipment_id uuid,
  p_consignee text,
  p_recipient_phone text,
  p_destination text,
  p_address_line_1 text,
  p_address_line_2 text,
  p_barangay text,
  p_city_municipality text,
  p_city_identifier text,
  p_province_or_region text,
  p_region_identifier text,
  p_postal_code text,
  p_description text,
  p_weight_kg numeric,
  p_length_cm numeric,
  p_width_cm numeric,
  p_height_cm numeric,
  p_service_type text,
  p_destination_zone text,
  p_special_handling boolean,
  p_payment_method text,
  p_payment_status text,
  p_notes text default null,
  p_shipper_name text default 'Walk-in Customer',
  p_origin_address text default 'Branch Front Desk'
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_transaction public.walk_in_transactions%rowtype;
  v_shipment public.shipments%rowtype;
  v_destination public.shipment_destinations%rowtype;
  v_quote jsonb;
  v_routing jsonb;
  v_workflow_state text;
  v_status public.shipment_status := 'Booked';
  v_payment_status text := lower(coalesce(nullif(trim(p_payment_status), ''), 'pending'));
  v_payment_method text := lower(coalesce(nullif(trim(p_payment_method), ''), 'unpaid'));
  v_shipment_id uuid;
  v_transaction_id uuid;
  v_reference text;
  v_tracking text;
  v_duplicate boolean := false;
begin
  if not public.is_walk_in_booking_staff() then
    return jsonb_build_object('ok', false, 'error', 'Only authorized branch booking personnel can create walk-in transactions');
  end if;
  if nullif(trim(p_idempotency_key), '') is null then
    return jsonb_build_object('ok', false, 'error', 'A transaction request key is required');
  end if;
  if nullif(trim(p_branch_name), '') is null then
    return jsonb_build_object('ok', false, 'error', 'Branch is required');
  end if;
  if nullif(trim(p_shipper_name), '') is null or nullif(trim(p_origin_address), '') is null
     or nullif(trim(p_consignee), '') is null or nullif(trim(p_address_line_1), '') is null then
    return jsonb_build_object('ok', false, 'error', 'Sender, origin address, recipient, and complete destination address are required');
  end if;
  if coalesce(p_weight_kg, 0) <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Parcel weight must be greater than zero');
  end if;
  if v_payment_status not in ('pending', 'paid') or v_payment_method not in ('cash', 'gcash', 'card', 'bank_transfer', 'unpaid') then
    return jsonb_build_object('ok', false, 'error', 'Payment details are invalid');
  end if;

  select * into v_transaction
    from public.walk_in_transactions
   where employee_id = auth.uid() and idempotency_key = trim(p_idempotency_key)
   for update;
  if found then
    v_duplicate := true;
    select * into v_shipment from public.shipments where id = v_transaction.shipment_id;
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'transaction_id', v_transaction.id,
      'transaction_reference', v_transaction.reference,
      'shipment_id', v_shipment.id, 'reference', v_shipment.reference,
      'tracking_number', v_shipment.tracking_number,
      'workflow_state', v_shipment.workflow_state,
      'processing_department', v_shipment.processing_department,
      'total_shipping_fee', v_shipment.shipping_fee
    );
  end if;

  if nullif(trim(coalesce(p_scan_reference, '')), '') is not null
     and exists (
       select 1 from public.parcel_scan_references
        where normalized_reference = lower(trim(p_scan_reference))
     ) then
    return jsonb_build_object('ok', false, 'error', 'This parcel reference has already been registered');
  end if;

  v_quote := public.calculate_shipping_quote(
    p_service_type, p_destination_zone, p_weight_kg,
    p_length_cm, p_width_cm, p_height_cm, p_special_handling
  );
  if coalesce(v_quote->>'ok', 'false') <> 'true' then
    return v_quote || jsonb_build_object('ok', false);
  end if;

  if p_existing_shipment_id is not null then
    select * into v_shipment from public.shipments where id = p_existing_shipment_id for update;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'The scanned shipment no longer exists');
    end if;
    if v_shipment.walk_in_transaction_id is not null then
      return jsonb_build_object('ok', false, 'error', 'This parcel has already been registered at a branch');
    end if;
    v_shipment_id := v_shipment.id;
    v_reference := v_shipment.reference;
    v_tracking := v_shipment.tracking_number;
    update public.shipments set
      client_name = trim(coalesce(nullif(p_shipper_name, ''), p_consignee)),
      shipper = trim(coalesce(nullif(p_shipper_name, ''), shipper, p_consignee)),
      origin = trim(coalesce(nullif(p_origin_address, ''), origin, p_branch_name)),
      consignee = trim(p_consignee),
      recipient_phone = nullif(trim(coalesce(p_recipient_phone, '')), ''),
      destination = trim(p_destination), description = nullif(trim(coalesce(p_description, '')), ''),
      weight_kg = p_weight_kg, length_cm = p_length_cm, width_cm = p_width_cm,
      height_cm = p_height_cm, dimensions = concat_ws(' x ', p_length_cm, p_width_cm, p_height_cm),
      service_type = trim(coalesce(nullif(p_service_type, ''), service_type)),
      shipping_fee = (v_quote->>'total_shipping_fee')::numeric,
      creation_source = 'walk_in', created_by = auth.uid()
    where id = v_shipment_id;
  else
    v_reference := public.next_shipment_reference();
    v_tracking := public.next_parcel_tracking_number();
    insert into public.shipments (
      reference, tracking_number, external_tracking_number, creation_source,
      client_name, shipper, consignee, origin, destination, mode, status,
      cargo_type, weight_kg, volume_cbm, description, dimensions, shipping_fee,
      recipient_phone, current_location, progress, platform, service_type,
      cod_amount, delivery_method, created_by, branch_id, workflow_state
    ) values (
      v_reference, v_tracking, null, 'walk_in',
      trim(coalesce(nullif(p_shipper_name, ''), p_consignee)), trim(coalesce(nullif(p_shipper_name, ''), p_consignee)), trim(p_consignee), trim(p_origin_address),
      trim(p_destination), 'Road', v_status, 'Parcel', p_weight_kg,
      case when p_length_cm > 0 and p_width_cm > 0 and p_height_cm > 0
        then (p_length_cm * p_width_cm * p_height_cm) / 1000000000 else 0 end,
      nullif(trim(coalesce(p_description, '')), ''),
      concat_ws(' x ', p_length_cm, p_width_cm, p_height_cm),
      (v_quote->>'total_shipping_fee')::numeric,
      nullif(trim(coalesce(p_recipient_phone, '')), ''), trim(p_branch_name), 5,
      'Custom Partner', trim(coalesce(p_service_type, 'Standard')), 0, 'Drop-off',
      auth.uid(), p_branch_id, 'REGISTERED'
    ) returning * into v_shipment;
    v_shipment_id := v_shipment.id;
  end if;

  insert into public.walk_in_transactions (
    idempotency_key, shipment_id, branch_id, branch_name, employee_id,
    scan_reference, scan_method, transaction_status, transaction_at
  ) values (
    trim(p_idempotency_key), v_shipment_id, p_branch_id, trim(p_branch_name), auth.uid(),
    nullif(trim(p_scan_reference), ''), coalesce(nullif(p_scan_method, ''), 'manual'),
    case when v_payment_status = 'paid' then 'completed' else 'open' end, now()
  ) returning * into v_transaction;
  v_transaction_id := v_transaction.id;

  update public.shipments set walk_in_transaction_id = v_transaction_id where id = v_shipment_id;

  insert into public.parcel_scan_references (
    normalized_reference, raw_value, scan_payload, scan_method, shipment_id, scanned_by
  ) values (
    lower(trim(coalesce(nullif(p_scan_reference, ''), v_tracking))),
    coalesce(nullif(trim(p_scan_reference), ''), v_tracking), '{}'::jsonb,
    coalesce(nullif(p_scan_method, ''), 'manual'), v_shipment_id, auth.uid()
  ) on conflict (normalized_reference) do update set shipment_id = excluded.shipment_id;

  insert into public.shipment_destinations (
    shipment_id, address_line_1, address_line_2, barangay, city_municipality,
    city_identifier, province_or_region, region_identifier, postal_code,
    country_code, normalized_address, validation_method
  ) values (
    v_shipment_id, nullif(trim(p_address_line_1), ''), nullif(trim(p_address_line_2), ''),
    nullif(trim(p_barangay), ''), nullif(trim(p_city_municipality), ''),
    nullif(trim(p_city_identifier), ''), nullif(trim(p_province_or_region), ''),
    nullif(trim(p_region_identifier), ''), nullif(trim(p_postal_code), ''), 'PH',
    concat_ws(', ', p_address_line_1, p_barangay, p_city_municipality, p_province_or_region, p_postal_code),
    'walk_in_staff'
  ) on conflict (shipment_id) do update set
    address_line_1 = excluded.address_line_1, address_line_2 = excluded.address_line_2,
    barangay = excluded.barangay, city_municipality = excluded.city_municipality,
    city_identifier = excluded.city_identifier, province_or_region = excluded.province_or_region,
    region_identifier = excluded.region_identifier, postal_code = excluded.postal_code,
    normalized_address = excluded.normalized_address, validation_method = excluded.validation_method
  returning * into v_destination;

  v_routing := public.resolve_shipment_routing(v_shipment_id, v_destination.id);
  if coalesce(v_routing->>'ok', 'false') <> 'true' then
    return v_routing || jsonb_build_object('ok', false);
  end if;

  v_workflow_state := case
    when v_payment_status <> 'paid' then 'PAYMENT_PENDING'
    when v_routing->>'department' = 'Fleet Operations' then 'ROUTED_TO_FLEET'
    when v_routing->>'department' = 'Customer Service' then 'ROUTED_TO_CUSTOMER_SERVICE'
    else 'ON_HOLD'
  end;
  update public.shipment_destinations set
    validation_status = case when v_workflow_state = 'ON_HOLD' then 'manual_review' else 'validated' end,
    validation_reason = v_routing->>'reason_text', validated_at = now(), validated_by = auth.uid()
  where id = v_destination.id;

  update public.shipments set
    workflow_state = v_workflow_state,
    processing_department = v_routing->>'department',
    routing_reason = v_routing->>'reason_text'
  where id = v_shipment_id;
  select * into v_shipment from public.shipments where id = v_shipment_id;

  if v_routing->>'department' in ('Fleet Operations', 'Customer Service') then
    insert into public.shipment_dispatches (
      shipment_id, dispatch_target, target_code, dispatch_status, payload, created_by
    ) values (
      v_shipment_id,
      case when v_routing->>'department' = 'Fleet Operations' then 'FLEET' else 'EXTERNAL_SUBSYSTEM' end,
      case when v_routing->>'department' = 'Fleet Operations' then 'AIRSHIP_FLEET' else 'DELIVERY_SUBSYSTEM_PENDING' end,
      'PENDING',
      jsonb_build_object(
        'shipment_id', v_shipment_id,
        'reference', v_shipment.reference,
        'tracking_number', v_shipment.tracking_number,
        'sender_name', v_shipment.shipper,
        'sender_address', v_shipment.origin,
        'recipient_name', v_shipment.consignee,
        'recipient_phone', v_shipment.recipient_phone,
        'destination', v_shipment.destination,
        'weight_kg', v_shipment.weight_kg,
        'dimensions', v_shipment.dimensions,
        'shipping_fee', v_shipment.shipping_fee,
        'service_type', v_shipment.service_type,
        'workflow_state', v_workflow_state,
        'routing_reason', v_routing->>'reason_text'
      ),
      auth.uid()
    ) on conflict (shipment_id, dispatch_target) do update set
      payload = excluded.payload,
      dispatch_status = case when public.shipment_dispatches.dispatch_status in ('ACKNOWLEDGED', 'SENT')
        then public.shipment_dispatches.dispatch_status else 'PENDING' end,
      updated_at = now();
  end if;

  insert into public.shipment_price_snapshots (
    shipment_id, transaction_id, rate_rule_id, actual_weight_kg,
    volumetric_weight_kg, chargeable_weight_kg, base_shipping_fee,
    additional_charges, total_shipping_fee, currency, calculation_version,
    finalized_by
  ) values (
    v_shipment_id, v_transaction_id, (v_quote->>'rate_rule_id')::uuid,
    (v_quote->>'actual_weight_kg')::numeric, (v_quote->>'volumetric_weight_kg')::numeric,
    (v_quote->>'chargeable_weight_kg')::numeric, (v_quote->>'base_shipping_fee')::numeric,
    jsonb_build_object(
      'additional_weight_fee', (v_quote->>'additional_weight_fee')::numeric,
      'surcharge_amount', (v_quote->>'surcharge_amount')::numeric,
      'special_handling_fee', (v_quote->>'special_handling_fee')::numeric
    ), (v_quote->>'total_shipping_fee')::numeric, v_quote->>'currency',
    v_quote->>'calculation_version', auth.uid()
  );

  insert into public.shipment_payments (
    shipment_id, transaction_id, amount, method, status, receipt_reference,
    received_by, received_at, notes
  ) values (
    v_shipment_id, v_transaction_id, (v_quote->>'total_shipping_fee')::numeric,
    v_payment_method, v_payment_status,
    case when v_payment_status = 'paid' then public.next_receipt_reference() else null end,
    case when v_payment_status = 'paid' then auth.uid() else null end,
    case when v_payment_status = 'paid' then now() else null end,
    nullif(trim(coalesce(p_notes, '')), '')
  );

  insert into public.shipment_tracking_logs (
    shipment_id, event_type, level, message, status, created_by
  ) values (
    v_shipment_id, 'walk_in_booking', 'info',
    'Walk-in parcel registered by branch booking personnel; routed to ' || coalesce(v_routing->>'department', 'manual review'),
    v_status, auth.uid()
  );

  return jsonb_build_object(
    'ok', true, 'duplicate', v_duplicate, 'transaction_id', v_transaction_id,
    'transaction_reference', v_transaction.reference, 'shipment_id', v_shipment_id,
    'reference', v_shipment.reference, 'tracking_number', v_shipment.tracking_number,
    'workflow_state', v_workflow_state, 'processing_department', v_routing->>'department',
    'dispatch_target', case when v_routing->>'department' = 'Fleet Operations' then 'FLEET' when v_routing->>'department' = 'Customer Service' then 'EXTERNAL_SUBSYSTEM' else null end,
    'routing_reason', v_routing->>'reason_text',
    'receipt_reference', case when v_payment_status = 'paid' then (select receipt_reference from public.shipment_payments where transaction_id = v_transaction_id) else null end,
    'total_shipping_fee', (v_quote->>'total_shipping_fee')::numeric,
    'quote', v_quote
  );
exception when unique_violation then
  select * into v_transaction from public.walk_in_transactions
   where employee_id = auth.uid() and idempotency_key = trim(p_idempotency_key);
  if found then
    select * into v_shipment from public.shipments where id = v_transaction.shipment_id;
    return jsonb_build_object('ok', true, 'duplicate', true, 'transaction_id', v_transaction.id,
      'transaction_reference', v_transaction.reference, 'shipment_id', v_shipment.id,
      'reference', v_shipment.reference, 'tracking_number', v_shipment.tracking_number,
      'workflow_state', v_shipment.workflow_state, 'processing_department', v_shipment.processing_department,
      'total_shipping_fee', v_shipment.shipping_fee);
  end if;
  return jsonb_build_object('ok', false, 'error', 'This parcel has already been registered or the request was duplicated');
end;
$$;

create or replace function public.assign_fleet_delivery(
  p_shipment_id uuid,
  p_delivery_person_id uuid,
  p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_shipment public.shipments%rowtype; v_assignment public.fleet_assignments%rowtype;
begin
  if not public.is_fleet_management_staff() then return jsonb_build_object('ok', false, 'error', 'Fleet management access is required'); end if;
  select * into v_shipment from public.shipments where id = p_shipment_id for update;
  if not found or v_shipment.processing_department <> 'Fleet Operations' then
    return jsonb_build_object('ok', false, 'error', 'Shipment is not assigned to Fleet Operations');
  end if;
  if not exists (select 1 from public.profiles where id = p_delivery_person_id and is_active and role in ('FleetPersonnel', 'Courier')) then
    return jsonb_build_object('ok', false, 'error', 'The selected delivery person is not an active fleet user');
  end if;
  insert into public.fleet_assignments (shipment_id, delivery_person_id, assigned_by, notes)
  values (p_shipment_id, p_delivery_person_id, auth.uid(), nullif(trim(coalesce(p_notes, '')), ''))
  on conflict (shipment_id) do update set delivery_person_id = excluded.delivery_person_id,
    assigned_by = excluded.assigned_by, assigned_at = now(), notes = excluded.notes, assignment_status = 'assigned'
  returning * into v_assignment;
  update public.shipments set workflow_state = 'READY_FOR_DISPATCH' where id = p_shipment_id;
  update public.shipment_dispatches set dispatch_status = 'SENT', sent_at = coalesce(sent_at, now()), updated_at = now()
  where shipment_id = p_shipment_id and dispatch_target = 'FLEET';
  insert into public.shipment_tracking_logs (shipment_id, event_type, level, message, status, created_by)
  values (p_shipment_id, 'fleet_assignment', 'info', 'Shipment assigned to fleet delivery personnel', v_shipment.status, auth.uid());
  return jsonb_build_object('ok', true, 'assignment_id', v_assignment.id);
end;
$$;

create or replace function public.record_external_courier_handover(
  p_shipment_id uuid,
  p_courier_partner_id uuid,
  p_external_tracking_number text,
  p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_shipment public.shipments%rowtype; v_record public.external_courier_shipments%rowtype;
begin
  if not public.is_customer_service_staff() then return jsonb_build_object('ok', false, 'error', 'Customer Service access is required'); end if;
  select * into v_shipment from public.shipments where id = p_shipment_id for update;
  if not found or v_shipment.processing_department <> 'Customer Service' then
    return jsonb_build_object('ok', false, 'error', 'Shipment is not assigned to Customer Service');
  end if;
  if not exists (select 1 from public.courier_partners where id = p_courier_partner_id and is_active) then
    return jsonb_build_object('ok', false, 'error', 'Courier partner is not active');
  end if;
  insert into public.external_courier_shipments (
    shipment_id, courier_partner_id, external_tracking_number, handover_status,
    handover_at, handed_over_by, notes
  ) values (
    p_shipment_id, p_courier_partner_id, nullif(trim(p_external_tracking_number), ''),
    'handed_over', now(), auth.uid(), nullif(trim(coalesce(p_notes, '')), '')
  ) on conflict (shipment_id) do update set courier_partner_id = excluded.courier_partner_id,
    external_tracking_number = excluded.external_tracking_number, handover_status = 'handed_over',
    handover_at = now(), handed_over_by = auth.uid(), notes = excluded.notes
  returning * into v_record;
  update public.shipments set
    external_tracking_number = nullif(trim(p_external_tracking_number), ''),
    workflow_state = 'HANDED_OVER_TO_COURIER'
  where id = p_shipment_id;
  update public.shipment_dispatches set
    dispatch_status = 'SENT', external_reference = nullif(trim(p_external_tracking_number), ''),
    sent_at = coalesce(sent_at, now()), updated_at = now()
  where shipment_id = p_shipment_id and dispatch_target = 'EXTERNAL_SUBSYSTEM';
  insert into public.shipment_tracking_logs (shipment_id, event_type, level, message, status, created_by)
  values (p_shipment_id, 'external_handover', 'info', 'Shipment handed over to an approved third-party courier', v_shipment.status, auth.uid());
  return jsonb_build_object('ok', true, 'handover_id', v_record.id);
end;
$$;

-- Common inbound tracking endpoint for Fleet and for the future external
-- delivery subsystem. The source system can send the same event again safely.
create or replace function public.receive_external_tracking_update(
  p_source_system text,
  p_external_tracking_number text,
  p_status text,
  p_external_event_id text default null,
  p_message text default null,
  p_location text default null,
  p_occurred_at timestamptz default now(),
  p_raw_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_shipment public.shipments%rowtype;
  v_shipment_id uuid;
  v_dispatch_id uuid;
  v_event_id uuid;
  v_status_key text := upper(replace(trim(coalesce(p_status, '')), ' ', '_'));
  v_workflow_state text;
  v_legacy_status public.shipment_status;
begin
  if not public.is_staff()
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    return jsonb_build_object('ok', false, 'error', 'Tracking integration access is required');
  end if;
  if nullif(trim(p_source_system), '') is null or nullif(trim(p_external_tracking_number), '') is null then
    return jsonb_build_object('ok', false, 'error', 'Source system and external tracking number are required');
  end if;

  select s.id, d.id into v_shipment_id, v_dispatch_id
    from public.shipments s
    left join public.shipment_dispatches d
      on d.shipment_id = s.id and d.dispatch_target = 'EXTERNAL_SUBSYSTEM'
   where lower(coalesce(s.external_tracking_number, '')) = lower(trim(p_external_tracking_number))
      or lower(coalesce(s.tracking_number, '')) = lower(trim(p_external_tracking_number))
      or exists (
        select 1 from public.external_courier_shipments ecs
         where ecs.shipment_id = s.id
           and lower(coalesce(ecs.external_tracking_number, '')) = lower(trim(p_external_tracking_number))
      )
   order by s.created_at desc
   limit 1;
  if v_shipment_id is null then
    return jsonb_build_object('ok', false, 'error', 'No shipment is linked to this external tracking number');
  end if;

  select * into v_shipment from public.shipments where id = v_shipment_id for update;
  v_workflow_state := case v_status_key
    when 'ACCEPTED' then 'IN_TRANSIT'
    when 'PICKED_UP' then 'IN_TRANSIT'
    when 'IN_TRANSIT' then 'IN_TRANSIT'
    when 'OUT_FOR_DELIVERY' then 'OUT_FOR_DELIVERY'
    when 'DELIVERED' then 'DELIVERED'
    when 'FAILED_DELIVERY' then 'FAILED_DELIVERY'
    when 'RETURNED' then 'RETURNED'
    when 'CANCELLED' then 'CANCELLED'
    when 'DISPATCHED' then 'DISPATCHED'
    when 'HANDED_OVER_TO_COURIER' then 'HANDED_OVER_TO_COURIER'
    when 'RECEIVED' then 'PROCESSING'
    else null
  end;
  if v_workflow_state is null then
    return jsonb_build_object('ok', false, 'error', 'Unsupported external tracking status');
  end if;
  v_legacy_status := case v_workflow_state
    when 'DELIVERED' then 'Delivered'
    when 'OUT_FOR_DELIVERY' then 'Out for Delivery'
    when 'IN_TRANSIT' then 'In Transit'
    when 'FAILED_DELIVERY' then 'Delivery Failed'
    when 'RETURNED' then 'Returned'
    when 'CANCELLED' then 'Cancelled'
    when 'DISPATCHED' then 'Handed Over'
    when 'HANDED_OVER_TO_COURIER' then 'Handed Over'
    when 'PROCESSING' then 'Intake'
    else v_shipment.status
  end;

  insert into public.shipment_external_tracking_events (
    shipment_id, dispatch_id, source_system, external_event_id,
    external_tracking_number, event_type, status, message, location,
    occurred_at, raw_payload
  ) values (
    v_shipment_id, v_dispatch_id, trim(p_source_system), nullif(trim(p_external_event_id), ''),
    trim(p_external_tracking_number), v_status_key, v_workflow_state,
    nullif(trim(p_message), ''), nullif(trim(p_location), ''), coalesce(p_occurred_at, now()),
    coalesce(p_raw_payload, '{}'::jsonb)
  ) on conflict (source_system, external_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null and p_external_event_id is not null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'shipment_id', v_shipment_id);
  end if;

  update public.shipments set
    workflow_state = v_workflow_state,
    status = v_legacy_status,
    current_location = coalesce(nullif(trim(p_location), ''), current_location),
    external_tracking_number = coalesce(nullif(trim(p_external_tracking_number), ''), external_tracking_number)
  where id = v_shipment_id;

  update public.external_courier_shipments set
    last_tracking_update = now(),
    handover_status = case when v_workflow_state = 'DELIVERED' then 'completed' else handover_status end,
    updated_at = now()
  where shipment_id = v_shipment_id;

  update public.shipment_dispatches set
    dispatch_status = 'ACKNOWLEDGED',
    external_reference = coalesce(external_reference, nullif(trim(p_external_tracking_number), '')),
    acknowledged_at = now(),
    updated_at = now()
  where shipment_id = v_shipment_id and dispatch_target = 'EXTERNAL_SUBSYSTEM';

  insert into public.shipment_tracking_logs (shipment_id, event_type, level, message, status, created_by)
  values (
    v_shipment_id, 'external_tracking_update', 'info',
    coalesce(nullif(trim(p_message), ''), 'Tracking update received from ' || trim(p_source_system)),
    v_legacy_status, auth.uid()
  );

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'event_id', v_event_id,
    'shipment_id', v_shipment_id, 'workflow_state', v_workflow_state,
    'tracking_number', v_shipment.tracking_number
  );
end;
$$;

-- The legacy parcel creation RPC is intentionally closed. New shipment rows
-- must use create_walk_in_transaction so branch, employee, pricing, payment,
-- routing, and audit data are committed together.
create or replace function public.create_parcel(
  p_source text,
  p_idempotency_key text,
  p_consignee text,
  p_destination text,
  p_platform text,
  p_delivery_method text,
  p_seller_id uuid default null,
  p_customer_email text default null,
  p_client_name text default null,
  p_origin text default 'Branch Hub',
  p_initial_status text default 'Registered',
  p_service_type text default 'Standard',
  p_weight_kg numeric default 0,
  p_cod_amount numeric default 0,
  p_shipping_fee numeric default null,
  p_description text default null,
  p_dimensions text default null,
  p_recipient_phone text default null,
  p_expected_delivery_date date default null,
  p_external_tracking_number text default null
) returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  return jsonb_build_object('ok', false, 'error', 'Online and legacy parcel registration is disabled. Use the branch walk-in booking transaction.');
end;
$$;

-- Remove the old seller self-service data access policies. Historical seller
-- rows remain available to authorized administrators for audit and reporting.
drop policy if exists "sellers: own seller read" on public.sellers;
drop policy if exists "sellers: own seller contact update" on public.sellers;
drop policy if exists "shipments: seller own" on public.shipments;
drop policy if exists "shipments: seller insert own" on public.shipments;
drop policy if exists "shipments: seller edit own registered" on public.shipments;
drop policy if exists "tracking: seller of shipment" on public.shipment_tracking_logs;

revoke all on function public.next_walk_in_transaction_reference() from public, anon, authenticated;
revoke all on function public.next_receipt_reference() from public, anon, authenticated;
revoke all on function public.calculate_shipping_quote(text, text, numeric, numeric, numeric, numeric, boolean) from public, anon;
revoke all on function public.lookup_parcel_by_scan(text) from public, anon;
revoke all on function public.create_walk_in_transaction(text, uuid, text, text, text, uuid, text, text, text, text, text, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, boolean, text, text, text, text, text) from public, anon;
revoke all on function public.assign_fleet_delivery(uuid, uuid, text) from public, anon;
revoke all on function public.record_external_courier_handover(uuid, uuid, text, text) from public, anon;
revoke all on function public.receive_external_tracking_update(text, text, text, text, text, text, timestamptz, jsonb) from public, anon;
grant execute on function public.calculate_shipping_quote(text, text, numeric, numeric, numeric, numeric, boolean) to authenticated, service_role;
grant execute on function public.lookup_parcel_by_scan(text) to authenticated, service_role;
grant execute on function public.create_walk_in_transaction(text, uuid, text, text, text, uuid, text, text, text, text, text, text, text, text, text, text, text, text, numeric, numeric, numeric, numeric, text, text, boolean, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.assign_fleet_delivery(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.record_external_courier_handover(uuid, uuid, text, text) to authenticated, service_role;
grant execute on function public.receive_external_tracking_update(text, text, text, text, text, text, timestamptz, jsonb) to authenticated, service_role;

drop trigger if exists trg_walk_in_transaction_touch on public.walk_in_transactions;
create trigger trg_walk_in_transaction_touch before update on public.walk_in_transactions
for each row execute function public.touch_updated_at();

drop trigger if exists trg_audit_walk_in_transactions on public.walk_in_transactions;
create trigger trg_audit_walk_in_transactions after insert or update or delete on public.walk_in_transactions
for each row execute function public.log_audit();
drop trigger if exists trg_audit_shipping_rate_rules on public.shipping_rate_rules;
create trigger trg_audit_shipping_rate_rules after insert or update or delete on public.shipping_rate_rules
for each row execute function public.log_audit();
drop trigger if exists trg_audit_shipment_payments on public.shipment_payments;
create trigger trg_audit_shipment_payments after insert or update or delete on public.shipment_payments
for each row execute function public.log_audit();
drop trigger if exists trg_audit_external_courier_shipments on public.external_courier_shipments;
create trigger trg_audit_external_courier_shipments after insert or update or delete on public.external_courier_shipments
for each row execute function public.log_audit();
drop trigger if exists trg_audit_shipment_dispatches on public.shipment_dispatches;
create trigger trg_audit_shipment_dispatches after insert or update or delete on public.shipment_dispatches
for each row execute function public.log_audit();
drop trigger if exists trg_audit_external_tracking_events on public.shipment_external_tracking_events;
create trigger trg_audit_external_tracking_events after insert or update or delete on public.shipment_external_tracking_events
for each row execute function public.log_audit();
