-- Preserve partial outcomes separately from fully executed actions.
alter table public.assistant_action_requests drop constraint if exists assistant_action_requests_status_check;
alter table public.assistant_action_requests add constraint assistant_action_requests_status_check check (status in ('awaiting_approval','approved','rejected','executed','partial','failed'));
