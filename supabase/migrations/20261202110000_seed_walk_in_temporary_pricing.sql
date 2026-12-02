-- Temporary walk-in rates approved for the initial rollout.
-- These rows are intentionally easy to replace from Settings > Pricing once
-- the final business rate card is approved.

insert into public.shipping_rate_rules (
  rule_code,
  rule_name,
  service_type,
  destination_zone,
  base_rate,
  included_weight_kg,
  additional_rate_per_kg,
  volumetric_divisor,
  weight_rounding_kg,
  surcharge_amount,
  special_handling_fee,
  currency,
  active
)
values
  ('WALKIN_STANDARD_DEFAULT', 'Walk-in Standard temporary rate', 'Standard', 'DEFAULT', 100, 1, 50, 5000, 0.5, 0, 100, 'PHP', true),
  ('WALKIN_NEXT_DAY_DEFAULT', 'Walk-in Next-Day temporary rate', 'Next-Day', 'DEFAULT', 150, 1, 75, 5000, 0.5, 0, 100, 'PHP', true),
  ('WALKIN_SAME_DAY_DEFAULT', 'Walk-in Same-Day temporary rate', 'Same-Day', 'DEFAULT', 250, 1, 100, 5000, 0.5, 0, 100, 'PHP', true)
on conflict (rule_code) do update set
  rule_name = excluded.rule_name,
  service_type = excluded.service_type,
  destination_zone = excluded.destination_zone,
  base_rate = excluded.base_rate,
  included_weight_kg = excluded.included_weight_kg,
  additional_rate_per_kg = excluded.additional_rate_per_kg,
  volumetric_divisor = excluded.volumetric_divisor,
  weight_rounding_kg = excluded.weight_rounding_kg,
  surcharge_amount = excluded.surcharge_amount,
  special_handling_fee = excluded.special_handling_fee,
  currency = excluded.currency,
  active = excluded.active,
  updated_at = now();
