# 0004 - Documentación bilingüe: inglés canónico y espejo en español

- Estado: propuesto · Fecha: 2026-12-11
- Relacionado: A8 (idiomas) en [DECISIONS.md](../DECISIONS.md); implementación
  en la rama hermana `feat/w9-translate` (PR pendiente).

## Contexto

Los consumidores del repo son dos: agentes de IA (que cargan skills en
contexto) y personas hispanohablantes (que leen el proyecto y piden ayuda en
español). Hoy el cuerpo de las skills está en inglés, las `description` llevan
triggers EN/ES y `docs/public/` está en español. Eso funciona, pero deja al
lector humano sin una versión en español de los puntos de entrada de cada
skill, y un espejo completo de las referencias chocaría con los presupuestos
de tokens (referencia <= 6000, skill total <= 40000) y con la terminología
oficial de .NET, que es inglesa.

## Decisión

- **El inglés es canónico para agentes**: el cuerpo de `SKILL.md` y las
  referencias siguen en inglés y son lo que se instala en los harnesses.
- **Espejo en español de los puntos de entrada**: se mantiene una versión en
  español de la entrada de cada skill (lo que un humano lee para decidir si la
  carga), no de todas las referencias.
- **Las referencias se quedan en inglés**: el espejo completo duplicaría
  contenido, dispararía el presupuesto de contexto y traduciría nombres de API
  y conceptos que la documentación oficial solo publica en inglés; una
  traducción de referencia sería además una segunda fuente que puede divergir
  de la canónica.
- El español es para lectura humana; ante divergencia, manda el inglés.

La implementación concreta (layout de los archivos espejo, si se generan o se
escriben a mano, y cómo se valida que no derivan) pertenece a la rama hermana
`feat/w9-translate`; este ADR fija la política, no el mecanismo. Cuando ese PR
se mergee, este ADR pasa a `aceptado` y, si el mecanismo introduce decisiones
nuevas, se documentan en un ADR aparte.

## Consecuencias

- Los agentes no pagan contexto por la traducción: solo el inglés se adapta e
  instala.
- El lector humano gana un punto de entrada en su idioma sin tocar las
  referencias.
- Hay dos textos que mantener para la entrada: el espejo puede quedar
  desactualizado respecto al canónico. Mitigación: el espejo es corto y se
  revisa con el mismo PR que cambia la entrada; el inglés siempre gana.
- `docs/public/` sigue en español (A8): la documentación del proyecto no se
  duplica, ya está en el idioma del espejo.
- Los triggers de las `description` siguen siendo EN/ES: la búsqueda y el
  routing no dependen del espejo.

## Alternativas consideradas

- **Espejo completo de skills y referencias**: máximo confort humano, pero
  duplica el mantenimiento, rompe los presupuestos de tokens y arriesga
  divergencias de contenido técnico.
- **Solo inglés**: cero mantenimiento extra, pero deja fuera al lector
  hispanohablante; ya hay triggers ES, la entrada es el siguiente paso natural.
- **Español como canónico y traducción al inglés**: peor matching con la
  terminología oficial de Microsoft y con los nombres de API, que son ingleses.
- **Traducción en runtime (el agente traduce al responder)**: no requiere
  archivos espejo, pero depende del modelo y no documenta el repo para quien lo
  lee.
