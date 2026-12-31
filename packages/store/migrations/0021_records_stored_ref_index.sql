-- Reaping blobs reads the records that name one as storedRef; this index lets it skip the rest of the table.
create index if not exists station_run_records_stored_ref_idx on station_run_records ((body ->> 'storedRef')) where body ? 'storedRef';
