-- When a claim on the event was last renewed, null when none ever was; a later claim leaves it, and staleness reads the later of the two instants. A column of its own, since every change of claimed_at is journalled as a claim.
alter table events add column if not exists renewed_at timestamptz;
