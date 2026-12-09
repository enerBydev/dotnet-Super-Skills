---
title: DI, platform code, performance and deployment in .NET MAUI
skill: dotnet-maui
tech:
  - maui
  - dotnet
versions:
  - "10.0"
  - "11.0"
last_verified: "2026-12-08"
sources:
  - https://learn.microsoft.com/dotnet/maui/fundamentals/dependency-injection
  - https://learn.microsoft.com/dotnet/maui/platform-integration/configure-multi-targeting
  - https://learn.microsoft.com/dotnet/maui/platform-integration/invoke-platform-code
  - https://learn.microsoft.com/dotnet/maui/user-interface/handlers/
  - https://learn.microsoft.com/dotnet/maui/user-interface/controls/collectionview/
  - https://learn.microsoft.com/dotnet/maui/deployment/
  - https://learn.microsoft.com/dotnet/maui/deployment/performance
  - https://learn.microsoft.com/dotnet/maui/deployment/trimming
  - https://learn.microsoft.com/dotnet/maui/deployment/nativeaot
  - https://learn.microsoft.com/dotnet/maui/xaml/xamlc
license: CC-BY-4.0
---

# DI, platform code, performance and deployment

> Distilled from Microsoft Learn (.NET MAUI docs, CC BY 4.0).

## MauiProgram and dependency injection

```csharp
public static class MauiProgram
{
    public static MauiApp CreateMauiApp()
    {
        var builder = MauiApp.CreateBuilder();
        builder.UseMauiApp<App>();

        builder.Services.AddTransient<ISettingsService, SettingsService>();
        builder.Services.AddTransient<MainPageViewModel>();
        builder.Services.AddSingleton<MainPage>();

        return builder.Build();   // container becomes immutable here
    }
}
```

- Register in `CreateMauiApp` (or extension methods such as
  `RegisterServices(this MauiAppBuilder)`); after `Build()` the registrations
  can no longer be changed.
- If a type has constructor dependencies, register the type **and** all of its
  dependencies.
- Shell navigation resolves registered pages and injects their constructor
  arguments automatically. Detail pages registered with
  `Routing.RegisterRoute` are resolved too. Since .NET 9 you only need to
  register pages if you want to control their lifetime.
- Lifetimes: `AddSingleton<T>` (one instance for the app),
  `AddTransient<T>` (new instance per resolution), `AddScoped<T>`.
- **`AddScoped` has no natural scope boundary in MAUI (non-Blazor)**:
  navigation doesn't create or dispose scopes, so a scoped service behaves like
  a singleton. Use `AddTransient` for pages/viewmodels, `AddSingleton` for
  shared services, and `AddScoped` only with an explicit
  `IServiceScopeFactory.CreateScope()`.
- Explicit resolution when there is no constructor injection:
  `Handler.MauiContext.Services.GetService<T>()` (guard for a null `Handler`),
  or inject `IServiceProvider` (it resolves without registration).
  `IPlatformApplication.Current.Services` is another entry point.
- Don't set a page resolved by constructor injection as the app's first page if
  it uses app-level `StaticResource`: the page is created before `App.xaml`
  resources load and you get a `XamlParseException`. Inject `IServiceProvider`
  into `App` and resolve the page **after** `InitializeComponent()`, in
  `CreateWindow`.

## Platform folders and conditional compilation

A MAUI project multi-targets from one project. `Platforms/Android`, `iOS`,
`MacCatalyst`, `Windows` and `Tizen` hold platform-specific code and app entry
points; at build time only the folder for the target platform is compiled.

```csharp
#if ANDROID
using Android.Views;
#elif IOS
using UIKit;
#endif
```

```csharp
public partial class DeviceOrientationService   // cross-platform file
{
    public partial DeviceOrientation GetOrientation();
}

// Platforms/Android/DeviceOrientationService.cs (same namespace and class)
public partial class DeviceOrientationService
{
    public partial DeviceOrientation GetOrientation() { /* Android code */ }
}
```

- The `Platforms/<name>` folder route is the default. You can additionally
  configure filename-based (`*.Android.cs`) or folder-based (`Android/**`)
  multi-targeting in the `.csproj` with `$(TargetFramework)` conditions
  (match on the platform suffix, such as `-android` or `-windows`).
- Read `<TargetFrameworks>` from the `.csproj` instead of assuming which
  platforms are active; Windows TFMs carry an OS version suffix.

## Handlers

- A cross-platform control (a *virtual view*, e.g. `Button`/`IButton`) is mapped
  to a native view by a *handler* (e.g. `ButtonHandler` → `UIButton` on iOS,
  `MaterialButton` on Android).
- The handler exposes `PlatformView` (native) and `VirtualView` (cross-platform).
- *Property mappers* and *command mappers* map control API changes to native
  API actions; customize mappers instead of subscribing to control events.
- Lifecycle events: `HandlerChanging` (old handler going away, new one coming)
  and `HandlerChanged` (handler ready, properties applied).
- Handler customization is global: changing a handler for a type changes every
  instance of that control in the app.

## Performance and CollectionView

- **Profile first**: `dotnet-trace` on Android/iOS/Mac Catalyst, `dotnet-trace`
  or PerfView on Windows. Profile on real devices, ideally the lowest-spec
  target.
- **Compiled bindings** are the first win (see
  [xaml-and-mvvm.md](xaml-and-mvvm.md)); don't bind values that never change.
- **Layout**: one child does not need a layout; prefer `Grid` over nested
  `HorizontalStackLayout`/`VerticalStackLayout`; hide or remove invisible
  elements (`IsVisible="false"` keeps the element but skips render/layout).
- **Resources**: app-wide styles in `App.xaml`, page-only resources on the
  page (app resources parse at startup).
- **Images**: pre-size assets, release streams, cache downloads.
- **Async**: keep the UI thread free, avoid `async void` (except event
  handlers), never block with `.Result`/`.Wait()`.
- **Startup**: Shell creates pages on demand; `TabbedPage` creates them at
  startup. DI registration and resolution cost startup time; keep the graph
  small.
- `CollectionView` is the list control: it uses the native controls'
  virtualization automatically, supports vertical/horizontal lists and grids,
  single/multiple selection, grouping and headers/footers. It has no cells and
  no built-in separators.
- `CollectionView` throws if its `ItemsSource` is updated off the UI thread.
- `ListView` is deprecated starting in .NET 10; new code should use
  `CollectionView`.
- .NET 10 on iOS/Mac Catalyst: the optimized `CollectionView` handlers are the
  default. .NET 11 on Windows: `CollectionViewHandler2` is the default
  (`Microsoft.Maui.RuntimeFeature.IsWindowsCollectionView2HandlerEnabled` /
  `UseWindowsCollectionView2Handler`); set `UseWindowsCollectionView2Handler`
  to `false` only as a temporary migration opt-out.
- `ItemSizingStrategy` controls row measurement; `DataTemplate` items should
  declare `x:DataType`.

## Trimming

- `$(TrimMode)` is `partial` or `full`; `full` removes all unused code.
  `partial` trims the BCL, platform assemblies and assemblies opted in with
  `<TrimmableAssembly Include="MyAssembly" />` (or
  `[AssemblyMetadata("IsTrimmable", "True")]`).
- Defaults: Android and Mac Catalyst use partial trimming for Release; iOS
  device builds use partial trimming regardless of configuration and
  simulator builds don't trim.
- Don't set `$(PublishTrimmed)` yourself: the SDK sets it when required.
- Full trimming is incompatible with:
  - string-based binding paths (use compiled bindings),
  - implicit conversion operators in XAML (define a `TypeConverter`),
  - runtime XAML loading with `LoadFromXaml`,
  - receiving navigation data with `[QueryProperty]` (use
    `IQueryAttributable`),
  - `SearchHandler.DisplayMemberName` (use `ItemTemplate`),
  - the `OnPlatform`/`OnIdiom` XAML markup extensions (use
    `OnPlatform<T>`/`OnIdiom<T>`).
- Feature switches preserve these features when needed, e.g.
  `MauiQueryPropertyAttributeSupport`,
  `MauiImplicitCastOperatorsUsageViaReflectionSupport`,
  `MauiEnableXamlCBindingWithSourceCompilation`.
- Preserve dynamic code with `[DynamicDependency]`, `TrimmerRootAssembly` or
  `TrimmerRootDescriptor`; mark libraries with `IsTrimmable`.
- Fix trim warnings instead of suppressing them, and test the trimmed app.

## Native AOT (iOS and Mac Catalyst)

```xml
<PropertyGroup>
  <IsAotCompatible>true</IsAotCompatible>
  <PublishAot Condition="$([MSBuild]::GetTargetPlatformIdentifier('$(TargetFramework)')) == 'ios'">true</PublishAot>
  <PublishAot Condition="$([MSBuild]::GetTargetPlatformIdentifier('$(TargetFramework)')) == 'maccatalyst'">true</PublishAot>
</PropertyGroup>
```

- Native AOT does static analysis, full trimming and ahead-of-time compilation.
  Any trim or AOT warning means the app may break: fix all of them.
- `IsAotCompatible` enables trim/AOT analyzers on all platforms.
- Requirements: all XAML compiled and all bindings compiled (`x:DataType`,
  lambda-based bindings in code), no `LoadFromXaml`, `IQueryAttributable`
  instead of `[QueryProperty]`, `OnPlatform<T>`/`OnIdiom<T>` instead of markup
  extensions, `TypeConverter` instead of implicit operators, source-generated
  regex and JSON.
- Only `dotnet publish` produces a Native AOT app; `dotnet build -t:Publish`
  is not equivalent.
- Native AOT can shrink the app and speed up startup, but measure: in some
  scenarios it does not. The published app must be tested; managed debugging
  doesn't work on the final native binary.

## Deployment caveats

- **iOS/Mac Catalyst**: Apple's build tools only run on a Mac; an Apple ID and
  a provisioning profile are required for distribution. Produce an `.ipa`
  (iOS) or `.app`/`.pkg` (Mac Catalyst).
- **Android**: distribute an APK (install) or AAB (store). Configure signing and
  the package format in the project.
- **Windows**: enable Developer Mode for local deployment; publish a folder or
  an MSIX package.
- Debug and Release build differently: in .NET 10 Debug inflates XAML at
  runtime while Release uses XamlC, and trimming applies to Release builds on
  Android/Mac Catalyst and to all iOS device builds. Always test a Release
  publish, not just `dotnet run`.

## Checklist before shipping

1. All bindings compiled, no `XC0022`/`XC0024`/`XC0025` warnings.
2. No `AddScoped` used as a hidden singleton.
3. Collection mutations dispatched to the main thread.
4. Trim/AOT warnings zero; published build tested on a physical device.
5. Platform-specific code isolated in `Platforms/` (or via multi-targeting).
6. No page-only resources in `App.xaml`.

## Sources

- Microsoft Learn: [Dependency injection in .NET MAUI](https://learn.microsoft.com/dotnet/maui/fundamentals/dependency-injection)
- Microsoft Learn: [Configure multi-targeting](https://learn.microsoft.com/dotnet/maui/platform-integration/configure-multi-targeting)
- Microsoft Learn: [Invoking platform code](https://learn.microsoft.com/dotnet/maui/platform-integration/invoke-platform-code)
- Microsoft Learn: [.NET MAUI handlers](https://learn.microsoft.com/dotnet/maui/user-interface/handlers/)
- Microsoft Learn: [CollectionView](https://learn.microsoft.com/dotnet/maui/user-interface/controls/collectionview/)
- Microsoft Learn: [Deployment and testing](https://learn.microsoft.com/dotnet/maui/deployment/)
- Microsoft Learn: [Improve app performance](https://learn.microsoft.com/dotnet/maui/deployment/performance)
- Microsoft Learn: [Trim a .NET MAUI app](https://learn.microsoft.com/dotnet/maui/deployment/trimming)
- Microsoft Learn: [Native AOT deployment](https://learn.microsoft.com/dotnet/maui/deployment/nativeaot)
- Microsoft Learn: [XAML compilation](https://learn.microsoft.com/dotnet/maui/xaml/xamlc)
