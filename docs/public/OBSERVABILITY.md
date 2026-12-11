# Observabilidad: Monitorear, Medir, Trazar, Observar, Testear

Cada pilar es un comando con artefactos, no una intención.

| Pilar | Pregunta | Comando | Artefacto |
| --- | --- | --- | --- |
| **Testear** | ¿Funciona? | `npm test` | `test/` + exit code |
| **Medir** | ¿Cuánto cuesta y cuánto cubre? | `node tools/cli.mjs report` | `reports/metrics/*.json` |
| **Trazar** | ¿De dónde viene cada dato? | `node tools/cli.mjs trace --verify` | frontmatter + `reports/traces/*.jsonl` |
| **Observar** | ¿Qué está pasando ahora? | `node tools/cli.mjs report` | `reports/health.md` |
| **Monitorear** | ¿Qué se degradó? | `node tools/cli.mjs report --check` + CI | `reports/latest/baseline-check.json` |

## Trazas

Cada ejecución del CLI genera un `runId` (o reutiliza `DOTNET_SKILLS_RUN_ID`) y
escribe JSONL en `reports/traces/<runId>-<command>.jsonl`:

```json
{"ts":"2026-12-08T10:00:00.000Z","runId":"...","command":"validate","level":"info","event":"validate.summary","msg":"0 errors, 5 warnings, 5 skills"}
```

Campos: `ts`, `runId`, `command`, `level` (`debug|info|warn|error`), `event`,
`msg` y datos específicos (`durationMs`, etc.). El nombre del archivo es
determinista por ejecución y comando, y cada `flush` **trunca** el archivo en
lugar de hacer append: repetir un comando con el mismo `runId` no duplica
registros (queda la última ejecución), mientras que comandos distintos con el
mismo `runId` generan archivos separados que se correlacionan por `runId`. Para
conservar histórico de varias ejecuciones, usa `runId` distintos. Las trazas son
efímeras (gitignored) y se suben como artifact en CI.

### Jerarquía: `parentRunId`

El subcomando `pipeline` es dueño de su propia ejecución: crea un `runId`, exporta
`DOTNET_SKILLS_PARENT_RUN_ID=<runId>` a cada paso hijo y escribe
`reports/traces/<runId>-pipeline.jsonl` con un `step.start` y un `step.end`
(exit code y `durationMs`) por paso, más `reports/metrics/pipeline.json`. Cuando
`DOTNET_SKILLS_PARENT_RUN_ID` está definida, **todos** los registros JSONL y el
`summary()` del logger incluyen `parentRunId`, así que la traza de un paso
apunta a la del pipeline que lo lanzó:

```json
{"ts":"...","runId":"step-runId","parentRunId":"pipeline-runId","command":"validate","level":"info","event":"validate.summary"}
```

Sin la variable, el esquema no cambia (no aparece la clave). La cadena se puede
seguir por `runId`/`parentRunId` y el nombre de archivo de cada nivel.

## Métricas

`reports/metrics/<command>.json` agrega contadores, gauges y timings de la
última ejecución de cada comando:

| Métrica | Tipo | Significado |
| --- | --- | --- |
| `tokens.<skill>.total` | gauge | presupuesto estimado de contexto |
| `routing_accuracy` | gauge | proxy de calidad de descripciones |
| `golden_passed` | gauge | preguntas con hechos citados presentes |
| `unmatched_sources` | gauge | URLs sin fuente registrada |
| `errors` / `warnings` | gauge | hallazgos de validate/eval |
| `routing_llm_runner` | gauge | 1 si se usó `EVAL_RUNNER`/`--runner`, 0 para el proxy léxico |
| `stale_references` | gauge | referencias con `last_verified` de más de 90 días (validate) |
| `online_links_checked` | gauge | URLs remotas únicas comprobadas con `validate --online` |
| `online_links_failed` | gauge | URLs remotas caídas en la última comprobación online |
| `stale_sources` | gauge | docs normalizados con `ms_date` de más de 365 días (report) |
| `files_filtered` | gauge | docs excluidos por moniker para la versión objetivo |
| `files_deduplicated` | gauge | docs normalizados idénticos descartados |
| `api_members` | gauge | miembros de API ingestados desde XML doc comments |
| `graph_nodes` / `graph_broken` | gauge | documentos del grafo de links y links locales rotos |
| `command` | timing | duración del comando |

## Umbrales (SLOs del repo)

| Señal | Objetivo |
| --- | --- |
| `validate` errors | 0 |
| Routing proxy | >= 0.7 |
| Golden QA | 100% |
| Procedencia mapeada | 100% |
| `SKILL.md` / referencia / skill | <= 1500 / 6000 / 40000 tokens |
| Referencia verificada | <= 90 días (warning), <= 180 (riesgo) |

`validate` acepta `--today YYYY-MM-DD` para fijar la fecha de referencia del
cálculo de frescura (por defecto, hoy). Con `--online` comprueba además cada
link remoto (fuentes de las referencias y links del cuerpo) con concurrencia
acotada, timeout y un reintento; los fallos son warnings, y con
`--online-strict` pasan a errores. Sin esos flags, `validate` no toca la red.

## Baseline (regression gate)

`shared/metrics-baseline.json` fija los umbrales numéricos. `node tools/cli.mjs report --check` lee `reports/metrics/{validate,eval,trace}.json`, compara cada métrica contra el baseline, escribe `reports/latest/baseline-check.json`, añade la sección **Baseline** a `reports/health.md` y sale con código 1 si algo se viola. Si falta un archivo de métricas también es violación: el pipeline garantiza el orden (`build,validate,eval,trace,adapters,audit,report`) y CI corre `trace --verify` antes de `report --check`.

| Métrica | Umbral | Origen |
| --- | --- | --- |
| `validate.errors` | <= 0 | gauge `errors` de validate |
| `validate.warnings` | <= 0 | gauge `warnings` de validate |
| `eval.routing_accuracy` | >= 0.7 | gauge `routing_accuracy` de eval |
| `eval.golden_failures` | <= 0 | `golden_cases - golden_passed` de eval |
| `trace.unmatched_sources` | <= 0 | gauge `unmatched_sources` de trace |

## Dashboard, retención y alertas

`node tools/dashboard.mjs` condensa los artefactos existentes en
`reports/dashboard.html`: un único archivo autocontenido (CSS inline, sin
JavaScript externo, CDN ni imagen remota) con estas secciones:

| Sección | Fuente |
| --- | --- |
| Status gates | `reports/latest/{validate,audit,baseline-check}.json`, `reports/evals.json`, `reports/metrics/trace.json` |
| Skills | tabla **Measured skills** de `reports/health.md` |
| Baseline | `reports/latest/baseline-check.json` |
| Evals | `reports/evals.json` (routing + golden QA) |
| Fresh sources | sección **Source freshness** de `reports/health.md` + gauges de frescura de `reports/metrics/*.json` |
| Trend | `reports/metrics/history.jsonl` (opcional: si no existe, la sección lo dice) |

Cada artefacto es opcional: lo que falta se pinta como `pending` en vez de
romper el render. `--json` imprime un resumen (ruta, secciones, filas de
tendencia y lo podado) en lugar de escribir por consola.

La misma ejecución aplica retención sobre lo generado (nunca sobre fuentes ni
sobre los artefactos canónicos, que se sobrescriben):

- `--prune-days N` (30 por defecto): antigüedad máxima de `reports/traces/*.jsonl`
  y de los snapshots con marca de tiempo (`reports/<nombre>-YYYYMMDDTHHMMSS.{html,md,json}`).
- `--keep N` (200 por defecto): los N archivos más recientes de trazas nunca se
  podan, aunque superen la ventana.
- `--now <ISO>`: fija el reloj para que la retención sea determinista y testeable.

La antigüedad sale del timestamp del nombre (`<runId>` empieza por
`YYYYMMDDTHHMMSS`), no del mtime, así que el resultado no depende del checkout.

## Alertas de CI

`refresh` termina con un paso que solo corre si algo falló (`if: failure()`):
abre un issue con título `refresh failed: <run url>` y label `ops`. Antes
comprueba si ya hay un issue abierto con exactamente ese título y, si existe,
no crea otro (dedupe por ejecución). El workflow declara `issues: write`.
`validate` genera el dashboard tras el health report y lo sube como artifact
`dashboard-<os>-node<node>` además de `reports/`.

## Serie temporal y Trend

La sección **Trend** de `health.md` cruza el baseline con la serie temporal:
por cada métrica del baseline muestra el último valor, el anterior, el delta
(redondeado a 6 decimales), la dirección (`up`/`down`/`flat`) y el estado
frente al umbral (`OK`/`FAIL`/`MISSING`). Sin histórico, muestra una nota en
lugar de la tabla. El trend es informativo: no altera el veredicto de
`--check`. `reports/metrics/history.jsonl` es append-only; la retención
(100 registros por comando / 90 días) se aplica al leer y la compactación es
explícita con `report --compact-history`.

## Cómo leer `reports/health.md`

1. **Status**: PASS/FAIL por gate (validate, routing, golden, audit).
2. **Baseline**: PASS/FAIL por umbral de regresión y violaciones concretas.
3. **Trend**: último valor, anterior, delta y dirección por métrica, frente al umbral.
4. **Measured skills**: tamaño y frescura por skill.
5. **Technology coverage**: qué fuentes registradas aún no tienen skill.
6. **Traceability**: referencias con fuentes y la más antigua.
7. **Source freshness**: solo si existe `.cache/normalized`; cuenta docs con
   `ms_date` de más de 365 días y lista los más antiguos.
8. **Pillars**: recordatorio de comandos.

## Instrumentar código nuevo

Los comandos reciben `{ log, metrics }`:

```js
log.info('stage.done', { msg: '...', durationMs: 12 });
metrics.inc('files_processed');
metrics.observe('query', 12);
metrics.gauge('skills', 5);
```

`metrics.save()` y `log.flush()` los hace `tools/cli.mjs` al terminar; no los
dupliques en el comando.
