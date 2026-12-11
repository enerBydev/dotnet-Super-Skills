# 0002 - Runner LLM opcional para evals

- Estado: aceptado · Fecha: 2026-12-11
- Relacionado: A6 (evals deterministas por defecto) en [DECISIONS.md](../DECISIONS.md), [AGENT-EVALS.md](../AGENT-EVALS.md)

## Contexto

El pipeline necesita medir dos cosas distintas:

1. **Contenido**: ¿las descripciones de las skills enrutan bien? ¿las
   referencias contienen los hechos que una respuesta correcta exige?
2. **Comportamiento**: ¿un agente real, con estas skills instaladas, responde
   bien (sin dar la razón a una premisa falsa, en español, sin inventar)?

La primera se mide sin modelo y debe ser un gate de CI. La segunda cuesta
dinero y depende de credenciales, así que no puede ser obligatoria.

## Decisión

Dos runners, uno por capa, nunca mezclados en el gate por defecto:

- **Proxy léxico determinista** (`tools/lib/router.mjs`): el default de
  `node tools/cli.mjs eval`. Mide el vocabulario compartido entre prompt y
  `description`, más la cobertura de golden QA. Sin red, sin credenciales.
- **Runner LLM opcional sobre el mismo dataset**
  (`tools/lib/llm-runner.mjs`): si existe `EVAL_RUNNER` (o `--runner`), cada
  caso envía `{prompt, skills[]}` como JSON por stdin al comando y espera el id
  de la skill elegida como última línea de stdout. Así un modelo real sustituye
  al proxy sin añadir ninguna dependencia al repo (el comando lo pone el usuario).
  El gauge `routing_llm_runner` (1/0) deja constancia del modo usado.
- **Harnesses de agente reales** (`agent-eval`, opt-in): casos de
  `evals/agent/*.yaml` que se corren en un sandbox con las skills instaladas
  vía `install.sh`, en `opencode`, `claude` o `codex`
  (`tools/lib/agent-runner.mjs`). La invocación no se asume: se descubre con el
  `--help` de cada CLI. Un harness ausente es un **skip**, no un fallo; un
  harness desconocido sí es error. `--max-cases` (3 por defecto) y `--timeout`
  (180 s) acotan el coste.
- **Harness falso en tests**: `test/fixtures/fake-agent-harness.mjs` imita
  `--help`, subcomandos y descubrimiento de flags, así que `npm test` ejercita
  el runner end to end sin invocar ningún CLI real ni gastar dinero.

## Consecuencias

- El pipeline y `npm test` siguen siendo deterministas y gratis: nunca llaman a
  un modelo.
- `agent-eval` no está en CI por defecto: cada caso es un turno completo de
  agente con el modelo y la cuenta del harness (coste real) y requiere
  credenciales (login del harness o API key). Cablearlo a CI exige presupuesto y
  un secret; hasta entonces lo corre el mantenedor a mano.
- El scoring de `agent-eval` es determinista (substring de `must_include`,
  ausencia de `must_not_include`, línea `SKILLS_LOADED:`), pero la respuesta del
  modelo no: un caso puede pasar en una ejecución y fallar en otra. Se lee como
  señal en varias ejecuciones, no como un bit.
- El proxy léxico mide vocabulario, no calidad de respuesta: puede puntuar alto
  una descripción que enruta bien por palabras y no por intención. El runner LLM
  cubre ese hueco cuando se quiere una señal más fiel.
- Reporte en `reports/latest/agent-eval.json` (gitignored) y gauges
  `agent_cases`, `agent_passed`, `agent_skipped`.

## Alternativas consideradas

- **Meter el runner LLM en CI**: descartado por coste por push/PR y porque exige
  un secret con presupuesto; se puede añadir como job manual más adelante.
- **Un SDK de LLM como dependencia**: rompe la restricción de cero
  dependencias y ata el repo a un proveedor; el contrato stdin/stdout deja que
  el usuario elija comando y modelo.
- **Solo proxy léxico**: barato, pero no mide comportamiento ni idioma; los
  casos de agente existen justamente por eso.
- **Solo agent-eval**: caro y no determinista como único gate; no protege el
  contenido en cada PR.
