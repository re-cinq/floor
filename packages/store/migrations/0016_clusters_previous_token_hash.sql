-- The SHA-256 of the token a rotation replaced, still accepted until the new token is first used; null when no rotation is pending.
alter table clusters add column if not exists previous_token_hash text;
create unique index if not exists clusters_previous_token_hash_key on clusters (previous_token_hash) where previous_token_hash is not null;
