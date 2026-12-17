-- The Secret a repository's agents read their own secrets from, as each cluster holds it, and the changes on their way to it.

-- What a cluster agent last said of itself: the public key a value is sealed for, which it makes anew at every start.
create table if not exists cluster_secret_reports (
  cluster_id  text primary key,
  sealing_key text not null,
  observed_at timestamptz not null
);

-- The repository Secrets a cluster holds, by name, with their keys and never a value. `managed` is false for one the floor did not make.
create table if not exists cluster_repository_secrets (
  cluster_id text not null,
  name       text not null,
  keys       text[] not null,
  managed    boolean not null,
  primary key (cluster_id, name)
);

-- One change of one key for one cluster. `sealed` is the value, readable by that cluster's agent alone, and is cleared when the change settles; a change that was applied is deleted.
create table if not exists repository_secret_changes (
  id         bigint generated always as identity primary key,
  cluster_id text not null,
  secret     text not null,
  repo       text not null,
  key        text not null,
  action         text not null check (action in ('set', 'delete')),
  sealed     jsonb,
  created_at timestamptz not null,
  settled_at timestamptz,
  error      text
);

create index if not exists repository_secret_changes_cluster_idx on repository_secret_changes (cluster_id, id) where settled_at is null;
create index if not exists repository_secret_changes_secret_idx on repository_secret_changes (secret);
