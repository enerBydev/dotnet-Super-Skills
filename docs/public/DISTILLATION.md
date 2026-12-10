# Destilación asistida

Cómo convertir documentación oficial en una referencia de skill con la ayuda de
un agente, sin volcar páginas enteras y sin perder la procedencia.

## Flujo

### 1. Encuentra el material

```bash
node tools/cli.mjs ingest --source dotnet-docs --max-files 20   # baja docs
node tools/cli.mjs build                                       # normaliza
ls .cache/normalized/dotnet-docs/docs/core/                    # qué hay
```

### 2. Recorta la sección útil

`excerpt` imprime un documento normalizado completo o una sola sección H2:

```bash
node tools/cli.mjs excerpt --source dotnet-docs --path docs/core/async/async-await.md
node tools/cli.mjs excerpt --source dotnet-docs --path docs/core/async/async-await.md \
  --section "Avoid blocking calls" --out /tmp/excerpt.md
```

Si la sección no existe, el error lista los H2 disponibles. Un excerpt es
material de trabajo: nunca se commitea.

### 3. Contrasta con la fuente real

El excerpt es una copia normalizada; la verdad está en la URL pública. Abre la
página (frontmatter `source_url` + `repo_path`) y confirma:
- que los hechos siguen ahí y son de la versión que documentas,
- la versión mínima ("desde .NET 9"), no solo la actual,
- que no hay `moniker_range` que excluya tu versión objetivo.

### 4. Escribe la referencia

```markdown
---
title: Async correcto
skill: dotnet-core
tech: [dotnet-core, csharp]
versions: ["10.0", "11.0"]
last_verified: "2026-12-10"
sources:
  - https://learn.microsoft.com/dotnet/core/async/async-await   # empieza por un public_url registrado
license: CC-BY-4.0
---

# Async correcto

> Destilado de la documentación oficial con atribución (CC BY 4.0).

## Qué hacer

- ...

## Pitfalls

- ...

## Sources

- Microsoft Learn: [Async/await](https://learn.microsoft.com/dotnet/core/async/async-await)
```

`source_url` del excerpt es el `public_url` de la fuente: la cita debe
empezar por él para que `trace --verify` la mapee.

### 5. Respeta el presupuesto

| Archivo | Límite | Cómo medirlo |
| --- | --- | --- |
| `SKILL.md` | 1500 tokens | `node tools/cli.mjs validate` |
| Referencia | 6000 tokens | `node tools/cli.mjs validate` |
| Skill total | 40000 tokens | `node tools/cli.mjs validate` |

Los tokens se estiman como caracteres / 4. Si la referencia no entra, split por
tema en dos referencias (dueño único por tema) o recorta a lo accionable.

### 6. Enlaza, revisa y verifica

1. Cita la referencia desde el `SKILL.md` de la skill (validate avisa si no).
2. Añade casos en `evals/routing.yaml` y hechos mínimos en
   `evals/golden-qa/<skill>.yaml`.
3. `node tools/cli.mjs trace --verify` (fuente mapeada y fecha presente).
4. `node tools/cli.mjs validate && node tools/cli.mjs eval`.
5. `npm test` y `node tools/cli.mjs pipeline`.

Registra lo que falte en `gaps.md` en vez de inventarlo:

```bash
node tools/cli.mjs gaps add "Async streams: missing cancellation notes" --skill dotnet-core
node tools/cli.mjs gaps list
node tools/cli.mjs gaps close 1
```

## Checklist de revisión

- [ ] Cada afirmación no obvia apunta a una fuente registrada.
- [ ] Hechos versionados ("desde .NET 9"), sin generalizar a todas las versiones.
- [ ] Sin volcar la página entera, sin `TODO`, sin secciones vacías.
- [ ] `last_verified` es la fecha del contraste, no la del excerpt.
- [ ] `versions` solo declara versiones de `shared/versions.yaml` (validate falla si no).
- [ ] Ejemplos de código ejecutables mentalmente: usings, tipos y nombres reales.
- [ ] La referencia cabe en el presupuesto y está enlazada desde `SKILL.md`.

## Plantillas de prompt

### T1 - Destilar una sección

```text
Eres un ingeniero .NET experto. Destila la documentación oficial en una
referencia accionable para agentes de IA.

Material: <pega el excerpt de `node tools/cli.mjs excerpt --source <id> --path <rel> --section "<H2>">>
Fuente pública: <URL de la fuente real>
Skill destino: <dotnet-x>; versiones objetivo: <10.0, 11.0>; presupuesto: <6000> tokens.

Reglas:
- Hechos versionados ("desde .NET 9"), no generalices.
- Tablas y código mínimo cuando aclaren más que la prosa.
- Sin inventar API, paquetes ni comportamiento; si falta algo, escribe "no documentado" y añade un gap.
- Cita la fuente al final (## Sources) con la URL pública.

Devuelve: front matter (title, skill, tech, versions, last_verified, sources, license),
cuerpo con secciones accionables y una lista de "gaps detectados" con mensaje y skill.
```

### T2 - Revisar una referencia existente

```text
Revisa esta referencia de skill como un senior .NET reviewer.

Archivo: <skills/dotnet-x/references/y.md> (pega el contenido)
Fuente oficial: <URL>

Comprueba:
1. Corrección técnica contra la fuente (versiones, nombres de API, defaults).
2. Afirmaciones sin cita o con cita que no empieza por un public_url registrado.
3. Presupuesto (<= 6000 tokens estimados como caracteres / 4) y claridad accionable.
4. Pitfalls que faltan en la sección material.

Devuelve: hallazgos por severidad (error / warning / nit) con línea y corrección
concreta, y un veredicto (PUBLICAR / CORREGIR).
```

### T3 - Convertir un gap en trabajo

```text
Tengo este gap de conocimiento registrado en gaps.md:

<pega la entrada: "- [ ] (YYYY-MM-DD) [dotnet-x] mensaje">

Planifica cerrarlo:
1. Qué sección de qué fuente lo cubre (busca en .cache/normalized o en la URL oficial).
2. El excerpt exacto a leer (`node tools/cli.mjs excerpt --source <id> --path <rel> --section "<H2>"`).
3. Qué referencia de qué skill lo recibe y si cabe en presupuesto.
4. Los casos de eval (routing + golden QA) que prueban que quedó cubierto.
5. Cómo verificar (comandos) y qué escribir en la entrada al cerrarla.

No inventes hechos: si la fuente no lo cubre, dilo y propone dónde buscarlo.
```
