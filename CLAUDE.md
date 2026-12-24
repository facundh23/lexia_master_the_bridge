# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Lexia: informational assistant for Spanish nationality by residence. pnpm monorepo, TS/ESM (`.js` import extensions), Node ≥ 20.18. Text and specs are in Spanish; identifiers are in English. Setup is described in @README.md.

## Commands

- `pnpm typecheck` and `pnpm format:check`: CI gates. CI does not run eslint.
- `pnpm test`: runs tests in `packages/core` (everything mocked) and `apps/api` (real Postgres via the root `.env`).
- Single test: `cd packages/core && npx vitest run <file> -t "<name>"`.
- Migrations: edit `packages/db/src/schema/*`, then run `pnpm --filter @lexia/db db:generate` and `db:migrate`.
- Full CI pipeline: `.github/workflows/ci.yml`. Eval scripts: `scripts/`.

## Architecture

Full design: `docs/superpowers/specs/2026-05-01-lexia-design.md`. ADRs: `docs/adrs/`.

- **Pipeline**: `packages/core/src/lexiaCore.ts`. Order: budget → crisis → `guardrails/input` → orchestrator → `guardrails/output`.
  - Latency (SPEC 12): triage starts in parallel with the jailbreak judge (`prepareInput` is the sync part of the input pipeline, `judgeInput` the LLM judge) and reaches the orchestrator as `input.triage`. No agent runs until the judge approves; the triage audit entry is written by the orchestrator, so a blocked message leaves none. Thresholds: median ≤ 10 s, P95 ≤ 20 s (`docs/MODEL_CARD.md`).
  - Crisis (SPEC 09): `detectCrisisWithModel` tries the patterns in `crisisDetector.ts` first; if none match, Haiku classifies the message. It starts in parallel with the rest and is awaited at the end, so it adds no latency. If the model fails, the pattern result stands. With a crisis, the resource block is prepended, and an `out_of_scope` answer is replaced by `CRISIS_OUT_OF_SCOPE_RESPONSE`. Phone numbers in the block are verified against official sources (see the spec); verify again before changing them.
- **Orchestrator**: `agents/orchestrator/graph.ts`.
  - Triage routes to `normativa`, `eligibility`, `ccse` or `out_of_scope`. `lexiaCore` passes `hasActiveCcseAttempt` (read from the DB) so a bare "b" mid-quiz goes to `ccse`.
  - `normativa` and `eligibility` answers pass through `agents/validator`, with one retry; if that fails, the response is `VALIDATOR_REJECTION_RESPONSE`. Fail-secure: never show unvalidated text.
  - The validator receives the agent's `sources` (corpus fragments, or `ELIGIBILITY_LEGAL_REFERENCE` plus the `compute_eligibility` output) and rejects concrete claims not in them. Citing a norm in `legal/repealedNorms.ts`, or giving an art. 22 group the wrong residence period or a general period other than 10 years (`legal/residencePeriods.ts`), is rejected without calling the LLM (SPEC 08, SPEC 10). Those deterministic rejections return a fixed `correction` that the orchestrator passes to the retry as `retryCorrection`; the LLM's reason never enters a prompt.
  - The normativa agent calls `searchCorpus` (`agents/normativa/tools.ts`) itself and sends the fragments with the question in `<normativa>`, each labeled `[Fuente N — …]`: one model call, no tool round (SPEC 12). Nothing the model receives says "fragmento", or it repeats the word to the user (SPEC 13). The search returns the whole verified corpus ranked by relevance (`CORPUS_SEARCH_RESULTS`, SPEC 10): with the top 5, art. 22.1 was often missing and the agent answered from memory. A test fails if the seed corpus outgrows the limit.
  - The validator numbers the sources (`<source id="N">`) and each check names the source id instead of quoting it (SPEC 12: quoting cost ~4 s per validation). A check pointing at a source that does not exist counts as unsupported.
  - Eligibility runs on Sonnet 4.6 (`ELIGIBILITY_MODEL`) without extended thinking (SPEC 12): `compute_eligibility` does the math. LangChain 0.3.34 sends `top_p: -1` to Sonnet 4.6 unless thinking is on, so the agent clears it with `invocationKwargs`. The validator model is Haiku 4.5 until the LangChain 1.x migration (Feb 2027), when it moves to Sonnet or Opus.
  - Lexia states only verified facts: corpus chunks (`verticals/nacionalidad_residencia/corpus/seed.ts`) quote the BOE with `sourceUrl` and version date, and agents never answer from memory. After changing the corpus, re-ingest it with `scripts/ingest-corpus.ts`.
  - LLM calls that return data (validator, triage, jailbreak judge, crisis classifier) go through `llm/strictStructuredOutput.ts` (SPEC 11): a tool with `strict: true` and a JSON schema generated from the zod schema, then zod validation of the output. Keep new structured calls on that helper; strict rejects `minimum`/`maximum`/`minLength`, which the helper moves to the description and zod still checks.
  - ⚠️ The validator picks its prompt with an exhaustive `switch` on `Route` and throws on an unknown route, so any new route must be handled there.
- **CCSE** (`agents/ccse`): two entry points. The `/quiz` page uses `/api/ccse/*`; the chat uses `chatAgent.ts` (`ccse` route, no validator). In the chat, `responseGuard.ts` replaces any correction, question, progress or result that was not copied from a tool output or the DB state.
  - Question bank (SPEC 21): `packages/db/seeds/ccse/questions.json` is the source of truth. The quiz only uses questions a person approved (`pnpm ccse:review`) for `CCSE_BANK_YEAR`, split by exam task (`selection.ts`). Never set `reviewedFor` yourself: approval is human. After changing a question's content, reset its `reviewedFor` to `null`. Load it with `pnpm ccse:seed` (repeatable).
  - Attempts (SPEC 22): each row of `ccse_attempt_questions` copies the question as shown, so correction and history read the copy, never the bank. `kind = 'practice'` is the review of failed questions on the web; the chat only resumes `exam`.
- **Eligibility y revisión humana** (SPEC 04): `computeEligibility` (`agents/eligibility/tool.ts`) es determinista y devuelve `followUpQuestion` y `reviewReason` con texto fijo.
  - El agente expone el resultado y el orquestador solo lo propaga si se muestra esa respuesta.
  - Con `reviewReason`, `lexiaCore` llama a `upsertEligibilityReview` (una solicitud `pending` por conversación) y añade el aviso de `reviewNotice.ts` después del output pipeline. Solo dice "registrada" si se guardó.
  - Los admins las gestionan en `/api/admin/review-requests`.
- **MCP** (`apps/mcp` → `apps/api/src/routes/mcp.ts`): la búsqueda llama a `runLexiaCore` con `forcedRoute: 'normativa'` (sin triage, sin historial del cliente). `compute_eligibility` es determinista y no pasa por el LLM.
- **NHI**: `logAgentAction` rejects scopes not declared in `nhi/agentIdentities.ts`.
- **SSE**: `apps/api/src/routes/messages.ts`, consumed by `apps/web/app/(app)/chat/page.tsx`. `replace` exists because crisis handling and the output pipeline change the text after the orchestrator.
- **Security and compliance**:
  - Design: `docs/superpowers/specs/2026-08-02-security-compliance-hardening-design.md`.
  - Compliance: `docs/compliance/` (DPIA, AI Act).
  - Borrado y retención (SPEC 07): `apps/api/src/privacy/`. `DELETE /api/me/account` borra PostgreSQL y después MinIO, Chroma y Langfuse; lo que falla va a `pending_erasures`. La purga diaria (`pnpm retention`) aplica `RETENTION`, que los documentos legales deben citar (lo comprueba un test). Langfuse v2 no tiene API de borrado: se borra en su base de datos (`LANGFUSE_DATABASE_URL`).
  - Eval and thresholds: `docs/MODEL_CARD.md`.

## Workflow

- Specs live in `specs/NN-slug.md` and are implemented on a branch named `spec-NN-slug`, following each spec's plan.
- Write the test first.
