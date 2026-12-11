---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-testing`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# Testing en .NET (xUnit)

## Cuándo usarla

- Crear o reorganizar proyectos de test.
- Elegir entre Fact/Theory, class fixtures y collection fixtures.
- Tests async, `IAsyncLifetime`, paralelismo y suites flaky.
- Tests de integración con bases de datos/contenedores.

## Checklist

1. ¿Qué versión mayor de xUnit? v3 es la línea actual; v2 sigue mantenida.
   Revisa las versiones de paquete en el `.csproj` antes de escribir atributos.
2. Los tests unitarios deben ser deterministas y aislados: sin estado mutable
   compartido.
3. Un fixture es para setup caro de *solo lectura*; el estado que muta
   pertenece a cada test o a una factory.
4. El paralelismo es por colección de test: las clases corren en paralelo por
   defecto.
5. Para tests de integración prefiere una dependencia real (Testcontainers) antes que mocks
   de la base de datos.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/xunit.md](references/xunit.md) | Facts, theories, fixtures, colecciones, assertions, async, paralelización |
| [references/testcontainers-integration.md](references/testcontainers-integration.md) | Dependencias reales: builders de contenedor, wait strategies, fixtures, Ryuk, `WebApplicationFactory`, bases de datos paralelas, CI sin Docker |
| [references/mocking-and-fakes.md](references/mocking-and-fakes.md) | Fakes frente a mocks frente a stubs, NSubstitute o Moq, fakes escritos a mano, `TimeProvider`/`FakeTimeProvider`, fakes de `HttpMessageHandler`, sobre-mockeo |

## Reglas de oro

- Un test que falla aleatoriamente es un bug del test o del contrato de
  concurrencia; no lo tapes con reintentos.
- Nombra los tests por comportamiento, no por nombre de método.
- Afirma un resultado lógico por test.
