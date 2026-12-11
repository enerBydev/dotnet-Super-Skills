# API del CLI y formatos

Referencia completa de `tools/cli.mjs`: comandos, flags que cada uno lee de
verdad, variables de entorno, formatos de los archivos de entrada y salida, y
qué artefactos genera cada ejecución. Todo lo de aquí está verificado contra el
código (`tools/cli.mjs`, `tools/commands/*.mjs`, `tools/lib/*.mjs`); si el
código y este documento discrepan, manda el código.

- [Invocación](#invocación)
- [Comandos](#comandos)
- [Variables de entorno](#variables-de-entorno)
- [Formatos](#formatos)
- [Artefactos generados](#artefactos-generados)
- [Exit codes](#exit-codes)
- [Recetas](#recetas)

## Invocación

```bash
node tools/cli.mjs <command> [options] [positionals]
```

- El comando se busca en el registro `COMMANDS` de `tools/cli.mjs`; `pipeline`
  y `help` se despachan aparte. Sin comando, con `help`, `--help` o `-h` se
  imprime la ayuda y se sale con 0.
- Un comando desconocido imprime `Unknown command: <x>` más la ayuda y sale
  con 2.
- La raíz del repo se busca hacia arriba desde el cwd: el primer directorio con
  `package.json` y `skills/` (`tools/lib/repo.mjs`). Se puede ejecutar desde
  cualquier subdirectorio del checkout.
- Las rutas que son flags se resuelven de forma distinta según el comando: las
  que pasan por `resolve(root, ...)` (por ejemplo `ingest --config`,
  `build --api-xml`, `excerpt --out`) son relativas a la raíz del repo; las que
  se usan tal cual (`versions --policy`, `digest --out`) son relativas al cwd.

### Parsing de argumentos

`tools/lib/cli-args.mjs` implementa un parser mínimo:

| Forma | Resultado |
| --- | --- |
| `--key value` | `args.key = "value"` |
| `--key=value` | `args.key = "value"` |
| `--flag` (sin valor detrás) | `args.flag = true` |
| `--min-accuracy -1` | `-1` es un valor (token `-` + dígito), no un flag |
| `--` | lo que sigue son posicionales |
| posición suelto | `args._` (array, en orden) |

Un flag repetido se queda con el último valor. Los flags que un comando no lee
se ignoran en silencio: no hay validación global de flags, cada comando valida
lo suyo (por ejemplo `agent-eval` rechaza un `--timeout` sin valor).

### Salida y trazas

- Los logs (`[command] evento - mensaje`) van a **stderr**; los datos (JSON,
  excerpt, gaps) van a **stdout**.
- Cada ejecución crea un `runId` (o reutiliza `DOTNET_SKILLS_RUN_ID`) y escribe
  `reports/traces/<runId>-<command>.jsonl` y
  `reports/metrics/<command>.json` (ver [OBSERVABILITY](OBSERVABILITY.md)).
- Cualquier excepción no capturada por un comando la imprime `tools/cli.mjs` y
  deja el proceso en 1 (con `DOTNET_SKILLS_DEBUG` además el stack).

## Comandos

Resumen de exit codes por comando (detalle en cada sección):

| Comando | 0 | 1 | 2 |
| --- | --- | --- | --- |
| `ingest` | ingesta correcta (incluso sin cambios) | error de git/config/fuente | - |
| `build` | normalizado | error de lectura o `--api-xml` inexistente | - |
| `adapters` | adaptadores generados | fuera de la raíz del paquete o sin skills | - |
| `validate` | sin errores | al menos un error (los warnings no fallan) | - |
| `eval` | sin errores | errores de routing/golden | - |
| `agent-eval` | todo pasa o se salta | un caso ejecutado falla | - |
| `report` | informe escrito | `--check` con violaciones | - |
| `trace` | trazado | `--verify` con fuentes sin mapear o sin referencias | - |
| `audit` | manifiesto y repo coinciden | problemas o desajustes | - |
| `excerpt` | excerpt impreso/escrito | args o documento inválidos | - |
| `gaps` | subcomando correcto | subcomando o número inválido | - |
| `versions` | sincronizado o al día | `--check` con cambios | - |
| `digest` | digest escrito | error de lectura | - |
| `pipeline` | todos los pasos ok | un paso falla | - |
| `help` | siempre | - | - |
| comando desconocido | - | - | sí |

### `ingest`

Descarga o refresca las fuentes de `shared/sources.yaml` en `.cache/raw/<id>/`,
actualiza `.cache/sources/<id>.json` (sha256 por archivo) y fija el commit en
`shared/source-lock.json`.

```bash
node tools/cli.mjs ingest [--source <id>] [--offline] [--max-files <n>] [--config <path>] [--timeout <ms>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--source <id>` | string | - | ingesta solo esa fuente (aunque tenga `ingest: false`); id desconocido es error |
| `--offline` | flag | - | no clona ni hace fetch; las fuentes remotas se saltan con warning, las `local` se procesan igual |
| `--max-files <n>` | número | 500 | máximo de archivos Markdown por fuente (avisa si trunca) |
| `--config <path>` | ruta | `shared/sources.yaml` | otro registro de fuentes (relativo a la raíz) |
| `--timeout <ms>` | número | 180000 | timeout de cada operación git (clone/fetch/reset/sparse) |

- Sin `--source` solo se ingieren las fuentes con `ingest: true`.
- Solo se descargan los `kind` `docs-repo`, `release-notes` y `local`; el resto
  (`site`, `api-meta`, `samples`, `spec`, `feed`) se salta con un log debug.
- Un `kind: local` lee de `url` (ruta relativa a la raíz) y nunca toca la red.
- Clon/fetch/reset/sparse se reintentan hasta 3 veces con backoff exponencial
  (500 ms de base).
- La copia es incremental: se copian altas y cambios, se borran los archivos
  que ya no existen en la fuente.
- El lock solo cambia cuando cambia el commit: si no, conserva `fetchedAt`.

Ejemplo:

```bash
node tools/cli.mjs ingest --source aspnetcore-docs --max-files 50
node tools/cli.mjs ingest --offline          # solo fuentes locales
```

### `build`

Normaliza `.cache/raw/` en `.cache/normalized/<source>/<path>.md` y escribe
`.cache/index.json` y `.cache/graph.json`.

```bash
node tools/cli.mjs build [--version <x.y>] [--api-xml <dir>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--version <x.y>` | string | - | descarta docs cuyo `monikerRange` de DocFX no incluye esa versión |
| `--api-xml <dir>` | ruta | - | ingesta además los `*.xml` de doc comments de ese directorio (relativo a la raíz) |

- `.cache/normalized/` se borra y se regenera entero en cada ejecución.
- Resuelve includes `[!INCLUDE ...](...)`, quita comentarios HTML y normaliza
  espacios. Añade front matter de procedencia: `source_id`, `source_url`,
  `repo_path`, `title`, `tech`, y `ms_date`/`moniker_range` si el doc los tenía.
- Deduplica cuerpos idénticos dentro de la misma fuente y rango de moniker
  (cuenta `files_deduplicated`).
- `--api-xml`: cada `*.xml` produce un markdown por miembro en
  `.cache/normalized/api/<assembly>/<member-slug>.md` con `source_id: api`,
  `source_url: https://learn.microsoft.com/dotnet/api/`, `assembly`, `member`
  y `title`. Un directorio inexistente es error.
- `graph.json` sale de los links locales entre documentos normalizados
  (remotos y anchors quedan fuera).
- Sin `.cache/raw` ni `--api-xml` avisa y aun así escribe index y graph vacíos.

Ejemplo:

```bash
node tools/cli.mjs build
node tools/cli.mjs build --version 10.0
node tools/cli.mjs build --api-xml bin/Release/net10.0/
```

### `adapters`

Genera un árbol por harness en `adapters/` a partir de `skills/` (12 harnesses,
ver [HARNESSES](HARNESSES.md)). No lee ningún flag.

```bash
node tools/cli.mjs adapters
```

- Se niega a correr si la raíz resuelta no es la raíz de este paquete (comparada
  por `realpath`), para no borrar el `adapters/` de otro repo.
- Escribe primero en un directorio temporal dentro de `.cache/` y luego
  intercambia el árbol bajo un lock (`.cache/adapters.lock`, timeout 30 s,
  lock obsoleto a los 60 s).
- Cada harness obtiene sus reglas/entradas nativas más el árbol completo de
  skills (`SKILL.md` + `references/`).

### `validate`

Contrato estático de fuentes, versiones y skills: esquema, presupuestos,
procedencia, frescura y links locales.

```bash
node tools/cli.mjs validate [--today YYYY-MM-DD] [--online] [--online-strict]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--today <YYYY-MM-DD>` | fecha | hoy | fecha de referencia para calcular la antigüedad de `last_verified` |
| `--online` | flag | - | comprueba además los links remotos (concurrencia acotada, timeout y un reintento); los fallos son warnings |
| `--online-strict` | flag | - | como `--online` pero un link caído es error (implica `--online`) |

Qué comprueba:

- `shared/sources.yaml`: existe, `id` obligatorio y único, `kind` en
  `docs-repo|api-meta|samples|release-notes|spec|site|feed|local`, `url`
  http(s), `public_url` http(s) si está, `license`, `tech[]` no vacío.
- `shared/versions.yaml`: existe y cada canal tiene `version` y `status`.
- Cada skill: `name` igual al directorio, `description` >= 20 caracteres,
  presupuestos (1500/6000/40000 tokens estimados como chars/4), links locales
  existentes, versiones declaradas presentes en `versions.yaml`, y el router
  `dotnet` referencia a todas las skills hermanas.
- Cada referencia: `title`, `sources[]` no vacío y http(s), `last_verified`
  válido, `license`, links locales, y `references/<archivo>` citado desde su
  `SKILL.md` (warning si no). Frescura: warning > 90 días, error > 180 días.
- Marcadores `TODO`/`FIXME`/`TBD` son warnings; declarar versiones EOL es un
  warning global.
- `--today` inválido se registra como error del propio flag (sale 1).
- Sin `--online` no se toca la red. El artefacto es
  `reports/latest/validate.json` y los gauges `errors`, `warnings`,
  `stale_references`, `online_links_checked`, `online_links_failed`,
  `tokens.<skill>.*`.

Ejemplo:

```bash
node tools/cli.mjs validate
node tools/cli.mjs validate --today 2026-12-31
node tools/cli.mjs validate --online-strict
```

### `eval`

Evals deterministas del contenido: routing (proxy léxico o runner) y cobertura
golden QA.

```bash
node tools/cli.mjs eval [--min-accuracy <n>] [--runner <cmd>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--min-accuracy <n>` | número | `min_accuracy` de `evals/routing.yaml` (o 0.6) | umbral mínimo de acierto de routing |
| `--runner <cmd>` | string | `EVAL_RUNNER` | comando que decide el routing en vez del proxy léxico |

- `evals/routing.yaml` es obligatorio. Cada caso es `{ prompt, expect }`; un
  `expect` desconocido, una skill sin ningún caso o una accuracy por debajo del
  umbral son errores.
- `--runner`/`EVAL_RUNNER` recibe `{ prompt, skills[] }` por stdin (JSON) y debe
  imprimir el id de skill elegido en la última línea de stdout (timeout 120 s).
  El gauge `routing_llm_runner` marca 1 cuando se usa.
- Golden QA: cada `evals/golden-qa/<skill>.yaml` declara casos con
  `must_include[]` (deben aparecer en el cuerpo de la skill o sus referencias,
  sin distinguir mayúsculas) y `sources[]` (deben estar citadas en las
  referencias).
- Escribe `reports/evals.json`. Sale 1 si hay cualquier error.

Ejemplo:

```bash
node tools/cli.mjs eval
node tools/cli.mjs eval --min-accuracy 0.8
node tools/cli.mjs eval --runner 'node test/fixtures/fake-eval-runner.mjs'
```

### `agent-eval`

Evals reales de comportamiento: instala las skills en un sandbox y ejecuta un
prompt con un CLI de agente. Opt-in: necesita credenciales y cuesta dinero.
Detalle en [AGENT-EVALS](AGENT-EVALS.md).

```bash
node tools/cli.mjs agent-eval [--harness <h>] [--case <id>] [--max-cases <n>] [--timeout <ms>] [--json]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--harness <h>` | string | `any` | fuerza `opencode`, `claude` o `codex`; otro valor es error |
| `--case <id>` | string | - | ejecuta solo ese id de `evals/agent/*.yaml` |
| `--max-cases <n>` | entero >= 1 | 3 | control de coste: solo los primeros N casos seleccionados |
| `--timeout <ms>` | número >= 1 | 180000 | timeout por caso |
| `--json` | flag | - | imprime además el informe completo por stdout |

- `--harness`, `--case`, `--max-cases` y `--timeout` sin valor son error
  (`--timeout` nunca se interpreta como 1 ms).
- Un harness conocido pero no instalado se **salta** (no falla); un harness
  desconocido es un typo y sale 1.
- Informe en `reports/latest/agent-eval.json`; gauges `agent_cases`,
  `agent_passed`, `agent_skipped`.

Ejemplo:

```bash
node tools/cli.mjs agent-eval --harness claude --max-cases 1
node tools/cli.mjs agent-eval --case ioptionsmonitor-lifetime-false-premise --json
```

### `report`

Agrega métricas, gates y tendencia en `reports/health.md`, y evalúa el baseline
de regresión.

```bash
node tools/cli.mjs report [--check] [--compact-history]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--check` | flag | - | compara `reports/metrics/{validate,eval,trace}.json` con `shared/metrics-baseline.json` y sale 1 si algo viola el umbral o falta un archivo |
| `--compact-history` | flag | - | reescribe `reports/metrics/history.jsonl` aplicando retención (100 registros/comando, 90 días) |

- Escribe `reports/health.md` y `reports/latest/baseline-check.json` siempre
  (con o sin `--check`).
- Secciones de `health.md`: Status, Baseline, Trend, Measured skills, Technology
  coverage, Traceability, Source freshness (si hay `.cache/normalized`) y
  Pillars.
- Sin `--check` el baseline es informativo: nunca falla por umbral.
- La retención del histórico se aplica al leer; la compactación solo ocurre con
  `--compact-history`.

Ejemplo:

```bash
node tools/cli.mjs report
node tools/cli.mjs report --check
node tools/cli.mjs report --compact-history
```

### `trace`

Cadena de procedencia por referencia: archivo → sha256 → URLs citadas → fuente
registrada (`shared/sources.yaml`, por `public_url`).

```bash
node tools/cli.mjs trace [--skill <name>] [--json] [--verify]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--skill <name>` | string | todas | limita a una skill (error si no tiene referencias) |
| `--json` | flag | - | imprime `{ generatedAt, entries, unmatched }` por stdout |
| `--verify` | flag | - | falla si hay fuentes citadas sin mapear o si no hay referencias |

- Sin `--json` imprime una línea por referencia y una por URL con las fuentes
  que la mapean (o `UNMAPPED`).
- `--verify` con todo mapeado registra `trace.verified`; con algo sin mapear
  registra un error por URL y sale 1.
- El gauge `unmatched_sources` alimenta el baseline.

Ejemplo:

```bash
node tools/cli.mjs trace --verify
node tools/cli.mjs trace --skill dotnet-core --json
```

### `audit`

Contrasta `docs/public/FILE-MANIFEST.md` con el repo: todo archivo está listado
y toda fila apunta a algo existente, con propósito/razón/validación.

```bash
node tools/cli.mjs audit
```

- No lee flags.
- Problemas detectados: filas duplicadas, filas sin las tres celdas, archivos
  listados que no existen, tests citados que no existen, archivos del repo que
  faltan en el manifiesto y filas sobrantes.
- Respeta los submódulos declarados en `.gitmodules` (su directorio puede no
  estar inicializado).
- Escribe `reports/latest/audit.json`; sale 1 si hay cualquier problema.

### `excerpt`

Imprime un documento normalizado completo o una sección H2: el material del que
parte la destilación (ver [DISTILLATION](DISTILLATION.md)).

```bash
node tools/cli.mjs excerpt --source <id> --path <rel> [--section <H2>] [--out <file>]
```

| Flag | Tipo | Obligatorio | Qué hace |
| --- | --- | --- | --- |
| `--source <id>` | string | sí | fuente bajo `.cache/normalized/<id>/` |
| `--path <rel>` | ruta | sí | documento relativo a la fuente; no puede escapar del directorio |
| `--section <H2>` | string | no | imprime solo esa sección H2 (case-insensitive); si no existe, el error lista las disponibles |
| `--out <file>` | ruta | no | escribe el resultado en ese archivo (relativo a la raíz) en vez de stdout |

Ejemplo:

```bash
# <source-id> y <rel> salen de .cache/index.json (o de la ruta dentro del repo de docs)
node tools/cli.mjs excerpt --source <source-id> --path <rel>
node tools/cli.mjs excerpt --source <source-id> --path <rel> \
  --section "<H2 del documento>" --out /tmp/excerpt.md
```

### `gaps`

Bucle de feedback append-only en `gaps.md`: los agentes registran lo que falta,
los mantenedores lo leen y lo cierran.

```bash
node tools/cli.mjs gaps add "<message>" [--skill <name>] [--date YYYY-MM-DD]
node tools/cli.mjs gaps list
node tools/cli.mjs gaps close <n>
```

| Argumento | Qué hace |
| --- | --- |
| `add "<message>"` | añade `- [ ] (fecha) [skill] mensaje` bajo `## Open` |
| `--skill <name>` | etiqueta la entrada con la skill afectada |
| `--date <YYYY-MM-DD>` | fecha de la entrada (por defecto, hoy en UTC) |
| `list` (o nada) | imprime abiertos y cerrados numerados |
| `close <n>` | mueve la n-ésima entrada abierta (1-based) a `## Closed` |

- Un mensaje vacío, una fecha inválida o un `n` fuera de rango son error (sale 1).
- Las entradas nunca se reescriben: `add` añade y `close` solo cambia el
  checkbox y de sección.

Ejemplo:

```bash
node tools/cli.mjs gaps add "Async streams: missing cancellation notes" --skill dotnet-core
node tools/cli.mjs gaps list
node tools/cli.mjs gaps close 1
```

### `versions`

Regenera `shared/versions.yaml` desde la política oficial de soporte de .NET.

```bash
node tools/cli.mjs versions [sync] [--check] [--policy <file>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `sync` (posicional) | string | - | único subcomando válido (omitirlo equivale a `sync`) |
| `--check` | flag | - | no escribe: sale 1 si el archivo cambiaría |
| `--policy <file>` | ruta | - | lee la política de un archivo local en vez de la red (relativa al cwd) |

- Sin `--policy` descarga
  `https://dotnet.microsoft.com/platform/support/policy/dotnet-core`.
- Conserva una ventana de canales (4 por defecto, nunca menos que los
  soportados) y actualiza `verified_at` con la fecha de hoy.
- `--check` imprime el diff como warnings y un error si hay cambios.

Ejemplo:

```bash
node tools/cli.mjs versions sync
node tools/cli.mjs versions sync --check
node tools/cli.mjs versions --check --policy test/fixtures/support-policy.md
```

### `digest`

Resumen semanal legible en `reports/digest.md`: fuentes fijadas, commits que
movieron el source-lock, gates actuales, gaps abiertos y resumen de skills.

```bash
node tools/cli.mjs digest [--since <date>] [--out <file>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--since <date>` | string | `7 days ago` | ventana para `git log` de `shared/source-lock.json` (acepta lo que acepte git) |
| `--out <file>` | ruta | `reports/digest.md` | archivo de salida (relativo al cwd) |

Ejemplo:

```bash
node tools/cli.mjs digest --since "30 days ago"
node tools/cli.mjs digest --out /tmp/digest.md
```

### `pipeline`

Encadena los comandos en orden y se detiene en el primer fallo. Cada paso hijo
hereda `DOTNET_SKILLS_PARENT_RUN_ID=<runId del pipeline>` y el paso `report`
siempre corre con `--check`.

```bash
node tools/cli.mjs pipeline [--steps <a,b,c>]
```

| Flag | Tipo | Defecto | Qué hace |
| --- | --- | --- | --- |
| `--steps <a,b,c>` | lista | `build,validate,eval,trace,adapters,audit,report` | pasos a ejecutar, separados por comas (cada uno es un comando del CLI) |

- Los espacios se recortan y los pasos vacíos se ignoran
  (`" build, validate ,,report "` → `build`, `validate`, `report`).
- Cada paso se lanza como un proceso `node tools/cli.mjs <step>` en la raíz.
- Escribe su propia traza `<runId>-pipeline.jsonl` con `step.start`/`step.end`
  por paso y `reports/metrics/pipeline.json`.
- Sale 1 si un paso falla (aunque el hijo haya salido con 2 por comando
  desconocido).

Ejemplo:

```bash
node tools/cli.mjs pipeline
node tools/cli.mjs pipeline --steps validate
```

### `help`

```bash
node tools/cli.mjs help
node tools/cli.mjs --help
node tools/cli.mjs -h
```

Imprime la ayuda completa (la misma lista de comandos que este documento) y
sale con 0. Sin argumentos hace lo mismo.

## Variables de entorno

Verificadas con `grep` sobre `tools/` y `mcp/`:

| Variable | Se lee en | Efecto |
| --- | --- | --- |
| `DOTNET_SKILLS_RUN_ID` | `tools/lib/logger.mjs` | reutiliza ese `runId` en vez de generar uno: fija los nombres de traza y los registros de métricas |
| `DOTNET_SKILLS_PARENT_RUN_ID` | `tools/lib/logger.mjs`, `tools/lib/run-context.mjs` | se añade a cada registro JSONL y al `summary()` como `parentRunId`; el pipeline lo exporta a sus hijos y `childEnv` lo borra si no hay padre |
| `DOTNET_SKILLS_VERBOSE` | `tools/cli.mjs` | al terminar, imprime `trace: <archivo>` por stderr |
| `DOTNET_SKILLS_DEBUG` | `tools/cli.mjs`, `tools/package.mjs` | imprime el stack completo cuando un comando falla |
| `DOTNET_SKILLS_INDEX` | `mcp/search.mjs` | ruta alternativa del índice de búsqueda del servidor MCP (no lo lee el CLI) |
| `EVAL_RUNNER` | `tools/commands/eval.mjs` | comando del runner de routing cuando no se pasa `--runner` |

Ejemplo de trazabilidad:

```bash
DOTNET_SKILLS_RUN_ID=manual-1 DOTNET_SKILLS_VERBOSE=1 node tools/cli.mjs validate
# trace: reports/traces/manual-1-validate.jsonl
```

## Formatos

### `SKILL.md`

```markdown
---
name: dotnet-efcore            # obligatorio, igual al directorio
description: >                # obligatorio, >= 20 chars, triggers EN/ES
  ...
metadata:
  tech: [efcore]
  versions: ["10.0", "11.0"]   # deben existir en shared/versions.yaml
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# Título

Cuerpo: contexto fijo, router de referencias y reglas.
```

Reglas que aplica `validate`: `name` == nombre del directorio, `description`
>= 20 caracteres, presupuesto <= 1500 tokens, versiones declaradas conocidas,
links locales existentes. El router `skills/dotnet/SKILL.md` debe nombrar a
todas las skills hermanas.

### Referencia (`skills/<name>/references/*.md`)

```markdown
---
title: Async/await in .NET
skill: dotnet-core
tech: [dotnet-core, csharp]
versions: ["10.0", "11.0"]
last_verified: "2026-12-08"    # fecha del contraste, no del excerpt
sources:
  - https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/
license: CC-BY-4.0
---
```

Reglas: `sources[]` obligatorio y cada URL http(s); para `trace --verify` debe
empezar por un `public_url` registrado. `last_verified` es obligatorio y se
clasifica por antigüedad: <= 90 días ok, > 90 warning, > 180 error.
`license` obligatorio. Presupuesto <= 6000 tokens (skill total <= 40000).

### `shared/sources.yaml`

```yaml
version: 1

sources:
  - id: dotnet-docs                # único
    title: .NET, C#, ML.NET and AI documentation
    kind: docs-repo                # docs-repo | api-meta | samples | release-notes | spec | site | feed | local
    url: https://github.com/dotnet/docs
    public_url: https://learn.microsoft.com/dotnet/   # base de las citas
    branch: main
    paths: [docs/core, docs/csharp]  # scopes de ingesta
    tech: [dotnet-core, csharp]
    license: CC-BY-4.0
    cadence: daily
    ingest: true                   # false = documentada pero no descargada
    note: Texto libre.
```

`public_url` es lo que mapea cada cita en `trace --verify`. `validate` exige
`id`, `kind` válido, `url` http(s), `license` y `tech[]`.

### `shared/versions.yaml`

Generado por `versions sync`; no se editan los canales a mano.

```yaml
verified_at: "2026-12-10"          # cuándo se comprobó la política
policy_last_updated: "2026-12-08"  # "Last updated" de la página oficial
policy_url: https://dotnet.microsoft.com/platform/support/policy/dotnet-core
current: "11.0"
lts: "10.0"
channels:
  - version: "10.0"
    release: LTS
    status: supported             # supported | eol
    eol: "2028-11-14"
```

### `shared/source-lock.json`

Commit fijado por cada fuente ingerida. Lo escribe `ingest`; lo lee `digest`.

```json
{
  "sources": {
    "core-release-notes": {
      "commit": "3e3ae8f925f839e60c74295b871de8b95b5b5baf",
      "branch": "main",
      "url": "https://github.com/dotnet/core",
      "fetchedAt": "2026-12-09T02:28:54.484Z"
    }
  }
}
```

`fetchedAt` solo cambia cuando cambia el commit (evita PRs de drift falsos).

### `shared/metrics-baseline.json`

Umbrales del gate de regresión que aplica `report --check`.

```json
{
  "version": 1,
  "thresholds": {
    "validate.errors": { "max": 0 },
    "validate.warnings": { "max": 0 },
    "eval.routing_accuracy": { "min": 0.7 },
    "eval.golden_failures": { "max": 0 },
    "trace.unmatched_sources": { "max": 0 }
  }
}
```

`max` es cota superior, `min` inferior. Las métricas se leen de
`reports/metrics/{validate,eval,trace}.json`; `eval.golden_failures` es
`golden_cases - golden_passed`.

### `reports/metrics/history.jsonl`

Append-only: una línea JSON por ejecución de comando (la escribe
`metrics.save()` en cada run).

```json
{"ts":"2026-12-11T10:00:00.000Z","command":"validate","runId":"20261211T100000-abc12345","gauges":{"errors":0,"warnings":0},"counters":{},"timings":{"command":{"count":1,"totalMs":842,"maxMs":842}}}
```

Retención al leer: 100 registros por comando y 90 días. La compactación es
explícita (`report --compact-history`).

### `.cache/index.json`

Lo escribe `build`:

```json
{
  "generatedAt": "2026-12-11T10:00:00.000Z",
  "sources": {
    "dotnet-docs": { "files": 120, "candidates": 130, "tech": ["dotnet-core"], "publicUrl": "https://learn.microsoft.com/dotnet/" }
  },
  "duplicates": [{ "source": "dotnet-docs", "path": "docs/core/x.md", "duplicate_of": "docs/core/y.md" }],
  "totals": { "files": 120, "bytes": 524288, "filtered": 4, "duplicates": 6 }
}
```

### `.cache/graph.json`

Lo escribe `build` con los links locales entre documentos normalizados:

```json
{
  "generatedAt": "2026-12-11T10:00:00.000Z",
  "nodes": ["aspnetcore-docs/aspnetcore/signalr/hubs.md"],
  "edges": [{ "from": "a.md", "to": "b.md", "target": "b.md", "resolved": true }],
  "broken": [{ "from": "a.md", "target": "missing.md" }]
}
```

### Evals: routing, golden QA y agente

`evals/routing.yaml`:

```yaml
min_accuracy: 0.7
cases:
  - prompt: "EF Core query is slow with N+1 and I need AsNoTracking advice"
    expect: dotnet-efcore
```

`evals/golden-qa/<skill>.yaml`:

```yaml
cases:
  - skill: dotnet-core
    question: How do I avoid deadlocks when mixing sync and async code?
    must_include: [".Result", "async void", "ConfigureAwait(false)"]
    sources:
      - https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/
```

`evals/agent/<tema>.yaml` (ver [AGENT-EVALS](AGENT-EVALS.md)):

```yaml
cases:
  - id: unique-id                 # por defecto <archivo>-<n>
    harness: any                  # any | opencode | claude | codex
    expect_skill: dotnet-core     # opcional: exige la línea SKILLS_LOADED
    prompt: >-
      La petición del usuario, con cualquier premisa falsa a propósito.
    must_include: ["IOptionsMonitor", "singleton"]
    must_not_include: ["your registration is correct"]
```

### `.dotnet-super-skills.json`

Hay dos manifiestos con ese nombre:

- El de `install.sh` (v2), en cada raíz gestionada por harness:

  ```json
  {
    "tool": "dotnet-super-skills",
    "version": 2,
    "base": ".",
    "files": ["skills/dotnet-core/SKILL.md"],
    "userFiles": ["GEMINI.md"]
  }
  ```

  `files` se borran en `uninstall`; `userFiles` preexistían y nunca se borran.
  Un manifiesto ausente hace que `uninstall` no haga nada en esa raíz.

- El del launcher npm (`scripts/dotnet-super-skills.mjs`), en los directorios
  de skills compartidos:

  ```json
  { "package": "dotnet-super-skills", "version": 1, "entries": ["dotnet-core"] }
  ```

  `entries` es lo que este paquete instaló: `uninstall` solo borra eso y
  rechaza entradas absolutas o con `..`.

## Artefactos generados

Todo esto está gitignored (`.gitignore`): nunca se commitea.

| Ruta | Lo produce | Contenido |
| --- | --- | --- |
| `.cache/` | `ingest`, `build`, `adapters`, `mcp/build-index.mjs` | `src/` (clones), `raw/<source>/` (docs crudos), `normalized/<source>/` (markdown normalizado), `sources/<id>.json` (sha256 por archivo), `index.json`, `graph.json`, `search-index.json`, `adapters.lock` |
| `reports/` | todos los comandos (`metrics`/`traces`), `report`, `eval`, `audit`, `validate`, `agent-eval`, `digest`, `tools/dashboard.mjs` | `health.md`, `digest.md`, `evals.json`, `dashboard.html`, `latest/{validate,audit,agent-eval,baseline-check}.json`, `metrics/<command>.json` + `history.jsonl`, `traces/<runId>-<command>.jsonl` |
| `adapters/` | `adapters` | un árbol por harness (12): reglas/entradas nativas + `skills/` completo |
| `dist/` | `tools/package.mjs`, `npm pack` | bundle offline `dotnet-super-skills-offline-<version>.tar.gz`, `SHA256SUMS` (+ `.asc` si hay GPG), SBOM y `.tgz` de npm |
| `node_modules/`, `coverage/` | npm / cobertura | dependencias y cobertura de tests |

## Exit codes

Convención del repo:

| Código | Significado | Ejemplos |
| --- | --- | --- |
| `0` | ok | comando correcto, warnings de `validate`, `agent-eval` con casos saltados, `report` sin `--check` |
| `1` | hallazgos o fallo | errores de `validate`/`eval`, `trace --verify` sin mapear, `audit` con problemas, `report --check` con violaciones, `versions --check` con cambios, `agent-eval` con un caso fallido, cualquier excepción de un comando (flag inválido, archivo ausente, git caído), `pipeline` con un paso fallido |
| `2` | uso | comando desconocido del CLI (`tools/cli.mjs`); el launcher npm también usa 2 para comandos u opciones desconocidos |

Matices verificados:

- Un warning nunca cambia el exit code (`validate` sale 0 con warnings).
- Un harness ausente en `agent-eval` es skip (0), no fallo; un harness
  desconocido es error (1).
- `pipeline` resume cualquier fallo de un paso en 1, aunque el hijo haya salido
  con 2.
- `help`/sin argumentos es 0.

## Recetas

Cinco combinaciones reales:

```bash
# 1. Gates principales de CI (validate.yml corre además adapters, report --check y dashboard)
node tools/cli.mjs validate --today 2026-12-31
node tools/cli.mjs eval
node tools/cli.mjs trace --verify
node tools/cli.mjs audit

# 2. Pipeline reducido mientras iteras contenido
node tools/cli.mjs pipeline --steps build,validate,eval,trace

# 3. Refrescar una fuente y filtrarla por versión objetivo
node tools/cli.mjs ingest --source aspnetcore-docs --max-files 50
node tools/cli.mjs build --version 10.0

# 4. Destilar una sección de un doc normalizado (paths desde .cache/index.json)
node tools/cli.mjs excerpt --source <source-id> --path <rel> \
  --section "<H2 del documento>" --out /tmp/excerpt.md

# 5. Cerrar el bucle de gaps y ver el estado semanal
node tools/cli.mjs gaps add "Async streams: missing cancellation notes" --skill dotnet-core
node tools/cli.mjs gaps list
node tools/cli.mjs gaps close 1
node tools/cli.mjs digest --since "30 days ago"
```
