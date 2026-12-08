# Plan de ejecución

Estado: **F0 completada, F1-F11 en curso en esta misma sesión de desarrollo**.

Este plan es el contrato del MVP. Cada fase declara objetivo, entregables y
criterio de aceptación verificable. Un criterio sin comando que lo demuestre no
cuenta como completado.

## Principios de ingeniería

1. **Docs-as-code**: la fuente de verdad de la documentación oficial son los
   repos de GitHub de Microsoft, no el sitio renderizado.
2. **Hub-and-spoke**: un router pequeño + skills de dominio con dueño único.
3. **Procedencia obligatoria**: toda afirmación destilada lleva fuente y fecha.
4. **Sin dependencias externas de runtime**: Node.js (>= 20) stdlib para que el
   tooling corra en cualquier CI o máquina sin `npm install`.
5. **Un contenido canónico, N adaptadores**: el core no conoce sintaxis de
   ningún harness.
6. **Verificación continua**: monitorear, medir, trazar, observar y testear son
   artefactos ejecutables, no secciones de un documento.

## Fases

### F0 - Bootstrap del repositorio
- Objetivo: repo local + remotos + submódulo de docs internas.
- Entregables: `git init`, remoto `enerBydev/dotnet-Super-Skills` (público),
  `docs/internal` como submódulo de `enerBydev/dotnet-Super-Skills-docs`
  (privado), licencias MIT (código) y CC BY 4.0 (contenido destilado).
- Aceptación: `git submodule status` muestra el submódulo; `gh repo view`
  devuelve ambos repositorios.

### F1 - Registro de fuentes y matriz de versiones
- Objetivo: saber de dónde sale cada conocimiento y qué versiones se soportan.
- Entregables: `shared/sources.yaml`, `shared/versions.yaml`,
  `shared/glossary.md`, `shared/source-lock.json`.
- Aceptación: `node tools/cli.mjs validate` valida schema, ids únicos y URLs.

### F2 - Núcleo de tooling
- Objetivo: librerías reutilizables y testeadas.
- Entregables: `tools/lib/{yaml,frontmatter,markdown,manifest,logger,metrics,repo,router}.mjs`.
- Aceptación: `npm test` cubre parser YAML, markdown, manifiestos y logging.

### F3 - Comandos del pipeline
- Objetivo: pipeline completo ejecutable por CLI.
- Entregables: `tools/cli.mjs` + `tools/commands/{ingest,build,adapters,validate,eval,report,trace,audit}.mjs`.
- Aceptación: cada comando corre de extremo a extremo sobre este repo y
  escribe métricas y trazas en `reports/`.

### F4 - Contenido de skills MVP
- Objetivo: skills reales, no stubs.
- Entregables: router `dotnet` + `dotnet-core`, `dotnet-aspnetcore`,
  `dotnet-efcore`, `dotnet-testing` con referencias destiladas y procedencia.
- Aceptación: `validate` sin errores; presupuesto de tokens respetado.

### F5 - Evaluaciones
- Objetivo: medir calidad de routing y cobertura factual.
- Entregables: `evals/routing.yaml` y `evals/golden-qa/*.yaml`.
- Aceptación: `node tools/cli.mjs eval` pasa con el umbral configurado y emite
  `reports/evals.json`.

### F6 - Suite de tests
- Objetivo: demostrar que cada pieza funciona.
- Entregables: tests unitarios e integración en `test/` con fixtures.
- Aceptación: `npm test` verde, incluyendo un e2e sobre el contenido real.

### F7 - Observabilidad (los cinco pilares)
- Objetivo: operar el pipeline con evidencia.
- Entregables: trazas JSONL (`reports/traces/`), métricas
  (`reports/metrics/`), dashboard (`reports/health.md`) y
  `docs/public/OBSERVABILITY.md`.
- Aceptación: `node tools/cli.mjs pipeline` genera traza, métricas y health
  report enlazando cada pilar a un comando.

### F8 - CI/CD
- Objetivo: que todo se verifique sin intervención.
- Entregables: `.github/workflows/{validate,refresh,release}.yml`.
- Aceptación: los workflows son YAML válido y ejecutan los mismos comandos
  que el pipeline local.

### F9 - Distribución
- Objetivo: instalar la misma skill en cualquier harness.
- Entregables: `install.sh` + adaptadores generados para OpenCode, Claude
  Code, Codex y Cursor.
- Aceptación: `node tools/cli.mjs adapters` produce los cuatro árboles y un
  test verifica sus frontmatters.

### F10 - Documentación híbrida y auditoría de manifiesto
- Objetivo: que la documentación no mienta sobre el repo.
- Entregables: `docs/public/*` + `docs/internal/*` (submódulo) +
  `docs/public/FILE-MANIFEST.md`.
- Aceptación: `node tools/cli.mjs audit` verifica que todo archivo tracked está
  en el manifiesto con propósito y forma de validación, y viceversa.

### F11 - Cierre del MVP
- Objetivo: dejar el repo pulido, probado y publicado.
- Entregables: baseline de métricas en `docs/internal/METRICS-BASELINE.md`,
  commits por fase y push a `origin`.
- Aceptación: `npm test && node tools/cli.mjs pipeline` en verde y remoto
  actualizado.

## Pipeline de verificación (cinco pilares)

| Pilar | Pregunta | Artefacto | Comando |
|---|---|---|---|
| Testear | ¿Funciona? | `test/`, `reports/latest/*.json` | `npm test` |
| Medir | ¿Cuánto cuesta / cuánto cubre? | `reports/metrics/*.json` | `node tools/cli.mjs report` |
| Trazar | ¿De dónde viene cada dato? | frontmatter `sources`, `reports/traces/*.jsonl` | `node tools/cli.mjs trace --verify` |
| Observar | ¿Qué está pasando ahora? | `reports/health.md` | `node tools/cli.mjs report` |
| Monitorear | ¿Qué se degradó? | health report + CI en `refresh`/`validate` | `node tools/cli.mjs pipeline` |

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Drift de documentación oficial | lock de commits + refresh semanal + PR de revisión |
| Alucinación al destilar | fuente obligatoria por afirmación + golden QA |
| Explosión de contexto | presupuesto de tokens por skill + carga progresiva |
| Incompatibilidad de harnesses | contenido canónico + adaptadores generados |
| Versiones EOL en respuestas | `versions.yaml` + warnings en validate |
| Repo de docs privado rompe clones públicos | submódulo opcional, documentado en README |
