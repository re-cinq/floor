-- The SHA-256 of the token a cluster agent authenticates with as its own cluster; null for a cluster that only ever used the service token.
alter table clusters add column if not exists token_hash text;
create unique index if not exists clusters_token_hash_key on clusters (token_hash) where token_hash is not null;
