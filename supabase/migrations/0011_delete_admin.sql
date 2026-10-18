-- Deleting an admin account must not be blocked by the records they created: those keep their data, the author becomes unknown.
alter table child_invites drop constraint if exists child_invites_created_by_fkey;
alter table child_invites add constraint child_invites_created_by_fkey foreign key (created_by) references profiles on delete set null;
alter table player_photo_uploads drop constraint if exists player_photo_uploads_uploaded_by_fkey;
alter table player_photo_uploads add constraint player_photo_uploads_uploaded_by_fkey foreign key (uploaded_by) references profiles on delete set null;
alter table participation_records drop constraint if exists participation_records_created_by_fkey;
alter table participation_records add constraint participation_records_created_by_fkey foreign key (created_by) references profiles on delete set null;
alter table score_adjustments drop constraint if exists score_adjustments_created_by_fkey;
alter table score_adjustments add constraint score_adjustments_created_by_fkey foreign key (created_by) references profiles on delete set null;
