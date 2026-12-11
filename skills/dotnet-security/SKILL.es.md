---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-security`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Seguridad

## Cuándo usarla

- Autenticación y autorización: schemes, JWT bearer, OIDC, políticas,
  requirements/handlers, claims, `[Authorize]`, 401 frente a 403.
- Secretos y material de clave: user secrets, variables de entorno, Key Vault,
  managed identity, no loguear secretos, rotación.
- Data protection: `IDataProtector`, purpose strings, persistencia del key ring
  en despliegues multi-instancia.
- Endurecimiento web: CORS, CSRF/antiforgery, cabeceras de seguridad, rate
  limiting, HTTPS/HSTS, validación de entrada, redirecciones abiertas.

Para el orden de middleware en general, carga `dotnet-aspnetcore`; para auth
específica de hubs, `dotnet-signalr`.

## Checklist de amenazas

| Área | Preguntas que hacer |
| --- | --- |
| Authn | ¿Qué scheme es el de por defecto? ¿Se valida el token por completo (firma, issuer, audience, vigencia)? ¿Las cookies son `HttpOnly`, `Secure`, `SameSite`? |
| Authz | ¿Hay política fallback? ¿Se aplican las políticas por endpoint, no solo ocultas en la UI? ¿Se comprueba el dueño del recurso (IDOR)? |
| Secretos | ¿Dónde viven los secretos de producción? ¿Están en git, logs, excepciones o imágenes? ¿Quién puede leerlos? ¿Se pueden rotar? |
| Entrada | ¿Se codifica la salida en el sink? ¿Se valida, parametriza o allow-listea la entrada no confiable? ¿Las redirecciones son locales? |
| Transporte | ¿Solo HTTPS? ¿HSTS en producción? ¿Forwarded headers configurados detrás de un proxy? |

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/authentication-authorization.md](references/authentication-authorization.md) | Schemes, cableado JWT/OIDC, políticas, requirements/handlers, claims, 401 frente a 403 |
| [references/secrets-data-protection.md](references/secrets-data-protection.md) | User secrets, variables de entorno, Key Vault, managed identity, `IDataProtector`, key ring, rotación |
| [references/web-hardening.md](references/web-hardening.md) | CORS, CSRF/antiforgery, cabeceras, rate limiting, HTTPS/HSTS, validación, redirecciones |

## Reglas de oro

- Deniega por defecto: autenticar la petición no significa autorizar el
  recurso. Configura una política fallback y exímete con `[AllowAnonymous]`.
- Nunca guardes, loguees ni devuelvas secretos, tokens o cadenas de conexión con
  credenciales. Los secretos de producción vienen de un almacén gestionado, no
  de archivos.
- Valida los tokens por completo (firma, issuer, audience, vigencia) y nunca
  confíes en un claim que no hayas verificado.
- Persiste el key ring de data protection fuera del contenedor y protégelo en
  reposo; perderlo invalida cada cookie y payload protegido.
- CORS no es una característica de seguridad: relaja la política same-origin del
  navegador. Nunca combines `AllowAnyOrigin` con credenciales.
- Codifica los datos no confiables en la salida, usa consultas parametrizadas y
  solo redirecciones locales.
- Prefiere características del framework frente a criptografía o parsing de
  tokens hechos a mano; comprueba el TFM primero.
