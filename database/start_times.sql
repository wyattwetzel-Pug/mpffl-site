-- Lets the commissioner save the auction and draft start times.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- It changes only which kinds of league setting can be saved. Who may save them stays the same.
alter table public.league_state drop constraint if exists league_state_kind_check;
alter table public.league_state add constraint league_state_kind_check check (kind in ('ranks', 'dates'));
select 'Start times are ready' as result;
