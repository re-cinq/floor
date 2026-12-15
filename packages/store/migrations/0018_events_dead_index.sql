-- /metrics counts dead events; this index lets it skip the rest of the table.
create index if not exists events_dead_idx on events (id) where dead_at is not null;
