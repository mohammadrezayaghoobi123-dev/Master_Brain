# MBREG1 Independent Anchor Provider Assessment

Date: 2026-12-16
Status: Research-only; no provider selected or provisioned.

## Decision summary

Neon is a viable **disposable conformance-test candidate**, but its Free plan is **not accepted as the durable R4 production anchor** on the evidence currently available.

No Neon organization, project, database, endpoint, credential, or secret was created. No external resource was modified.

## Candidate evidence: Neon Free

Official Neon plan documentation currently states:
- $0/month Free plan.
- 100 CU-hours per project per month.
- 1 GB Postgres storage per project, with a 20 GB combined Free-plan storage ceiling.
- 5 GB public network transfer per project per month.
- Compute scales to zero after 5 minutes of inactivity.
- Free instant-restore history is capped at 6 hours and 1 GB of change history.
- One manual snapshot is included.
- The Free plan does not include an uptime SLA.

Official source: https://neon.com/docs/introduction/plans

Neon's official FAQ states the Free plan does not require a credit card:
https://neon.com/faqs

Official history-window documentation confirms Free-plan history retention is capped at 6 hours:
https://neon.com/docs/postgres/backup-restore/history-window

## Security and operational assessment

| Requirement | Evidence / assessment | Classification |
|---|---|---|
| Provider distinct from currently inspected Cloudflare account | Neon is a separate provider | Provisionally suitable |
| Separate administrator / credential principal | Not established; no organization or role inventory | UNKNOWN |
| External CAS semantics | PostgreSQL conditional UPDATE can implement compare-and-swap only when guarded by a transaction and exact revision predicate; not yet implemented or tested against a live endpoint | UNKNOWN |
| Durability | Provider documentation alone is not evidence for this workload's durability or recovery behavior | UNKNOWN |
| PITR window | Free plan: maximum 6 hours, capped at 1 GB of history | Insufficient as sole R4 recovery control |
| Independent backup | One manual snapshot is documented; no separate immutable backup destination or tested restore evidence is established | UNKNOWN |
| Restart / failover behavior | No live test | UNKNOWN |
| Two-writer race | No live test | UNKNOWN |
| No-card onboarding | Official FAQ says Free plan does not require a credit card | PASS for onboarding constraint only |
| Production R4 suitability | Insufficient recovery evidence and unproven administrative independence | REJECTED for production selection |

## Safe use boundary

Neon Free may be considered only for a disposable integration/conformance environment after the account is explicitly created and its administrator, MFA, recovery email, ownership, and credential boundaries are documented. Use a disposable scope and non-production keys only.

It must not be used as the production Root anti-rollback anchor or as proof of independent Witness continuity based solely on a successful SQL CAS test.

## Required gates before any provider can be selected

1. Distinct provider and independently administered organization.
2. Distinct administrator principal, MFA, recovery channel, and break-glass custody.
3. Dedicated least-privilege CAS service identity; secrets stored outside the Primary environment.
4. Database schema with exact scope key, monotonic revision, strong token/ETag equivalent, and conditional update in a transaction.
5. Conformance tests for missing record, 409/412-equivalent conflict, two-writer race, ambiguous commit, replay, fork, timeout, and malformed records.
6. Independent backup destination and measured PITR/recovery objective.
7. Actual restart, failover, restore, and post-restore monotonicity tests.
8. Immutable or independently retained audit evidence.
9. Cost/quota exhaustion behavior that fails closed and never silently falls back to local or same-account storage.

## Explicit non-actions

- No Neon account or project creation.
- No Cloudflare resource creation or binding.
- No credentials or secrets requested or stored.
- No Worker wiring, merge, deployment, Main/Production modification, or Root activation.

## Conclusion

Keep the independent provider gate open. Neon Free is a low-friction candidate for disposable testing, not an accepted R4 production anchor. Production selection remains BLOCKED / UNKNOWN until independent administration, durable CAS behavior, and recovery are demonstrated operationally.
