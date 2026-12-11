# Arquitectura

## Propósito

Un paquete de conocimiento .NET portable y auto-actualizable para agentes de
IA, más el pipeline que lo mantiene verificable.

## Invariantes

1. **Una fuente, muchos adaptadores.** `skills/` es canónico; `adapters/` es
   output generado y gitignored.
2. **Dueño único por tema.** Cada tema pertenece a una sola skill; el router
   resuelve el resto.
3. **Procedencia obligatoria.** Toda referencia cita URLs de fuentes
   registradas y lleva fecha de verificación.
4. **Cero dependencias de runtime.** Node.js >= 20 stdlib.
5. **Verificación ejecutable.** Los cinco pilares son comandos y artefactos.
6. **Artefactos generados fuera de git.** Solo se versiona la entrada y el lock
   de fuentes.

## Capas

```
┌──────────────────────────────────────────────────────────────┐
│  Contenido            skills/ ── shared/ ── evals/            │
├──────────────────────────────────────────────────────────────┤
│  Tooling (Node)       tools/lib ── tools/commands ── cli.mjs  │
├──────────────────────────────────────────────────────────────┤
│  Verificación         test/ + reports/ + docs/public/         │
├──────────────────────────────────────────────────────────────┤
│  Distribución         adapters/ (12 harnesses) + install.sh   │
│                       (install / upgrade / uninstall)          │
├──────────────────────────────────────────────────────────────┤
│  Procedencia          .cache/raw ← repos de docs de Microsoft │
│                       shared/source-lock.json                 │
└──────────────────────────────────────────────────────────────┘
```

## Flujo de datos

```
GitHub docs repos ──ingest──> .cache/raw/<source>/*.md
                                     │
                                  build (resuelve includes,
                                  monikers, frontmatter)
                                     ▼
                          .cache/normalized + index.json
                                     │
                          destilación curada (humano/LLM)
                                     ▼
                    skills/<name>/references/*.md + SKILL.md
                                     │
              ┌──────────────────────┼──────────────────────┐
              ▼                      ▼                      ▼
         validate/eval          adapters → adapters/      trace/report
         (CI gates)             install.sh → harnesses    (reports/)
```

## Modelo de skills

- **Router** (`skills/dotnet`): fija versión y contexto, decide qué dominio cargar.
- **Dominio** (`dotnet-core`, `dotnet-aspnetcore`, `dotnet-efcore`,
  `dotnet-testing`, y futuras): `SKILL.md` corto + `references/` que se cargan
  solo cuando la tarea lo pide.
- **Carga progresiva**: la `description` es el router real; el cuerpo entra en
  contexto solo cuando el harness la selecciona.

Presupuestos: `SKILL.md` <= 1500 tokens, referencia <= 6000, skill total
<= 40000 (estimados como caracteres / 4).

## Contratos de datos

`SKILL.md`:

```yaml
name: dotnet-efcore            # obligatorio, igual al directorio
description: >                # obligatorio, triggers EN/ES
  ...
metadata:
  tech: [efcore]
  versions: ["10.0", "11.0"]
  last_synced: "2026-12-08"
  license: CC-BY-4.0
```

Referencia (`references/*.md`): `title`, `skill`, `tech`, `versions`,
`last_verified`, `sources[]`, `license`.

Fuente (`shared/sources.yaml`): `id`, `title`, `kind`, `url`, `public_url`,
`tech[]`, `license`, `cadence`, `ingest`.

## Tooling

| Comando | Entrada | Salida | Lo consume |
| --- | --- | --- | --- |
| `ingest` | sources.yaml + repos | `.cache/raw`, `source-lock.json` | build, CI refresh |
| `build` | `.cache/raw` (+ `--api-xml <dir>`) | `.cache/normalized`, `index.json`, `graph.json` | destilación |
| `adapters` | `skills/` | `adapters/<harness>/` | install.sh, release |
| `validate` | sources, versions, skills | `reports/latest/validate.json` | CI, report |
| `eval` | evals + skills | `reports/evals.json` | CI, report |
| `trace` | referencias + sources | stdout/JSON de procedencia | auditoría |
| `audit` | FILE-MANIFEST.md + repo | `reports/latest/audit.json` | CI |
| `report` | métricas + latest | `reports/health.md` | observabilidad |
| `pipeline` | todos | ejecución secuencial | CI, local |

## Harnesses

El core es Markdown + YAML + carga progresiva. Cada adaptador solo cambia el
frontmatter y el layout. La tabla completa (rutas de proyecto y globales,
formato, fuente oficial y notas) vive en
[HARNESSES.md](HARNESSES.md); el resumen:

| Harness | Formato | Layout |
| --- | --- | --- |
| OpenCode | `SKILL.md` con `id/name/description` | `skills/<name>/` |
| Claude Code | `SKILL.md` con `name/description` | `skills/<name>/` |
| Codex | `AGENTS.md` + árbol de referencia | `dotnet-skills/<name>/` |
| Cursor | rules `.mdc` + árbol de referencia | `rules/` + `dotnet-skills/` |
| Cline | rules `.md` + skills | `rules/` + `skills/` |
| Roo Code | rules `.md` + skills | `rules/` + `skills/` |
| Continue | rules `.md` (frontmatter `name`) + skills | `rules/` + `skills/` |
| Windsurf | rules `.md` (`trigger`) + `AGENTS.md` + skills | `rules/` + `skills/` |
| GitHub Copilot | `*.instructions.md` (`applyTo`) + skills | `instructions/` + `skills/` |
| Gemini CLI | `GEMINI.md` (raíz y subdirectorio) + skills | `GEMINI.md` + `skills/` |
| Aider | `CONVENTIONS.md` + `.aider.conf.yml` (`read:`) | `dotnet-skills/` |
| JetBrains AI Assistant | rules `.md` + skills | `rules/` + `skills/` |

## Límites conocidos

- La destilación no es automática: el pipeline detecta drift y prepara material,
  pero la revisión es humana (o de un agente con eval como gate).
- El proxy de routing es léxico, no un LLM: mide vocabulario de descripciones.
- La referencia de API (XML comments) se ingesta con `build --api-xml <dir>`:
  el XML sale de una ref assembly compilada (`dotnet build` con
  `GenerateDocumentationFile=true`) o de un paquete NuGet (`lib/<tfm>/*.xml`),
  nunca del sitio renderizado. Genera `.cache/normalized/api/<assembly>/`.
