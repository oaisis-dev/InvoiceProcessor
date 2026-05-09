# AI Agent Commit and PR Workflow

This document is for engineers and coding agents. It is not reviewer-facing PR content.

The pull request template should stay focused on what a reviewer needs to evaluate the change. Commit strategy, push workflow, and AI-tooling execution rules belong here instead of inside the PR body.

## Purpose

Use this guide when an engineer or AI coding tool is preparing commits, opening a PR, and handing work off for review.

## Core Rules

- Keep commits modular and atomic.
- Use conventional commit messages.
- Do not mix unrelated work into one PR.
- Do not treat AI-generated output as reviewed code.
- Do not request review until the required tests and docs updates are complete.

## Commit Rules

Format:

```text
<type>(<scope>): <short description>
```

Types:

- `feat`
- `fix`
- `refactor`
- `docs`
- `test`
- `chore`

Examples:

- `feat(frontend): add onboarding checklist state`
- `fix(auth): handle Clerk webhook retry safely`
- `docs: update onboarding guide`

## Branch and Scope Discipline

- Keep one logical deliverable per branch when possible.
- Stage only the files relevant to that deliverable.
- Separate docs-only, infra-only, and product-code changes unless they are tightly coupled.

## Before You Push

Make sure all of the following are true:

- the linked issue is still the correct scope
- acceptance criteria are satisfied
- required tests were run
- required docs were updated
- the diff is reviewable and not carrying unrelated work

## PR Creation Guidance

The PR body should answer reviewer questions, not explain agent operating procedures.

A good PR should include:

- a short summary
- linked issue or planning artifact
- key implementation changes
- screenshots for UI work when practical
- exact tests run
- deploy notes only when they matter

Do not paste:

- generic AI-tooling instructions
- commit-by-commit narration
- long agent workflow rules
- internal prompting guidance

## Verification Expectations

Before requesting review, run the relevant checks for the changed area.

Frontend:

```bash
cd frontend
bun run lint
bunx tsc --noEmit
bun run build
```

Workers:

```bash
cd workers
ruff check src/ tests/
mypy src/
python3 -m pytest tests/ -v --tb=short
```

If a task requires a narrower or broader set of commands, follow the issue acceptance criteria.

## Linear Handoff

Before review, add an evidence comment that includes:

- what changed
- exact tests run
- docs updated
- residual risks or follow-ups

If blocked, leave a blocker comment instead of silently stalling.
