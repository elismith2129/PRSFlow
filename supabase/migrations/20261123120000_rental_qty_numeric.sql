-- 2026-11-23 — rental quantity can be a fraction (v1.58.6).
-- Lori entered 0.5 on a rental line; the charge (0.5 × 870 = 435) saved, the
-- quantity vanished. The popup parsed qty with parseInt (0.5 → 0 → null) and
-- the column was integer. Idempotent: a numeric column stays numeric.
alter table public.rental_rows
  alter column qty type numeric using qty::numeric;

select column_name, data_type from information_schema.columns
 where table_name = 'rental_rows' and column_name = 'qty';
