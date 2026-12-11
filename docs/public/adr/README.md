# Architecture Decision Records

Registro corto y fechado de las decisiones que cambian el rumbo del proyecto.
Un ADR explica **por qué** se eligió algo, qué se pierde y qué se descartó; no
repite el cómo (eso vive en ARCHITECTURE.md y en el código).

Los ADR se escriben en español como el resto de `docs/public/`; el contenido de
las skills sigue su propia política de idioma (ver
[0004](0004-bilingual-documentation.md)).

## Formato (MADR-lite)

Archivo `NNNN-slug.md`:

```markdown
# NNNN - Decisión en una línea

- Estado: propuesto | aceptado | reemplazado · Fecha: YYYY-MM-DD
- Relacionado: enlaces o ADR previos (opcional)

## Contexto
Qué problema hay y qué restricciones reales lo rodean.

## Decisión
Qué se decide, en afirmativo y con el detalle que un lector futuro necesita.

## Consecuencias
Qué se gana, qué se pierde y qué mantenimiento genera.

## Alternativas consideradas
Qué se descartó y por qué.
```

Corto: si no cabe en una pantalla, probablemente es arquitectura, no una
decisión.

## Estados

| Estado | Significado |
| --- | --- |
| `propuesto` | Escrito y en revisión; aún no se ha ratificado. |
| `aceptado` | Decidido e implementado, o en implementación. |
| `reemplazado` | Sustituido por un ADR posterior; no se borra ni se reescribe: se enlaza el sucesor. |

Un ADR aceptado no se edita para cambiar la decisión: se escribe uno nuevo que
lo reemplaza (el viejo solo actualiza su estado y el enlace).

## Numeración

- Cuatro dígitos, secuencial (`0001`, `0002`...), en el orden en que se aceptan.
- Un número no se reutiliza ni se renombra aunque el ADR se reemplace.
- Añadir un ADR = crear el archivo y añadir su fila al índice (y a
  `FILE-MANIFEST.md`; `audit` falla si no).

## Relación con DECISIONS.md

[DECISIONS.md](../DECISIONS.md) mantiene el resumen histórico A1-A8 con una
línea por decisión. Los ADR son la versión larga de las decisiones nuevas: no
duplican la numeración A<n> y un ADR puede citar un A<n>.

## Índice

| ADR | Decisión | Estado |
| --- | --- | --- |
| [0001](0001-mcp-search-server.md) | Servidor MCP de búsqueda BM25 por stdio, sin embeddings ni vector DB | aceptado |
| [0002](0002-llm-eval-runner.md) | Runner LLM opcional para evals; harnesses reales con coste y credenciales, falso en tests | aceptado |
| [0003](0003-npm-and-marketplace-publishing.md) | Distribución npm + marketplace de Claude Code + bundle offline; tag guard y tareas del dueño | aceptado |
| [0004](0004-bilingual-documentation.md) | Inglés canónico para agentes, espejo en español de los puntos de entrada, referencias en inglés | propuesto |
