-- Prevent double bookings at the database level.
-- A slot may have at most one live (active or confirmed) hold and at most one
-- booking, and each hold may produce at most one booking.
-- `expired_at` distinguishes holds automatically swept after expiry from holds
-- explicitly released via DELETE.

ALTER TABLE holds ADD COLUMN expired_at INTEGER;

CREATE UNIQUE INDEX holds_one_live_per_slot
  ON holds (slot_id)
  WHERE status IN ('active', 'confirmed');

CREATE UNIQUE INDEX bookings_one_per_slot
  ON bookings (slot_id);

CREATE UNIQUE INDEX bookings_one_per_hold
  ON bookings (hold_id);
