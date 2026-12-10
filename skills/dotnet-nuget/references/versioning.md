---
title: NuGet versioning and dependency resolution
skill: dotnet-nuget
tech:
  - nuget
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/nuget/concepts/package-versioning
  - https://learn.microsoft.com/nuget/create-packages/prerelease-packages
  - https://learn.microsoft.com/nuget/concepts/dependency-resolution
  - https://learn.microsoft.com/nuget/consume-packages/package-references-in-project-files
  - https://learn.microsoft.com/nuget/consume-packages/central-package-management
  - https://learn.microsoft.com/nuget/concepts/auditing-packages
license: CC-BY-4.0
---

# Versioning

> Distilled from the official NuGet documentation with attribution (CC BY 4.0).

A package is identified by its id plus an exact version. nuget.org rejects any
upload that lacks an exact version number.

## Version format

`Major.Minor.Patch[-Suffix]`:

- **Major**: breaking changes.
- **Minor**: new features, backwards compatible.
- **Patch**: backwards compatible bug fixes.
- **-Suffix**: prerelease label (`alpha`, `beta`, `rc`, `beta.1`...).

`NuGetVersion` is a superset of SemVer 2.0.0 with a few differences:

- It accepts a fourth segment, `Revision`, for compatibility with
  `System.Version`; a zero revision is omitted in the normalized form.
- Only the major segment is required: `1`, `1.0`, `1.0.0` and `1.0.0.0` are
  equal.
- Prerelease labels compare case-insensitively (`1.0.0-alpha` equals
  `1.0.0-Alpha`).

Normalization on restore/pack: leading zeros are removed, a zero fourth part is
dropped and SemVer build metadata (`+githash`) is removed.

SemVer 2.0.0 features (dot-separated prerelease labels such as `1.0.0-alpha.1`,
build metadata) need NuGet 4.3.0+ / .NET SDK 2.0+ / Visual Studio 2017 15.3+.
Older clients simply don't see such packages on nuget.org.

## Prerelease versions

```xml
<PropertyGroup>
  <PackageVersion>1.0.1-alpha</PackageVersion>
</PropertyGroup>
```

- Any suffix makes a version prerelease; NuGet does not interpret the label.
- A stable version (no suffix) always sorts above its prereleases and wins by
  default.
- Clients do not consider prereleases unless asked: `-prerelease` in the NuGet
  CLI, the "Include prerelease" checkbox in Visual Studio, or a prerelease
  range in the project.
- Ordering follows SemVer: stable first, then prerelease labels in reverse
  alphabetical order. Numeric dot segments compare numerically
  (`1.0.1-rc.10` > `1.0.1-rc.2`), but `alpha10` sorts before `alpha2` because it
  is a plain string: use leading zeros (`beta01`, `beta05`) for numeric labels.

## Version ranges

Used in `PackageReference`, `packages.config` and nuspec dependencies:

| Notation | Meaning |
| --- | --- |
| `1.0` | x >= 1.0 (minimum, inclusive) |
| `[1.0,)` | x >= 1.0 |
| `(1.0,)` | x > 1.0 |
| `[1.0]` | x == 1.0 (exact) |
| `(,1.0]` | x <= 1.0 |
| `(,1.0)` | x < 1.0 |
| `[1.0,2.0]` | 1.0 <= x <= 2.0 |
| `(1.0,2.0)` | 1.0 < x < 2.0 |
| `[1.0,2.0)` | 1.0 <= x < 2.0 |
| `(1.0)` | invalid |

Always specify a version or range: without one, restore results are not
guaranteed to be consistent. Avoid upper bounds on packages you don't own
unless you know about a compatibility problem; they block fixes and harm
adoption.

## Floating versions

```xml
<PackageReference Include="Contoso.Utility.UsefulStuff" Version="6.0.*" />
<PackageReference Include="Contoso.Utility.UsefulStuff" Version="*-*" />
```

| Pattern | Resolves to |
| --- | --- |
| `*` | Highest stable version |
| `1.1.*` | Highest stable version matching 1.1 |
| `*-*` | Highest version including prereleases (NuGet 5.6+) |
| `1.1.*-*` | Highest version matching 1.1, including prereleases |
| `1.2.0-rc.*` | Highest match; a stable 1.2.0 is allowed and wins if higher |

Floating versions are only supported at the project level (not in a nuspec) and
they are the main reason to enable a lock file.

## Dependency resolution (PackageReference)

Restore builds a flat graph and writes `project.assets.json` in `obj/` (never
commit it). Four rules decide versions:

1. **Lowest applicable version**: the lowest version satisfying the constraint
   is chosen (e.g. `>= 2.1` picks 2.2 if 2.1 is not on the feed).
2. **Floating versions**: resolved to the highest matching version.
3. **Direct dependency wins**: a direct reference overrides deeper ones, even
   if it downgrades a package (`NU1605` warns about the downgrade).
4. **Cousin dependencies**: among different subgraphs, the lowest version that
   satisfies all constraints is used; truly conflicting constraints fail.

Prereleases are considered only when the project or some package in the graph
asks for a prerelease version; otherwise only stable versions are candidates
(in a range like `[1.0.0, 2.0.0)`, `2.0.0-beta.3` is never chosen).

## Central package management

Versions live in one file (`Directory.Packages.props`) instead of every
project:

```xml
<Project>
  <PropertyGroup>
    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Newtonsoft.Json" Version="13.0.3" />
  </ItemGroup>
</Project>
```

- Projects reference packages without `Version`.
- `VersionOverride` on a single reference is the escape hatch; disable it with
  `CentralPackageVersionOverrideEnabled=false`.
- `CentralPackageTransitivePinningEnabled=true` pins transitive packages too;
  downgrades fail with `NU1109`.
- Section mechanisms (nearest file wins, imports, `GlobalPackageReference`,
  `NU1507` with multiple sources) are covered in
  [packaging.md](packaging.md).

## Lock files

```xml
<PropertyGroup>
  <RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
</PropertyGroup>
```

- Restore writes `packages.lock.json` next to the project with the full closure.
- Once the file exists it is always used, even without the property.
- `dotnet restore --locked-mode` (MSBuild: `RestoreLockedMode=true`) fails if the
  graph changed; use it in CI.
- `--force-evaluate` updates the lock when you intentionally changed a floating
  version or want the latest matching package.
- `NuGetLockFilePath` moves the lock file; when several projects share a
  directory NuGet also supports `packages.<project_name>.lock.json`.
- Commit the lock file for applications and executables (the start of the
  dependency chain). Do not commit it for shared library/common-code projects:
  consumers don't use it.
- SDK implicit packages change between SDK versions; pin the SDK with
  `global.json` (`rollForward` policy) to keep locked-mode restores stable.

## Audit on restore

- `NuGetAudit` is enabled by default: restore checks packages against advisory databases and warns `NU1901`-`NU1904` by severity (`NU1905`: an audit source has no vulnerability data).
- `NuGetAuditLevel` (default `low`) filters the minimum severity; `NuGetAuditMode` defaults to `all` for `net10.0+` projects and `direct` otherwise.
- `dotnet list package --vulnerable --include-transitive` lists affected packages; `dotnet package update --vulnerable` (.NET 10) updates them.
- For a vulnerable transitive package, prefer updating the closest package you reference; `dotnet nuget why` shows why it is in the graph.
- `NuGetAuditSuppress` with an advisory URL silences a reviewed advisory as a last resort.

## Sources

- Microsoft Learn: [NuGet Package Version Reference](https://learn.microsoft.com/nuget/concepts/package-versioning)
- Microsoft Learn: [Pre-release versions in NuGet packages](https://learn.microsoft.com/nuget/create-packages/prerelease-packages)
- Microsoft Learn: [NuGet Package Dependency Resolution](https://learn.microsoft.com/nuget/concepts/dependency-resolution)
- Microsoft Learn: [NuGet PackageReference in project files](https://learn.microsoft.com/nuget/consume-packages/package-references-in-project-files)
- Microsoft Learn: [Central Package Management](https://learn.microsoft.com/nuget/consume-packages/central-package-management)
- Microsoft Learn: [Auditing package dependencies](https://learn.microsoft.com/nuget/concepts/auditing-packages)
