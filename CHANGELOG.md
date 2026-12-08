# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/) y versionado
semántico.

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
