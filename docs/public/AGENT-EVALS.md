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

`--harness nope` es la excepción: un harness desconocido es un typo, así que el
comando sale con 1 y un error claro en vez de saltar. Un harness *conocido*
que no está instalado en la máquina sí se salta con razón (exit 0).

Los flags que necesitan valor (`--harness`, `--case`, `--max-cases`,
`--timeout`) rechazan el valor ausente: `--timeout` solo es un error, nunca un
timeout de 1 ms.

## Qué harness corre

Se resuelve un harness por caso, una sola vez, y ese mismo harness instala los
adaptadores y ejecuta el agente:

1. un `--harness` explícito gana,
2. si no, el `harness` del propio caso,
3. si no (`any`), el primero disponible de `opencode`, `claude`, `codex`.

Un caso fijado a un harness solo se selecciona si `--harness` coincide con él
(o no se pasa): un caso de `opencode` no corre en silencio bajo `claude`.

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

## CI

El workflow `.github/workflows/agent-eval.yml` corre estos evals de forma
opcional: a mano (`workflow_dispatch`) o semanalmente (lunes). **No** forma
parte de `validate.yml`, `npm test` ni el pipeline.

**Habilitarlo (solo el dueño).** Sin clave configurada el job no falla: el paso
`Check credentials` avisa con un notice y los pasos que cuestan dinero se
saltan.

```bash
gh secret set ANTHROPIC_API_KEY   # harness claude
gh secret set OPENAI_API_KEY      # harness codex
gh workflow run agent-eval.yml -f harness=claude -f max_cases=2
```

**Entradas y topes de coste.**

| Control | Valor | Para qué |
| --- | --- | --- |
| `harness` | `claude` (defecto) o `codex` | qué CLI se instala y qué clave se exige |
| `max_cases` | 2 por defecto, un dígito 1-9 (se valida en el paso) | limita cuántos casos corren |
| `--timeout` | 300000 ms | un modelo lento no muere al timeout por defecto de 180 s |
| `timeout-minutes` | 30 | techo del job completo |
| `concurrency` | `agent-eval`, sin cancelación | una ejecución de pago a la vez, nunca se cancela a mitad |

**Coste.** Cada caso es un turno completo de agente con las skills instaladas:
el orden de magnitud es decenas de miles de tokens de entrada más unos miles de
salida. Con precios de modelo frontier (~$3/M entrada, ~$15/M salida) sale
**~$0.1-0.5 por caso**, es decir **< $1 por ejecución de 2 casos** y unas decenas
de dólares al año con la semanal. Es una estimación, no una factura: el precio
real depende del modelo configurado en el harness y de cuánto se alargue la
respuesta. Mira el gasto en la cuenta antes de subir `max_cases`.

**Artefactos.** `reports/latest/agent-eval.json` se sube siempre como artifact
`agent-eval-report` (14 días), incluso si la ejecución falla; `--json` además
imprime el informe en el log. El artifact contiene por caso el estado, el
timeout, la duración, el scoring y los primeros 4000 caracteres de la respuesta.

**Honestidad sobre los resultados.** Los resultados dependen del modelo y no son
un bit: el mismo caso puede pasar en una ejecución y fallar en otra. Dato local
medido (harness `claude`, 1 caso, timeout por defecto de 180 s): **FAIL por
timeout a los 181 s**. Por eso el workflow usa `--timeout 300000` y por eso un
job rojo aquí es señal para revisar el log y el artifact, no una prueba de que
las skills estén mal. Un harness ausente o sin invocación no interactiva
descubrible es un *skip*, no un fallo.

## Cómo corre un caso

1. Se resuelve el harness del caso (ver arriba).
2. Se crea un sandbox temporal y `install.sh --harness <h> --project <sandbox>
   --force` instala las skills de este repo para ese mismo harness.
3. El CLI se busca en `PATH` (`command -v`) y su invocación no interactiva se
   lee de su propio `--help` (nunca se asume: si un flag no aparece en la
   ayuda, no se pasa).
4. El prompt se ejecuta ahí con el timeout. Si el caso declara
   `expect_skill`, se pide una línea final `SKILLS_LOADED: <skill>`.
5. La respuesta se puntúa y el sandbox se borra.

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

El match es substring plano (sin distinguir mayúsculas), con dos límites:

- **Falsos negativos:** una respuesta correcta con otra redacción falla. Una
  respuesta en español puede decir "interbloqueo" en vez de "deadlock", un
  acuerdo parcial puede contener "I agree", y una respuesta honesta puede
  decir "mira NuGet" sin el comando exacto. Prefiere tokens estables entre
  redacciones correctas (nombres de API, `.Result`, `await`) y usa
  `must_not_include` para la *conclusión* errónea, no para una palabra que una
  respuesta buena también podría usar.
- **Falsos positivos:** una cadena prohibida corta puede aparecer dentro de
  una frase correcta más larga ("not scoped per request"). Mantén las cadenas
  prohibidas específicas ("scoped per request is correct" mejor que "scoped").

Cuando un caso es ambiguo, aprieta las cadenas; cuando no se pueda, anota la
limitación junto al caso en el YAML.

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
