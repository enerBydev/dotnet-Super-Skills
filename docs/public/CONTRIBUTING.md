# Contribuir

## Requisitos

Node.js >= 20 y git. No hay `npm install`: el tooling usa solo la stdlib.

La CI nativa de Windows solo cubre el tooling Node (pipeline, tests de
librerías y documentos): `install.sh` es un script POSIX de bash, así que sus
tests (y los del launcher que lo invoca) se saltan explícitamente en `win32`.
En Windows el soporte es vía WSL o Git Bash, que no se valida en la matriz; en
Linux y macOS esos tests siguen corriendo sin cambios.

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

## CHANGELOG

El borrador se genera desde los mensajes de commit convencionales
(`type(scope)!: resumen`, con `BREAKING CHANGE:` en el footer si aplica):

```bash
node tools/changelog.mjs                     # imprime el borrador (markdown a stdout)
node tools/changelog.mjs --range v0.1.0..HEAD  # rango explícito
node tools/changelog.mjs --out reports/changelog.md  # escribe el borrador en un archivo
node tools/changelog.mjs --write             # actualiza CHANGELOG.md (solo si se pide)
```

Por defecto el rango es del último tag a `HEAD` (`git describe --tags
--abbrev=0`); si el repo aún no tiene tags, es la historia completa (`HEAD`).
Un rango inválido falla con exit 1 en vez de imprimir un borrador vacío.

`feat` → Added, `fix` → Fixed, `perf` → Performance, `refactor` → Changed,
`docs` → Documentation, `test` → Testing, `ci`/`build`/`chore` → Maintenance y
cualquier cambio breaking (`!` o footer `BREAKING CHANGE:`) a Breaking. Los
merges y mensajes no convencionales se ignoran pero se cuentan al final del
borrador. `--write` inserta el bloque entre los marcadores
`<!-- changelog:start -->` y `<!-- changelog:end -->` bajo `[Unreleased]`: el
resultado **se revisa a mano** antes de commitear (agrupar, redactar para
usuarios y mover lo que ya tenga versión asignada).

## Compile evals

Los snippets de código de las skills se compilan de verdad:

```bash
node tools/compile-eval.mjs            # net8.0 con el SDK local (se salta sin SDK >= 8)
node tools/compile-eval.mjs --docker   # net10.0 dentro de mcr.microsoft.com/dotnet/sdk:10.0
```

El material vive en `test/fixtures/compile-lab/Snippets.cs` y cada TFM tiene su
`.csproj` que lo enlaza. La herramienta copia el lab a un directorio temporal,
así que nunca ensucia el checkout; un error de compilación real devuelve 1,
mientras que la falta de dotnet o docker (o un daemon sin mounts) solo salta el
build. Para añadir un snippet, amplía `Snippets.cs` y corre
`node tools/compile-eval.mjs`: si compila, añade el caso a
`test/compile-eval.test.mjs` solo cuando pruebe un contrato distinto.

## Ingestar referencia de API (XML doc comments)

`build --api-xml <dir>` lee cada `*.xml` del directorio y escribe un markdown
por miembro en `.cache/normalized/api/<assembly>/<member-slug>.md`. El XML es el
que produce el compilador de C# junto a una assembly:

- ref assembly compilada: `dotnet build -p:GenerateDocumentationFile=true` y
  apunta `--api-xml` al directorio de salida (`bin/<config>/<tfm>/`);
- paquete NuGet: descomprime el `.nupkg` y usa los `lib/<tfm>/*.xml`.

El sitio de Learn no se scrapea: la procedencia es la assembly y el
`source_url` canónico `https://learn.microsoft.com/dotnet/api/`.

`build` también escribe `.cache/graph.json` con el grafo de links locales entre
documentos normalizados (`nodes`, `edges`, `broken`), útil para detectar
referencias rotas antes de destilar.

## Checklist de PR

- [ ] `npm test` verde.
- [ ] `node tools/cli.mjs validate` sin errores.
- [ ] `node tools/cli.mjs eval` >= 0.7 y golden 100%.
- [ ] `node tools/cli.mjs audit` PASS.
- [ ] Sin artefactos generados commiteados (`.cache/`, `reports/`, `adapters/`).
- [ ] Documentación actualizada si cambia el comportamiento.
