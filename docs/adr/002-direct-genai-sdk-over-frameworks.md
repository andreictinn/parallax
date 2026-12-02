# ADR-002: Official `google-genai` SDK + Pydantic Over Orchestration Frameworks

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Daily synthesis executes a deterministic 2-stage batch pipeline (Track Triage → Per-Cluster 4-Card Synthesis). High-level LLM orchestration frameworks (`LangChain`, `LlamaIndex`, `CrewAI`) add deep transitive dependency trees, opaque prompt wrappers, and frequent breaking API changes.

## Decision
Call the official `google-genai` Python SDK directly, enforcing inference-level JSON Schema compliance via Pydantic v2 `response_schema`, paired with explicit Markdown prompt files in `config/prompts/`.

## Consequences
- **Positive:** Minimal lockfile footprint (`uv.lock`), transparent token accounting, full `mypy --strict` static type safety, and direct access to Gemini constrained decoding without abstraction lag.
- **Negative / Trade-offs:** Retry/backoff and prompt template variable interpolation (~40 lines of Python) are maintained directly in `pipeline/`.
