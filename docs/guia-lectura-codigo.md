# Guía para leer el código de Weldon

Esta guía está pensada para leer el código con el editor abierto, siguiendo una petición desde que la escribes hasta que se revisa y entrega. No hace falta leer el repositorio en orden alfabético. Empieza por el recorrido principal, vuelve después a los temas que te interesen y usa el índice final para localizar las demás funciones.

**Alcance:** código propio de `src/`, `test/`, `evals/` y `scripts/`, además de los archivos de configuración que determinan cómo se ejecuta. Los entornos instalados, dependencias, resultados generados y documentación histórica no son código fuente propio. Los enlaces son relativos a esta guía. El índice final identifica declaraciones con nombre; las funciones anónimas y las implementaciones declaradas dentro de objetos se entienden en su archivo y se señalan en las secciones correspondientes. El código es la fuente de verdad si la guía queda desactualizada.

## Antes de empezar: cómo está organizado

Weldon separa el significado de las cosas de los detalles para hacerlas funcionar:

- **`domain/`**: qué es una tarea, qué estados tiene y qué reglas permiten pasar de uno a otro. No necesita saber cómo se guardan los archivos ni cómo se muestra la terminal.
- **Contratos junto a cada área de `application/`**: interfaces. Por ejemplo, qué operaciones debe ofrecer un repositorio Git o un proveedor de modelos. Son interfaces, no las implementaciones reales.
- **`application/`**: organiza los casos de uso: conversar con el modelo, ejecutar herramientas, verificar una tarea o pedir una decisión.
- **`adapters/`**: conecta esos contratos con cosas concretas: terminal, disco, Git, modelo, sandbox y telemetría.
- **`main.ts`**: crea las piezas y las conecta. Se suele llamar *composition root*.

Una buena forma de seguir una llamada es: **interfaz y uso en `application` → implementación en `adapters`**. Cuando veas `workspace`, piensa en la información y servicios compartidos por la conversación y la tarea activa.

## Primera vuelta: una petición de principio a fin

```mermaid
flowchart TD
  A[main: arranque y conexiones] --> B[repl: entrada de terminal]
  B --> C{¿Comando /?}
  C -- Sí --> D[slash: comando]
  C -- No --> E[turn: mostrar turno]
  E --> F[loop: consultar modelo]
  F --> G[tools: ejecutar llamada]
  G --> F
  F --> H[task-decisions: decisión humana]
  H --> I[definition / todo / verify]
  I --> J[checks, Git y entrega]
```

1. Abre [`main.ts`](../src/main.ts) **por abajo**. `main` decide si ejecuta un subcomando o inicia una conversación; `startConversation` abre modelo, sesión, espacio de trabajo y terminal. `openWorkspace` reúne los servicios y recupera la tarea al reanudar; `enableTelemetry` activa telemetría si está configurada; `createFlow` conecta la interfaz, el agente, las comprobaciones y el aislamiento. Vuelve a este archivo cuando no sepas de dónde sale una dependencia.
2. Sigue a [`conversation.ts`](../src/adapters/in/cli/conversation.ts). `repl` mantiene la conversación; `handleInput` distingue comandos de mensajes; `showNextStep` y `statusLine` preparan la información visible. Un comando va a [`slash-commands.ts`](../src/adapters/in/cli/commands/slash-commands.ts): lee la lista `COMMANDS` y después `runCommand` para ver cómo se ejecuta cada entrada.
3. Un mensaje normal llega a `sendToAgent` en [`conversation.ts`](../src/adapters/in/cli/conversation.ts). `runAndShowTurn` conecta el turno con su presentación; `continueWhileStepLimited` ofrece continuar si se agotan los pasos.
4. Abre [`agent-loop.ts`](../src/application/agent/agent-loop.ts). `runTurn` envuelve el turno y su telemetría; `runAgentLoop` repite llamadas al modelo; `requestReply` construye la petición, compacta si hace falta y guarda la respuesta; `runToolCall` ejecuta cada herramienta y guarda su resultado; `textShownToUser` extrae el texto para la traza. Lee el bucle antes de entrar en cada detalle.
5. En [`tool-registry.ts`](../src/application/agent/tools/tool-registry.ts), `allowedToolDefinitions` decide qué descripciones recibe el modelo y `runTool` vuelve a comprobar permisos al ejecutar. Cada herramienta tiene su archivo en las carpetas `files/`, `tasks/`, `commands/` y `git/`, descritas más abajo.
6. Cuando termina el turno, sigue [`task-decisions.ts`](../src/application/workflow/task-decisions.ts): `offerNextDecisions` repite decisiones pendientes y `offerDecision` despacha según el estado. De ahí se salta a `decisions/approve-definition.ts`, `start-implementation.ts` o `review-result.ts`.

**Ejercicio:** sigue una llamada a `edit_file`: desde `runToolCall`, pasa por `runTool`, encuentra la herramienta en `files/edit-file.ts` y sigue el contrato de archivos hasta `adapters/out/files/local-project-files.ts`. Después compara ese permiso con la comprobación al hacer commit.

## Segunda vuelta: la tarea y sus reglas

Lee estos archivos juntos, antes de profundizar en los menús:

1. [`task.ts`](../src/domain/task/task.ts): es el vocabulario de la tarea. Empieza por los tipos y constantes; sigue con `parseTask` y `serializeTask`, que convierten entre texto y objeto. `parseSections` divide el Markdown; `openQuestions`, `suggestedAnswers` y `recordAnswer` manejan dudas; `allowedFiles`, `writeScope` e `isFileAllowed` interpretan el alcance de archivos; `criteria` y `assumptions` extraen información; `definitionHash` identifica la definición aprobada; `replaceSection` y `addHistory` actualizan el contenido. [`frontmatter.ts`](../src/domain/task/frontmatter.ts) separa la cabecera YAML del cuerpo.
2. [`methodology.ts`](../src/domain/workflow/methodology.ts): empieza por la metodología predeterminada y el tipo `Methodology`. `parseMethodology` carga y valida la configuración; `validateGates` y `validateSettings` comprueban nombres y opciones; `serializeMethodology` vuelve a escribirla; `allowsNetwork` responde si un tipo de ejecución tiene acceso a red.
3. [`transitions.ts`](../src/domain/workflow/transitions.ts): mira primero los estados y transiciones, luego `transition`. Las funciones auxiliares comprueban aprobaciones, secciones, criterios y checks; `unmetReason` traduce una condición a su incumplimiento. `approve` y `approveDefinition` registran aprobaciones; `setBlocked`, `cancelTask` y `reopenTask` gestionan el ciclo de vida. Aquí se decide si una transición es válida, no se dibuja el menú.
4. [`workspace.ts`](../src/application/workflow/workspace.ts): `Workspace` agrupa proyecto y conversación; `currentCommit` obtiene la revisión, `activeTask` resuelve la tarea activa y `activate` la vincula a la sesión.
5. [`task-lifecycle.ts`](../src/application/workflow/task-lifecycle.ts): `block`, `unblock`, `cancel` y `reopen` aplican las operaciones de ciclo de vida usando el registro; `canSwitchTask` y `activateIfFree` controlan la selección de tarea.

## Tercera vuelta: decisiones humanas y verificación

- [`decision-context.ts`](../src/application/workflow/decisions/decision-context.ts) define las dependencias que reciben los manejadores. Es el contrato compartido por los tres archivos siguientes.
- [`approve-definition.ts`](../src/application/workflow/decisions/approve-definition.ts): `isDefinitionReadyToApprove` comprueba si se puede ofrecer aprobación; `offerDefinitionDecision` presenta las alternativas; `answerOpenQuestions` y `askQuestion` recorren las dudas; `formatDefinitionSummary` y `formatDefinition` preparan lo que se enseña.
- [`start-implementation.ts`](../src/application/workflow/decisions/start-implementation.ts): `offerImplementation` pregunta si empezar y `startImplementation` prepara el aislamiento y arranca el trabajo.
- [`review-result.ts`](../src/application/workflow/decisions/review-result.ts): `reviewResult` coordina la revisión; `offerFix` trata los checks fallidos; `acceptOrReject` presenta el resultado; `acceptAndDeliver` acepta y entrega; `rejectAndAskForFix` devuelve el trabajo al agente.
- [`task-review.ts`](../src/application/workflow/task-review.ts): `requiresChecks` determina si hacen falta; `runChecks` los ejecuta y registra; `taskDiff` obtiene el diff; `acceptResult` y `rejectResult` aplican la decisión. Compáralo con las condiciones de `transitions.ts`: el menú coordina, el dominio valida.

**Ejercicio:** sigue la aceptación desde `reviewResult` hasta `acceptResult`, y después hasta `deliver` en el adaptador de worktrees. Fíjate en qué información queda registrada y qué ocurre si la entrega falla.

## Cuarta vuelta: modelo, contexto y herramientas

- [`system-prompt.ts`](../src/application/agent/system-prompt.ts): `INSTRUCTIONS` es el texto base; `readProjectInstructions` busca las instrucciones del proyecto; `systemPrompt` compone instrucciones, metodología y tarea activa. `xmlSection` da forma a las secciones.
- [`session.ts`](../src/application/agent/session.ts): la clase `Session` mantiene mensajes y entradas de sesión. Lee su constructor, `addMessage`, `saveFailedReply`, `saveSummary`, `saveUncommittedFiles`, `totalUsage` y `messagesForModel`. `harnessMessage` y `approvalMessage` generan avisos para el modelo.
- [`compact-session.ts`](../src/application/agent/compact-session.ts): `estimateTokens` estima tamaño; `findRecentStart` decide qué conservar; `toTranscriptLine` transforma mensajes antiguos; `compactIfNeeded` pide y guarda el resumen cuando toca.
- [`tool.ts`](../src/application/agent/tools/tool.ts): define `Tool`, la forma de una llamada y `defineTool`; `requiredString` valida argumentos de texto. Cada herramienta combina descripción, condición de disponibilidad y ejecución.
- [`language-model.ts`](../src/application/models/language-model.ts) define el contrato de streaming; [`pi-ai.ts`](../src/adapters/out/models/pi-ai.ts) lo implementa. Empieza por `piProvider`, luego `loadModels` y `loadProvider`; `activeModel` permite consultar y cambiar el modelo; `piCatalog` sirve al asistente de configuración. `testModel` comprueba una elección.

## Quinta vuelta: archivos, Git y aislamiento

- [`local-project-files.ts`](../src/adapters/out/files/local-project-files.ts): `projectFiles` construye el adaptador; `resolveReadablePath` y `resolveWritablePath` validan rutas; `search` busca; `editFile` realiza sustituciones. Lee también las operaciones `read` y `list` del objeto devuelto.
- [`preexisting-changes.ts`](../src/application/git/preexisting-changes.ts): `uncommittedSessionFiles` identifica trabajo de la sesión y `preexistingChangesOnResume` reconstruye la base previa al reanudar.
- [`commit-task-changes.ts`](../src/application/git/commit-task-changes.ts): `commitSessionChanges` filtra cambios previos, comprueba el alcance, crea el commit y lo registra en la tarea.
- [`exec.ts`](../src/adapters/out/git/exec.ts) contiene las operaciones básicas para invocar Git; [`repository.ts`](../src/adapters/out/git/repository.ts) implementa el puerto: raíz, HEAD, archivos modificados, hashes, commit y diff.
- [`worktree.ts`](../src/adapters/out/git/worktree.ts): `createIsolation` conecta las operaciones de disco y Git con los flujos de aplicación. [`start-task-worktree.ts`](../src/application/git/start-task-worktree.ts) decide cómo preparar la rama y el worktree; [`deliver-task.ts`](../src/application/git/deliver-task.ts) coordina la entrega y conserva el worktree si falla la publicación.
- [`describe-pull-request.ts`](../src/application/git/describe-pull-request.ts): `describePullRequest` compone el texto; `sanitize`, `withoutCodeBlocks` y las funciones auxiliares filtran información y formatean secciones.
- [`pull-request.ts`](../src/adapters/out/git/pull-request.ts): `remoteOf` consulta el remoto y `openPullRequest` realiza la entrega mediante Git y `gh`.
- [`run-agent-command.ts`](../src/application/commands/run-agent-command.ts): `bash` aplica las reglas de ejecución de comandos de la aplicación. [`execute-command.ts`](../src/adapters/out/commands/execute-command.ts) conecta el puerto con el sandbox. En [`sandbox.ts`](../src/adapters/out/commands/sandbox.ts), lee `sandboxProfile` y `sandboxCommand`: construyen restricciones. `commandEnv` y `run` están en `run-process.ts` y gestionan el entorno, el proceso, el timeout y la cancelación. `hasSandbox`, `resolveSymlinks` y `gitDirs` ayudan a preparar ese entorno.
- [`local.ts`](../src/adapters/out/local.ts): `localMachine` agrupa las implementaciones locales de archivos, Git y ejecución.

## Sexta vuelta: persistencia, configuración y telemetría

- [`task-files.ts`](../src/adapters/out/tasks/task-files.ts): `FileTaskRegistry` crea, carga, guarda y enumera tareas en disco. Sigue `create`, `load`, `save`, `list` e `ids`.
- [`session-files.ts`](../src/adapters/out/sessions/session-files.ts): `sessionFile` crea el almacén JSONL con `load` y `append`; `listSessions` busca sesiones anteriores. Relaciónalo con `Session`.
- [`methodology-file.ts`](../src/adapters/out/configuration/methodology-file.ts): `loadMethodology` elige y carga la metodología disponible.
- [`project-setup.ts`](../src/adapters/out/configuration/project-setup.ts): `projectSetup` implementa operaciones del proyecto para el asistente de inicialización, incluyendo metodología, Git y `.gitignore`.
- [`user-settings.ts`](../src/adapters/out/configuration/user-settings.ts): `userSettings` implementa la lectura y escritura de ajustes personales, modelo y claves.
- [`initialize-project.ts`](../src/application/onboarding/initialize-project.ts): `runInit` dirige la configuración del proyecto; `chooseMethodology`, `askChecks`, `askDelivery` y `completeMethodology` reúnen decisiones; `buildMethodology` construye el resultado y `offerGitignore` ofrece ignorar los archivos de Weldon.
- [`configure-weldon.ts`](../src/application/onboarding/configure-weldon.ts): `runSetup` dirige la configuración personal; las funciones `choose*`, `askKey`, `saveChoice`, `offerTest` y `offerPersonalMethodology` gestionan modelo, credenciales y metodología.
- [`observe-application.ts`](../src/application/telemetry/observe-application.ts): `observedProvider` envuelve llamadas al modelo; `observedRegistry` observa cambios en tareas; `changes` calcula diferencias para eventos. La lógica principal sigue funcionando a través de los puertos.
- [`memtrace.ts`](../src/adapters/out/telemetry/memtrace.ts): `memtraceSettings` lee configuración y `memtraceTelemetry` conecta el puerto de telemetría con MemTrace. Busca `start` y `close` para seguir el ciclo de trazas.

## Séptima vuelta: terminal

Vuelve al adaptador de entrada cuando ya entiendas el flujo de aplicación:

- [`conversation-guide.ts`](../src/adapters/in/cli/conversation-guide.ts): `placeholder` y `nextStep` calculan ayudas según el estado; `spent` formatea consumo.
- [`resume-session.ts`](../src/adapters/in/cli/commands/resume-session.ts): `chooseSession` elige qué conversación reanudar.
- [`slash-commands.ts`](../src/adapters/in/cli/commands/slash-commands.ts): además de `COMMANDS`, revisa `runCommand`, `findCommand`, `help`, `featuredCommands` y `pickCommand`; cada entrada contiene su propia acción.
- [`terminal.ts`](../src/adapters/in/cli/ui/terminal.ts): `openTerminal` compone lectura, menús, confirmaciones, cancelación y cierre. Las funciones internas implementan la interfaz que usa la aplicación.
- [`setup-prompts.ts`](../src/adapters/in/cli/ui/setup-prompts.ts): `terminalPrompter` adapta preguntas de configuración a la biblioteca de prompts; `answered` trata las respuestas canceladas.
- [`render-conversation.ts`](../src/adapters/in/cli/ui/render-conversation.ts): formato de texto, historial, actividad y streaming. Empieza por `replyRenderer`, sigue `typewriter` y `activityLine`, y consulta `format`, `wrap` y `history` para la presentación.
- [`render-views.ts`](../src/adapters/in/cli/ui/render-views.ts): prepara texto de tablero, listas, tarea y diff; `columns`, `boardText`, `checklist`, `taskText` y `colorDiff` son sus puntos de entrada.
- [`banner.ts`](../src/adapters/in/cli/ui/banner.ts): genera logo, caja de bienvenida y resumen visual de metodología.
- [`mount.ts`](../src/adapters/in/cli/ui/ink/mount.ts): `mount` monta y desmonta una vista Ink. [`input.ts`](../src/adapters/in/cli/ui/ink/input.ts) implementa el cuadro de entrada; [`line.ts`](../src/adapters/in/cli/ui/ink/line.ts) contiene edición, cursor e historial; [`board.ts`](../src/adapters/in/cli/ui/ink/board.ts) dibuja el tablero y procesa navegación y selección.

## Los contratos: dónde mirar si una llamada parece desaparecer

Los contratos situados en las áreas de [`src/application/`](../src/application/) definen tipos e interfaces, así que muchas veces no contienen un cuerpo ejecutable:

| Archivo | Qué contrato describe | Implementación o uso principal |
|---|---|---|
| [model.ts](../src/application/models/language-model.ts) | Proveedor y modelo activo | `adapters/out/model/pi-ai.ts` |
| [model-catalog.ts](../src/application/models/model-catalog.ts) | Catálogo y prueba de modelos | `pi-ai.ts`, onboarding |
| [project-services.ts](../src/application/workflow/project-services.ts) | Reúne servicios de archivos, Git y comandos | contratos de cada capacidad |
| [task-registry.ts](../src/application/tasks/task-repository.ts) | Almacén de tareas | `storage/task-files.ts` |
| [session-store.ts](../src/application/sessions/session-repository.ts) | Almacén y resumen de sesiones | `storage/session-files.ts` |
| [flow-ui.ts](../src/application/user-interface/task-decision-ui.ts) | Operaciones de interfaz del flujo | `ui/terminal.ts` |
| [prompter.ts](../src/application/onboarding/setup-prompter.ts) | Preguntas del asistente de configuración | `ui/prompt.ts` |
| [project-setup.ts](../src/application/onboarding/project-setup.ts) | Operaciones de inicialización del proyecto | `storage/project-setup.ts` |
| [user-settings.ts](../src/application/onboarding/user-settings.ts) | Ajustes y credenciales personales | `storage/user-settings.ts` |
| [telemetry.ts](../src/application/telemetry/telemetry.ts) | Trazas y resultados observados | `telemetry/memtrace.ts` |

## Pruebas: leer el comportamiento con ejemplos

Cada archivo de [`test/`](../test/) se ejecuta con el runner de Node. Los nombres de los tests y sus datos suelen ser la forma más rápida de entender un caso límite. Lee el código del producto correspondiente en paralelo:

| Archivo | Qué zona ayuda a entender |
|---|---|
| [agent.test.ts](../test/agent.test.ts) | Bucle del agente y herramientas. |
| [architecture.test.ts](../test/architecture.test.ts) | Restricciones de dependencias entre capas. |
| [compact.test.ts](../test/compact.test.ts) | Resumen y límites de contexto. |
| [evals.test.ts](../test/evals.test.ts) | Infraestructura y casos de evaluación. |
| [guide.test.ts](../test/guide.test.ts) | Indicaciones de la interfaz. |
| [implementation.test.ts](../test/implementation.test.ts) | Herramientas de implementación. |
| [pull-request.test.ts](../test/pull-request.test.ts) | Descripción y entrega de PR. |
| [render.test.ts](../test/render.test.ts) | Presentación de la terminal. |
| [resilience.test.ts](../test/resilience.test.ts) | Comportamiento ante errores y recuperación. |
| [resume.test.ts](../test/resume.test.ts) | Reanudación de sesiones. |
| [scope.test.ts](../test/scope.test.ts) | Límites de archivos y alcance. |
| [setup.test.ts](../test/setup.test.ts) | Configuración inicial. |
| [slash.test.ts](../test/slash.test.ts) | Comandos de barra. |
| [task-decisions.test.ts](../test/task-decisions.test.ts) | Decisiones humanas y coordinación. |
| [telemetry.test.ts](../test/telemetry.test.ts) | Instrumentación y eventos. |
| [ui.test.ts](../test/ui.test.ts) | Vistas e interacción de terminal. |
| [verify.test.ts](../test/verify.test.ts) | Comprobaciones y revisión. |
| [workflow.test.ts](../test/workflow.test.ts) | Tareas, reglas y transiciones. |
| [worktree.test.ts](../test/worktree.test.ts) | Aislamiento y worktrees. |

Los callbacks pasados a `test(...)` son el cuerpo de cada caso; no aparecen como funciones con nombre en el índice. Ejecuta `npm test` para la batería y `npm run typecheck` para los tipos.

## Evaluaciones: medir el comportamiento del agente

Las evaluaciones son distintas de los tests unitarios: ejecutan casos del agente y pueden llamar a un modelo real, con coste. Lee [`evals/README.md`](../evals/README.md) antes de lanzarlas.

1. [`evals/dataset/cases.ts`](../evals/dataset/cases.ts) reúne casos y define su estructura; [`cases-base.ts`](../evals/dataset/cases-base.ts), [`cases-extra.ts`](../evals/dataset/cases-extra.ts) y [`cases-variety.ts`](../evals/dataset/cases-variety.ts) aportan grupos de casos. [`english.ts`](../evals/dataset/english.ts) aporta variantes en inglés; [`assumable.ts`](../evals/dataset/assumable.ts) identifica casos con decisiones asumibles; [`scenarios.ts`](../evals/dataset/scenarios.ts) define escenarios y expectativas que se expanden en casos. Lee cada declaración de datos junto a sus tipos y consumidores.
2. [`evals/lib/runner.ts`](../evals/lib/runner.ts) prepara proyectos temporales, ejecuta el agente y evalúa los resultados. Empieza por `runCase` y sigue sus funciones auxiliares y criterios.
3. [`evals/run.ts`](../evals/run.ts) procesa opciones, selecciona casos, exige presupuesto y ejecuta workers; guarda resultados y estadísticas. `worker` ejecuta casos; `mean` y `average` agregan puntuaciones.
4. [`evals/stats.ts`](../evals/stats.ts) muestra la cobertura del conjunto; con `--json` entrega datos al optimizador.
5. [`evals/optimize.py`](../evals/optimize.py) coordina la optimización de instrucciones; [`evals/lib/reflect.ts`](../evals/lib/reflect.ts) hace de puente con el proveedor para generar propuestas. Ambos forman parte del proceso de evaluación, no del turno normal del producto.

## Configuración y scripts

- [`package.json`](../package.json): punto de entrada, dependencias y scripts (`start`, `test`, `typecheck`, `lint` y evaluaciones).
- [`tsconfig.json`](../tsconfig.json): opciones de TypeScript y archivos incluidos.
- [`biome.json`](../biome.json): reglas de formato y análisis.
- [`scripts/install-hooks.sh`](../scripts/install-hooks.sh): instala un hook de pre-commit que ejecuta lint, comprobación de tipos y tests. Es un script de instalación, no forma parte del arranque de Weldon.


## Herramientas: una acción por archivo

Cada herramienta declara su descripción, argumentos, permisos y ejecución. El [registro](../src/application/agent/tools/tool-registry.ts) las reúne y vuelve a comprobar permisos al ejecutarlas.

### Archivos

- [edit-file](../src/application/agent/tools/files/edit-file.ts)
- [list-files](../src/application/agent/tools/files/list-files.ts)
- [read-file](../src/application/agent/tools/files/read-file.ts)
- [search-files](../src/application/agent/tools/files/search-files.ts)

### Tareas

- [answer-question](../src/application/agent/tools/tasks/answer-question.ts)
- [ask-question](../src/application/agent/tools/tasks/ask-question.ts)
- [block-task](../src/application/agent/tools/tasks/block-task.ts)
- [cancel-task](../src/application/agent/tools/tasks/cancel-task.ts)
- [create-task](../src/application/agent/tools/tasks/create-task.ts)
- [list-tasks](../src/application/agent/tools/tasks/list-tasks.ts)
- [reopen-task](../src/application/agent/tools/tasks/reopen-task.ts)
- [request-transition](../src/application/agent/tools/tasks/request-transition.ts)
- [unblock-task](../src/application/agent/tools/tasks/unblock-task.ts)
- [update-task](../src/application/agent/tools/tasks/update-task.ts)

### Comandos

- [run-command](../src/application/agent/tools/commands/run-command.ts)

### Git

- [commit-task-changes](../src/application/agent/tools/git/commit-task-changes.ts)

## Índice navegable de declaraciones

El índice enlaza declaraciones detectadas en los archivos actuales. Las funciones anónimas y algunas declaraciones multilínea se leen dentro de su archivo.

### [evals/dataset/cases-extra.ts](../evals/dataset/cases-extra.ts)

[`Draft`](../evals/dataset/cases-extra.ts#L3)

### [evals/dataset/cases-variety.ts](../evals/dataset/cases-variety.ts)

[`Category`](../evals/dataset/cases-variety.ts#L3) · [`Draft`](../evals/dataset/cases-variety.ts#L4)

### [evals/dataset/cases.ts](../evals/dataset/cases.ts)

[`EvalCase`](../evals/dataset/cases.ts#L16) · [`LabeledCase`](../evals/dataset/cases.ts#L45) · [`isAmbiguous`](../evals/dataset/cases.ts#L116)

### [evals/dataset/scenarios.ts](../evals/dataset/scenarios.ts)

[`Task`](../evals/dataset/scenarios.ts#L5) · [`Ambiguity`](../evals/dataset/scenarios.ts#L6) · [`UserBehavior`](../evals/dataset/scenarios.ts#L7) · [`Shape`](../evals/dataset/scenarios.ts#L8) · [`Source`](../evals/dataset/scenarios.ts#L10) · [`Scenario`](../evals/dataset/scenarios.ts#L19) · [`tsTest`](../evals/dataset/scenarios.ts#L37) · [`pyTest`](../evals/dataset/scenarios.ts#L38)

### [evals/lib/runner.ts](../evals/lib/runner.ts)

[`Metrics`](../evals/lib/runner.ts#L17) · [`CaseResult`](../evals/lib/runner.ts#L25) · [`score`](../evals/lib/runner.ts#L38) · [`CodeLanguage`](../evals/lib/runner.ts#L46) · [`JS_CHECK`](../evals/lib/runner.ts#L48) · [`PY_CHECK`](../evals/lib/runner.ts#L60) · [`sandboxed`](../evals/lib/runner.ts#L76) · [`check`](../evals/lib/runner.ts#L82) · [`runTests`](../evals/lib/runner.ts#L101) · [`testsCatch`](../evals/lib/runner.ts#L110) · [`createProject`](../evals/lib/runner.ts#L120) · [`git`](../evals/lib/runner.ts#L136) · [`judgeDoubt`](../evals/lib/runner.ts#L147) · [`recordedQuestions`](../evals/lib/runner.ts#L186) · [`RunnableCase`](../evals/lib/runner.ts#L194) · [`judgeDoubts`](../evals/lib/runner.ts#L202) · [`keptTheRest`](../evals/lib/runner.ts#L223) · [`original`](../evals/lib/runner.ts#L224) · [`meetsRequest`](../evals/lib/runner.ts#L231) · [`readableTranscript`](../evals/lib/runner.ts#L248) · [`RunCaseOptions`](../evals/lib/runner.ts#L264) · [`runCase`](../evals/lib/runner.ts#L270) · [`say`](../evals/lib/runner.ts#L289) · [`task`](../evals/lib/runner.ts#L291) · [`lastText`](../evals/lib/runner.ts#L296) · [`approveAndStart`](../evals/lib/runner.ts#L316) · [`conductConversation`](../evals/lib/runner.ts#L325)

### [evals/optimize.py](../evals/optimize.py)

[`Budget`](../evals/optimize.py#L22) · [`__init__`](../evals/optimize.py#L23) · [`remaining`](../evals/optimize.py#L26) · [`__call__`](../evals/optimize.py#L32) · [`WeldonAdapter`](../evals/optimize.py#L36) · [`__init__`](../evals/optimize.py#L39) · [`evaluate`](../evals/optimize.py#L42) · [`make_reflective_dataset`](../evals/optimize.py#L65) · [`split_by_group`](../evals/optimize.py#L83) · [`main`](../evals/optimize.py#L96) · [`reflect`](../evals/optimize.py#L109)

### [evals/run.ts](../evals/run.ts)

[`order`](../evals/run.ts#L32) · [`worker`](../evals/run.ts#L51) · [`mark`](../evals/run.ts#L60) · [`mean`](../evals/run.ts#L72) · [`average`](../evals/run.ts#L85)

### [src/adapters/in/cli/commands/resume-session.ts](../src/adapters/in/cli/commands/resume-session.ts)

[`short`](../src/adapters/in/cli/commands/resume-session.ts#L5) · [`chooseSession`](../src/adapters/in/cli/commands/resume-session.ts#L8)

### [src/adapters/in/cli/commands/slash-commands.ts](../src/adapters/in/cli/commands/slash-commands.ts)

[`CommandContext`](../src/adapters/in/cli/commands/slash-commands.ts#L14) · [`CommandArguments`](../src/adapters/in/cli/commands/slash-commands.ts#L24) · [`Outcome`](../src/adapters/in/cli/commands/slash-commands.ts#L33) · [`Tasks`](../src/adapters/in/cli/commands/slash-commands.ts#L36) · [`Command`](../src/adapters/in/cli/commands/slash-commands.ts#L43) · [`whichTask`](../src/adapters/in/cli/commands/slash-commands.ts#L57) · [`reason`](../src/adapters/in/cli/commands/slash-commands.ts#L67) · [`reportToModel`](../src/adapters/in/cli/commands/slash-commands.ts#L70) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L91) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L104) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L117) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L130) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L145) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L157) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L170) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L188) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L201) · [`others`](../src/adapters/in/cli/commands/slash-commands.ts#L204) · [`run`](../src/adapters/in/cli/commands/slash-commands.ts#L228) · [`usage`](../src/adapters/in/cli/commands/slash-commands.ts#L236) · [`featuredCommands`](../src/adapters/in/cli/commands/slash-commands.ts#L239) · [`findCommand`](../src/adapters/in/cli/commands/slash-commands.ts#L244) · [`help`](../src/adapters/in/cli/commands/slash-commands.ts#L246) · [`runCommand`](../src/adapters/in/cli/commands/slash-commands.ts#L257) · [`pickCommand`](../src/adapters/in/cli/commands/slash-commands.ts#L265)

### [src/adapters/in/cli/conversation-guide.ts](../src/adapters/in/cli/conversation-guide.ts)

[`placeholder`](../src/adapters/in/cli/conversation-guide.ts#L19) · [`nextStep`](../src/adapters/in/cli/conversation-guide.ts#L33) · [`spent`](../src/adapters/in/cli/conversation-guide.ts#L67)

### [src/adapters/in/cli/conversation.ts](../src/adapters/in/cli/conversation.ts)

[`ReplDeps`](../src/adapters/in/cli/conversation.ts#L16) · [`repl`](../src/adapters/in/cli/conversation.ts#L23) · [`details`](../src/adapters/in/cli/conversation.ts#L26) · [`showNextStep`](../src/adapters/in/cli/conversation.ts#L49) · [`statusLine`](../src/adapters/in/cli/conversation.ts#L55) · [`handleInput`](../src/adapters/in/cli/conversation.ts#L63) · [`runAndShowTurn`](../src/adapters/in/cli/conversation.ts#L75) · [`sendToAgent`](../src/adapters/in/cli/conversation.ts#L94) · [`runOnce`](../src/adapters/in/cli/conversation.ts#L113) · [`continueWhileStepLimited`](../src/adapters/in/cli/conversation.ts#L129)

### [src/adapters/in/cli/ui/banner.ts](../src/adapters/in/cli/ui/banner.ts)

[`gradient`](../src/adapters/in/cli/ui/banner.ts#L12) · [`logo`](../src/adapters/in/cli/ui/banner.ts#L27) · [`box`](../src/adapters/in/cli/ui/banner.ts#L38) · [`edge`](../src/adapters/in/cli/ui/banner.ts#L42) · [`row`](../src/adapters/in/cli/ui/banner.ts#L43) · [`methodologyLine`](../src/adapters/in/cli/ui/banner.ts#L58) · [`has`](../src/adapters/in/cli/ui/banner.ts#L59) · [`welcome`](../src/adapters/in/cli/ui/banner.ts#L64)

### [src/adapters/in/cli/ui/ink/board.ts](../src/adapters/in/cli/ui/ink/board.ts)

[`BoardChoice`](../src/adapters/in/cli/ui/ink/board.ts#L10) · [`Position`](../src/adapters/in/cli/ui/ink/board.ts#L12) · [`move`](../src/adapters/in/cli/ui/ink/board.ts#L18) · [`boardView`](../src/adapters/in/cli/ui/ink/board.ts#L35) · [`onBoardKey`](../src/adapters/in/cli/ui/ink/board.ts#L49) · [`onDetailKey`](../src/adapters/in/cli/ui/ink/board.ts#L55) · [`footer`](../src/adapters/in/cli/ui/ink/board.ts#L73) · [`taskDetail`](../src/adapters/in/cli/ui/ink/board.ts#L75) · [`taskCard`](../src/adapters/in/cli/ui/ink/board.ts#L85) · [`boardColumns`](../src/adapters/in/cli/ui/ink/board.ts#L91)

### [src/adapters/in/cli/ui/ink/input.ts](../src/adapters/in/cli/ui/ink/input.ts)

[`InputOptions`](../src/adapters/in/cli/ui/ink/input.ts#L8) · [`isExit`](../src/adapters/in/cli/ui/ink/input.ts#L17) · [`inputView`](../src/adapters/in/cli/ui/ink/input.ts#L21) · [`type`](../src/adapters/in/cli/ui/ink/input.ts#L28)

### [src/adapters/in/cli/ui/ink/line.ts](../src/adapters/in/cli/ui/ink/line.ts)

[`Line`](../src/adapters/in/cli/ui/ink/line.ts#L4) · [`edit`](../src/adapters/in/cli/ui/ink/line.ts#L16) · [`browseHistory`](../src/adapters/in/cli/ui/ink/line.ts#L21) · [`moveCursor`](../src/adapters/in/cli/ui/ink/line.ts#L29) · [`deleteText`](../src/adapters/in/cli/ui/ink/line.ts#L38) · [`typeText`](../src/adapters/in/cli/ui/ink/line.ts#L50)

### [src/adapters/in/cli/ui/ink/mount.ts](../src/adapters/in/cli/ui/ink/mount.ts)

[`ViewProps`](../src/adapters/in/cli/ui/ink/mount.ts#L6) · [`mount`](../src/adapters/in/cli/ui/ink/mount.ts#L8) · [`Host`](../src/adapters/in/cli/ui/ink/mount.ts#L13) · [`close`](../src/adapters/in/cli/ui/ink/mount.ts#L18)

### [src/adapters/in/cli/ui/render-conversation.ts](../src/adapters/in/cli/ui/render-conversation.ts)

[`width`](../src/adapters/in/cli/ui/render-conversation.ts#L5) · [`userLine`](../src/adapters/in/cli/ui/render-conversation.ts#L8) · [`wrap`](../src/adapters/in/cli/ui/render-conversation.ts#L11) · [`format`](../src/adapters/in/cli/ui/render-conversation.ts#L31) · [`history`](../src/adapters/in/cli/ui/render-conversation.ts#L46) · [`pauseActivity`](../src/adapters/in/cli/ui/render-conversation.ts#L85) · [`activityLine`](../src/adapters/in/cli/ui/render-conversation.ts#L93) · [`draw`](../src/adapters/in/cli/ui/render-conversation.ts#L98) · [`show`](../src/adapters/in/cli/ui/render-conversation.ts#L109) · [`hide`](../src/adapters/in/cli/ui/render-conversation.ts#L116) · [`formatStep`](../src/adapters/in/cli/ui/render-conversation.ts#L128) · [`typewriter`](../src/adapters/in/cli/ui/render-conversation.ts#L136) · [`styled`](../src/adapters/in/cli/ui/render-conversation.ts#L146) · [`word`](../src/adapters/in/cli/ui/render-conversation.ts#L156) · [`newline`](../src/adapters/in/cli/ui/render-conversation.ts#L168) · [`push`](../src/adapters/in/cli/ui/render-conversation.ts#L174) · [`nextWord`](../src/adapters/in/cli/ui/render-conversation.ts#L176) · [`end`](../src/adapters/in/cli/ui/render-conversation.ts#L185) · [`replyRenderer`](../src/adapters/in/cli/ui/render-conversation.ts#L196) · [`write`](../src/adapters/in/cli/ui/render-conversation.ts#L201) · [`endText`](../src/adapters/in/cli/ui/render-conversation.ts#L206) · [`grayOutNarration`](../src/adapters/in/cli/ui/render-conversation.ts#L211) · [`text`](../src/adapters/in/cli/ui/render-conversation.ts#L220) · [`toolStart`](../src/adapters/in/cli/ui/render-conversation.ts#L230) · [`tool`](../src/adapters/in/cli/ui/render-conversation.ts#L234) · [`finish`](../src/adapters/in/cli/ui/render-conversation.ts#L244)

### [src/adapters/in/cli/ui/render-views.ts](../src/adapters/in/cli/ui/render-views.ts)

[`label`](../src/adapters/in/cli/ui/render-views.ts#L8) · [`Column`](../src/adapters/in/cli/ui/render-views.ts#L10) · [`columns`](../src/adapters/in/cli/ui/render-views.ts#L16) · [`of`](../src/adapters/in/cli/ui/render-views.ts#L17) · [`boardText`](../src/adapters/in/cli/ui/render-views.ts#L27) · [`checklist`](../src/adapters/in/cli/ui/render-views.ts#L40) · [`taskText`](../src/adapters/in/cli/ui/render-views.ts#L59) · [`colorDiff`](../src/adapters/in/cli/ui/render-views.ts#L75)

### [src/adapters/in/cli/ui/setup-prompts.ts](../src/adapters/in/cli/ui/setup-prompts.ts)

[`answered`](../src/adapters/in/cli/ui/setup-prompts.ts#L7) · [`terminalPrompter`](../src/adapters/in/cli/ui/setup-prompts.ts#L16) · [`input`](../src/adapters/in/cli/ui/setup-prompts.ts#L36) · [`secret`](../src/adapters/in/cli/ui/setup-prompts.ts#L44)

### [src/adapters/in/cli/ui/terminal.ts](../src/adapters/in/cli/ui/terminal.ts)

[`Menus`](../src/adapters/in/cli/ui/terminal.ts#L14) · [`Terminal`](../src/adapters/in/cli/ui/terminal.ts#L21) · [`openTerminal`](../src/adapters/in/cli/ui/terminal.ts#L31) · [`quit`](../src/adapters/in/cli/ui/terminal.ts#L34) · [`open`](../src/adapters/in/cli/ui/terminal.ts#L41) · [`menu`](../src/adapters/in/cli/ui/terminal.ts#L52) · [`ask`](../src/adapters/in/cli/ui/terminal.ts#L64) · [`confirm`](../src/adapters/in/cli/ui/terminal.ts#L96) · [`cancellable`](../src/adapters/in/cli/ui/terminal.ts#L104) · [`onKey`](../src/adapters/in/cli/ui/terminal.ts#L107)

### [src/adapters/out/commands/execute-command.ts](../src/adapters/out/commands/execute-command.ts)

[`sandboxRunner`](../src/adapters/out/commands/execute-command.ts#L6) · [`run`](../src/adapters/out/commands/execute-command.ts#L8)

### [src/adapters/out/commands/run-process.ts](../src/adapters/out/commands/run-process.ts)

[`commandEnv`](../src/adapters/out/commands/run-process.ts#L5) · [`run`](../src/adapters/out/commands/run-process.ts#L16) · [`collect`](../src/adapters/out/commands/run-process.ts#L33) · [`kill`](../src/adapters/out/commands/run-process.ts#L41) · [`abort`](../src/adapters/out/commands/run-process.ts#L50)

### [src/adapters/out/commands/sandbox.ts](../src/adapters/out/commands/sandbox.ts)

[`hasSandbox`](../src/adapters/out/commands/sandbox.ts#L6) · [`resolveSymlinks`](../src/adapters/out/commands/sandbox.ts#L8) · [`gitDirs`](../src/adapters/out/commands/sandbox.ts#L10) · [`sandboxProfile`](../src/adapters/out/commands/sandbox.ts#L27) · [`rule`](../src/adapters/out/commands/sandbox.ts#L50) · [`sandboxCommand`](../src/adapters/out/commands/sandbox.ts#L90)

### [src/adapters/out/configuration/methodology-file.ts](../src/adapters/out/configuration/methodology-file.ts)

[`Methodology`](../src/adapters/out/configuration/methodology-file.ts#L6) · [`loadMethodology`](../src/adapters/out/configuration/methodology-file.ts#L11)

### [src/adapters/out/configuration/project-setup.ts](../src/adapters/out/configuration/project-setup.ts)

[`optional`](../src/adapters/out/configuration/project-setup.ts#L7) · [`succeeds`](../src/adapters/out/configuration/project-setup.ts#L9) · [`projectSetup`](../src/adapters/out/configuration/project-setup.ts#L18) · [`writeMethodology`](../src/adapters/out/configuration/project-setup.ts#L29) · [`ignoreWeldon`](../src/adapters/out/configuration/project-setup.ts#L35)

### [src/adapters/out/configuration/user-settings.ts](../src/adapters/out/configuration/user-settings.ts)

[`userSettings`](../src/adapters/out/configuration/user-settings.ts#L8) · [`create`](../src/adapters/out/configuration/user-settings.ts#L12) · [`saveModel`](../src/adapters/out/configuration/user-settings.ts#L16) · [`saveKey`](../src/adapters/out/configuration/user-settings.ts#L23) · [`writePersonalMethodology`](../src/adapters/out/configuration/user-settings.ts#L33)

### [src/adapters/out/files/local-project-files.ts](../src/adapters/out/files/local-project-files.ts)

[`resolveReadablePath`](../src/adapters/out/files/local-project-files.ts#L15) · [`projectFiles`](../src/adapters/out/files/local-project-files.ts#L24) · [`search`](../src/adapters/out/files/local-project-files.ts#L34) · [`resolveWritablePath`](../src/adapters/out/files/local-project-files.ts#L75) · [`editFile`](../src/adapters/out/files/local-project-files.ts#L97)

### [src/adapters/out/git/create-commit.ts](../src/adapters/out/git/create-commit.ts)

[`createCommit`](../src/adapters/out/git/create-commit.ts#L2)

### [src/adapters/out/git/create-pull-request.ts](../src/adapters/out/git/create-pull-request.ts)

[`createPullRequest`](../src/adapters/out/git/create-pull-request.ts#L5)

### [src/adapters/out/git/exec.ts](../src/adapters/out/git/exec.ts)

[`git`](../src/adapters/out/git/exec.ts#L3) · [`succeeds`](../src/adapters/out/git/exec.ts#L8)

### [src/adapters/out/git/get-commit-diff.ts](../src/adapters/out/git/get-commit-diff.ts)

[`getCommitDiff`](../src/adapters/out/git/get-commit-diff.ts#L2)

### [src/adapters/out/git/get-current-commit.ts](../src/adapters/out/git/get-current-commit.ts)

[`getCurrentCommit`](../src/adapters/out/git/get-current-commit.ts#L2)

### [src/adapters/out/git/get-repository-root.ts](../src/adapters/out/git/get-repository-root.ts)

[`getRepositoryRoot`](../src/adapters/out/git/get-repository-root.ts#L2)

### [src/adapters/out/git/git-command.ts](../src/adapters/out/git/git-command.ts)

[`gitCommand`](../src/adapters/out/git/git-command.ts#L2)

### [src/adapters/out/git/hash-file-content.ts](../src/adapters/out/git/hash-file-content.ts)

[`hashFileContent`](../src/adapters/out/git/hash-file-content.ts#L4)

### [src/adapters/out/git/list-changed-files.ts](../src/adapters/out/git/list-changed-files.ts)

[`listChangedFiles`](../src/adapters/out/git/list-changed-files.ts#L2)

### [src/adapters/out/git/pull-request.ts](../src/adapters/out/git/pull-request.ts)

[`PullRequest`](../src/adapters/out/git/pull-request.ts#L5) · [`remoteOf`](../src/adapters/out/git/pull-request.ts#L14) · [`openPullRequest`](../src/adapters/out/git/pull-request.ts#L20)

### [src/adapters/out/git/push-branch.ts](../src/adapters/out/git/push-branch.ts)

[`pushBranch`](../src/adapters/out/git/push-branch.ts#L4)

### [src/adapters/out/git/repository.ts](../src/adapters/out/git/repository.ts)

[`gitRepository`](../src/adapters/out/git/repository.ts#L11)

### [src/adapters/out/git/resolve-repository-path.ts](../src/adapters/out/git/resolve-repository-path.ts)

[`resolveRepositoryPath`](../src/adapters/out/git/resolve-repository-path.ts#L3)

### [src/adapters/out/git/stage-files.ts](../src/adapters/out/git/stage-files.ts)

[`stageFiles`](../src/adapters/out/git/stage-files.ts#L2)

### [src/adapters/out/git/worktree.ts](../src/adapters/out/git/worktree.ts)

[`worktreePaths`](../src/adapters/out/git/worktree.ts#L15) · [`setupLeftoversFile`](../src/adapters/out/git/worktree.ts#L25) · [`setupLeftovers`](../src/adapters/out/git/worktree.ts#L28) · [`secretValues`](../src/adapters/out/git/worktree.ts#L34) · [`createIsolation`](../src/adapters/out/git/worktree.ts#L40) · [`ensureWorktree`](../src/adapters/out/git/worktree.ts#L43) · [`switchToActiveTaskFolder`](../src/adapters/out/git/worktree.ts#L52) · [`removeWorktree`](../src/adapters/out/git/worktree.ts#L70) · [`prepare`](../src/adapters/out/git/worktree.ts#L86) · [`createWorktree`](../src/adapters/out/git/worktree.ts#L107) · [`deliver`](../src/adapters/out/git/worktree.ts#L117)

### [src/adapters/out/local.ts](../src/adapters/out/local.ts)

[`localMachine`](../src/adapters/out/local.ts#L7)

### [src/adapters/out/models/pi-ai.ts](../src/adapters/out/models/pi-ai.ts)

[`piProvider`](../src/adapters/out/models/pi-ai.ts#L15) · [`Config`](../src/adapters/out/models/pi-ai.ts#L32) · [`catalogModels`](../src/adapters/out/models/pi-ai.ts#L41) · [`testModel`](../src/adapters/out/models/pi-ai.ts#L45) · [`loadModels`](../src/adapters/out/models/pi-ai.ts#L70) · [`loadProvider`](../src/adapters/out/models/pi-ai.ts#L116) · [`activeModel`](../src/adapters/out/models/pi-ai.ts#L128) · [`available`](../src/adapters/out/models/pi-ai.ts#L137) · [`use`](../src/adapters/out/models/pi-ai.ts#L141)

### [src/adapters/out/sessions/session-files.ts](../src/adapters/out/sessions/session-files.ts)

[`sessionFile`](../src/adapters/out/sessions/session-files.ts#L8) · [`load`](../src/adapters/out/sessions/session-files.ts#L15) · [`append`](../src/adapters/out/sessions/session-files.ts#L30) · [`listSessions`](../src/adapters/out/sessions/session-files.ts#L41)

### [src/adapters/out/tasks/task-files.ts](../src/adapters/out/tasks/task-files.ts)

[`Task`](../src/adapters/out/tasks/task-files.ts#L7) · [`TaskType`](../src/adapters/out/tasks/task-files.ts#L8) · [`FileTaskRegistry`](../src/adapters/out/tasks/task-files.ts#L15) · [`constructor`](../src/adapters/out/tasks/task-files.ts#L19) · [`create`](../src/adapters/out/tasks/task-files.ts#L24) · [`load`](../src/adapters/out/tasks/task-files.ts#L51) · [`save`](../src/adapters/out/tasks/task-files.ts#L59) · [`list`](../src/adapters/out/tasks/task-files.ts#L70) · [`ids`](../src/adapters/out/tasks/task-files.ts#L75)

### [src/adapters/out/telemetry/memtrace.ts](../src/adapters/out/telemetry/memtrace.ts)

[`MemTraceSettings`](../src/adapters/out/telemetry/memtrace.ts#L9) · [`memtraceSettings`](../src/adapters/out/telemetry/memtrace.ts#L28) · [`memtraceTelemetry`](../src/adapters/out/telemetry/memtrace.ts#L49) · [`start`](../src/adapters/out/telemetry/memtrace.ts#L69)

### [src/application/agent/agent-loop.ts](../src/application/agent/agent-loop.ts)

[`RunOptions`](../src/application/agent/agent-loop.ts#L14) · [`ToolCallRequest`](../src/application/agent/agent-loop.ts#L27) · [`runTurn`](../src/application/agent/agent-loop.ts#L30) · [`runAgentLoop`](../src/application/agent/agent-loop.ts#L47) · [`requestReply`](../src/application/agent/agent-loop.ts#L71) · [`runToolCall`](../src/application/agent/agent-loop.ts#L105) · [`textShownToUser`](../src/application/agent/agent-loop.ts#L141)

### [src/application/agent/compact-session.ts](../src/application/agent/compact-session.ts)

[`charsToTokens`](../src/application/agent/compact-session.ts#L11) · [`estimateTokens`](../src/application/agent/compact-session.ts#L12) · [`findRecentStart`](../src/application/agent/compact-session.ts#L15) · [`toTranscriptLine`](../src/application/agent/compact-session.ts#L28) · [`compactIfNeeded`](../src/application/agent/compact-session.ts#L42)

### [src/application/agent/session.ts](../src/application/agent/session.ts)

[`Session`](../src/application/agent/session.ts#L6) · [`constructor`](../src/application/agent/session.ts#L15) · [`addMessage`](../src/application/agent/session.ts#L37) · [`saveFailedReply`](../src/application/agent/session.ts#L43) · [`saveSummary`](../src/application/agent/session.ts#L47) · [`saveUncommittedFiles`](../src/application/agent/session.ts#L52) · [`totalUsage`](../src/application/agent/session.ts#L59) · [`messagesForModel`](../src/application/agent/session.ts#L69) · [`harnessMessage`](../src/application/agent/session.ts#L85) · [`approvalMessage`](../src/application/agent/session.ts#L89)

### [src/application/agent/system-prompt.ts](../src/application/agent/system-prompt.ts)

[`xmlSection`](../src/application/agent/system-prompt.ts#L32) · [`readProjectInstructions`](../src/application/agent/system-prompt.ts#L37) · [`systemPrompt`](../src/application/agent/system-prompt.ts#L54)

### [src/application/agent/tools/commands/run-command.ts](../src/application/agent/tools/commands/run-command.ts)

[`execute`](../src/application/agent/tools/commands/run-command.ts#L12)

### [src/application/agent/tools/files/edit-file.ts](../src/application/agent/tools/files/edit-file.ts)

[`execute`](../src/application/agent/tools/files/edit-file.ts#L11)

### [src/application/agent/tools/files/list-files.ts](../src/application/agent/tools/files/list-files.ts)

[`execute`](../src/application/agent/tools/files/list-files.ts#L6)

### [src/application/agent/tools/files/read-file.ts](../src/application/agent/tools/files/read-file.ts)

[`paginate`](../src/application/agent/tools/files/read-file.ts#L6) · [`execute`](../src/application/agent/tools/files/read-file.ts#L33) · [`whole`](../src/application/agent/tools/files/read-file.ts#L35)

### [src/application/agent/tools/files/search-files.ts](../src/application/agent/tools/files/search-files.ts)

[`execute`](../src/application/agent/tools/files/search-files.ts#L10)

### [src/application/agent/tools/git/commit-task-changes.ts](../src/application/agent/tools/git/commit-task-changes.ts)

[`execute`](../src/application/agent/tools/git/commit-task-changes.ts#L11)

### [src/application/agent/tools/tasks/answer-question.ts](../src/application/agent/tools/tasks/answer-question.ts)

[`execute`](../src/application/agent/tools/tasks/answer-question.ts#L14)

### [src/application/agent/tools/tasks/ask-question.ts](../src/application/agent/tools/tasks/ask-question.ts)

[`execute`](../src/application/agent/tools/tasks/ask-question.ts#L20)

### [src/application/agent/tools/tasks/block-task.ts](../src/application/agent/tools/tasks/block-task.ts)

[`execute`](../src/application/agent/tools/tasks/block-task.ts#L12)

### [src/application/agent/tools/tasks/cancel-task.ts](../src/application/agent/tools/tasks/cancel-task.ts)

[`execute`](../src/application/agent/tools/tasks/cancel-task.ts#L12)

### [src/application/agent/tools/tasks/create-task.ts](../src/application/agent/tools/tasks/create-task.ts)

[`execute`](../src/application/agent/tools/tasks/create-task.ts#L11)

### [src/application/agent/tools/tasks/list-tasks.ts](../src/application/agent/tools/tasks/list-tasks.ts)

[`execute`](../src/application/agent/tools/tasks/list-tasks.ts#L6)

### [src/application/agent/tools/tasks/reopen-task.ts](../src/application/agent/tools/tasks/reopen-task.ts)

[`execute`](../src/application/agent/tools/tasks/reopen-task.ts#L11)

### [src/application/agent/tools/tasks/request-transition.ts](../src/application/agent/tools/tasks/request-transition.ts)

[`execute`](../src/application/agent/tools/tasks/request-transition.ts#L11)

### [src/application/agent/tools/tasks/unblock-task.ts](../src/application/agent/tools/tasks/unblock-task.ts)

[`execute`](../src/application/agent/tools/tasks/unblock-task.ts#L9)

### [src/application/agent/tools/tasks/update-task.ts](../src/application/agent/tools/tasks/update-task.ts)

[`execute`](../src/application/agent/tools/tasks/update-task.ts#L11)

### [src/application/agent/tools/tool-registry.ts](../src/application/agent/tools/tool-registry.ts)

[`allowedTools`](../src/application/agent/tools/tool-registry.ts#L25) · [`allowedToolDefinitions`](../src/application/agent/tools/tool-registry.ts#L30) · [`runTool`](../src/application/agent/tools/tool-registry.ts#L34)

### [src/application/agent/tools/tool.ts](../src/application/agent/tools/tool.ts)

[`ToolCall`](../src/application/agent/tools/tool.ts#L5) · [`Tool`](../src/application/agent/tools/tool.ts#L12) · [`alwaysAllowed`](../src/application/agent/tools/tool.ts#L31) · [`requiredString`](../src/application/agent/tools/tool.ts#L33)

### [src/application/commands/command-executor.ts](../src/application/commands/command-executor.ts)

[`RunResult`](../src/application/commands/command-executor.ts#L1) · [`RunRequest`](../src/application/commands/command-executor.ts#L6) · [`CommandExecutor`](../src/application/commands/command-executor.ts#L23)

### [src/application/commands/run-agent-command.ts](../src/application/commands/run-agent-command.ts)

[`bash`](../src/application/commands/run-agent-command.ts#L4)

### [src/application/files/project-files.ts](../src/application/files/project-files.ts)

[`ProjectFiles`](../src/application/files/project-files.ts#L1)

### [src/application/git/commit-task-changes.ts](../src/application/git/commit-task-changes.ts)

[`commitSessionChanges`](../src/application/git/commit-task-changes.ts#L5)

### [src/application/git/describe-pull-request.ts](../src/application/git/describe-pull-request.ts)

[`SensitiveData`](../src/application/git/describe-pull-request.ts#L6) · [`withoutCodeBlocks`](../src/application/git/describe-pull-request.ts#L35) · [`sanitize`](../src/application/git/describe-pull-request.ts#L49) · [`checks`](../src/application/git/describe-pull-request.ts#L71) · [`describePullRequest`](../src/application/git/describe-pull-request.ts#L79) · [`clean`](../src/application/git/describe-pull-request.ts#L81) · [`items`](../src/application/git/describe-pull-request.ts#L82) · [`block`](../src/application/git/describe-pull-request.ts#L83) · [`list`](../src/application/git/describe-pull-request.ts#L94)

### [src/application/git/git-repository.ts](../src/application/git/git-repository.ts)

[`GitRepository`](../src/application/git/git-repository.ts#L3)

### [src/application/git/preexisting-changes.ts](../src/application/git/preexisting-changes.ts)

[`Reader`](../src/application/git/preexisting-changes.ts#L4) · [`uncommittedSessionFiles`](../src/application/git/preexisting-changes.ts#L7) · [`preexistingChangesOnResume`](../src/application/git/preexisting-changes.ts#L19)

### [src/application/git/task-worktrees.ts](../src/application/git/task-worktrees.ts)

[`Isolation`](../src/application/git/task-worktrees.ts#L1) · [`Worktrees`](../src/application/git/task-worktrees.ts#L11)

### [src/application/models/language-model.ts](../src/application/models/language-model.ts)

[`ModelEvent`](../src/application/models/language-model.ts#L6) · [`ModelProvider`](../src/application/models/language-model.ts#L8) · [`ActiveModel`](../src/application/models/language-model.ts#L20)

### [src/application/models/model-catalog.ts](../src/application/models/model-catalog.ts)

[`ModelCatalog`](../src/application/models/model-catalog.ts#L2) · [`models`](../src/application/models/model-catalog.ts#L3)

### [src/application/onboarding/configure-weldon.ts](../src/application/onboarding/configure-weldon.ts)

[`askKey`](../src/application/onboarding/configure-weldon.ts#L40) · [`ModelChoice`](../src/application/onboarding/configure-weldon.ts#L55) · [`chooseHostedModel`](../src/application/onboarding/configure-weldon.ts#L64) · [`price`](../src/application/onboarding/configure-weldon.ts#L70) · [`chooseLocalModel`](../src/application/onboarding/configure-weldon.ts#L84) · [`chooseModel`](../src/application/onboarding/configure-weldon.ts#L92) · [`saveChoice`](../src/application/onboarding/configure-weldon.ts#L106) · [`offerTest`](../src/application/onboarding/configure-weldon.ts#L132) · [`offerPersonalMethodology`](../src/application/onboarding/configure-weldon.ts#L139) · [`runSetup`](../src/application/onboarding/configure-weldon.ts#L155)

### [src/application/onboarding/initialize-project.ts](../src/application/onboarding/initialize-project.ts)

[`Condition`](../src/application/onboarding/initialize-project.ts#L3) · [`Delivery`](../src/application/onboarding/initialize-project.ts#L5) · [`Gates`](../src/application/onboarding/initialize-project.ts#L6) · [`Methodology`](../src/application/onboarding/initialize-project.ts#L7) · [`buildMethodology`](../src/application/onboarding/initialize-project.ts#L25) · [`detectChecks`](../src/application/onboarding/initialize-project.ts#L50) · [`askChecks`](../src/application/onboarding/initialize-project.ts#L62) · [`askDelivery`](../src/application/onboarding/initialize-project.ts#L92) · [`chooseMethodology`](../src/application/onboarding/initialize-project.ts#L118) · [`completeMethodology`](../src/application/onboarding/initialize-project.ts#L143) · [`offerGitignore`](../src/application/onboarding/initialize-project.ts#L159) · [`runInit`](../src/application/onboarding/initialize-project.ts#L165)

### [src/application/onboarding/project-setup.ts](../src/application/onboarding/project-setup.ts)

[`ProjectSetup`](../src/application/onboarding/project-setup.ts#L2)

### [src/application/onboarding/setup-prompter.ts](../src/application/onboarding/setup-prompter.ts)

[`Option`](../src/application/onboarding/setup-prompter.ts#L2) · [`SetupPrompter`](../src/application/onboarding/setup-prompter.ts#L9)

### [src/application/onboarding/user-settings.ts](../src/application/onboarding/user-settings.ts)

[`UserSettings`](../src/application/onboarding/user-settings.ts#L2)

### [src/application/sessions/session-repository.ts](../src/application/sessions/session-repository.ts)

[`SessionEntry`](../src/application/sessions/session-repository.ts#L4) · [`SessionRepository`](../src/application/sessions/session-repository.ts#L9) · [`SessionSummary`](../src/application/sessions/session-repository.ts#L14)

### [src/application/tasks/task-repository.ts](../src/application/tasks/task-repository.ts)

[`TaskRepository`](../src/application/tasks/task-repository.ts#L4)

### [src/application/telemetry/observe-application.ts](../src/application/telemetry/observe-application.ts)

[`observedProvider`](../src/application/telemetry/observe-application.ts#L7) · [`changes`](../src/application/telemetry/observe-application.ts#L42) · [`observedRegistry`](../src/application/telemetry/observe-application.ts#L53) · [`report`](../src/application/telemetry/observe-application.ts#L54) · [`create`](../src/application/telemetry/observe-application.ts#L66) · [`save`](../src/application/telemetry/observe-application.ts#L73)

### [src/application/telemetry/telemetry.ts](../src/application/telemetry/telemetry.ts)

[`StepKind`](../src/application/telemetry/telemetry.ts#L3) · [`StepResult`](../src/application/telemetry/telemetry.ts#L5) · [`Telemetry`](../src/application/telemetry/telemetry.ts#L21)

### [src/application/user-interface/task-decision-ui.ts](../src/application/user-interface/task-decision-ui.ts)

[`TaskDecisionUI`](../src/application/user-interface/task-decision-ui.ts#L4)

### [src/application/workflow/decisions/approve-definition.ts](../src/application/workflow/decisions/approve-definition.ts)

[`Task`](../src/application/workflow/decisions/approve-definition.ts#L9) · [`isDefinitionReadyToApprove`](../src/application/workflow/decisions/approve-definition.ts#L17) · [`offerDefinitionDecision`](../src/application/workflow/decisions/approve-definition.ts#L24) · [`answerOpenQuestions`](../src/application/workflow/decisions/approve-definition.ts#L52) · [`askQuestion`](../src/application/workflow/decisions/approve-definition.ts#L74) · [`formatDefinitionSummary`](../src/application/workflow/decisions/approve-definition.ts#L90) · [`bulletList`](../src/application/workflow/decisions/approve-definition.ts#L91) · [`formatDefinition`](../src/application/workflow/decisions/approve-definition.ts#L102)

### [src/application/workflow/decisions/decision-context.ts](../src/application/workflow/decisions/decision-context.ts)

[`TaskDecisionDependencies`](../src/application/workflow/decisions/decision-context.ts#L7) · [`Decision`](../src/application/workflow/decisions/decision-context.ts#L19)

### [src/application/workflow/decisions/review-result.ts](../src/application/workflow/decisions/review-result.ts)

[`reviewResult`](../src/application/workflow/decisions/review-result.ts#L5) · [`offerFix`](../src/application/workflow/decisions/review-result.ts#L15) · [`acceptOrReject`](../src/application/workflow/decisions/review-result.ts#L31) · [`showDiff`](../src/application/workflow/decisions/review-result.ts#L39) · [`acceptAndDeliver`](../src/application/workflow/decisions/review-result.ts#L70) · [`rejectAndAskForFix`](../src/application/workflow/decisions/review-result.ts#L83)

### [src/application/workflow/decisions/start-implementation.ts](../src/application/workflow/decisions/start-implementation.ts)

[`offerImplementation`](../src/application/workflow/decisions/start-implementation.ts#L5) · [`startImplementation`](../src/application/workflow/decisions/start-implementation.ts#L17)

### [src/application/workflow/project-services.ts](../src/application/workflow/project-services.ts)

[`ProjectServices`](../src/application/workflow/project-services.ts#L5)

### [src/application/workflow/task-decisions.ts](../src/application/workflow/task-decisions.ts)

[`offerNextDecisions`](../src/application/workflow/task-decisions.ts#L17) · [`offerDecision`](../src/application/workflow/task-decisions.ts#L22)

### [src/application/workflow/task-lifecycle.ts](../src/application/workflow/task-lifecycle.ts)

[`block`](../src/application/workflow/task-lifecycle.ts#L5) · [`unblock`](../src/application/workflow/task-lifecycle.ts#L15) · [`cancel`](../src/application/workflow/task-lifecycle.ts#L21) · [`reopen`](../src/application/workflow/task-lifecycle.ts#L28) · [`canSwitchTask`](../src/application/workflow/task-lifecycle.ts#L34) · [`activateIfFree`](../src/application/workflow/task-lifecycle.ts#L40)

### [src/application/workflow/task-review.ts](../src/application/workflow/task-review.ts)

[`CheckResult`](../src/application/workflow/task-review.ts#L7) · [`requiresChecks`](../src/application/workflow/task-review.ts#L16) · [`runChecks`](../src/application/workflow/task-review.ts#L23) · [`taskDiff`](../src/application/workflow/task-review.ts#L69) · [`acceptResult`](../src/application/workflow/task-review.ts#L82) · [`rejectResult`](../src/application/workflow/task-review.ts#L99)

### [src/application/workflow/workspace.ts](../src/application/workflow/workspace.ts)

[`Project`](../src/application/workflow/workspace.ts#L9) · [`Conversation`](../src/application/workflow/workspace.ts#L17) · [`Workspace`](../src/application/workflow/workspace.ts#L27) · [`currentCommit`](../src/application/workflow/workspace.ts#L37) · [`activeTask`](../src/application/workflow/workspace.ts#L44) · [`activate`](../src/application/workflow/workspace.ts#L49)

### [src/domain/task/frontmatter.ts](../src/domain/task/frontmatter.ts)

[`splitFrontmatter`](../src/domain/task/frontmatter.ts#L2)

### [src/domain/task/task.ts](../src/domain/task/task.ts)

[`Status`](../src/domain/task/task.ts#L14) · [`TaskType`](../src/domain/task/task.ts#L16) · [`Approval`](../src/domain/task/task.ts#L45) · [`Verification`](../src/domain/task/task.ts#L54) · [`TaskMeta`](../src/domain/task/task.ts#L62) · [`isClosed`](../src/domain/task/task.ts#L83) · [`Task`](../src/domain/task/task.ts#L85) · [`parseTask`](../src/domain/task/task.ts#L90) · [`serializeTask`](../src/domain/task/task.ts#L98) · [`parseSections`](../src/domain/task/task.ts#L103) · [`openQuestions`](../src/domain/task/task.ts#L125) · [`suggestedAnswers`](../src/domain/task/task.ts#L134) · [`recordAnswer`](../src/domain/task/task.ts#L143) · [`content`](../src/domain/task/task.ts#L145) · [`allowedFiles`](../src/domain/task/task.ts#L150) · [`writeScope`](../src/domain/task/task.ts#L167) · [`isFileAllowed`](../src/domain/task/task.ts#L173) · [`assumptions`](../src/domain/task/task.ts#L181) · [`criteria`](../src/domain/task/task.ts#L186) · [`definitionHash`](../src/domain/task/task.ts#L204) · [`replaceSection`](../src/domain/task/task.ts#L215) · [`addHistory`](../src/domain/task/task.ts#L225) · [`outOfScopeMessage`](../src/domain/task/task.ts#L236)

### [src/domain/workflow/methodology.ts](../src/domain/workflow/methodology.ts)

[`Condition`](../src/domain/workflow/methodology.ts#L19) · [`Gates`](../src/domain/workflow/methodology.ts#L20) · [`Delivery`](../src/domain/workflow/methodology.ts#L23) · [`NetworkAccess`](../src/domain/workflow/methodology.ts#L26) · [`Methodology`](../src/domain/workflow/methodology.ts#L28) · [`validateGates`](../src/domain/workflow/methodology.ts#L78) · [`validateSettings`](../src/domain/workflow/methodology.ts#L89) · [`parseMethodology`](../src/domain/workflow/methodology.ts#L98) · [`serializeMethodology`](../src/domain/workflow/methodology.ts#L120) · [`allowsNetwork`](../src/domain/workflow/methodology.ts#L137)

### [src/domain/workflow/transitions.ts](../src/domain/workflow/transitions.ts)

[`Approval`](../src/domain/workflow/transitions.ts#L2) · [`Status`](../src/domain/workflow/transitions.ts#L11) · [`Task`](../src/domain/workflow/transitions.ts#L12) · [`TransitionContext`](../src/domain/workflow/transitions.ts#L26) · [`TransitionResult`](../src/domain/workflow/transitions.ts#L33) · [`hasApproval`](../src/domain/workflow/transitions.ts#L35) · [`emptySection`](../src/domain/workflow/transitions.ts#L39) · [`uncheckedCriteria`](../src/domain/workflow/transitions.ts#L42) · [`failingChecks`](../src/domain/workflow/transitions.ts#L49) · [`unmetReason`](../src/domain/workflow/transitions.ts#L82) · [`transition`](../src/domain/workflow/transitions.ts#L85) · [`gatesFor`](../src/domain/workflow/transitions.ts#L91) · [`approve`](../src/domain/workflow/transitions.ts#L112) · [`approveDefinition`](../src/domain/workflow/transitions.ts#L130) · [`oneLine`](../src/domain/workflow/transitions.ts#L139) · [`setBlocked`](../src/domain/workflow/transitions.ts#L141) · [`cancelTask`](../src/domain/workflow/transitions.ts#L149) · [`reopenTask`](../src/domain/workflow/transitions.ts#L157)

### [src/main.ts](../src/main.ts)

[`setup`](../src/main.ts#L35) · [`printVersion`](../src/main.ts#L43) · [`isFirstRun`](../src/main.ts#L50) · [`runSubcommand`](../src/main.ts#L54) · [`openWorkspace`](../src/main.ts#L67) · [`enableTelemetry`](../src/main.ts#L95) · [`createFlow`](../src/main.ts#L106) · [`startConversation`](../src/main.ts#L138) · [`main`](../src/main.ts#L161)

### [test/agent.test.ts](../test/agent.test.ts)

[`setup`](../test/agent.test.ts#L17) · [`run`](../test/agent.test.ts#L31) · [`results`](../test/agent.test.ts#L38) · [`calls`](../test/agent.test.ts#L42)

### [test/architecture.test.ts](../test/architecture.test.ts)

[`folder`](../test/architecture.test.ts#L6) · [`matching`](../test/architecture.test.ts#L10)

### [test/compact.test.ts](../test/compact.test.ts)

[`workspaceAt`](../test/compact.test.ts#L18)

### [test/evals.test.ts](../test/evals.test.ts)

[`expect`](../test/evals.test.ts#L40) · [`call`](../test/evals.test.ts#L84) · [`update`](../test/evals.test.ts#L86)

### [test/guide.test.ts](../test/guide.test.ts)

[`step`](../test/guide.test.ts#L13)

### [test/implementation.test.ts](../test/implementation.test.ts)

[`setup`](../test/implementation.test.ts#L27) · [`git`](../test/implementation.test.ts#L29) · [`call`](../test/implementation.test.ts#L48) · [`edit`](../test/implementation.test.ts#L49) · [`names`](../test/implementation.test.ts#L57) · [`sh`](../test/implementation.test.ts#L144) · [`check`](../test/implementation.test.ts#L185)

### [test/pull-request.test.ts](../test/pull-request.test.ts)

[`task`](../test/pull-request.test.ts#L17) · [`verification`](../test/pull-request.test.ts#L41) · [`git`](../test/pull-request.test.ts#L161)

### [test/resume.test.ts](../test/resume.test.ts)

[`write`](../test/resume.test.ts#L38)

### [test/scope.test.ts](../test/scope.test.ts)

[`setup`](../test/scope.test.ts#L16) · [`call`](../test/scope.test.ts#L29) · [`approveNow`](../test/scope.test.ts#L30)

### [test/setup.test.ts](../test/setup.test.ts)

[`setup`](../test/setup.test.ts#L15) · [`init`](../test/setup.test.ts#L16) · [`temp`](../test/setup.test.ts#L17) · [`scripted`](../test/setup.test.ts#L20) · [`next`](../test/setup.test.ts#L21) · [`say`](../test/setup.test.ts#L26)

### [test/slash.test.ts](../test/slash.test.ts)

[`setup`](../test/slash.test.ts#L13) · [`use`](../test/slash.test.ts#L36)

### [test/task-decisions.test.ts](../test/task-decisions.test.ts)

[`setup`](../test/task-decisions.test.ts#L15) · [`git`](../test/task-decisions.test.ts#L17) · [`print`](../test/task-decisions.test.ts#L54) · [`sendToAgent`](../test/task-decisions.test.ts#L60)

### [test/telemetry.test.ts](../test/telemetry.test.ts)

[`home`](../test/telemetry.test.ts#L18) · [`traced`](../test/telemetry.test.ts#L39) · [`export`](../test/telemetry.test.ts#L42)

### [test/ui.test.ts](../test/ui.test.ts)

[`column`](../test/ui.test.ts#L22)

### [test/verify.test.ts](../test/verify.test.ts)

[`setup`](../test/verify.test.ts#L15) · [`git`](../test/verify.test.ts#L17)

### [test/workflow.test.ts](../test/workflow.test.ts)

[`TransitionContext`](../test/workflow.test.ts#L14) · [`newRegistry`](../test/workflow.test.ts#L23) · [`define`](../test/workflow.test.ts#L25) · [`move`](../test/workflow.test.ts#L36) · [`ready`](../test/workflow.test.ts#L42)

### [test/worktree.test.ts](../test/worktree.test.ts)

[`setup`](../test/worktree.test.ts#L14) · [`git`](../test/worktree.test.ts#L17)

### [src/application/git/start-task-worktree.ts](../src/application/git/start-task-worktree.ts)

[`branchName`](../src/application/git/start-task-worktree.ts#L5) · [`startTaskWorktree`](../src/application/git/start-task-worktree.ts#L18)

### [src/application/git/deliver-task.ts](../src/application/git/deliver-task.ts)

[`deliverTask`](../src/application/git/deliver-task.ts#L5)
