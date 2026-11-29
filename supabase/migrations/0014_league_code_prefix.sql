-- Several competitions (one per school year) share one login system, so child usernames must be unique across all of them.
-- Each competition can carry a short prefix that is put in front of its children's usernames (e.g. "g6" -> g6a001).
alter table leagues add column if not exists code_prefix text not null default '';
