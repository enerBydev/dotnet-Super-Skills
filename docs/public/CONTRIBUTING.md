# Contribuir

## Requisitos

Node.js >= 20 y git. No hay `npm install`: el tooling usa solo la stdlib.

`docs/internal` es un submódulo privado: el clon público se hace **sin**
`--recurse-submodules`, y cada mantenedor inicializa el submódulo aparte
(`git submodule update --init docs/internal`, requiere acceso al repo privado).

```bash
npm test
node tools/cli.mjs pipeline
```

## Añadir una fuente de conocimiento

1. Añade la entrada en `shared/sources.yaml` con `id`, `kind`, `url`,
   `public_url`, `tech`, `license` y `ingest`.
2. `node tools/cli.mjs validate`.
3. Si tiene `ingest: true`, prueba:
   `node tools/cli.mjs ingest --source <id> --max-files 20`.

`public_url` es obligatorio para que `trace --verify` pueda mapear las citas.

## Añadir una skill

1. Crea `skills/dotnet-<tema>/SKILL.md` con frontmatter `name`, `description`
   (triggers EN/ES) y `metadata`.
2. Añade su fila al router `skills/dotnet/SKILL.md` (validate falla si falta).
3. Crea `references/` solo si hay material destilado real: nada de stubs.
4. Añade casos a `evals/routing.yaml` y golden QA en `evals/golden-qa/`.
5. `node tools/cli.mjs pipeline`.

## Escribir una referencia

```markdown
---
title: Tema
skill: dotnet-x
tech: [x]
versions: ["10.0", "11.0"]
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/...   # debe empezar por un public_url registrado
license: CC-BY-4.0
---

# Tema

> Destilado de la documentación oficial con atribución (CC BY 4.0).

...contenido accionable, tablas, pitfalls, código...

## Sources

- Microsoft Learn: [Página](https://learn.microsoft.com/...)
```

Reglas: hechos versionados ("desde .NET 9"), sin volcar páginas enteras, sin
`TODO`, y cada afirmación no obvia apuntando a una fuente.

## Editar el pipeline

- Lógica reutilizable en `tools/lib/`, comandos en `tools/commands/`.
- Todo comando recibe `{ root, args, log, metrics }`.
- Añade un test en `test/*.test.mjs` que ejercite el caso (éxito y fallo).
- Si añades o borras un archivo, actualiza `docs/public/FILE-MANIFEST.md`
  (`audit` falla si no coinciden).

## Checklist de PR

- [ ] `npm test` verde.
- [ ] `node tools/cli.mjs validate` sin errores.
- [ ] `node tools/cli.mjs eval` >= 0.7 y golden 100%.
- [ ] `node tools/cli.mjs audit` PASS.
- [ ] Sin artefactos generados commiteados (`.cache/`, `reports/`, `adapters/`).
- [ ] Documentación actualizada si cambia el comportamiento.
