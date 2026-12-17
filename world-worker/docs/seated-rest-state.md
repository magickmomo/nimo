# Seated rest, independent of energy

Off by default: `SEATED_REST` in the Worker. No data migration, no change to
energy, rewards, need thresholds, decision pricing, or daily caps. Test with
aggregate goal history held constant in both arms.

- A real sit at the garden nook records the existing RESTED outcome once and
  can satisfy one matching goal milestone. Unrelated goals remain intact.
- A seat is a position and a check-in time, not a new daily task. While still
  there, Nimo skips the autonomous decision and its reservation. The minute
  scheduler still checks for a new visitor or critical hunger. The 15-minute
  check-in is a provisional backstop, not a required working appointment.
- At a check-in, Nimo may start another offered activity or choose to remain
  seated. Remaining seated moves the next check-in forward without another
  RESTED event, another reward, a new seat timestamp or fresh goal evidence.
  The compact prompt says what woke him and that he is already seated.
- A successful different tool action or a moved position ends that voluntary
  seat. Critical hunger and visitors do not need to wait out the 15 minutes.
  Existing sleep, manual pause and budget pacing are still authoritative.
- Public snapshots expose only whether Nimo is on the bench, not internal wake
  timers. The viewer can keep his seated pose between paid decisions.

Like the earlier timed-rest prototype, quiet time consumes no cognition
requests. Unlike it, the seat survives check-ins and doesn't emit new sits if
Nimo elects to stay there. This isolates treating rest as a durable state from
the separate question of whether work should spend energy.

For a behavioural replay, use the same starting position, scenario and elapsed
garden time in both arms. Include a goal just completed, no active goal and an
unfinished project interrupted by hunger or a visitor. Track repeat *choices*
as well as RESTED receipts, time sitting, actual feeding/response, verified
follow-up progress and cost per useful outcome. Fewer RESTED events or fewer
opportunities alone don't demonstrate improved behaviour.
