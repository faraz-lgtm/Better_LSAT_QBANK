-- Amelia webhook previously treated bookingStart/End as UTC. Those fields are
-- WordPress America/Toronto wall times. Reinterpret each stored UTC wall clock
-- as Toronto local so timestamptz matches Zoom meeting start_time.
update public.tutoring_sessions
set
  starts_at = (starts_at at time zone 'UTC') at time zone 'America/Toronto',
  ends_at = case
    when ends_at is not null then (ends_at at time zone 'UTC') at time zone 'America/Toronto'
    else null
  end,
  updated_at = now()
where starts_at is not null;
