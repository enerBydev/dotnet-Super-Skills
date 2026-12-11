---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-nuget`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# NuGet

## Cuándo usarla

- Crear, empaquetar o publicar una librería, herramienta o plantilla.
- Metadatos del paquete en el `.csproj`: id, versión, autores, licencia, README, icono.
- Números de versión: SemVer, sufijos de prerelease, rangos, floating versions,
  central package management, lock files.
- Problemas de restore por conflictos de versión o dependencias transitivas.
- Feeds, credenciales, API keys, trusted publishing, symbol packages.
- Deprecar o deslistar un paquete publicado.

Para la mecánica general de MSBuild/`.csproj` carga `dotnet-core`; para elegir
paquetes de test carga `dotnet-testing`.

## Checklist

1. **¿Pack o publish?** `dotnet pack` solo escribe el `.nupkg`; el push es una
   acción aparte e irreversible. Nunca publiques como parte de un build normal.
2. **Feed**: ¿nuget.org o privado? ¿De dónde salen la URL de origen y su
   credencial (`NuGet.Config`, variable de entorno, trusted publishing)?
3. **Identidad y versión**: ¿el `PackageId` es único y esta versión exacta es
   nueva? Los paquetes publicados son inmutables: sube la versión en lugar de
   rehacer el push.
4. **Metadatos**: `PackageId`, `Version`, `Authors`, `Description`, expresión o
   archivo de licencia, `RepositoryUrl`, README, tags.
5. **Símbolos**: añade `IncludeSymbols` + `SymbolPackageFormat=snupkg` solo si
   quieres depuración a nivel de código fuente para los consumidores.
6. **Verifica antes de hacer push**: inspecciona el contenido del paquete,
   instálalo en un proyecto de prueba y, cuando sea posible, haz push primero a
   un feed de test.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/packaging.md](references/packaging.md) | Propiedades de pack en csproj, `dotnet pack`, nuspec frente a csproj, símbolos/SourceLink, central package management |
| [references/versioning.md](references/versioning.md) | SemVer, prerelease, rangos de versión, floating versions, lock files, resolución de dependencias |
| [references/publishing.md](references/publishing.md) | Feeds, API keys, trusted publishing, `dotnet nuget push`, verificación, deprecación |

## Reglas de oro

- Los paquetes son inmutables: un id+versión publicado nunca se puede reemplazar.
- Nunca commitees API keys ni contraseñas de feed; prefiere trusted publishing o
  variables de entorno.
- Fija lo que restaura CI: lock file más modo locked, y nada de floating
  versions sin lock file.
- No añadas un `.nuspec` a un proyecto SDK-style: el archivo de proyecto es el
  manifiesto.
