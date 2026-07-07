Source: Slack · #meridian-loyalty-internal · 2026-07-04

Diego Alvarez  16:02
heads up: accrual (LOY-3) grew. client now wants retroactive points for prior 90 days
+ partner-brand accrual. that wasn't in the original ticket, someone edited the
description in Jira. it roughly doubles the work — probably another sprint.

Sofia Nwosu  16:05
confirmed, the partner-brand piece needs a new mapping table and a reconciliation job.
also redemption (LOY-4) is blocked until the payments vendor migration lands on the 21st.

Diego Alvarez  16:07
should be quick to wire once payments is done tho. famous last words 😅

Tom Becker  16:20
reminder: I won't sign off P1 with any open Sev-1/Sev-2. Right now LOY-4 has 2 open
Sev-2s tied to the payment mock. Need them closed before the 30th board demo.

Priya Raman  16:24
Noted all. LOY-3 growth = scope change, I'll raise a CR with Margaret (needs written
confirmation). LOY-4 payments dependency + Tom's open Sev-2s go on the RAID log and the
board-demo risk list. Diego — please don't merge the retroactive-points change until the
CR is approved.
