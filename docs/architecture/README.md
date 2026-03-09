# Invoice Intelligence — Architecture Documentation

This directory contains the comprehensive architectural documentation for the Invoice Intelligence (II) platform.

## Contents

| Document | Description |
|----------|-------------|
| [System Overview](system-overview.md) | High-level architecture, tech stack, data flow diagrams |
| [Backend Pipeline](backend-pipeline.md) | Processing worker, 8-step pipeline, adapters, ports, error handling |
| [Frontend](frontend.md) | Next.js app router, components, authentication, state management |
| [Infrastructure](infrastructure.md) | GCP deployment, Terraform, Cloud Run, Pub/Sub, secrets, CI/CD |
| [Database](database.md) | Schema, tables, RLS policies, RPCs, migration history |
| [API Contracts](api-contracts.md) | REST endpoints, request/response schemas, Pub/Sub contracts, webhooks |
| [Auth & Multi-Tenancy](auth-multi-tenancy.md) | Clerk integration, JWT flow, org/location scoping, RLS enforcement |
| [Testing & QA](testing.md) | Test strategy, pytest patterns, mocking approach, QA gates |
| [Developer Guide](developer-guide.md) | Local setup, environment variables, debugging, Git workflow |

## Architecture at a Glance

```
┌──────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│   Next.js App    │────▶│  Google Cloud     │────▶│  Processing      │
│   (Frontend)     │     │  Storage + PubSub │     │  Worker (FastAPI) │
│   Cloud Run      │     │                  │     │  Cloud Run        │
└──────────────────┘     └──────────────────┘     └──────────────────┘
        │                                                  │
        │                ┌──────────────────┐              │
        └───────────────▶│  Supabase        │◀─────────────┘
                         │  (PostgreSQL)    │
                         │  + RLS           │
                         └──────────────────┘
                                ▲
                                │
                         ┌──────────────────┐
                         │  Email Intake    │
                         │  (Cloud Run Job) │
                         │  Cron: 5 min     │
                         └──────────────────┘
```

**Tech Stack:** Next.js 16 + React 19 | FastAPI + Python 3.12 | Supabase (PostgreSQL + RLS) | GCP (Cloud Run, Pub/Sub, GCS, Vision, Secret Manager) | Gemini 2.5-flash | Clerk Auth | Terraform

## Key Design Principles

1. **Event-driven processing** — Pub/Sub decouples upload from processing; workers scale independently
2. **Hexagonal architecture** — Ports and adapters in the backend isolate business logic from infrastructure
3. **Multi-tenant by default** — Row-Level Security enforces org/location scoping at the database layer
4. **Idempotent pipeline** — Each step checks completion state before executing; safe to retry
5. **Serverless-first** — All services scale to zero; no idle infrastructure costs
