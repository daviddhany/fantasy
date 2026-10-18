-- The account owner (the child, or the servant) must be the captain of their own team.
alter table seasons add column if not exists captain_is_manager boolean not null default true;
