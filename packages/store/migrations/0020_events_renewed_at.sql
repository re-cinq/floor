-- When the worker holding a claim last renewed it, null when it never has. A column of its own, since every change of claimed_at is journalled as a claim.
alter table events add column if not exists renewed_at timestamptz;
