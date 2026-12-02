-- =============================================================================
-- Phase 1A: structured destination and routing foundation.
--
-- This migration is additive. It does not change the existing booking flow,
-- seller permissions, shipment statuses, or historical shipment rows.
-- New routing remains intentionally conservative: a destination is routed
-- automatically only when it is validated against an authoritative reference
-- area and an active coverage rule. Otherwise it is sent to manual review.
-- =============================================================================

create table if not exists public.destination_reference_areas (
  id                    uuid primary key default gen_random_uuid(),
  identifier            text not null unique,
  city_municipality     text not null,
  region_identifier     text not null,
  province_or_region    text,
  postal_codes          text[] not null default '{}',
  source_name           text not null,
  source_version        text,
  is_authoritative      boolean not null default false,
  is_active             boolean not null default true,
  created_by            uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists destination_reference_city_idx
  on public.destination_reference_areas (city_municipality);

create table if not exists public.shipment_destinations (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null unique references public.shipments (id) on delete cascade,
  address_line_1       text,
  address_line_2       text,
  barangay              text,
  city_municipality     text,
  city_identifier       text,
  province_or_region    text,
  region_identifier     text,
  postal_code           text,
  country_code          text not null default 'PH',
  normalized_address    text,
  validation_status     text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'invalid', 'ambiguous', 'manual_review')),
  validation_reason     text,
  validation_method     text,
  validation_metadata   jsonb not null default '{}'::jsonb,
  validated_at          timestamptz,
  validated_by          uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists shipment_destinations_city_idx
  on public.shipment_destinations (city_identifier, region_identifier);
create index if not exists shipment_destinations_validation_idx
  on public.shipment_destinations (validation_status);

create table if not exists public.service_coverage_rules (
  id                    uuid primary key default gen_random_uuid(),
  rule_code             text not null unique,
  rule_name             text not null,
  jurisdiction_type     text not null default 'city_municipality'
    check (jurisdiction_type in ('city_municipality')),
  city_identifier       text not null,
  region_identifier     text not null,
  assigned_department   text not null
    check (assigned_department in ('Fleet Operations', 'Customer Service', 'Manual Destination Review')),
  priority              integer not null default 100,
  active                boolean not null default true,
  effective_from        timestamptz not null default now(),
  effective_until       timestamptz,
  rule_metadata         jsonb not null default '{}'::jsonb,
  created_by            uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (effective_until is null or effective_until > effective_from)
);

create index if not exists service_coverage_rules_lookup_idx
  on public.service_coverage_rules (city_identifier, region_identifier, priority)
  where active = true;

create table if not exists public.shipment_routing_decisions (
  id                    uuid primary key default gen_random_uuid(),
  shipment_id           uuid not null references public.shipments (id) on delete restrict,
  shipment_reference   text not null,
  destination_id        uuid not null references public.shipment_destinations (id) on delete restrict,
  coverage_rule_id      uuid references public.service_coverage_rules (id) on delete set null,
  assigned_department   text not null
    check (assigned_department in ('Fleet Operations', 'Customer Service', 'Manual Destination Review')),
  routing_outcome       text not null
    check (routing_outcome in ('assigned', 'manual_review')),
  reason_code            text not null,
  reason_text            text not null,
  destination_validation_status text not null,
  check (destination_validation_status in ('pending', 'validated', 'invalid', 'ambiguous', 'manual_review')),
  decided_at             timestamptz not null default now(),
  decided_by             uuid references public.profiles (id) on delete set null,
  created_at             timestamptz not null default now()
);

create index if not exists shipment_routing_decisions_shipment_idx
  on public.shipment_routing_decisions (shipment_id, decided_at desc);
create index if not exists shipment_routing_decisions_department_idx
  on public.shipment_routing_decisions (assigned_department, decided_at desc);

create or replace function public.can_manage_destination_coverage()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role() in ('SuperAdmin', 'Admin'), false);
$$;

create or replace function public.can_resolve_destination_routing()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role() in (
    'SuperAdmin', 'Admin', 'OperationsSupervisor',
    'IntakeClerk', 'OrderProcessor', 'Dispatcher', 'DocumentOfficer'
  ), false);
$$;

insert into public.service_coverage_rules (
  rule_code,
  rule_name,
  jurisdiction_type,
  city_identifier,
  region_identifier,
  assigned_department,
  priority,
  rule_metadata
)
values (
  'CITY_MANILA_INTERNAL',
  'City of Manila internal Fleet Operations coverage',
  'city_municipality',
  'MANILA_CITY',
  'NCR',
  'Fleet Operations',
  10,
  jsonb_build_object(
    'business_rule', 'Only the administrative City of Manila is covered',
    'reference_data_required', true,
    'source', 'client-confirmed'
  )
)
on conflict (rule_code) do nothing;

-- Initial authoritative reference data for the confirmed internal coverage.
-- Validated destinations outside this area automatically fall through to
-- Customer Service in resolve_shipment_routing().
insert into public.destination_reference_areas (
  identifier,
  city_municipality,
  region_identifier,
  province_or_region,
  source_name,
  source_version,
  is_authoritative,
  is_active
)
values (
  'MANILA_CITY',
  'City of Manila',
  'NCR',
  'Metro Manila',
  'Airship Express initial coverage configuration',
  '2026-12-02',
  true,
  true
)
on conflict (identifier) do update set
  city_municipality = excluded.city_municipality,
  region_identifier = excluded.region_identifier,
  province_or_region = excluded.province_or_region,
  is_authoritative = true,
  is_active = true,
  updated_at = now();

alter table public.destination_reference_areas enable row level security;
alter table public.shipment_destinations enable row level security;
alter table public.service_coverage_rules enable row level security;
alter table public.shipment_routing_decisions enable row level security;

drop policy if exists "destination reference: ops read" on public.destination_reference_areas;
create policy "destination reference: ops read"
  on public.destination_reference_areas for select
  using (public.is_ops());

drop policy if exists "destination reference: admins manage" on public.destination_reference_areas;
create policy "destination reference: admins manage"
  on public.destination_reference_areas for all
  using (public.can_manage_destination_coverage())
  with check (public.can_manage_destination_coverage());

drop policy if exists "coverage rules: ops read" on public.service_coverage_rules;
create policy "coverage rules: ops read"
  on public.service_coverage_rules for select
  using (public.is_ops());

drop policy if exists "coverage rules: admins manage" on public.service_coverage_rules;
create policy "coverage rules: admins manage"
  on public.service_coverage_rules for all
  using (public.can_manage_destination_coverage())
  with check (public.can_manage_destination_coverage());

drop policy if exists "destinations: ops read" on public.shipment_destinations;
create policy "destinations: ops read"
  on public.shipment_destinations for select
  using (public.is_ops());

drop policy if exists "destinations: admins manage" on public.shipment_destinations;
create policy "destinations: admins manage"
  on public.shipment_destinations for all
  using (public.can_manage_destination_coverage())
  with check (public.can_manage_destination_coverage());

drop policy if exists "routing history: ops read" on public.shipment_routing_decisions;
create policy "routing history: ops read"
  on public.shipment_routing_decisions for select
  using (public.is_ops());

drop trigger if exists trg_audit_destination_reference_areas on public.destination_reference_areas;
create trigger trg_audit_destination_reference_areas
  after insert or update or delete on public.destination_reference_areas
  for each row execute function public.log_audit();

drop trigger if exists trg_audit_service_coverage_rules on public.service_coverage_rules;
create trigger trg_audit_service_coverage_rules
  after insert or update or delete on public.service_coverage_rules
  for each row execute function public.log_audit();

drop trigger if exists trg_audit_shipment_destinations on public.shipment_destinations;
create trigger trg_audit_shipment_destinations
  after insert or update or delete on public.shipment_destinations
  for each row execute function public.log_audit();

drop trigger if exists trg_audit_shipment_routing_decisions on public.shipment_routing_decisions;
create trigger trg_audit_shipment_routing_decisions
  after insert on public.shipment_routing_decisions
  for each row execute function public.log_audit();

create or replace function public.resolve_shipment_routing(
  p_shipment_id uuid,
  p_destination_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ship public.shipments%rowtype;
  v_dest public.shipment_destinations%rowtype;
  v_ref public.destination_reference_areas%rowtype;
  v_rule public.service_coverage_rules%rowtype;
  v_department text;
  v_outcome text;
  v_reason_code text;
  v_reason_text text;
  v_matching_rule_count integer;
  v_best_priority integer;
  v_decision public.shipment_routing_decisions%rowtype;
begin
  if not public.can_resolve_destination_routing() then
    return jsonb_build_object('ok', false, 'error', 'Operational access is required');
  end if;

  select * into v_ship from public.shipments where id = p_shipment_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Shipment not found');
  end if;

  select * into v_dest
    from public.shipment_destinations
   where id = p_destination_id and shipment_id = p_shipment_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Destination record not found');
  end if;

  if nullif(trim(coalesce(v_dest.address_line_1, '')), '') is null
     or nullif(trim(coalesce(v_dest.city_identifier, '')), '') is null
     or nullif(trim(coalesce(v_dest.region_identifier, '')), '') is null
     or nullif(trim(coalesce(v_dest.country_code, '')), '') is null then
    v_department := 'Manual Destination Review';
    v_outcome := 'manual_review';
    v_reason_code := 'DESTINATION_INCOMPLETE';
    v_reason_text := 'Address line 1, country, city, and region are required before routing';
  elsif upper(trim(v_dest.country_code)) <> 'PH' then
    v_department := 'Manual Destination Review';
    v_outcome := 'manual_review';
    v_reason_code := 'DESTINATION_COUNTRY_UNSUPPORTED';
    v_reason_text := 'Only Philippine destinations are supported by the current coverage rules';
  else
    select * into v_ref
      from public.destination_reference_areas
     where identifier = v_dest.city_identifier
       and region_identifier = v_dest.region_identifier
       and is_active = true;

    if not found or not v_ref.is_authoritative then
      v_department := 'Manual Destination Review';
      v_outcome := 'manual_review';
      v_reason_code := 'DESTINATION_REFERENCE_UNAVAILABLE';
      v_reason_text := 'The destination reference dataset is missing or not marked authoritative';
    elsif nullif(trim(coalesce(v_dest.city_municipality, '')), '') is not null
      and lower(trim(v_dest.city_municipality)) <> lower(trim(v_ref.city_municipality)) then
      v_department := 'Manual Destination Review';
      v_outcome := 'manual_review';
      v_reason_code := 'DESTINATION_CITY_CONFLICT';
      v_reason_text := 'The city name conflicts with the selected city reference';
    elsif cardinality(v_ref.postal_codes) > 0
      and nullif(trim(coalesce(v_dest.postal_code, '')), '') is null then
      v_department := 'Manual Destination Review';
      v_outcome := 'manual_review';
      v_reason_code := 'DESTINATION_POSTAL_CODE_REQUIRED';
      v_reason_text := 'A postal code is required for this reference area';
    elsif cardinality(v_ref.postal_codes) > 0
      and not (trim(v_dest.postal_code) = any(v_ref.postal_codes)) then
      v_department := 'Manual Destination Review';
      v_outcome := 'manual_review';
      v_reason_code := 'DESTINATION_POSTAL_CODE_CONFLICT';
      v_reason_text := 'The postal code does not match the selected city reference';
    else
      select count(*), min(priority)
        into v_matching_rule_count, v_best_priority
        from public.service_coverage_rules
       where active = true
         and city_identifier = v_dest.city_identifier
         and region_identifier = v_dest.region_identifier
         and effective_from <= now()
         and (effective_until is null or effective_until > now());

      if v_matching_rule_count > 1 and (
        select count(*)
          from public.service_coverage_rules
         where active = true
           and city_identifier = v_dest.city_identifier
           and region_identifier = v_dest.region_identifier
           and priority = v_best_priority
           and effective_from <= now()
           and (effective_until is null or effective_until > now())
      ) > 1 then
        v_department := 'Manual Destination Review';
        v_outcome := 'manual_review';
        v_reason_code := 'AMBIGUOUS_COVERAGE_RULE';
        v_reason_text := 'More than one active coverage rule has the same priority';
      else
      select * into v_rule
        from public.service_coverage_rules
       where active = true
         and city_identifier = v_dest.city_identifier
         and region_identifier = v_dest.region_identifier
         and effective_from <= now()
         and (effective_until is null or effective_until > now())
       order by priority asc, created_at desc
       limit 1;

      if found then
        v_department := v_rule.assigned_department;
        v_outcome := case when v_department = 'Manual Destination Review' then 'manual_review' else 'assigned' end;
        v_reason_code := case when v_department = 'Fleet Operations'
          then 'CITY_OF_MANILA_COVERED' else 'COVERAGE_RULE_MATCHED' end;
        v_reason_text := v_rule.rule_name;
      else
        v_department := 'Customer Service';
        v_outcome := 'assigned';
        v_reason_code := 'OUTSIDE_CONFIGURED_COVERAGE';
        v_reason_text := 'Validated destination is outside the active internal coverage rules';
      end if;
      end if;
    end if;
  end if;

  insert into public.shipment_routing_decisions (
    shipment_id,
    shipment_reference,
    destination_id,
    coverage_rule_id,
    assigned_department,
    routing_outcome,
    reason_code,
    reason_text,
    destination_validation_status,
    decided_by
  ) values (
    v_ship.id,
    v_ship.reference,
    v_dest.id,
    case when v_rule.id is null then null else v_rule.id end,
    v_department,
    v_outcome,
    v_reason_code,
    v_reason_text,
    case
      when v_reason_code in ('DESTINATION_INCOMPLETE', 'DESTINATION_COUNTRY_UNSUPPORTED',
                             'DESTINATION_REFERENCE_UNAVAILABLE', 'DESTINATION_CITY_CONFLICT',
                             'DESTINATION_POSTAL_CODE_REQUIRED', 'DESTINATION_POSTAL_CODE_CONFLICT',
                             'AMBIGUOUS_COVERAGE_RULE')
        then case when v_reason_code in ('DESTINATION_CITY_CONFLICT', 'DESTINATION_POSTAL_CODE_CONFLICT',
                                         'AMBIGUOUS_COVERAGE_RULE')
                  then 'ambiguous' else 'manual_review' end
      else 'validated'
    end,
    auth.uid()
  ) returning * into v_decision;

  return jsonb_build_object(
    'ok', true,
    'decision_id', v_decision.id,
    'department', v_decision.assigned_department,
    'outcome', v_decision.routing_outcome,
    'reason_code', v_decision.reason_code,
    'reason_text', v_decision.reason_text
  );
end;
$$;

revoke all on function public.resolve_shipment_routing(uuid, uuid) from public, anon;
revoke all on function public.can_manage_destination_coverage() from public, anon;
revoke all on function public.can_resolve_destination_routing() from public, anon;
grant execute on function public.resolve_shipment_routing(uuid, uuid) to authenticated, service_role;
grant execute on function public.can_manage_destination_coverage() to authenticated, service_role;
grant execute on function public.can_resolve_destination_routing() to authenticated, service_role;

create or replace function public.touch_destination_routing_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_destination_reference_touch on public.destination_reference_areas;
create trigger trg_destination_reference_touch
before update on public.destination_reference_areas
for each row execute function public.touch_destination_routing_updated_at();

drop trigger if exists trg_shipment_destination_touch on public.shipment_destinations;
create trigger trg_shipment_destination_touch
before update on public.shipment_destinations
for each row execute function public.touch_destination_routing_updated_at();

drop trigger if exists trg_coverage_rule_touch on public.service_coverage_rules;
create trigger trg_coverage_rule_touch
before update on public.service_coverage_rules
for each row execute function public.touch_destination_routing_updated_at();
