-- The tags a cluster's token may register, kept apart from the tags it registered last. Null on a row an older replica inserted, and read as `tags`.
alter table clusters add column registrable_tags text[];
update clusters set registrable_tags = tags;
