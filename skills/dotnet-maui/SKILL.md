---
name: dotnet-maui
description: >
  .NET MAUI cross-platform apps: XAML and MVVM, Shell navigation, dependency
  injection, handlers, CollectionView virtualization, compiled bindings,
  trimming and Native AOT. Úsala para apps MAUI, XAML, Shell, GoToAsync, MVVM,
  CommunityToolkit.Mvvm, Android, iOS, Windows, rendimiento móvil o errores de
  trimming y AOT.
metadata:
  tech:
    - maui
  versions:
    - "10.0"
    - "11.0"
  last_synced: "2026-12-08"
  license: CC-BY-4.0
---

# .NET MAUI

## When to use

- Creating or debugging a .NET MAUI app: XAML, MVVM, Shell, DI, handlers.
- Navigation problems: routes, tabs/flyout, query parameters, modal pages,
  back button.
- Platform-specific code and multi-targeting for Android, iOS, Mac Catalyst,
  Windows and Tizen.
- Performance: slow `CollectionView`, binding overhead, startup time.
- Trim/AOT warnings, or a crash that only happens in a published Release build.

For a pure C# library with no UI load `dotnet-core`; for xUnit test projects
load `dotnet-testing`.

## Decision checklist

1. **Platform**: read `<TargetFrameworks>` from the `.csproj` (for example
   `net10.0-android`, `net10.0-ios`, `net10.0-maccatalyst`, plus a Windows TFM
   with an OS version suffix). Don't assume every platform is active, and
   remember iOS/Mac Catalyst builds need a Mac.
2. **Architecture**: default to Shell + MVVM + DI in `MauiProgram`. Use Shell
   unless the app already uses `NavigationPage`: the two are incompatible.
3. **Performance**: compiled bindings (`x:DataType`) first, then
   `CollectionView` virtualization, then layout and element count. Profile
   before optimizing.
4. **Deployment**: Debug for iteration, then a Release publish with trimming.
   If you enable Native AOT, every trim/AOT warning must be fixed and the
   published app tested on a device.

## References

| File | Load when |
| --- | --- |
| [references/xaml-and-mvvm.md](references/xaml-and-mvvm.md) | XAML syntax, `x:DataType`, BindingContext, CommunityToolkit.Mvvm, converters, resources/styles |
| [references/navigation-shell.md](references/navigation-shell.md) | Shell hierarchy, routes, `GoToAsync`, tabs/flyout, query data, modal pages, back button |
| [references/di-platform-performance.md](references/di-platform-performance.md) | `MauiProgram` DI, platform folders, handlers, CollectionView, trimming/AOT, deployment |

## Golden rules

- Always `await Shell.Current.GoToAsync(...)`; fire-and-forget navigation races.
- Annotate every binding with `x:DataType`, including inside `DataTemplate`.
  Never use `x:DataType="x:Object"`: it silently disables compiled bindings.
- String-based bindings and `[QueryProperty]` are not trim safe. Prefer
  `IQueryAttributable` when publishing with full trimming or Native AOT.
- `ObservableCollection<T>` mutations are not marshaled to the UI thread:
  dispatch them with `MainThread.BeginInvokeOnMainThread`.
- In MAUI, `AddScoped` has no natural scope boundary: use `AddTransient` for
  pages/viewmodels and `AddSingleton` for shared services.
- Keep pages created on demand (Shell `ContentTemplate`); don't load all pages
  at startup.
- Verify package versions with `dotnet list package --outdated`; never invent
  them.
