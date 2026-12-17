-- The Secret a repository's agents read their own secrets from: the keys the floor has set in it on each cluster, and the changes on their way there.

-- What a cluster agent last said of itself: the public key a value is sealed for, which it makes anew at every start.
create table if not exists cluster_secret_reports (
  cluster_id  text primary key,
  sealing_key text not null,
  observed_at timestamptz not null
);

-- The keys the floor has set in a repository's Secret on a cluster, by the Secret's name, and never a value: written when the cluster settles a change as made. The floor's own record, since the cluster agent may not read a Secret.
create table if not exists cluster_repository_secrets (
  cluster_id text not null,
  name       text not null,
  keys       text[] not null,
  primary key (cluster_id, name)
);

-- One change of one key for one cluster. `sealed` is the value, readable by that cluster's agent alone, and is cleared when the change settles; a change that was applied is deleted.
create table if not exists repository_secret_changes (
  id         bigint generated always as identity primary key,
  cluster_id text not null,
  secret     text not null,
  repo       text not null,
  key        text not null,
  action     text not null check (action in ('set', 'delete')),
  sealed     jsonb,
  created_at timestamptz not null,
  settled_at timestamptz,
  error      text
);

create index if not exists repository_secret_changes_cluster_idx on repository_secret_changes (cluster_id, id) where settled_at is null;
create index if not exists repository_secret_changes_secret_idx on repository_secret_changes (secret);
