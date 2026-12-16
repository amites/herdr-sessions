<div align="center">

<h1>herdr-sessions</h1>

<p><b>Agent Sessions</b>: tu historial de sesiones de Claude Code, Codex y Antigravity, dentro de herdr</p>

[English](README.md)

[![License: MIT](https://img.shields.io/github/license/JhonZBM/herdr-sessions?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/node-required-5FA04E?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)

Un mod de [herdr](https://herdr.dev): un popup con todas las sesiones de Claude Code, Codex y Antigravity que has abierto, agrupadas por carpeta. Pulsas una tecla, buscas, haces clic y la sesión se reanuda en una pestaña nueva. No ocupa pantalla hasta que lo abres.

![herdr-sessions](preview.png)

</div>

- **Agrupadas por carpeta** bajo títulos pequeños y atenuados, la más reciente primero, con el título y hace cuánto. La rama de git y el último prompt están en el tooltip. Los worktrees de git llevan etiqueta.
- **Plegar, añadir y organizar desde la cabecera**: cada carpeta tiene un chevron; al pasar el cursor por su cabecera aparecen un **+** (sesión nueva de Claude en esa carpeta) y un icono de ordenar (grupos por reciente o por nombre, o sin agrupar para una lista plana por fecha). Tu elección se recuerda.
- **Búsqueda** por título, último prompt, carpeta y rama.
- **Un clic la reanuda** (`claude --resume`) en una pestaña nueva, en la carpeta correcta.
- **Las sesiones en marcha se marcan** con un punto. Al pulsar una, salta a su pestaña en vez de abrir una segunda copia.
- **Enlaces de claude.ai**: fija tus propios Projects y Chats (copia el enlace y pulsa **+** en la cabecera "claude.ai"), además de los accesos a Projects y Chats. Se abren en el navegador y modo que elijas con el botón de esa cabecera, que siempre muestra la opción actual. Elige un navegador (Default, Brave, Chrome, Edge o Firefox) y un modo (Normal, New window o Private); funcionan todas las combinaciones. La elección se recuerda y empieza en "Default" en modo Normal, así que elige la tuya una vez. New window y Private necesitan un navegador concreto.
- **Un botón visible** en la barra superior, además de `Ctrl+Shift+S`, para no tener que recordar una tecla.
- **Popup o acoplado**: popup por defecto (`Ctrl+Shift+S`), así encaja en cualquier layout; también puede acoplarse como panel lateral.
- **Sigue tu tema**: solo usa los colores del layout activo.
- **Detalles y menú contextual**: el botón de información de una fila (o un clic, si está acoplado) muestra la carpeta, rama, máquina, agente, id, cuándo se actualizó, turnos y, en una sesión local de Claude Code, su coste, modelos y pull requests. Clic derecho en una fila para Resume, Open in Claude app y copiar el ID de sesión, el comando para reanudarla, la ruta del transcript o la carpeta.
- **Búsqueda en el texto, otras máquinas y la app de Claude** si tienes [herdr-sessionsearch](#con-herdr-sessionsearch-opcional): busca en lo que se dijo, reanuda sesiones de otras máquinas por ssh, abre en la app las sesiones de la app de escritorio de Claude y lee un breve resumen hecho por IA en los detalles.
- **Ligero por diseño**: un script de Node, sin dependencias, sin temporizadores y sin proceso en segundo plano. Lee al abrirse y al pulsar refrescar.

## Instalación

Requisitos: herdr-app (ábrela una vez), Node y al menos uno de Claude Code, Codex o Antigravity (`agy`). Antigravity necesita Node 22.5 o superior. Hecho y probado en Windows 11; macOS y Linux deberían funcionar pero no están probados.

**Lo más fácil:** pide a un agente de herdr que añada este repo como mod:

> Add the herdr-sessions mod from https://github.com/JhonZBM/herdr-sessions. Read RECIPE.md and every file before installing.

**A mano:** copia `mods/sessions/` (y `mods/sessions-button/`, opcional) en `~/.config/herdr-app/mods/` y compruébalo:

```sh
herdr-app check ~/.config/herdr-app/mods/sessions
```

Fusiona `mods/sessions/keys.json` en tu `keys.json` (asigna `Ctrl+Shift+S`), añade el botón de abajo, o ejecuta `herdr-app do mod.open '{"name":"sessions"}'`.

**Un botón visible (opcional):** `mods/sessions-button/` es un botoncito "Sessions" para la barra superior. Los layouts que trae herdr no se pueden editar, así que clona el tuyo (`layout.clone {"name":"main","as":"my-main"}`) y envuelve su bloque `tabs` en una fila con el botón. Usa la altura que ya tenga tu bloque `tabs` (30 px en `main`):

```json
{ "id": "tabbar", "type": "row", "size": { "px": 30 }, "window_drag": true,
  "children": [
    { "id": "sessions-button", "type": "block", "content": { "mod": "sessions-button" }, "size": { "px": 112 } },
    { "id": "tabs", "type": "block", "content": { "mod": "tabs" }, "size": { "weight": 1 } }
  ] }
```

**Panel acoplado (opcional):** añade un bloque a tu layout, justo después de la barra lateral, para tenerlo siempre visible:

```json
{ "id": "sessions", "type": "block", "content": { "mod": "sessions" }, "size": { "px": 300 }, "hidden": true }
```

Después `layout.toggle:sessions` lo muestra u oculta. También funciona como una pestaña de un `stack` de panel lateral (junto a Files y Changes): se recarga cada vez que el stack vuelve a mostrarlo. Acoplado, un clic en una sesión muestra sus detalles (con un botón Resume) y el botón que aparece al pasar el cursor la reanuda; en el popup es al revés.

Props opcionales del bloque: `"bin"` (el comando herdr-sessionsearch, si no está en el `PATH`) y `"block"` (el id de este bloque, solo si el layout tiene más de un bloque `sessions`):

```json
{ "id": "sessions", "type": "block", "content": { "mod": "sessions", "props": { "bin": "herdr-sessionsearch" } } }
```

## Con herdr-sessionsearch (opcional)

Cuando el comando `herdr-sessionsearch` responde a `list --json`, la lista sale de su índice en lugar de `index.js`:

- **Buscar en lo que se dijo**: escribe `/` y tus palabras y pulsa Enter, o escribe cualquier cosa y pulsa Tab. Los resultados muestran el texto encontrado bajo el título. Escribir sin más sigue filtrando títulos, carpetas y ramas.
- **Otras máquinas**: las filas de otra máquina llevan su nombre y van en su propio grupo. Al reanudar una se abre una pestaña que ejecuta `ssh -t <destino> 'cd <carpeta> && claude --resume <id>'` (o el equivalente de Codex / Pi), donde el destino es el destino ssh que herdr-sessionsearch indica para esa máquina, o si no su nombre.
- **Sesiones de la app de escritorio de Claude**: llevan la etiqueta `app`, y las archivadas también aparecen, con la etiqueta `archived`. Enter o un clic las reanuda en herdr como siempre; **Open in Claude app** (en los detalles o con clic derecho) ejecuta `open "claude://code/continue?session=<id>"` (macOS). Una sesión que la app lista pero cuyo transcript no está en este ordenador aparece por título y carpeta, y abrirla en la app es su única acción. La app ignora estos enlaces si su ajuste de "entry points" está desactivado.
- **Resúmenes**: al abrir los detalles se muestra el resumen guardado, o se hace uno en ese momento: el texto de la conversación va a `claude -p --model claude-haiku-5-5` (sin herramientas, hooks ni MCP, y sin guardarse como sesión). Se ejecuta con `--setting-sources ""`, así que no lee tus archivos de ajustes de Claude: el inicio de sesión de claude.ai (OAuth) funciona, un `apiKeyHelper` en los ajustes no y herdr-sessionsearch lo guarda hasta que la sesión cambie. Nada se resume en segundo plano.

El primer `list` con el índice vacío recorre todos los transcripts y puede tardar medio minuto; los siguientes son rápidos. Si se agota el tiempo (90 s), la lista vuelve a `index.js`. Sin el comando no hay búsqueda en el texto, ni otras máquinas, ni resúmenes; todo lo demás funciona como antes. Las sesiones en marcha se siguen marcando con `index.js live`.

## Cómo funciona

Cada agente ya guarda su historial en disco y `index.js` lo lee (un lector pequeño por agente, cada uno aislado, así que un agente ausente nunca oculta a los demás):

| Agente | Lee | Reanuda con |
|---|---|---|
| Claude Code | `~/.claude/projects/<carpeta>/<id>.jsonl`: primeros 48 KB y últimos 96 KB de cada archivo | `claude --resume <id>` |
| Codex | `~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl` (solo la cabecera) y `~/.codex/session_index.jsonl` para los nombres; las 200 más recientes | `codex --no-daemon resume <id>` |
| Antigravity | `~/.gemini/antigravity-cli/conversation_summaries.db` (y el del IDE en `~/.gemini/antigravity`), en solo lectura con el `node:sqlite` que trae Node; las 200 más recientes | `agy --conversation <id>` |

Imprime JSON. Nunca escribe, no envía nada por la red e ignora las transcripciones de subagentes. Con un clic también responde a `live` (sesiones de Claude Code en marcha), `facts <transcript>` (coste, modelos y pull requests de una sesión de Claude Code, leídos una vez al abrir sus detalles) y `feed <texto> <comando>` (pasa el texto por stdin, para el resumen).

## Límites

- Solo aparecen las sesiones guardadas en este equipo. Las sesiones en la nube y los Projects y Chats de claude.ai no están en disco y no hay API para leerlos, así que el panel solo abre sus enlaces; sigues necesitando haber iniciado sesión en claude.ai en ese navegador. Para trabajar un proyecto dentro de herdr, crea una carpeta local con su `CLAUDE.md` y sus archivos: sus sesiones aparecerán aquí solas.
- Una ventana privada del navegador comparte su sesión solo mientras haya una ventana privada abierta; si no, pedirá iniciar sesión otra vez.
- Saltar a una sesión en marcha busca su terminal por el nombre de la sesión que aparece en el título de la pestaña. Dos sesiones de Claude con el mismo nombre, o una que corra fuera de herdr, no se pueden emparejar y muestran "running outside herdr".
- Las sesiones sin título generado por la IA muestran su primer prompt.
- Las filas de Codex y Antigravity llevan una insignia `codex` / `agy`. Cuando dos o más agentes tienen sesiones, una fila de chips (All, Claude, Codex, Agy, cada uno con su contador) bajo el buscador filtra por agente; con un solo agente queda oculta.
- Solo las sesiones de Claude Code se detectan como en marcha. Una fila de Codex o Antigravity siempre abre una pestaña nueva, así que comprueba que no esté ya abierta.
- Cursor CLI aún no es compatible: no está instalado en el equipo donde se hizo esto, así que su formato de historial no está verificado. Se agradece una contribución (ver `CONTRIBUTING.md`).
- Se omiten las sesiones de Antigravity sin carpeta, como las iniciadas desde su IDE.

## Contribuir

El código, los comentarios y los textos de la interfaz están en inglés. Los commits siguen [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`). Todo cambio debe pasar `herdr-app check` y quedar anotado en [CHANGELOG.md](CHANGELOG.md). Ver [CONTRIBUTING.md](CONTRIBUTING.md) (en inglés).

## Licencia

[MIT](LICENSE)
