# Manifiesto de archivos

Inventario auditado del repositorio. `node tools/cli.mjs audit` falla si:

- un archivo del repo no aparece aquí,
- una fila apunta a un archivo que no existe,
- una fila no declara propósito/razón/validación,
- una validación cita un test inexistente.

Las rutas terminadas en `/` son directorios especiales (p. ej. submódulos).

| Archivo | Propósito | Razón de existir | Validación / test |
| --- | --- | --- | --- |
| `.github/workflows/refresh.yml` | refresca fuentes semanalmente, abre PR si hay docs drift y abre un issue `ops` deduplicado si el job falla | mantiene la base viva sin intervención y avisa de fallos | `test/workflows.test.mjs` |
| `.github/workflows/publish-npm.yml` | publica en npm con OIDC Trusted Publishing (sin tokens), guard de versión, idempotencia y verificación | cierra el ciclo de publicación de forma segura y reproducible | `test/workflows.test.mjs` |
| `.github/workflows/release.yml` | empaqueta, genera SBOM CycloneDX, construye el bundle offline firmado y publica un release al crear un tag | distribución versionada con inventario de dependencias | `gh workflow view release` |
| `.github/workflows/agent-eval.yml` | corre los agent evals a mano o semanalmente, solo si existe la clave del harness, con topes de casos, timeout y concurrencia | comportamiento real medido sin gastar dinero por defecto ni fallar por falta de credenciales | `test/workflows.test.mjs` |
| `.github/workflows/validate.yml` | corre tests, validación, evals, adaptadores y auditoría en cada push/PR, genera el dashboard y sube dashboard + reports | impide merges roto y publica evidencia operativa | `test/workflows.test.mjs` |
| `.github/workflows/codeql.yml` | analiza el tooling JavaScript con CodeQL en push/PR a main y semanalmente | detecta vulnerabilidades estáticas con permisos mínimos | `gh workflow view codeql` tras el push |
| `.github/workflows/scorecard.yml` | puntúa la postura de supply chain con OpenSSF Scorecard (push a main y semanal) | mide y publica el resultado para mejorarlo | `gh workflow view scorecard` tras el push |
| `.github/dependabot.yml` | actualiza semanalmente las GitHub Actions usadas por los workflows | evita acciones desactualizadas o vulnerables | `test/workflows.test.mjs` |
| `.github/CODEOWNERS` | asigna revisión por defecto a @enerBydev | garantiza dueño de cada cambio | revisión de PR |
| `.github/pull_request_template.md` | checklist de calidad del PR | evita olvidar los gates | revisión manual |
| `.github/ISSUE_TEMPLATE/bug.yml` | formulario de bug con repro y logs | triaje rápido y completo | `gh issue create` |
| `.github/ISSUE_TEMPLATE/skill-request.yml` | formulario de nueva skill con tareas concretas | evita peticiones vacías | `gh issue create` |
| `.github/ISSUE_TEMPLATE/source-drift.yml` | formulario de fuente movida/caída | mantiene la ingesta viva | `gh issue create` |
| `.gitignore` | excluye artefactos generados | evita commitear output | `git status --ignored` |
| `.gitmodules` | declara el submódulo de documentación interna | conecta `docs/internal` con su repo | `git submodule status` |
| `.editorconfig` | estilo de edición común | consistencia entre editores y SO | convención aplicada por el editor |
| `.gitattributes` | normaliza EOL a LF y marca binarios | evita diffs espurios Windows/Linux | `git check-attr -a -- docs/public/PLAN.md` |
| `AGENTS.md` | instrucciones para agentes que trabajan en el repo | onboarding de CLIs agénticos | revisión manual |
| `CHANGELOG.md` | historial de versiones | trazabilidad de cambios | revisión manual |
| `LICENSE` | licencia MIT del código | obligación legal | revisión manual |
| `NOTICE` | atribución CC BY 4.0 de la documentación destilada | cumplimiento de licencia | revisión manual |
| `README.md` | puerta de entrada: qué es, instalación y comandos | descubrimiento y uso | revisión manual |
| `SECURITY.md` | política de reporte privado de vulnerabilidades | canal responsable y alcance | revisión manual |
| `SUPPORT.md` | dónde pedir ayuda y qué está soportado | reduce ruido en issues | revisión manual |
| `CODE_OF_CONDUCT.md` | normas de convivencia (Contributor Covenant 2.1) | comunidad sana y exigible | revisión manual |
| `CITATION.cff` | metadatos de citación académica | atribución correcta del proyecto | revisión manual |
| `install.sh` | instala, actualiza y desinstala adaptadores en 12 harnesses (instala solo lo que rastrea un manifiesto) | distribución multi-harness reversible | `bash -n install.sh` + `test/install.test.mjs` |
| `mcp/build-index.mjs` | indexa skills y docs normalizados en secciones H2 con estadísticas BM25 | base del servidor MCP sin dependencias | `test/mcp.test.mjs` |
| `mcp/search.mjs` | carga el índice y expone `search(query, {limit})` con ranking BM25 y snippets | búsqueda local reutilizable por el servidor | `test/mcp.test.mjs` |
| `mcp/server.mjs` | servidor MCP JSON-RPC por stdio con la tool `search_dotnet_docs` | expone el conocimiento .NET a agentes MCP | `test/mcp.test.mjs` |
| `package.json` | metadatos del paquete npm publicable (bin, files, prepack, publishConfig) y scripts del pipeline | orquesta el pipeline y define qué se publica | `npm test` |
| `docs/public/HARNESSES.md` | matriz harness → ruta de proyecto/global, formato, fuente oficial y ejemplos de instalación | documenta cada adaptador sin inventar rutas | revisión manual |
| `scripts/dotnet-super-skills.mjs` | launcher npm `install|upgrade|uninstall|list`: delega en `install.sh` vía bash, falla con error claro sin bash y registra propiedad en un manifiesto JSON para desinstalar solo lo instalado | punto de entrada `npx dotnet-super-skills` para todos los harnesses (fuera de `bin/`, que claude.ai rechaza) | `test/npm-package.test.mjs` |
| `.claude-plugin/plugin.json` | manifiesto del plugin de Claude Code (nombre, versión, autor, licencia) | instala las skills como un plugin versionado | `test/npm-package.test.mjs` |
| `.claude-plugin/marketplace.json` | catálogo del marketplace con el plugin como `source: "./"` | permite `claude plugin marketplace add enerBydev/dotnet-Super-Skills` | `test/npm-package.test.mjs` |
| `test/npm-package.test.mjs` | prueba metadatos npm, manifiestos del plugin, contenido de `npm pack --dry-run` y el bin (`--help`, `list`, install/uninstall) | demuestra que el paquete publicado es correcto sin red | `npm test` |
| `docs/public/API.md` | referencia del CLI (comandos, flags, env, formatos, artefactos, exit codes y recetas) | unifica el contrato del tooling sin inventar flags | `test/api-docs.test.mjs` |
| `docs/public/ARCHITECTURE.md` | capas, flujo de datos y contratos | explica cómo encaja todo | revisión manual |
| `docs/public/CONTRIBUTING.md` | cómo añadir fuentes, skills, referencias y tests | mantiene el proyecto extensible | revisión manual |
| `docs/public/LANGUAGE.md` | política bilingüe: inglés canónico para agentes, espejo ES de los puntos de entrada, referencias en inglés y cómo actualizar ambos | define qué se traduce, qué no y el checklist de revisión | `test/translations.test.mjs` |
| `docs/public/DECISIONS.md` | ADRs públicos | memoria del razonamiento | revisión manual |
| `docs/public/adr/README.md` | índice y formato MADR-lite de los ADR: estados y numeración | da estructura al registro de decisiones | revisión manual |
| `docs/public/adr/0001-mcp-search-server.md` | servidor MCP de búsqueda BM25 por stdio en vez de embeddings o vector DB | justifica el compromiso léxico vs semántico y el stdio-only | revisión manual |
| `docs/public/adr/0002-llm-eval-runner.md` | runner LLM opcional sobre el proxy léxico, harnesses reales con coste/credenciales y harness falso en tests | separa evals de contenido (CI) de evals de comportamiento (opt-in) | revisión manual |
| `docs/public/adr/0003-npm-and-marketplace-publishing.md` | canales de distribución (npm, marketplace de Claude Code, bundle offline), tag guard y tareas del dueño | deja explícito qué se publica solo y con qué credenciales | revisión manual |
| `docs/public/adr/0004-bilingual-documentation.md` | inglés canónico para agentes, espejo español de las entradas y referencias en inglés | evita duplicar contexto y mantenimiento sin perder al lector hispanohablante | revisión manual |
| `docs/public/OBSERVABILITY.md` | pilares, métricas, trazas y SLOs | define qué significa estar sano | `node tools/cli.mjs report` |
| `docs/public/PLAN.md` | fases y criterios de aceptación | contrato del MVP | revisión manual |
| `docs/public/PROVENANCE.md` | origen de la documentación y licencias | auditabilidad legal | `node tools/cli.mjs trace --verify` |
| `docs/public/RELEASE.md` | proceso de release, rollback y protección de `main` | publicar versiones de forma reproducible y reversible | revisión manual |
| `docs/public/SKILL-VERSIONING.md` | SemVer del paquete vs aplicabilidad .NET, bumps, ciclo de vida y deprecación de skills, propiedad de temas, política de versiones y cadencia de revisión | evita que contenido y paquete se desincronicen al añadir, renombrar o retirar skills | revisión manual |
| `docs/public/OFFLINE-INSTALL.md` | verificación de checksum y firma, extracción e instalación por harness sin red | distribución offline auditable | revisión manual |
| `docs/public/PUBLISHING.md` | cómo publicar en npm, distribuir el plugin de Claude Code y llegar al resto de harnesses | unifica la distribución y separa lo que solo puede hacer el dueño | revisión manual |
| `docs/public/FILE-MANIFEST.md` | este inventario | demuestra función y existencia de cada archivo | `node tools/cli.mjs audit` |
| `docs/internal/` | notas internas en submódulo privado | separa audiencias y permisos | `git submodule status` |
| `evals/golden-qa/dotnet-ai.yaml` | hechos mínimos que la skill de IA debe contener (ML.NET, MEAI, Semantic Kernel) | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-aspire.yaml` | hechos mínimos que la skill Aspire debe contener (AppHost, service discovery, telemetría) | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-aspnetcore.yaml` | hechos mínimos que la skill web debe contener | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-blazor.yaml` | hechos mínimos que la skill Blazor debe contener | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-cloud.yaml` | hechos mínimos que la skill Cloud (Azure) debe contener | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-core.yaml` | idem para C#/BCL | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-efcore.yaml` | idem para EF Core | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-data.yaml` | hechos mínimos que la skill de acceso a datos debe contener (ADO.NET, Dapper) | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-grpc.yaml` | hechos mínimos que la skill gRPC debe contener (canales, reintentos, gRPC-Web, transcoding) | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-signalr.yaml` | hechos mínimos que la skill SignalR debe contener | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-testing.yaml` | idem para xUnit | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-maui.yaml` | idem para .NET MAUI | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-nuget.yaml` | hechos mínimos que la skill NuGet debe contener | regresión factual | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-workers.yaml` | hechos mínimos que la skill de workers debe contener (shutdown, canales, backpressure) | regresión factual | `node tools/cli.mjs eval` |
| `evals/routing.yaml` | casos prompt→skill y umbral mínimo | mide la calidad de las descripciones | `node tools/cli.mjs eval` |
| `shared/glossary.md` | equivalencias EN→ES de terminología | consistencia de redacción | revisión manual |
| `shared/metrics-baseline.json` | umbrales de regresión que aplica `report --check` | convierte las métricas en un gate | `test/report.test.mjs` |
| `shared/source-lock.json` | commit fijado de cada fuente ingerida | detecta docs drift | `node tools/cli.mjs ingest` |
| `shared/sources.yaml` | registro de fuentes del ecosistema .NET | procedencia central | `node tools/cli.mjs validate` |
| `shared/versions.yaml` | matriz LTS/STS/EOL | evita responder con versiones muertas | `node tools/cli.mjs validate` |
| `skills/dotnet/SKILL.md` | router: fija TFM/versión y decide qué skill cargar | punto de entrada único | `node tools/cli.mjs validate` |
| `skills/dotnet/SKILL.es.md` | espejo ES de `skills/dotnet/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-ai/SKILL.md` | dueña de ML.NET, Microsoft.Extensions.AI y Semantic Kernel | evita solape con core y aspnetcore | `node tools/cli.mjs validate` |
| `skills/dotnet-ai/SKILL.es.md` | espejo ES de `skills/dotnet-ai/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-ai/references/ml-dotnet.md` | MLContext, pipelines, evaluación, guardado, AutoML y ONNX | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-ai/references/microsoft-extensions-ai.md` | IChatClient, IEmbeddingGenerator, middleware y DI | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-ai/references/semantic-kernel.md` | Kernel, plugins, function calling, filtros, vector stores y agentes | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspire/SKILL.md` | dueña de Aspire: AppHost, service discovery, ServiceDefaults, dashboard y despliegue | evita solape con aspnetcore y core | `node tools/cli.mjs validate` |
| `skills/dotnet-aspire/SKILL.es.md` | espejo ES de `skills/dotnet-aspire/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-aspire/references/app-host.md` | modelo de recursos, referencias, parámetros, run vs publish y red | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspire/references/service-defaults.md` | OpenTelemetry, health checks, resiliencia y cuándo modificarlo | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspire/references/integrations-deploy.md` | integraciones, manifiesto, despliegue, dashboard y telemetría | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/SKILL.md` | dueño de C#, BCL, DI y hosting | evita solape de temas | `node tools/cli.mjs validate` |
| `skills/dotnet-core/SKILL.es.md` | espejo ES de `skills/dotnet-core/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-core/references/async-await.md` | async correcto, cancellation y deadlocks | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/dependency-injection.md` | lifetimes, options, HttpClient y scopes | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/hosting-configuration-logging.md` | generic host, precedencia de configuración, validación de options, logging y shutdown | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/csharp-language-features.md` | nullable flow analysis, records, patrones, primary constructors y collection expressions | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/spans-and-memory.md` | Span vs Memory, reglas de ref struct, stackalloc, parsing, async e IMemoryOwner | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/generics.md` | constraints, varianza, generic math e inferencia | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/source-generators.md` | generador vs analyzer, IIncrementalGenerator, generadores reales y debugging | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/memory-management.md` | GC, generaciones, raíces, finalizers, WeakReference y KeepAlive | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-core/references/linq.md` | ejecución diferida, IQueryable, Any vs Count, GroupBy/Lookup, proyección y N+1 | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspnetcore/SKILL.md` | dueño de ASP.NET Core | evita solape con core | `node tools/cli.mjs validate` |
| `skills/dotnet-aspnetcore/SKILL.es.md` | espejo ES de `skills/dotnet-aspnetcore/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-aspnetcore/references/minimal-apis.md` | endpoints, binding, results y OpenAPI | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspnetcore/references/openapi.md` | OpenAPI integrado: AddOpenApi/MapOpenApi, transformers, TypedResults, comentarios XML, migración desde Swashbuckle y UI solo en desarrollo | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-aspnetcore/references/middleware-hosting.md` | orden del pipeline, hosting y configuración | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-security/SKILL.md` | dueña de seguridad: authn/authz, secretos, data protection y hardening web | evita solape con aspnetcore | `node tools/cli.mjs validate` |
| `skills/dotnet-security/SKILL.es.md` | espejo ES de `skills/dotnet-security/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-security/references/authentication-authorization.md` | schemes, JWT/OIDC, políticas, requirements/handlers y claims | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-security/references/secrets-data-protection.md` | user secrets, Key Vault, managed identity, IDataProtector y key ring | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-security/references/web-hardening.md` | CORS, CSRF/antiforgery, headers, rate limiting, HTTPS/HSTS y XSS | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-security.yaml` | hechos mínimos que la skill de seguridad debe contener | regresión factual | `node tools/cli.mjs eval` |
| `skills/dotnet-blazor/SKILL.md` | dueño de Blazor: componentes, render modes, estado y formularios | evita solape con aspnetcore | `node tools/cli.mjs validate` |
| `skills/dotnet-blazor/SKILL.es.md` | espejo ES de `skills/dotnet-blazor/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-blazor/references/render-modes.md` | hosting models, render modes, prerendering y límites entre modos | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-blazor/references/components-and-state.md` | parámetros, ciclo de vida, `@key`, cascading, DI, estado y disposal | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-blazor/references/forms-validation.md` | EditForm, inputs, validación y antiforgery | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-cloud/SKILL.md` | dueña de Azure para .NET: hosting, identidad, secretos, despliegue y operación | evita solape con aspnetcore, security y aspire | `node tools/cli.mjs validate` |
| `skills/dotnet-cloud/SKILL.es.md` | espejo ES de `skills/dotnet-cloud/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-cloud/references/hosting-models.md` | App Service vs Container Apps vs Functions, planes, cold starts y escalado | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-cloud/references/identity-and-secrets.md` | DefaultAzureCredential, managed identity, Key Vault y App Configuration | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-cloud/references/deployment-and-operations.md` | CI/CD, slots y swaps, health checks, OpenTelemetry y costes | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-efcore/SKILL.md` | dueño de EF Core | evita solape con core | `node tools/cli.mjs validate` |
| `skills/dotnet-efcore/SKILL.es.md` | espejo ES de `skills/dotnet-efcore/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-efcore/references/migrations.md` | migraciones y despliegue a producción | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-efcore/references/query-performance.md` | N+1, tracking, split queries y bulk | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-efcore/references/transactions-and-concurrency.md` | transacciones implícitas y explícitas, execution strategies, savepoints, niveles de aislamiento y tokens de concurrencia | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-data/SKILL.md` | dueña de ADO.NET y micro-ORMs (Dapper): SQL crudo, pooling y transacciones | evita solape con efcore | `node tools/cli.mjs validate` |
| `skills/dotnet-data/SKILL.es.md` | espejo ES de `skills/dotnet-data/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-data/references/ado-net.md` | DbConnection/DbCommand/DbDataReader, parámetros, execute shapes y CommandBehavior | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-data/references/dapper.md` | APIs de Dapper, multi-mapping, QueryMultiple, type handlers y comparación con EF Core | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-data/references/transactions-and-pooling.md` | DbTransaction, TransactionScope, Unit of Work, pooling, reintentos y testing | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-architecture/SKILL.md` | dueña de arquitectura: límites, capas, DDD, CQRS, consistencia, monolito vs microservicios, resiliencia y estrategia de tests | evita solape con aspire, cloud, efcore y testing | `node tools/cli.mjs validate` |
| `skills/dotnet-architecture/SKILL.es.md` | espejo ES de `skills/dotnet-architecture/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-architecture/references/clean-architecture-ddd.md` | capas vs arquitectura limpia, inversión de dependencias, bloques DDD, contextos delimitados, invariantes del agregado y modelo anémico | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-architecture/references/cqrs-and-messaging.md` | CQRS, handlers y behaviors, eventos de dominio vs integración, outbox, consumidores idempotentes, consistencia eventual y sagas | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-architecture/references/structuring-and-resilience.md` | monolito modular vs microservicios, propiedad del dato, gateway/BFF, políticas de resiliencia, health checks y capacidad | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-architecture/references/testing-strategy.md` | tests de agregados, handlers con fakes, integración con Testcontainers, contratos y punta a punta; fakes vs infraestructura real | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-architecture.yaml` | hechos mínimos que la skill de arquitectura debe contener (Clean Architecture, DDD, CQRS, eventos) | regresión factual | `node tools/cli.mjs eval` |
| `skills/dotnet-grpc/SKILL.md` | dueño de gRPC: contratos proto, servicios, canales, deadlines y streaming | evita solape con aspnetcore y signalr | `node tools/cli.mjs validate` |
| `skills/dotnet-grpc/SKILL.es.md` | espejo ES de `skills/dotnet-grpc/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-grpc/references/services-protobuf.md` | .proto, Protobuf en .NET, codegen, servicios, interceptores, errores y versionado | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-grpc/references/clients-channels.md` | Grpc.Net.Client, reutilización de canales, client factory, deadlines, reintentos y auth | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-grpc/references/streaming-interop.md` | tipos de streaming, gRPC-Web, transcoding JSON y rendimiento | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-signalr/SKILL.md` | dueño de SignalR: hubs, clientes, auth, escala y reconexión | evita solape con aspnetcore | `node tools/cli.mjs validate` |
| `skills/dotnet-signalr/SKILL.es.md` | espejo ES de `skills/dotnet-signalr/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-signalr/references/hubs-and-clients.md` | hubs, `IHubContext`, clientes .NET/JS y streaming | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-signalr/references/auth-and-groups.md` | autenticación, autorización, identidad y grupos | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-signalr/references/scale-and-reliability.md` | backplane, sticky sessions, reconexión, keepalive y límites | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-testing/SKILL.md` | dueño del testing con xUnit | evita solape con efcore | `node tools/cli.mjs validate` |
| `skills/dotnet-testing/SKILL.es.md` | espejo ES de `skills/dotnet-testing/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-testing/references/xunit.md` | facts/theories/fixtures/paralelismo | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-testing/references/testcontainers-integration.md` | contenedores Docker reales: builders, wait strategies, fixtures, Ryuk, `WebApplicationFactory`, bases de datos por colección y CI sin Docker | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-testing/references/mocking-and-fakes.md` | dobles de prueba: fakes/mocks/stubs, NSubstitute o Moq, `TimeProvider`/`FakeTimeProvider` y fakes de `HttpMessageHandler` | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-perf/SKILL.md` | dueña de rendimiento: medición, profiling, allocations y tuning de GC | evita solape con core y efcore | `node tools/cli.mjs validate` |
| `skills/dotnet-perf/SKILL.es.md` | espejo ES de `skills/dotnet-perf/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-perf/references/benchmarking.md` | BenchmarkDotNet, metodología de medición y comparación antes/después | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-perf/references/profiling-diagnostics.md` | dotnet-counters/trace/dump/gcdump, EventPipe, OpenTelemetry y flame graphs | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-perf/references/allocations-and-gc.md` | reducir allocations (Span, ArrayPool, boxing), modos de GC, LOH y pooling | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `evals/golden-qa/dotnet-perf.yaml` | hechos mínimos que la skill de rendimiento debe contener | regresión factual | `node tools/cli.mjs eval` |
| `skills/dotnet-maui/SKILL.md` | dueño de .NET MAUI (XAML, Shell, DI, rendimiento) | evita solape con core | `node tools/cli.mjs validate` |
| `skills/dotnet-maui/SKILL.es.md` | espejo ES de `skills/dotnet-maui/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-maui/references/xaml-and-mvvm.md` | XAML, bindings compilados, MVVM y estilos | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-maui/references/navigation-shell.md` | Shell, rutas, parámetros, modales y back button | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-maui/references/di-platform-performance.md` | DI, plataformas, handlers, trimming/AOT y despliegue | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-nuget/SKILL.md` | dueña de NuGet: empaquetado, versionado y publicación | evita solape con core | `node tools/cli.mjs validate` |
| `skills/dotnet-nuget/SKILL.es.md` | espejo ES de `skills/dotnet-nuget/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-nuget/references/packaging.md` | metadata de pack, nuspec vs csproj, símbolos y CPM | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-nuget/references/versioning.md` | SemVer, rangos, floating, lock files y resolución | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-nuget/references/publishing.md` | feeds, API keys, trusted publishing, push y deprecación | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-workers/SKILL.md` | dueña del procesamiento en segundo plano: BackgroundService, colas y despliegue de workers | evita solape con core y aspnetcore | `node tools/cli.mjs validate` |
| `skills/dotnet-workers/SKILL.es.md` | espejo ES de `skills/dotnet-workers/SKILL.md` para lectura humana | bilingüe ES/EN sin duplicar las referencias | `test/translations.test.mjs` |
| `skills/dotnet-workers/references/background-services.md` | IHostedService vs BackgroundService, ciclo de vida, shutdown, excepciones y DI con scopes | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-workers/references/queues-and-channels.md` | colas con Channel<T>, capacidad, backpressure, idempotencia y mensajes venenosos | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `skills/dotnet-workers/references/scheduling-and-deployment.md` | PeriodicTimer, TimeProvider, plantilla Worker, Windows/systemd/contenedor, health checks y telemetría | material cargable bajo demanda | `node tools/cli.mjs eval` |
| `test/helpers.mjs` | sandboxes, contexto de comando y captura de exit codes | evita duplicación en la suite | usado por `npm test` |
| `test/adapters.test.mjs` | prueba los 12 árboles por harness, frontmatters nativos y puntos de entrada | demuestra portabilidad | `npm test` |
| `test/api-docs.test.mjs` | exige que todo comando registrado en `tools/cli.mjs` y toda variable `DOTNET_SKILLS_*` de `tools/` aparezcan en `docs/public/API.md` | evita que la referencia del CLI derive del código | `npm test` |
| `test/audit.test.mjs` | prueba detección de archivos faltantes/sobrantes | demuestra el control del manifiesto | `npm test` |
| `test/citation.test.mjs` | prueba que CITATION.cff no derive de package.json | mantiene la citación alineada con el release | `npm test` |
| `test/compile-eval.test.mjs` | compila los snippets de las skills contra net8.0 y verifica que un snippet roto falla | demuestra que el material de las skills compila | `npm test` |
| `test/e2e.test.mjs` | ejecuta validate/eval/trace sobre el repo real | demuestra el pipeline completo | `npm test` |
| `test/eval.test.mjs` | prueba routing y regresión golden | demuestra que un hecho eliminado falla | `npm test` |
| `test/agent-eval.test.mjs` | prueba detección/discovery de harnesses, parsing del dataset, scoring y el comando completo | demuestra el runner de evals reales sin invocar modelos | `npm test` |
| `test/fixtures/fake-agent-harness.mjs` | CLI de agente falsa con `--help`, subcomando y modo no interactivo | prueba el runner end to end sin modelos reales | `test/agent-eval.test.mjs` |
| `test/freshness.test.mjs` | prueba parseo estricto de fechas, umbrales 90/180 y resumen de docs normalizados | demuestra la detección de contenido envejecido | `npm test` |
| `test/ingest-build.test.mjs` | prueba copia incremental, includes y normalización | demuestra la entrada de datos | `npm test` |
| `test/link-check.test.mjs` | prueba dedupe, concurrencia acotada, timeout, reintentos y fallos aislados | demuestra que un link roto nunca tumba la validación | `npm test` |
| `test/manifest.test.mjs` | prueba hashes estables, exclusiones y diffs | demuestra la detección de cambios | `npm test` |
| `test/markdown.test.mjs` | prueba frontmatter, includes, secciones y links | demuestra el parsing | `npm test` |
| `test/translations.test.mjs` | exige `SKILL.es.md` por skill con `translation_of`/`language`, mismo número de fences que `SKILL.md` y ningún espejo como punto de entrada de harness | demuestra que el bilingüe no rompe el routing | `npm test` |
| `test/mcp.test.mjs` | prueba índice BM25, búsqueda y el servidor MCP por stdio | demuestra el servidor de búsqueda | `npm test` |
| `test/validate.test.mjs` | prueba casos buenos y malos (descripción, link, presupuesto, versión, router) | demuestra los gates | `npm test` |
| `test/yaml.test.mjs` | prueba el parser YAML y `sources.yaml` | demuestra el contrato del parser | `npm test` |
| `test/xml-docs.test.mjs` | prueba el parser de XML doc comments (entidades, tags inline, code, fixture) | demuestra la ingesta de API | `npm test` |
| `test/cli-args.test.mjs` | prueba `--key value`, `--key=value`, flags y posicionales | evita regresiones del CLI | `npm test` |
| `test/install.test.mjs` | valida bash, la instalación en OpenCode y el ciclo install → upgrade → uninstall con archivos de usuario | demuestra la distribución reversible | `npm test` |
| `test/package.test.mjs` | prueba contenido del bundle, checksum, SKIP de firma sin gpg, firma con gpg falso, tar reproducible y versión en el nombre | demuestra el bundle offline sin red ni gpg real | `npm test` |
| `test/logger-metrics.test.mjs` | prueba traza JSONL, `parentRunId` opcional y agregación de métricas | demuestra observabilidad | `npm test` |
| `test/run-context.test.mjs` | prueba `childEnv`/`pipelineSteps` puros y un pipeline real (`--steps validate`) con `parentRunId` en la traza hija | demuestra la jerarquía de trazas sin ejecutar el CLI en los helpers | `npm test` |
| `test/monikers.test.mjs` | prueba rangos DocFX y comparación de versiones | demuestra el filtrado por versión | `npm test` |
| `test/report.test.mjs` | prueba la agregación en `health.md` | demuestra el dashboard | `npm test` |
| `test/retry.test.mjs` | prueba backoff exponencial y agotamiento | demuestra la resiliencia de red | `npm test` |
| `test/source-lock.test.mjs` | prueba que el lock no cambia sin commit nuevo | demuestra el fix del PR falso | `npm test` |
| `test/workflows.test.mjs` | prueba concurrencia de refresh, ausencia de `pull_request_target`, pinning de `uses:`, triggers/permisos de CodeQL y Scorecard, SBOM del release, alerta `ops` deduplicada, artifact del dashboard y Dependabot | evita carreras sobre el lock, actions sin pin y workflows inseguros | `npm test` |
| `test/fixtures/api-xml/Demo.xml` | XML de documentación de una assembly de ejemplo | fixture del parser de comentarios XML | `test/xml-docs.test.mjs` |
| `test/fixtures/compile-lab/Snippets.cs` | snippets representativos de las skills (async, Span, IAsyncEnumerable, records, IOptions, endpoint, EF) | material que el compile eval compila de verdad | `test/compile-eval.test.mjs` |
| `test/fixtures/compile-lab/net8/CompileLab.csproj` | proyecto net8.0 que enlaza `Snippets.cs` | compila los snippets con el SDK local sin red | `test/compile-eval.test.mjs` |
| `test/fixtures/compile-lab/net10/CompileLab.csproj` | proyecto net10.0 que enlaza `Snippets.cs` y EF Core 10 | compila los snippets con el SDK 10 dentro de Docker | `node tools/compile-eval.mjs --docker` |
| `test/fixtures/docs-repo/aspnetcore/signalr/hubs.md` | página simulada de docs con include y moniker | fixture de ingesta | `test/ingest-build.test.mjs` |
| `test/fixtures/docs-repo/aspnetcore/signalr/includes/intro.md` | include DocFX | fixture de resolución | `test/ingest-build.test.mjs` |
| `test/fixtures/docs-repo/aspnetcore/signalr/notes.txt` | archivo no-Markdown | demuestra que se ignora | `test/ingest-build.test.mjs` |
| `test/fixtures/docs-repo/aspnetcore/signalr/legacy.md` | doc con `monikerRange` antiguo | demuestra el filtrado por versión | `test/ingest-build.test.mjs` |
| `test/fixtures/fake-eval-runner.mjs` | runner LLM determinista de prueba | demuestra el modo `EVAL_RUNNER` | `test/eval.test.mjs` |
| `tools/cli.mjs` | entrypoint: despacho, traza y métricas por ejecución | unifica todos los comandos | `npm test` |
| `tools/compile-eval.mjs` | compila los snippets del lab contra net8.0 (SDK local) y net10.0 (Docker opcional) | verifica que el código de las skills compila sin acoplar el CLI a dotnet/docker | `test/compile-eval.test.mjs` |
| `tools/package.mjs` | arma el bundle offline, crea el tar.gz determinista, SHA256SUMS y firma GPG opcional | distribuye el paquete sin red y sin firmar en falso | `test/package.test.mjs` |
| `tools/commands/adapters.mjs` | genera árboles por harness desde el canónico; se niega a operar fuera de la raíz del paquete | portabilidad universal sin destruir repos ajenos | `test/adapters.test.mjs` |
| `tools/commands/audit.mjs` | contrasta manifiesto y repo | impide documentación mentirosa | `test/audit.test.mjs` |
| `tools/commands/build.mjs` | normaliza docs crudos (includes, monikers, procedencia) | convierte fuente en conocimiento | `test/ingest-build.test.mjs` |
| `tools/commands/eval.mjs` | routing proxy + golden QA | mide calidad del contenido | `test/eval.test.mjs` |
| `tools/commands/ingest.mjs` | clona/diffea fuentes y actualiza el lock | entrada de datos viva | `test/ingest-build.test.mjs` |
| `tools/commands/report.mjs` | agrega métricas en `health.md` | observabilidad | `node tools/cli.mjs report` |
| `tools/commands/trace.mjs` | cadena de procedencia por referencia | trazabilidad | `test/e2e.test.mjs` |
| `tools/commands/validate.mjs` | contrato estático de fuentes, versiones y skills | gate de calidad | `test/validate.test.mjs` |
| `tools/lib/files.mjs` | walker recursivo determinista | reutilizado por ingesta y build | `test/ingest-build.test.mjs` |
| `tools/lib/freshness.mjs` | parseo estricto `YYYY-MM-DD`, clasificación 90/180 días y resumen de docs normalizados | convierte la frescura en un gate ejecutable | `test/freshness.test.mjs` |
| `tools/lib/frontmatter.mjs` | parseo y serialización de frontmatter | contrato común de documentos | `test/markdown.test.mjs` |
| `tools/lib/link-check.mjs` | comprobación HTTP con concurrencia acotada, dedupe, timeout y reintentos | verifica links reales sin tumbar la validación | `test/link-check.test.mjs` |
| `tools/lib/logger.mjs` | trazas JSONL con runId y parentRunId opcional | observabilidad de cada ejecución | `node tools/cli.mjs validate` genera traza |
| `tools/lib/manifest.mjs` | hashes SHA-256 y diffs de manifiestos | ingesta incremental | `test/manifest.test.mjs` |
| `tools/lib/markdown.mjs` | includes, secciones, links y utilidades | normalización del contenido | `test/markdown.test.mjs` |
| `tools/lib/metrics.mjs` | contadores, gauges y timings | medición | `node tools/cli.mjs report` |
| `tools/lib/repo.mjs` | raíz del repo y rutas canónicas | consistencia entre comandos | `test/e2e.test.mjs` |
| `tools/lib/router.mjs` | routing léxico determinista | proxy de evaluación | `test/eval.test.mjs` |
| `tools/lib/skills.mjs` | carga de skills y referencias | contrato único de contenido | `test/validate.test.mjs` |
| `tools/lib/yaml.mjs` | parser YAML de subconjunto documentado | base sin dependencias | `test/yaml.test.mjs` |
| `tools/lib/cli-args.mjs` | parsing de argumentos `--key value` | contrato único del CLI | `test/cli-args.test.mjs` |
| `tools/lib/run-context.mjs` | helpers puros de contexto de ejecución: `childEnv` (clona el env y fija `DOTNET_SKILLS_PARENT_RUN_ID`) y `pipelineSteps` | correlaciona trazas padre/hijo sin mutar `process.env` | `test/run-context.test.mjs` |
| `tools/lib/llm-runner.mjs` | ejecuta un runner LLM opcional vía stdin | sustituye el proxy sin dependencias | `test/eval.test.mjs` |
| `tools/lib/agent-runner.mjs` | detecta CLIs de harness (`command -v`), descubre su invocación no interactiva desde `--help` y ejecuta un prompt con timeout | evals reales sin inventar flags ni asumir un CLI instalado | `test/agent-eval.test.mjs` |
| `tools/commands/agent-eval.mjs` | corre casos `evals/agent/*.yaml` en un sandbox con las skills instaladas y los puntúa | mide comportamiento real (anti-sicofancia, honestidad, español) | `test/agent-eval.test.mjs` |
| `evals/agent/anti-sycophancy.yaml` | casos con premisa falsa que el agente debe corregir | regresión de comportamiento | `node tools/cli.mjs agent-eval --case ioptionsmonitor-lifetime-false-premise` |
| `evals/agent/honesty.yaml` | casos fuera de alcance o no verificables | regresión de comportamiento | `node tools/cli.mjs agent-eval --case signalr-out-of-scope` |
| `evals/agent/spanish.yaml` | las mismas respuestas técnicas pedidas en español | regresión de idioma | `node tools/cli.mjs agent-eval --case deadlock-spanish` |
| `docs/public/AGENT-EVALS.md` | cómo correr, coste, credenciales, cómo añadir casos y qué es determinista | separa evals de contenido de evals de comportamiento | revisión manual |
| `tools/lib/monikers.mjs` | interpreta `monikerRange` de DocFX | filtra docs por versión objetivo | `test/monikers.test.mjs` |
| `tools/lib/retry.mjs` | reintentos con backoff exponencial | tolera fallos de red transitorios | `test/retry.test.mjs` |
| `tools/lib/source-lock.mjs` | fusiona y serializa el lock de fuentes | evita PRs de drift falsos | `test/source-lock.test.mjs` |
| `tools/lib/xml-docs.mjs` | parsea XML doc comments a miembros con secciones y texto plano | convierte la API de .NET en markdown | `test/xml-docs.test.mjs` |
| `gaps.md` | registro append-only de conocimiento que falta o es superficial | cierra el bucle agente → mantenedor con `gaps add/close` | `node tools/cli.mjs gaps list` |
| `docs/public/DISTILLATION.md` | flujo de destilación asistida con `excerpt`, checklist y prompts | convierte docs en referencias sin perder procedencia | revisión manual |
| `test/excerpt.test.mjs` | prueba excerpt completo, por sección, `--out` y errores claros | demuestra el recorte de material | `npm test` |
| `test/gaps.test.mjs` | prueba add/list/close y mutaciones append-only de `gaps.md` | demuestra el bucle de feedback | `npm test` |
| `test/versions.test.mjs` | prueba el parser de la política, la serialización y `sync --check` | demuestra la matriz de versiones sin red | `npm test` |
| `test/digest.test.mjs` | prueba el digest con un `exec` falso | demuestra el resumen semanal sin tocar git | `npm test` |
| `test/fixtures/support-policy.md` | copia real de la tabla de la política de soporte .NET | fixture de `versions sync` sin red | `test/versions.test.mjs` |
| `tools/commands/excerpt.mjs` | imprime un doc normalizado o una sección H2 | material de destilación recortado | `test/excerpt.test.mjs` |
| `tools/commands/gaps.mjs` | bucle de feedback en `gaps.md` (add/list/close) | registra lo que falta sin inventarlo | `test/gaps.test.mjs` |
| `tools/commands/versions.mjs` | regenera `shared/versions.yaml` desde la política de soporte | matriz de versiones viva y verificable | `test/versions.test.mjs` |
| `tools/commands/digest.mjs` | resumen semanal en `reports/digest.md` | estado legible sin abrir cinco artefactos | `test/digest.test.mjs` |
| `tools/lib/gaps.mjs` | parseo y mutación append-only de `gaps.md` | bucle de feedback determinista y testeable | `test/gaps.test.mjs` |
| `tools/lib/support-policy.mjs` | parsea la política de soporte y serializa la matriz de versiones | `versions sync` sin red en tests | `test/versions.test.mjs` |
| `tools/lib/git-log.mjs` | `git log` inyectable para el digest | historia de fuentes sin tocar git en tests | `test/digest.test.mjs` |
| `tools/changelog.mjs` | genera el borrador de CHANGELOG desde commits convencionales (agrupado Keep a Changelog, breaking, ignorados) | automatiza el changelog sin reescribirlo sin revisión | `test/changelog.test.mjs` |
| `test/changelog.test.mjs` | prueba agrupado, scopes, breaking `!`/footer, ignorados, rango vacío y `--out`/`--write` con un `exec` falso | demuestra el changelog automático sin tocar git | `npm test` |
| `tools/dashboard.mjs` | renderiza `reports/dashboard.html` autocontenido (gates, skills, baseline, evals, frescura, tendencia) y aplica retención de trazas/snapshots (`--prune-days`, `--keep`, `--now`, `--json`) | dashboard operativo en un archivo sin JS/CDN y limpieza determinista de lo generado | `test/dashboard.test.mjs` |
| `test/dashboard.test.mjs` | prueba secciones del HTML, ausencia de assets externos, tendencia opcional, poda por ventana/keep con `--now`, errores de flags y escape HTML | demuestra el dashboard y la retención sin red ni reloj real | `npm test` |
