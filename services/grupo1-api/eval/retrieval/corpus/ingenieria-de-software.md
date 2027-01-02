# Apuntes de Ingeniería de Software

Semestre 2026-II | Escuela de Computación | Prof. Carlos Mendoza | Sección 01

Estos apuntes reúnen la teoría vista en clase, las convenciones del proyecto semestral y las fechas oficiales del plan de evaluación de Ingeniería de Software.

## Plan de Evaluación y Fechas Importantes

La calificación definitiva de Ingeniería de Software se calcula sobre 20 puntos distribuidos en cuatro componentes evaluativos durante las dieciséis semanas del semestre.

| Evaluación | Porcentaje | Fecha | Modalidad |
| --- | --- | --- | --- |
| Parcial 1 (Unidades 1 y 2) | 30% | 20 de mayo de 2026 | Individual, escrito |
| Quizzes y talleres cortos | 15% | Semanas 4, 7 y 11 | Individual o en parejas |
| Parcial 2 (Unidades 3 y 4) | 25% | 24 de junio de 2026 | Individual, escrito |
| Proyecto final integrador | 30% | 15 de julio de 2026 | Equipo de 4 estudiantes |

Para aprobar Ingeniería de Software sin presentar reparación se exige una nota acumulada mínima de 10 puntos y la asistencia obligatoria a la defensa del proyecto final.

El examen de reparación de Ingeniería de Software está fijado para el 29 de julio de 2026 y sustituye únicamente el promedio de los dos parciales teóricos, manteniendo la nota del proyecto.

Las entregas tardías del proyecto en Ingeniería de Software tienen una penalización fija de 2 puntos por cada 24 horas de retraso, hasta un máximo de dos días calendario.

## Unidad 1: Procesos y Metodologías de Desarrollo

### Modelos Tradicionales

El ciclo de vida en cascada organiza las fases de requisitos, diseño, implementación, verificación y mantenimiento en una secuencia estricta donde cada etapa requiere aprobación formal antes de avanzar.

El modelo en V extiende la secuencia en cascada emparejando cada fase de desarrollo con un nivel específico de pruebas: requisitos con aceptación, diseño arquitectónico con integración y diseño detallado con pruebas unitarias.

El desarrollo en espiral propuesto por Barry Boehm incorpora el análisis explícito de riesgos en cada iteración, permitiendo construir prototipos tempranos antes de comprometer recursos en la implementación completa.

### Metodologías Ágiles

El marco de trabajo Scrum estructura el desarrollo en iteraciones de duración fija llamadas sprints, que en nuestro curso deben durar exactamente dos semanas calendario.

Los tres roles principales en Scrum son:

- Product Owner: prioriza el backlog del producto y maximiza el valor entregado al cliente.
- Scrum Master: facilita las ceremonias, protege al equipo de interrupciones y elimina impedimentos.
- Developers: equipo autoorganizado y multifuncional encargado de construir el incremento utilizable.

La reunión diaria o daily standup tiene un límite estricto de quince minutos y no se utiliza para resolver problemas técnicos en profundidad, sino para sincronizar el avance y detectar bloqueos.

Kanban evita las iteraciones con fechas fijas y gestiona el flujo continuo mediante un tablero visual con límites explícitos de trabajo en progreso en cada columna.

## Unidad 2: Ingeniería de Requisitos

Los requisitos funcionales describen servicios concretos, entradas, salidas y comportamientos observables que el sistema debe ejecutar cuando interactúa con un usuario o servicio externo.

Los requisitos no funcionales especifican restricciones y atributos de calidad como disponibilidad, tiempo de respuesta, portabilidad y cumplimiento normativo que condicionan cómo debe operar el sistema.

Las historias de usuario siguen la plantilla estándar "Como [rol], quiero [acción], para [beneficio]" y se complementan con criterios de aceptación verificables redactados en formato Dado-Cuando-Entonces.

El criterio INVEST permite auditar la calidad de cada historia de usuario verificando que sea independiente, negociable, valiosa, estimable, pequeña y comprobable.

La técnica de priorización MoSCoW clasifica los requisitos en cuatro categorías: Must have (imprescindibles), Should have (importantes), Could have (deseables) y Won't have (excluidos en la versión actual).

En la entrevista de elicitación se recomienda formular preguntas abiertas al inicio para descubrir el dominio del negocio y preguntas cerradas al final para confirmar reglas ambiguas.

La matriz de trazabilidad de requisitos vincula cada necesidad del cliente con su caso de uso, módulo de diseño y caso de prueba correspondiente, facilitando el análisis de impacto ante cambios.

## Unidad 3: Diseño, Arquitectura y Calidad de Software

### Principios de Diseño Modular

La cohesión funcional representa el grado más alto y deseable de cohesión: todas las instrucciones dentro de un módulo colaboran directamente para cumplir una única tarea bien definida.

La cohesión coincidental es el nivel más bajo y debe evitarse, pues agrupa rutinas sin relación lógica dentro de un mismo archivo o clase únicamente por conveniencia momentánea.

El bajo acoplamiento entre módulos garantiza que una modificación interna en un componente afecte lo menos posible a los demás, comunicándose solo a través de interfaces estables.

Los principios SOLID orientan el diseño orientado a objetos para lograr código mantenible y extensible:

- Responsabilidad Única (SRP): cada clase debe tener una sola razón para cambiar.
- Abierto/Cerrado (OCP): abierto para extensión, pero cerrado para modificación directa.
- Sustitución de Liskov (LSP): las subclases deben poder reemplazar a su clase base sin alterar el comportamiento esperado.
- Segregación de Interfaces (ISP): es preferible tener varias interfaces pequeñas y específicas antes que una interfaz general enorme.
- Inversión de Dependencias (DIP): los módulos de alto nivel deben depender de abstracciones, no de implementaciones concretas.

### Estilos Arquitectónicos y Patrones

La arquitectura en capas separa las responsabilidades del sistema en niveles jerárquicos como presentación, lógica de negocio y persistencia, restringiendo las llamadas hacia la capa inmediatamente inferior.

El patrón Modelo-Vista-Controlador (MVC) divide la aplicación en tres componentes para desacoplar la representación visual de la lógica de dominio y del manejo de peticiones del usuario.

El patrón Singleton restringe la instanciación de una clase a una única instancia global y ofrece un punto de acceso centralizado, aunque su uso excesivo dificulta las pruebas unitarias.

El patrón Observer define una dependencia de uno a muchos entre objetos para que, cuando el sujeto cambie de estado, todos los suscriptores registrados reciban notificación automática.

El patrón Strategy encapsula una familia de algoritmos intercambiables detrás de una interfaz común, permitiendo seleccionar el comportamiento adecuado en tiempo de ejecución sin largas cadenas de condicionales.

## Unidad 4: Pruebas, Métricas y Control de Versiones

### Verificación, Validación y Estrategias de Prueba

La verificación responde a la pregunta "¿estamos construyendo el producto correctamente?" comprobando mediante revisiones y pruebas que el software cumple las especificaciones técnicas establecidas.

La validación responde a la pregunta "¿estamos construyendo el producto correcto?" evaluando junto al cliente final si el sistema resuelve la necesidad real del negocio.

Las pruebas de caja blanca inspeccionan la estructura interna del código fuente para garantizar que cada rama, bucle y condición lógica sea ejecutada al menos una vez.

Las pruebas de caja negra evalúan el comportamiento externo del sistema únicamente a partir de sus entradas, salidas y especificaciones funcionales, sin conocer el código interno.

La técnica de partición de equivalencia divide el dominio de entrada en clases donde se espera un comportamiento similar, reduciendo el número total de casos de prueba necesarios.

El análisis de valores frontera complementa la partición de equivalencia seleccionando datos justo en los límites inferior, superior y adyacentes, donde suelen concentrarse los defectos de condición.

### Métricas de Complejidad y Estimación

La complejidad ciclomática de McCabe mide la cantidad de caminos linealmente independientes a través del grafo de flujo de control de una función para estimar su esfuerzo mínimo de prueba.

```text
V(G) = E - N + 2P
donde:
  E = número de aristas del grafo de flujo
  N = número de nodos (bloques básicos)
  P = número de componentes conexos (usualmente 1)
```

En clase acordamos que cualquier función con una complejidad ciclomática superior a 10 debe refactorizarse dividiéndola en subfunciones más pequeñas y legibles.

Los puntos de historia son una unidad relativa de estimación ágil basada en la secuencia de Fibonacci que pondera esfuerzo, complejidad e incertidumbre sin equivaler directamente a horas.

Los puntos de función estiman el tamaño funcional del software desde la perspectiva del usuario contabilizando entradas, salidas, consultas e interfaces externas con independencia del lenguaje.

El índice de mantenibilidad combina volumen de Halstead, complejidad ciclomática y líneas de código en una escala numérica donde valores altos indican un código más fácil de evolucionar.

### Control de Versiones y Flujo en Git

En nuestro repositorio del proyecto usamos GitFlow simplificado con tres tipos de ramas principales:

| Rama | Propósito | Permite push directo |
| --- | --- | --- |
| main | Código estable listo para entrega o producción | No, solo por Pull Request |
| develop | Integración continua de funcionalidades del sprint | No, solo por Pull Request |
| feature/* | Desarrollo aislado de cada historia de usuario | Sí, por el responsable |

El comando `git merge` integra los cambios de una rama en otra creando un commit de fusión que preserva intacto el historial cronológico y la bifurcación original.

El comando `git rebase` reubica los commits de una rama sobre la punta de otra reescribiendo los identificadores SHA para producir un historial estrictamente lineal.

Un commit sigue la convención Conventional Commits utilizando prefijos como `feat:`, `fix:`, `docs:`, `refactor:` y `test:` para facilitar la generación automática del historial de cambios.

```bash
# Flujo diario recomendado para una historia de usuario
git checkout develop
git pull origin develop
git checkout -b feature/IS-14-login
git commit -m "feat(auth): agregar validación de sesión"
git push -u origin feature/IS-14-login
```

### Integración Continua y Deuda Técnica

La integración continua ejecuta automáticamente la compilación, el análisis estático y la suite de pruebas unitarias cada vez que un desarrollador abre o actualiza un Pull Request.

La deuda técnica cuantifica el costo adicional de mantenimiento futuro provocado por tomar atajos de diseño o posponer refactorizaciones para cumplir una fecha de entrega inmediata.

La cobertura de ramas mide el porcentaje de decisiones booleanas verdaderas y falsas ejecutadas durante las pruebas; para el proyecto final exigimos al menos 75% de cobertura de líneas.
