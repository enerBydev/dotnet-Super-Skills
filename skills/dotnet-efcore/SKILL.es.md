---
translation_of: SKILL.md
language: es
source_verified: "2026-12-10"
---

> Espejo para personas de `dotnet-efcore`: los agentes cargan `SKILL.md` (el inglés es la versión canónica).

# EF Core

## Cuándo usarla

- Diseño de modelo/DbContext, relaciones, configuraciones.
- Migraciones, cambios de esquema y aplicación en producción.
- Consultas lentas, N+1, sobrecarga del tracking, paginación, operaciones bulk.
- Errores específicos del proveedor.

Para el cableado de ciclos de vida DI de `DbContext` carga `dotnet-core`; para
proyectos de test `dotnet-testing`.

## Checklist

1. ¿Qué proveedor y qué versión de EF Core? El paquete del proveedor debe
   coincidir con la versión mayor de EF.
2. ¿La consulta es de solo lectura? `AsNoTracking()` + proyección primero.
3. Inspecciona el SQL (`ToQueryString()` o logging) antes de optimizar.
4. Nunca edites una migración ya aplicada fuera de tu máquina: añade una nueva.
5. `DbContext` es scoped y no es thread-safe: nunca lo reutilices en tareas
   paralelas.

## Referencias

| Archivo | Cárgalo cuando |
| --- | --- |
| [references/migrations.md](references/migrations.md) | Crear/aplicar migraciones, despliegues a producción, conflictos de equipo |
| [references/query-performance.md](references/query-performance.md) | Consultas lentas, N+1, tracking, split queries, operaciones bulk |
| [references/transactions-and-concurrency.md](references/transactions-and-concurrency.md) | Transacciones, execution strategies, savepoints, aislamiento, tokens de concurrencia |

## Reglas de oro

- Los cambios de esquema en producción pasan por scripts o bundles revisados,
  no por `Database.Migrate()` al arrancar.
- Mide con SQL real antes de cambiar índices o la forma de la consulta.
- El proveedor InMemory no es una base de datos relacional: no pruebes
  comportamiento relacional con él.
