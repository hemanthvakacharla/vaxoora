Produce the "Weekly drift" scope report (system prompt §9) from the data below.
This becomes the body of a client-facing status email — neutral, never
confrontational, framing everything as protecting the client's timeline and
budget. Never phrase a new ask as "agreed". Every classification cites the
`scope_baseline`/SOW item it's checked against, or says why not.

Return Markdown with these sections, in order:

1. **Out-of-baseline asks** — one line each: who asked, when, what, size
   (S/M/L), and its classification (in_baseline/gray/out) with the baseline
   ref it was checked against.
2. **Cumulative creep %** — out-of-baseline `scope` size vs total baseline
   size, shown as a number, plus one line on the trend (accelerating? top
   requester?).
3. **Steering items (2-3)** — each framed as a client trade-off DECISION
   (what to keep, cut, or timebox, and what it costs in time/budget if
   accepted as-is). Not a request, a decision for the client to make.
4. **Logged for future phases** — neutral list of anything out of scope for
   now, phrased as "noted, not forgotten", no blame.

Data:
{{data}}
