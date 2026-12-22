# Nudgelet MCP — Build with Context. Ship with Confidence.

**Codegeist 2026 Submission**
- **Category:** Apps for Software Teams
- **Bonus Tracks:** Best Atlassian MCP App (`rovo:mcp`), Best Agents (`rovo:agent`), Best Teamwork Graph Integration, Best Marketplace Published App

## Overview
**Nudgelet MCP** is a native Atlassian Forge application (`Runs on Atlassian` eligible) that turns cross-product Jira, Confluence, and Teamwork Graph context into **7 one-shot decision and verification tools** for AI agents (Cursor, Claude, VS Code, Rovo) and human teams:

1. **`get-fix-context`** *(Software)* — Compiles issue metadata, acceptance criteria, plain-text comments, overlapping project issues, suggested reviewers, Confluence/PR links, and Teamwork Graph status in one parallel call.
2. **`verify-patch-readiness`** *(Software)* — Validates a proposed code patch against open blockers, test evidence, resilience/rollback patterns, and ownership; posts a verification report back to Jira.
3. **`validate-customer-commitment`** *(Business)* — Evaluates delivery health against a target date, returning `SAFE_TO_COMMIT`, `CONDITIONAL_COMMIT`, or `DO_NOT_COMMIT` with a customer-safe status summary.
4. **`check-regulatory-gate`** *(Compliance)* — Audits 6 change-control gates (owner, blockers, incidents, Confluence spec/ADR, documented scope, audit seal) with a per-control remediation plan.
5. **`seal-audit-evidence`** *(Compliance)* — Publishes a timestamped Confluence Audit Brief with a SHA-256 evidence checksum and tags the Jira issue `audit-sealed`.
6. **`triage-project-readiness`** *(Core)* — Batch-scans active issues in a project in one call and ranks them `AT_RISK` → `CAUTION` → `READY` (supports `compact: true` for token efficiency).
7. **`get-preflight-report`** *(Core)* — Computes a 0–100 Confidence Score with itemized point deductions and prioritized recommendations.

## Surfaces in Jira & Rovo
- **Nudgelet MCP Console** (`jira:projectPage`): Interactive tool runner with visual summary cards, Compact Mode toggle, and a **Show / Hide Raw MCP JSON** view.
- **Nudgelet Confidence** (`jira:issuePanel`): Live issue-level confidence score, blocker breakdown, **Flag At Risk**, and one-click Confluence brief publishing.
- **Nudgelet Copilot** (`rovo:agent`): Conversational Rovo assistant backed by all 7 MCP tools.
- **Nudgelet MCP Server** (`rovo:mcp`, tag: `nudgelet`): Exposes all tools to external MCP clients via Atlassian Administration → **Apps > Sites > Connected apps**.

## Setup & Deployment
```powershell
npm install
forge lint
forge deploy -e production
forge install -p Jira -e production
forge install -p Confluence -e production
```

## Privacy
See [PRIVACY.md](./PRIVACY.md). Nudgelet MCP runs 100% on Atlassian Forge with zero external servers or third-party data egress.
