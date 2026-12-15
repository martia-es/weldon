# Diseño 07: un contenedor por tarea

Estado: **Acordado** (2026-12-15). Fase 1 programada en la rama `feat/container-sandbox`.

## Objetivo

Que el trabajo de cada tarea ocurra en un entorno aislado, que se pueda inspeccionar y auditar, y que cualquiera pueda reproducir en su ordenador o en la nube con herramientas libres.

## Hoy

Los comandos usan el sandbox de macOS en el propio ordenador. Puede leer casi todos los archivos, llega a los servicios en `localhost`, no existe en Linux, y la edición de archivos va fuera de él.

## Cómo quedaría

| Se queda en tu ordenador | Va dentro del contenedor |
| --- | --- |
| Weldon, las claves del modelo, las tareas, el registro de auditoría y la publicación de la PR | Una copia del código, sus dependencias, los comandos, las ediciones, las comprobaciones y los commits |

- **Motor:** Docker o Podman, mediante su línea de comandos.
- **Un contenedor por tarea.** Se reutiliza entre sesiones. Dos sesiones a la vez en la misma tarea se bloquean.
- **Antes de aprobar la tarea** (investigación): contenedor desechable con el código en solo lectura.
- **Código:** un clon del último commit. No se monta ninguna carpeta del ordenador, así que los cambios sin commit y los archivos ignorados (como `.env`) no entran. El historial de Git sí.
- **Configuración:** `sandbox: container | local` en la metodología. `local` es el comportamiento actual.

## La receta y las cachés

- `Dockerfile.weldon` en la raíz del proyecto; si no existe, una receta por defecto.
- El molde con dependencias se identifica por el contenido de la receta y del archivo de dependencias; solo se reconstruye si cambian.
- La receta se lee siempre del proyecto principal, nunca de la copia de la tarea: el agente no puede cambiar su propio entorno.

## Seguridad

- Sin red, salvo lo que permita `network` (`none | setup | all`, como ahora). La construcción del molde usa red.
- Usuario sin privilegios, sin capacidades extra, con límites de memoria, CPU y procesos.
- No se pasan claves ni el socket del motor.
- En Mac, los contenedores corren dentro de una máquina virtual. En Linux comparten el núcleo del sistema, un aislamiento más débil.

## Cómo vuelven los cambios

El agente hace commit dentro. Weldon saca los commits como un paquete de Git (`git bundle`) y los trata como no fiables: antes de incorporarlos a la rama `weldon/...` comprueba en tu ordenador que solo tocan los archivos permitidos por la tarea y que no modifican el estado de Weldon. Después se revisan y publican como hoy.

## Auditoría

En `~/.weldon/audit/<proyecto>/<tarea>/`, escrito por Weldon desde fuera (el contenedor no puede alterarlo):

- `commands.jsonl`: cada comando y edición, con fecha, sesión, resultado y salida.
- `changes.bundle`: los commits.
- `environment.json`: imagen usada, límites y permisos de red.
- `files.txt`: qué cambió en el sistema de archivos del contenedor.
- Bajo demanda, una foto completa del contenedor (ocupa cientos de MB).

Los secretos se ocultan con el mismo filtro que la telemetría, que puede dejar pasar alguno.

El contenedor queda parado hasta que lo borres: `weldon sandbox list`, `weldon sandbox shell T-0001`, `weldon sandbox rm T-0001`.

## Encaje en el código

El entorno (`runner`, `repository`, `files`) pasa a tener una segunda implementación en `src/adapters/out/container/`. Cambios necesarios:

- `ProjectFiles` es síncrono: o se llama al motor de forma síncrona, o el puerto pasa a ser asíncrono.
- El commit escribe también los archivos de tareas, que viven fuera: hay que copiarlos dentro antes.
- Los worktrees actuales se sustituyen, en modo contenedor, por el clon de dentro.

## Tiempos medidos

Este proyecto, Podman 5.6 en un Mac con Apple Silicon: molde base 3,4 s (Node ya descargado), dependencias 11 s, crear contenedor 0,2-0,3 s, copiar código 0,2 s. No se han medido los tests, varias tareas a la vez ni proyectos grandes.

## Estado de la fase 1

Hecho: contenedor por tarea con copia por clon, comandos, archivos y Git dentro, red cortada salvo el `setup`, importación de commits con comprobación de alcance, y auditoría (`commands.jsonl`, `changes.bundle`, `environment.json`, `files.txt`). Probado con Podman real en `test/container.test.ts`.

Diferencias con lo propuesto: la investigación (antes de aprobar) sigue en el sandbox local; los archivos de tareas se quedan en el proyecto, no en el contenedor; no hay caché de dependencias, así que el `setup` se repite en cada tarea; el contenedor de investigación desechable, `weldon sandbox` y la foto completa quedan para la fase 2. Tiempos reales de la prueba automática: unos 6 s por tarea nueva (el motor tarda cerca de 0,6 s por comando en esta máquina).

## Fases

1. Comandos, archivos y Git dentro del contenedor, con `commands.jsonl` y vuelta de los commits.
2. Caché de moldes, comandos `weldon sandbox` y resto de la auditoría.
3. Guía para la nube: instalar Weldon y el motor en un servidor.

## Fuera de la primera versión

Registro de intentos de red (necesita un filtro intermedio), contenedores en una máquina remota distinta de la de Weldon y servicios auxiliares como bases de datos.

## Decisiones

1. Se activa a mano (`sandbox: container`), hasta que esté probado.
2. Contenedores y auditoría se conservan hasta borrarlos a mano.
3. Los commits no se firman, así que las claves no hacen falta en el contenedor.
