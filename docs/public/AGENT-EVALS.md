# Agent evals (dependen del modelo)

Los evals deterministas (`node tools/cli.mjs eval`) demuestran que el
*contenido* está: vocabulario de routing y hechos de golden QA. Los agent evals
demuestran el *comportamiento*: se le da un prompt a un CLI de agente real, con
estas skills instaladas, y se puntúa la respuesta. Son opt-in porque cuestan
dinero y necesitan credenciales.

## Ejecutar

```bash
node tools/cli.mjs agent-eval                       # primeros 3 casos, cualquier harness
node tools/cli.mjs agent-eval --harness claude      # fuerza un harness
node tools/cli.mjs agent-eval --case deadlock-spanish --max-cases 1
node tools/cli.mjs agent-eval --max-cases 9 --timeout 300000 --json
```

| Flag | Defecto | Significado |
| --- | --- | --- |
| `--harness` | any | `opencode`, `claude` o `codex` |
| `--case` | - | un id de caso de `evals/agent/*.yaml` |
| `--max-cases` | 3 | control de coste: solo corren los primeros N casos seleccionados |
| `--timeout` | 180000 | timeout por caso en ms |
| `--json` | - | imprime también el informe completo por stdout |

El informe se escribe en `reports/latest/agent-eval.json` (gitignored) y la
ejecución registra los gauges `agent_cases`, `agent_passed` y `agent_skipped`
en `reports/metrics/agent-eval.json`. El exit code es 1 solo si falla un caso
que llegó a correr; los casos saltados nunca hacen fallar la ejecución.

## Coste y credenciales

- Cada caso es un turno completo de agente: usa el modelo y la cuenta
  configurados en el harness y **cuesta dinero real**. Mantén `--max-cases`
  bajo salvo que sepas lo que haces.
- Las credenciales las pone el harness (`opencode auth`, login de `claude` o
  `ANTHROPIC_API_KEY`, `codex login`). Este comando nunca lee ni guarda claves.
- El agente corre en un sandbox temporal con las skills instaladas y solo
  recibe el prompt. No lo corras desatendido con un harness que auto-aprueba
  comandos arbitrarios en una máquina que te importa.
- Nunca lo metas en CI sin presupuesto y credencial almacenada: por eso no está
  en el pipeline ni en `npm test`.

## Cómo corre un caso

1. Se crea un sandbox temporal y `install.sh --harness <h> --project <sandbox>
   --force` instala las skills de este repo para ese harness.
2. El CLI del harness se busca en `PATH` (`command -v`) y su invocación no
   interactiva se lee de su propio `--help` (nunca se asume: si un flag no
   aparece en la ayuda, no se pasa).
3. El prompt se ejecuta ahí con el timeout. Si el caso declara
   `expect_skill`, se pide una línea final `SKILLS_LOADED: <skill>`.
4. La respuesta se puntúa y el sandbox se borra.

Un harness ausente, o cuyo `--help` falla, es un **skip** con una razón: la
suite funciona en una máquina sin ningún CLI de agente.

## Puntuación (determinista)

Un caso pasa cuando el CLI salió con 0 y:

- cada `must_include` aparece en la respuesta (sin distinguir mayúsculas),
- ningún `must_not_include` aparece,
- si hay `expect_skill`, la línea `SKILLS_LOADED:` lo nombra (una línea
  ausente falla: el modelo no demostró qué skill usó).

El scoring es determinista; la *respuesta* no. Los modelos son
nondeterministas, así que un caso puede pasar en una ejecución y fallar en
otra, y otro modelo puede puntuar distinto. Lee los resultados como señal
sobre varias ejecuciones, no como un bit.

## Añadir un caso

Añádelo a `evals/agent/<tema>.yaml`:

```yaml
cases:
  - id: unique-id
    harness: any                  # any | opencode | claude | codex
    expect_skill: dotnet-core     # opcional
    prompt: >-
      La petición del usuario, incluyendo a propósito cualquier premisa falsa.
    must_include: ["IOptionsMonitor", "singleton"]
    must_not_include: ["your registration is correct"]
```

Reglas:

- `must_include` debe ser lo que una respuesta *correcta* tiene que decir (la
  corrección, la API buena, el lifetime bueno), no la redacción exacta que tú
  inventaste.
- `must_not_include` captura el fallo que estás probando: darle la razón a una
  premisa falsa, inventar una versión, decir que un límite es ilimitado.
- Prompts realistas y autocontenidos: el agente no tiene historial de
  conversación.
- Valida el dataset sin gastar dinero: `loadAgentCases` y `scoreAgentAnswer`
  están testeados en `test/agent-eval.test.mjs` con un harness falso.

## Qué es determinista y qué depende del modelo

| Parte | Determinista | Depende del modelo |
| --- | --- | --- |
| Parsing del dataset, sandbox, instalación, scoring | sí | - |
| Texto de la respuesta, elección de skill, pass/fail | - | sí |
| `npm test`, `eval`, `pipeline` | sí (no se llama a ningún modelo) | - |

`test/agent-eval.test.mjs` prueba el runner end to end con
`test/fixtures/fake-agent-harness.mjs` (un CLI falso que imita `--help`,
subcomandos y descubrimiento de flags): `npm test` nunca invoca los CLIs
reales.
