---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-blazor`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Blazor

## Cuándo usarla

- Crear o estructurar una Blazor Web App, una app Blazor WebAssembly
  independiente o una app Blazor Hybrid.
- Elegir un render mode, o depurar "mi botón no hace nada" (el componente se
  renderiza estáticamente).
- Diseño de componentes: parámetros, callbacks de eventos, ciclo de vida,
  valores en cascada, `@key`, disposal.
- Problemas de ciclo de vida de DI dentro de componentes o circuitos.
- Compartir estado entre componentes, o persistirlo entre navegación y
  prerendering.
- Formularios: `EditForm`, componentes de entrada, validación con data
  annotations, antiforgery.

Carga `dotnet-aspnetcore` para el host web que rodea (orden del middleware,
routing, cableado de autenticación); `dotnet-blazor` posee el modelo de
componentes.

## Checklist

1. **Modelo de hospedaje**: ¿Blazor Web App, Blazor WebAssembly independiente o
   Blazor Hybrid? ¿Dónde debe ejecutarse el código (APIs de servidor, offline,
   dispositivo nativo)?
2. **Render mode**: ¿Static SSR, InteractiveServer, InteractiveWebAssembly o
   InteractiveAuto? ¿Por página/componente o global? ¿Hace falta prerendering?
3. **Auth**: ¿la autorización se aplica en el servidor? Nunca confíes en las
   comprobaciones del lado cliente en WebAssembly.
4. **Estado**: ¿local al componente, en cascada, un servicio contenedor de
   estado, la URL o almacenamiento persistido? ¿Qué debe sobrevivir a la
   pérdida del circuito o al prerendering?
5. **Ciclo de vida**: ¿el servicio que falla es scoped al circuito cuando
   esperabas que fuera scoped al componente?

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/render-modes.md](references/render-modes.md) | Elegir modelo de hospedaje o render mode, prerendering, límites entre render modes |
| [references/components-and-state.md](references/components-and-state.md) | Parámetros, EventCallback, ciclo de vida, `@key`, valores en cascada, DI, contenedores de estado, disposal |
| [references/forms-validation.md](references/forms-validation.md) | `EditForm`, componentes de entrada, data annotations, resumen de validación, antiforgery |

## Reglas de oro

- El render mode por defecto es Static: sin `@rendermode`, los manejadores de
  eventos no se ejecutan.
- Un hijo no puede cambiar a un render mode interactivo distinto del de su
  padre, y los parámetros que cruzan el límite estático -> interactivo deben ser
  serializables.
- El prerendering ejecuta la inicialización dos veces en componentes
  interactivos: persiste el estado o desactiva el prerendering.
- Los servicios scoped de Interactive Server viven lo que dura el circuito, no
  el componente: usa `OwningComponentBase` cuando el ciclo de vida deba coincidir
  con el componente.
- Siempre `await` en los manejadores de eventos y en el trabajo del ciclo de
  vida: Blazor no rastrea `async void`.
- Cancela la suscripción a eventos y libera timers/referencias JS en `Dispose` o
  `DisposeAsync`.
