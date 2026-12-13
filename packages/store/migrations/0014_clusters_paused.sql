-- When a cluster was taken out of rotation; null while it takes work. A paused cluster still registers.
alter table clusters add column if not exists paused_at timestamptz;
