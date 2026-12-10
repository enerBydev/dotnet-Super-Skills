---
name: dotnet-nuget
description: >
  NuGet packaging, versioning and publishing: dotnet pack and dotnet nuget push,
  csproj package metadata (PackageId, Version, Authors, license, RepositoryUrl),
  SemVer and prerelease versions, version ranges and floating versions, central
  package management (Directory.Packages.props), lock files, feeds (nuget.org,
  private), API keys, trusted publishing and symbol packages. Úsala para
  empaquetar una librería, publicar un paquete NuGet, fijar versiones de
  dependencias, resolver conflictos de restore o configurar NuGet.Config.
metadata:
  tech:
    - nuget
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# NuGet

## When to use

- Creating, packing or publishing a library, tool or template package.
- Package metadata in the `.csproj`: id, version, authors, license, README, icon.
- Version numbers: SemVer, prerelease suffixes, ranges, floating versions,
  central package management, lock files.
- Restore problems caused by version conflicts or transitive dependencies.
- Feeds, credentials, API keys, trusted publishing, symbol packages.
- Deprecating or unlisting a published package.

For MSBuild/`.csproj` mechanics in general load `dotnet-core`; for test package
choices load `dotnet-testing`.

## Checklist

1. **Pack or publish?** `dotnet pack` only writes the `.nupkg`; pushing is a
   separate, irreversible action. Never publish as part of a normal build.
2. **Feed**: nuget.org or private? Where do the source URL and its credential
   come from (`NuGet.Config`, environment variable, trusted publishing)?
3. **Identity and version**: is the `PackageId` unique and is this exact
   version new? Published packages are immutable: bump the version instead of
   re-pushing.
4. **Metadata**: `PackageId`, `Version`, `Authors`, `Description`, license
   expression or file, `RepositoryUrl`, README, tags.
5. **Symbols**: add `IncludeSymbols` + `SymbolPackageFormat=snupkg` only if you
   want source-level debugging for consumers.
6. **Verify before pushing**: inspect the package contents, install it into a
   scratch project and, when possible, push to a test feed first.

## References

| File | Load when |
| --- | --- |
| [references/packaging.md](references/packaging.md) | csproj pack properties, `dotnet pack`, nuspec vs csproj, symbols/SourceLink, central package management |
| [references/versioning.md](references/versioning.md) | SemVer, prerelease, version ranges, floating versions, lock files, dependency resolution |
| [references/publishing.md](references/publishing.md) | Feeds, API keys, trusted publishing, `dotnet nuget push`, verification, deprecation |

## Golden rules

- Packages are immutable: a published id+version can never be replaced.
- Never commit API keys or feed passwords; prefer trusted publishing or
  environment variables.
- Pin what CI restores: lock file plus locked mode, and no floating versions
  without a lock file.
- Don't add a `.nuspec` to an SDK-style project: the project file is the
  manifest.
