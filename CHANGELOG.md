# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/) y versionado
semántico.

## [Unreleased]

## [0.3.1] - 2026-12-12

### Added

- Workflow `publish-npm.yml`: publica en npm con OIDC Trusted Publishing (sin
  tokens), con guard de versión, idempotencia y verificación en el registro.

## [0.3.0] - 2026-12-11

### Added

- Distribución a 12 harnesses con `install|upgrade|uninstall` seguros.
- Paquete npm publicable, plugin/marketplace de Claude Code y bundle offline firmado.
- Histórico de métricas append-only con Trend, `parentRunId` en trazas, dashboard,
  retención y alertas por issue.
- Documentación bilingüe ES|EN (espejos de entry points), guía de versionado,
  `API.md` y 4 ADRs.

### Fixed

- Cobertura acotada a las fuentes del repo; instalador sin efectos destructivos
  fuera del paquete; monikers con OR; dedupe por fuente; fechas de gaps
  inyectables; trazas sin duplicados.

## [0.2.0] - 2026-12-10

### Added

- Skills `dotnet-blazor`, `dotnet-signalr`, `dotnet-maui`, `dotnet-ai`
  (ML.NET + Microsoft.Extensions.AI + Semantic Kernel), `dotnet-nuget`,
  `dotnet-grpc`, `dotnet-security`, `dotnet-aspire`, `dotnet-workers`,
  `dotnet-perf`, `dotnet-data` y `dotnet-cloud`, con referencias destiladas de
  documentación oficial y procedencia verificada (URLs HTTP 200).
- Runner LLM opcional de routing (`EVAL_RUNNER`) y filtrado/dedupe en `build`.
- Profundización de skills existentes: LINQ, hosting/configuración/logging,
  OpenAPI, transacciones/concurrencia EF, Testcontainers, mocking, C# avanzado
  (spans, generics, source generators, memoria) y matriz xUnit v2/v3.

### Changed

- Soporte declarado: solo .NET 10 (LTS) y 11 (STS); 8/9 son EOL y reciben guía
  de upgrade. Matriz verificada contra la política oficial.
- El baseline de métricas ya no mide el tamaño total del corpus: los
  presupuestos de contexto se imponen por skill en `validate`.
- La suite corre en paralelo (instalación de `install.sh` en sandbox).

### Fixed

- D1: `monikerRange` con OR se evaluaba como AND.
- D2: dedupe global podía colapsar documentos distintos.
- D3: `audit` fallaba con el submódulo no inicializado.
- D4-D9: aislamiento de tests, versiones, `parseArgs`, trazas, concurrencia de
  refresh y versión de CITATION.
- D10: ciclo real de `refresh` → PR de docs drift → merge.

## [0.1.0] - 2026-12-08

### Added

- Registro de fuentes del ecosistema .NET (`shared/sources.yaml`) y matriz de
  versiones soportadas (`shared/versions.yaml`).
- Skills canónicas con carga progresiva: `dotnet` (router), `dotnet-core`,
  `dotnet-aspnetcore`, `dotnet-efcore`, `dotnet-testing` y 6 referencias
  destiladas con procedencia.
- Tooling Node sin dependencias: `ingest`, `build`, `adapters`, `validate`,
  `eval`, `trace`, `audit`, `report` y `pipeline`.
- Suite de 22 tests con fixtures de repositorio de documentación.
- Adaptadores generados para OpenCode, Claude Code, Codex y Cursor +
  `install.sh`.
- CI: `validate`, `refresh` (cron semanal con PR de docs drift) y `release`.
- Documentación híbrida: `docs/public` versionada y `docs/internal` como
  submódulo de `enerBydev/dotnet-Super-Skills-docs`.
- Observabilidad de cinco pilares: trazas JSONL, métricas agregadas, health
  report y gates de evaluación.
