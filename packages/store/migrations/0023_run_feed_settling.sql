-- A run can settle more than once, so each `run_settled` entry keeps how the run settled then;
-- a replay reads that, not the run as it is now.
alter table run_feed add column if not exists settling jsonb;

create or replace function floor_run_feed_run_settled() returns trigger language plpgsql as $$
begin
  perform floor_run_feed_append(new.id, 'run_settled', null, null, null);
  -- The append holds the run's lock, so the highest number is the entry just made.
  update run_feed set settling = jsonb_build_object('outcome', new.outcome, 'reason', new.reason, 'finishedAt', new.finished_at)
  where run_id = new.id and seq = (select max(seq) from run_feed where run_id = new.id);

  return null;
end;
$$;
