-- How a run was started, as far as the floor itself can know it: the name of the schedule whose tick
-- started it, null for a run a service started (a start request, an event it posted). Written once,
-- when the run is created; a start that joins an open run changes nothing about how that run began.
alter table assembly_runs add column if not exists started_by_schedule text;
