-- Which visit stored a blob: what its token may read back, and what keeps the blob from the reap while the visit is open.
create table if not exists visit_uploads (
  station_run_id uuid not null references station_runs(station_run_id),
  hash           text not null,
  uploaded_at    timestamptz not null default now(),
  primary key (station_run_id, hash)
);
