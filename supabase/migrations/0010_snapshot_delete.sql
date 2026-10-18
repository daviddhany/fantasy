-- Snapshots stay immutable (no update, no delete) except when the app itself removes them on purpose:
-- deleting a team or resetting the competition. The app sets a transaction-local flag for that.
create or replace function forbid_snapshot_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('app.allow_snapshot_delete', true) = 'on' then
    return old;
  end if;
  raise exception 'round snapshots are immutable';
end $$;
