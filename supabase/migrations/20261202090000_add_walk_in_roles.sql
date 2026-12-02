-- Add the three roles used by the walk-in operating model.
-- Existing roles are retained so historical profiles remain readable.
alter type public.app_role add value if not exists 'BookingPersonnel';
alter type public.app_role add value if not exists 'FleetPersonnel';
alter type public.app_role add value if not exists 'CustomerServicePersonnel';
