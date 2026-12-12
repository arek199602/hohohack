# hohohack

Team Pieczarki at Ho Ho Hack, Warsaw, 12 Dec 2026. Track I · Agentic AI × e2e: our own product with an AI agent that takes actions with consequences, tested with e2e. Hand-in 19:30.

## Language
Write every file, code identifier, issue, commit message and pull request in English,
whatever language the user writes in. Reply to the user in the user's language.
README.md is English with a short Polish summary at the top.

## Check
The one check command: `npm run check` (lint and the e2e tests). Until the app exists it does not run yet.

## Rules of the challenge
- Build and test only our own product. Fictional or synthetic data only. No real systems, no partners' products.
- Safeguards live in code, not in the prompt. Tests check what happened (ledger, database, log), not what the agent said.
- A scripted agent is allowed in red runs only (safeguard off). Green runs and "must work" tests use the real model.
- No keys in the repo: `.env` stays in `.gitignore`.

## Agent skills

### Issue tracker

GitHub Issues on `arek199602/hohohack`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
