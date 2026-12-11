---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-maui`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# .NET MAUI

## Cuándo usarla

- Crear o depurar una app .NET MAUI: XAML, MVVM, Shell, DI, handlers.
- Problemas de navegación: rutas, tabs/flyout, parámetros de consulta, páginas
  modales, botón atrás.
- Código específico de plataforma y multi-targeting para Android, iOS, Mac
  Catalyst, Windows y Tizen.
- Rendimiento: `CollectionView` lento, sobrecarga de bindings, tiempo de arranque.
- Avisos de trim/AOT, o un crash que solo ocurre en un build Release publicado.

Para una librería C# pura sin UI carga `dotnet-core`; para proyectos de test
xUnit carga `dotnet-testing`.

## Checklist de decisiones

1. **Plataforma**: lee `<TargetFrameworks>` del `.csproj` (por ejemplo
   `net10.0-android`, `net10.0-ios`, `net10.0-maccatalyst`, más un TFM de Windows
   con sufijo de versión de SO). No asumas que todas las plataformas están
   activas, y recuerda que los builds de iOS/Mac Catalyst necesitan un Mac.
2. **Arquitectura**: por defecto Shell + MVVM + DI en `MauiProgram`. Usa Shell
   salvo que la app ya use `NavigationPage`: ambos son incompatibles.
3. **Rendimiento**: primero bindings compilados (`x:DataType`), luego la
   virtualización de `CollectionView`, luego layout y número de elementos.
   Profilea antes de optimizar.
4. **Despliegue**: Debug para iterar, luego un publish Release con trimming. Si
   habilitas Native AOT, corrige todos los avisos de trim/AOT y prueba la app
   publicada en un dispositivo.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/xaml-and-mvvm.md](references/xaml-and-mvvm.md) | Sintaxis XAML, `x:DataType`, BindingContext, CommunityToolkit.Mvvm, converters, recursos/estilos |
| [references/navigation-shell.md](references/navigation-shell.md) | Jerarquía Shell, rutas, `GoToAsync`, tabs/flyout, datos de consulta, páginas modales, botón atrás |
| [references/di-platform-performance.md](references/di-platform-performance.md) | DI de `MauiProgram`, carpetas de plataforma, handlers, CollectionView, trimming/AOT, despliegue |

## Reglas de oro

- Siempre `await Shell.Current.GoToAsync(...)`; la navegación fire-and-forget compite consigo misma.
- Anota cada binding con `x:DataType`, incluso dentro de `DataTemplate`.
  Nunca uses `x:DataType="x:Object"`: desactiva silenciosamente los bindings
  compilados.
- Los bindings por cadena y `[QueryProperty]` no son trim safe. Prefiere
  `IQueryAttributable` cuando publiques con trimming completo o Native AOT.
- Las mutaciones de `ObservableCollection<T>` no se marshalean al hilo de UI:
  despáchalas con `MainThread.BeginInvokeOnMainThread`.
- En MAUI, `AddScoped` no tiene un límite de scope natural: usa `AddTransient`
  para páginas/viewmodels y `AddSingleton` para servicios compartidos.
- Mantén las páginas creadas bajo demanda (Shell `ContentTemplate`); no cargues
  todas las páginas al arrancar.
- Verifica las versiones de paquete con `dotnet list package --outdated`; nunca
  las inventes.
