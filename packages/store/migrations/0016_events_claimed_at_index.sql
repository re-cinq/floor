-- The claim-latency histogram reads only recently claimed, acked events; this index lets it skip the rest of the table.
create index if not exists events_acked_claimed_at_idx on events (claimed_at) where acked_at is not null and claimed_at is not null;
