-- A worker claiming a visit's dispatch is journalled as `visit_claimed`, so every viewer of the
-- run's feed learns the visit is being worked on, not only the floor that handed it out. A
-- dispatch of a run that does not exist belongs to no journal, and is left out.
create or replace function floor_run_feed_visit_claimed() returns trigger language plpgsql as $$
begin
  if exists (select 1 from assembly_runs where id = new.run_id::uuid) then
    perform floor_run_feed_append(new.run_id::uuid, 'visit_claimed', (new.payload->>'visitId')::uuid, null, null);
  end if;

  return null;
end;
$$;

drop trigger if exists run_feed_visit_claimed on events;
create trigger run_feed_visit_claimed after update on events
  for each row when (new.name = 'station_run.dispatch' and new.run_id is not null and new.claimed_at is not null and old.claimed_at is distinct from new.claimed_at)
  execute function floor_run_feed_visit_claimed();

-- A dispatch dead-lettered, claimed or not, is journalled as `visit_gave_up`: nobody will work the visit.
create or replace function floor_run_feed_visit_gave_up() returns trigger language plpgsql as $$
begin
  if exists (select 1 from assembly_runs where id = new.run_id::uuid) then
    perform floor_run_feed_append(new.run_id::uuid, 'visit_gave_up', (new.payload->>'visitId')::uuid, null, null);
  end if;

  return null;
end;
$$;

drop trigger if exists run_feed_visit_gave_up on events;
create trigger run_feed_visit_gave_up after update on events
  for each row when (new.name = 'station_run.dispatch' and new.run_id is not null and new.dead_at is not null and old.dead_at is distinct from new.dead_at)
  execute function floor_run_feed_visit_gave_up();
