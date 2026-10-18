-- Servants can play the game like the children (their own team and their own standings).
-- They are never players: they do not appear in the market and earn no points.
alter table children add column if not exists is_servant boolean not null default false;
