# dotnet-Super-Skills

[![validate](https://github.com/enerBydev/dotnet-Super-Skills/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/enerBydev/dotnet-Super-Skills/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/github/license/enerBydev/dotnet-Super-Skills)](https://github.com/enerBydev/dotnet-Super-Skills/blob/main/LICENSE)
[![Latest release](https://img.shields.io/github/v/release/enerBydev/dotnet-Super-Skills)](https://github.com/enerBydev/dotnet-Super-Skills/releases/latest)

Skills de conocimiento .NET universales y auto-actualizables para agentes de IA
(OpenCode, Claude Code, Codex, Cursor…) con un pipeline de verificación
ejecutable: monitorear, medir, trazar, observar y testear.

> Estado: **v0.2.0**. 18 skills operativas y el pipeline completo. El resto
> del ecosistema se añade con el mismo patrón (ver roadmap).

## Qué incluye

| Skill | Cobre |
| --- | --- |
| `dotnet` | Router: fija versión/TFM y decide qué cargar |
| `dotnet-core` | C#, async/await, DI, options, hosting, LINQ, HttpClient |
| `dotnet-aspnetcore` | Minimal APIs, middleware, hosting, configuración |
| `dotnet-blazor` | Render modes, componentes, estado, formularios |
| `dotnet-signalr` | Hubs, clientes, grupos, auth, streaming, scale-out |
| `dotnet-maui` | XAML/MVVM, Shell, DI, handlers, trimming/AOT |
| `dotnet-efcore` | DbContext, migraciones, rendimiento de consultas |
| `dotnet-data` | ADO.NET, Dapper, SQL crudo, pooling, transacciones |
| `dotnet-testing` | xUnit: facts/theories, fixtures, colecciones, paralelismo |
| `dotnet-ai` | ML.NET, Microsoft.Extensions.AI, Semantic Kernel |
| `dotnet-nuget` | Empaquetado, versionado, feeds, publicación |
| `dotnet-grpc` | Proto, servicios, canales, deadlines, streaming |
| `dotnet-security` | Authn/authz, secretos, data protection, hardening |
| `dotnet-aspire` | AppHost, service discovery, ServiceDefaults, dashboard |
| `dotnet-workers` | BackgroundService, colas Channel<T>, PeriodicTimer, despliegue |
| `dotnet-perf` | Benchmarks, profiling, allocations, tuning de GC |
| `dotnet-cloud` | Azure: App Service, Container Apps, Functions, identidad, Key Vault |
| `dotnet-architecture` | DDD, clean architecture, CQRS, monolito modular vs microservicios, resiliencia |

Roadmap: arquitectura; y profundizar las existentes (LINQ, auth, OpenAPI,
transacciones, Testcontainers, mocking).

## Instalación

Requisitos: Node.js >= 20 y git.

```bash
git clone https://github.com/enerBydev/dotnet-Super-Skills.git
cd dotnet-Super-Skills
./install.sh --harness all            # en el proyecto actual
./install.sh --harness claude --global
./install.sh upgrade --harness all    # reinstala con --force
./install.sh uninstall --harness all  # borra solo lo que instaló esta herramienta
```

O desde npm, sin clonar:

```bash
npx dotnet-super-skills install --harness all --project .
npx dotnet-super-skills list --project .
npx dotnet-super-skills uninstall --harness all --project .
```

En Claude Code, como plugin desde el marketplace del repo:

```
/plugin install dotnet-super-skills --marketplace enerBydev/dotnet-Super-Skills
```

Harnesses soportados: `opencode`, `claude`, `codex`, `cursor`, `cline`,
`roo`, `continue`, `windsurf`, `copilot`, `gemini`, `aider`, `jetbrains`
(o `all`). Rutas y formatos por harness: [HARNESSES.md](docs/public/HARNESSES.md).

Cada directorio instalado guarda un manifiesto
(`.dotnet-super-skills.json`): `uninstall` borra solo los archivos que creó la
herramienta y no escribe nada. Un archivo que ya existía nunca se sobrescribe en
silencio: se salta, o con `upgrade`/`--force` se respalda en un backup nuevo
(`<archivo>.backup.N`, sin reutilizar el anterior) y se conserva. Detalle por
harness y rutas globales: [HARNESSES.md](docs/public/HARNESSES.md).
`install.sh` necesita bash (en Windows: WSL o Git Bash).

## Comandos del pipeline

```bash
npm test                              # suite completa
node tools/cli.mjs pipeline           # build + validate + eval + adapters + audit + report
node tools/cli.mjs validate           # schema, presupuestos, frescura, links
node tools/cli.mjs validate --today 2026-12-31  # frescura contra una fecha fija
node tools/cli.mjs validate --online  # además comprueba los links remotos (warnings)
node tools/cli.mjs validate --online-strict  # links remotos caídos = error
node tools/cli.mjs eval               # routing proxy + golden QA
node tools/cli.mjs trace --verify     # procedencia de cada referencia
node tools/cli.mjs adapters           # genera adapters/ para los 12 harnesses
node tools/cli.mjs ingest --source aspnetcore-docs --max-files 50
node tools/cli.mjs report             # reports/health.md
```

Los artefactos (`reports/`, `adapters/`, `.cache/`) son generados y no se
versionan.

## Estructura

```
skills/        contenido canónico (SKILL.md + references/)
shared/        sources.yaml, versions.yaml, glossary, source-lock
evals/         routing + golden QA
tools/         CLI y pipeline (Node, sin dependencias)
test/          suite con fixtures
docs/public/   documentación pública (esta)
docs/internal/ submódulo privado de documentación interna
adapters/      generado por harness
```

## Documentación

- [Arquitectura](docs/public/ARCHITECTURE.md)
- [Plan de ejecución](docs/public/PLAN.md)
- [Procedencia y licencias](docs/public/PROVENANCE.md)
- [Observabilidad](docs/public/OBSERVABILITY.md)
- [Contribuir](docs/public/CONTRIBUTING.md)
- [Decisiones](docs/public/DECISIONS.md)
- [Instalación offline](docs/public/OFFLINE-INSTALL.md)
- [Manifiesto de archivos](docs/public/FILE-MANIFEST.md)

## Procedencia y licencia

Contenido destilado de la documentación oficial de Microsoft (CC BY 4.0) y de
xUnit, con atribución. Código bajo MIT. Ver [NOTICE](NOTICE) y
[LICENSE](LICENSE).

No es un producto oficial de Microsoft.
