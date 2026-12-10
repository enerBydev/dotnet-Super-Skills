---
title: Packaging a NuGet package
skill: dotnet-nuget
tech:
  - nuget
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/nuget/reference/msbuild-targets
  - https://learn.microsoft.com/nuget/create-packages/creating-a-package-msbuild
  - https://learn.microsoft.com/nuget/create-packages/package-authoring-best-practices
  - https://learn.microsoft.com/nuget/create-packages/symbol-packages-snupkg
  - https://learn.microsoft.com/nuget/consume-packages/central-package-management
  - https://learn.microsoft.com/nuget/reference/nuspec
  - https://learn.microsoft.com/nuget/reference/cli-reference/cli-ref-pack
  - https://learn.microsoft.com/nuget/quickstart/create-and-publish-a-package-using-the-dotnet-cli
license: CC-BY-4.0
---

# Packaging

> Distilled from the official NuGet documentation with attribution (CC BY 4.0).

For an SDK-style project using `PackageReference`, the package manifest lives
in the project file: `dotnet pack` (or `msbuild -t:pack`) generates the
`.nuspec` inside the `.nupkg`. A separate `.nuspec` is only needed for legacy
projects or when you deliberately pack one.

## Minimum metadata

```xml
<PropertyGroup>
  <TargetFramework>net10.0</TargetFramework>
  <PackageId>Contoso.Utility.UsefulStuff</PackageId>
  <Version>1.2.0</Version>
  <Authors>Contoso</Authors>
  <Description>What the package does and why to use it.</Description>
  <PackageLicenseExpression>MIT</PackageLicenseExpression>
  <PackageProjectUrl>https://contoso.example/usefulstuff</PackageProjectUrl>
  <RepositoryUrl>https://github.com/contoso/usefulstuff</RepositoryUrl>
  <RepositoryType>git</RepositoryType>
  <PackageTags>logging;console</PackageTags>
  <PackageReadmeFile>README.md</PackageReadmeFile>
</PropertyGroup>

<ItemGroup>
  <None Include="README.md" Pack="true" PackagePath="\" />
</ItemGroup>
```

`PackageId` defaults to `$(AssemblyName)` and `Version` to `1.0.0`. Choose a
unique id in dot notation (`Contoso.Utility.UsefulStuff`, not
`Contoso-Utility-UsefulStuff`) that matches the namespace; append `.Sample`
to sample packages.

## csproj pack properties

| Property | Purpose | Default |
| --- | --- | --- |
| `PackageId` | Package identity, unique in the feed | `$(AssemblyName)` |
| `PackageVersion` | Version of the package (overwrites `VersionPrefix`/`VersionSuffix`) | `$(Version)` |
| `VersionPrefix` / `VersionSuffix` | Compose the version (suffix is the prerelease label) | empty |
| `Authors` | Semicolon-separated authors, matching nuget.org profile names | current user |
| `Description` / `PackageDescription` | Long description shown in the UI | "Package Description" |
| `PackageLicenseExpression` | SPDX expression (e.g. `MIT`, `Apache-2.0`) | empty |
| `PackageLicenseFile` | Path to a packed license file for non-SPDX licenses | empty |
| `PackageProjectUrl` | Project home page | empty |
| `RepositoryUrl` / `RepositoryType` | Source repository (`git`, `tfs`); `RepositoryBranch`/`RepositoryCommit` are optional (NuGet 4.7.0+) | empty |
| `PackageTags` | Semicolon-delimited search tags | empty |
| `PackageReadmeFile` | Path of the packed Markdown README | empty |
| `PackageIcon` | Path of the packed icon (PNG/JPEG, <= 1 MB, 128x128 recommended) | empty |
| `PackageReleaseNotes` | Changes in this release | empty |
| `PackageOutputPath` | Where the `.nupkg` is written | `$(OutputPath)` |
| `IsPackable` | Whether the project can be packed | `true` |
| `IncludeSymbols` / `SymbolPackageFormat` | Also produce a symbols package (`symbols.nupkg` or `snupkg`) | `false` / `symbols.nupkg` |
| `DevelopmentDependency` | Marks a package as development-only, not a dependency of consumers | `false` |
| `GeneratePackageOnBuild` | Pack automatically on every build (slower builds) | `false` |
| `NuspecFile` | Pack from this `.nuspec` instead of the project | empty |

Only one of `PackageLicenseExpression`, `PackageLicenseFile` and the deprecated
`PackageLicenseUrl` can be set. `PackageIconUrl` and `PackageLicenseUrl` are
deprecated; `Owners` and `Summary` are not supported by MSBuild. A project
without a license defaults to exclusive copyright.

The README and icon must also be packed, or they won't be in the package:

```xml
<PropertyGroup>
  <PackageIcon>icon.png</PackageIcon>
</PropertyGroup>
<ItemGroup>
  <None Include="images/icon.png" Pack="true" PackagePath="\" />
</ItemGroup>
```

## Pack commands

```bash
dotnet pack -c Release                      # builds and packs
dotnet pack -c Release --no-build -o artifacts
dotnet pack -p:PackageVersion=1.2.0-beta.1   # override the version in CI
msbuild -t:pack                             # equivalent for SDK-style projects
```

- The `.nupkg` lands in `$(PackageOutputPath)`, by default the build output
  folder (`bin/Release`).
- `nuget.exe pack` targets legacy `.nuspec`/`packages.config` projects: since
  NuGet 6.5 it errors (`NU5049`) on `PackageReference` projects. Use
  `dotnet pack` or `msbuild -t:pack`.
- Packing a solution packs every project with `IsPackable=true`.
- Project references become package dependencies by default; control that with
  `IncludeAssets`, `ExcludeAssets` and `PrivateAssets` metadata.
- Packages are immutable. When retesting the same version, clear the global
  packages folder first or you will keep testing the old bits.

## nuspec vs csproj

- SDK-style project: do not author a `.nuspec`; put metadata in the project
  file.
- Legacy `packages.config`/non-SDK project: the `.nuspec` is the manifest. Its
  required elements are `id`, `version`, `description` and `authors`; element
  names are case-sensitive; `owners`, `licenseUrl`, `iconUrl` and `summary` are
  deprecated.
- Packing an existing `.nuspec` through MSBuild: set `NuspecFile`,
  `NuspecProperties` (`key1=value1;key2=value2`) and `NuspecBasePath`. The
  nuspec is then used exclusively and project metadata is ignored. With a
  prebuilt output add `--no-build` and `<IncludeBuildOutput>false</IncludeBuildOutput>`.
- Floating versions are not supported in a nuspec dependency; use a range.

## Symbols and SourceLink

```xml
<PropertyGroup>
  <IncludeSymbols>true</IncludeSymbols>
  <SymbolPackageFormat>snupkg</SymbolPackageFormat>
</PropertyGroup>
```

- `IncludeSymbols=true` produces the regular package plus a symbols package;
  `SymbolPackageFormat=snupkg` selects the modern format (the default,
  `symbols.nupkg`, is legacy and kept only for compatibility, e.g. native
  packages).
- A `.snupkg` has the same id and version as the `.nupkg`, carries only
  portable PDBs, and its nuspec declares the `SymbolsPackage` package type.
- The nuget.org symbol server accepts only `.snupkg`, and only managed portable
  PDBs. Allowed file extensions: `.pdb`, `.nuspec`, `.xml`, `.psmdcp`, `.rels`,
  `.p7s`.
- Consumers add `https://symbols.nuget.org/download/symbols` as a symbol source
  in Visual Studio to step into package code.
- SourceLink automatically adds the repository URL, type and the exact commit
  to the package metadata; set `RepositoryUrl`/`RepositoryType` yourself if you
  don't use it.
- Pushing a package also pushes its symbols package to the symbol server;
  `--no-symbols` (`-NoSymbols` in nuget.exe) skips it, and
  `--symbol-source`/`-SymbolSource` targets a different symbol server.

## Central package management (CPM)

```xml
<!-- Directory.Packages.props at the repo root -->
<Project>
  <PropertyGroup>
    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="PackageA" Version="1.0.0" />
  </ItemGroup>
</Project>
```

```xml
<!-- Any project: no Version attribute -->
<PackageReference Include="PackageA" />
```

- Create the file with `dotnet new packagesprops`; only the nearest
  `Directory.Packages.props` is evaluated. Import a parent file explicitly with
  `$([MSBuild]::GetPathOfFileAbove(Directory.Packages.props, $(MSBuildThisFileDirectory)..))`.
- `VersionOverride` on a `PackageReference` beats the central version; disable
  it with `CentralPackageVersionOverrideEnabled=false`.
- `CentralPackageTransitivePinningEnabled=true` promotes transitive dependencies
  to pinned versions. Downgrades are rejected (`NU1109`), and when packing, the
  pinned transitive packages become explicit dependencies in the nuspec.
- `GlobalPackageReference` (NuGet 6.4+, .NET SDK 7.0.100.preview7+) applies a
  package to every project, implicitly with `PrivateAssets=All` and no compile
  assets.
- Different versions per target framework are possible with MSBuild
  `Condition="'$(TargetFramework)' == 'net10.0'"`.
- With more than one package source, CPM logs `NU1507`: map sources with package
  source mapping or use a single source.

## Pack checklist

- Pack in `Release` with the same properties as the build you tested.
- Review NuGet warnings (`NU****`): fix them or fail the build with
  `TreatWarningsAsErrors`/`WarningsAsErrors` instead of ignoring them.
- Inspect the package (`unzip -l` or the nuget.org upload preview) for missing
  README, license, XML docs or dependencies.
- Install the produced `.nupkg` from a local folder feed into a scratch project
  before publishing.

## Sources

- Microsoft Learn: [NuGet pack and restore as MSBuild targets](https://learn.microsoft.com/nuget/reference/msbuild-targets)
- Microsoft Learn: [Create a NuGet package using MSBuild](https://learn.microsoft.com/nuget/create-packages/creating-a-package-msbuild)
- Microsoft Learn: [Package authoring best practices](https://learn.microsoft.com/nuget/create-packages/package-authoring-best-practices)
- Microsoft Learn: [Publish symbol packages (.snupkg)](https://learn.microsoft.com/nuget/create-packages/symbol-packages-snupkg)
- Microsoft Learn: [Central Package Management](https://learn.microsoft.com/nuget/consume-packages/central-package-management)
- Microsoft Learn: [.nuspec reference](https://learn.microsoft.com/nuget/reference/nuspec)
- Microsoft Learn: [NuGet CLI pack command](https://learn.microsoft.com/nuget/reference/cli-reference/cli-ref-pack)
- Microsoft Learn: [Create and publish a package with the dotnet CLI](https://learn.microsoft.com/nuget/quickstart/create-and-publish-a-package-using-the-dotnet-cli)
