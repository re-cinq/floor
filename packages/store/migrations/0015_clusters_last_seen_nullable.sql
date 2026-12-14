-- A cluster made by create has never registered, so it has no last-seen time; null means never seen.
alter table clusters alter column last_seen_at drop not null;
alter table clusters alter column last_seen_at drop default;
