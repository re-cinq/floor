-- The last claim each tag saw: who made it and when, so the floor can tell which workers are connected now.
create table if not exists worker_claims (
  tag           text primary key,
  claimed_by    text not null,
  last_claim_at timestamptz not null
);
