// All user-facing text of the interface, in one place. Code calls t('key', ...args).

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const STRINGS = {
  'status.working': 'working', 'status.thinking': 'thinking', 'status.waiting': 'waiting for you',
  'status.idle': 'idle', 'status.done': 'done', 'status.error': 'error', 'status.stale': 'silent',
  'light.auto': 'Real time', 'light.day': 'Day', 'light.sunset': 'Sunset', 'light.night': 'Night',
  'quality.auto': 'Auto', 'quality.ultra': 'Ultra', 'quality.high': 'High', 'quality.low': 'Low',
  'quality.dropped': (q) => `Quality lowered to ${q} to keep things smooth`,
  'phase.night': 'night', 'phase.dawn': 'dawn', 'phase.morning': 'morning', 'phase.noon': 'noon',
  'phase.afternoon': 'afternoon', 'phase.sunset': 'sunset', 'phase.dusk': 'dusk',
  'clock.fixed': 'fixed', 'fps.auto': '(auto)',
  'time.now': 'now', 'time.s': (n) => `${n}s`, 'time.m': (n) => `${n}m`, 'time.h': (n) => `${n}h`, 'time.d': (n) => `${n}d`,
  'time.ago': (x) => `${x} ago`,
  'type.general-purpose': 'Helper', 'type.Explore': 'Explorer', 'type.Plan': 'Planner', 'type.fork': 'Fork',
  'type.claude-code-guide': 'Guide', 'type.web-fetch': 'Web reader', 'type.statusline-setup': 'Setup', 'type.fallback': 'Subagent',
  'say.waiting': 'Waiting for your approval ✋', 'say.done': 'Done! 🎉',
  'notify.waiting': (name) => `${name} is waiting for you`,
  'proj.all': 'Whole archipelago',
  'proj.allSub': (isles, agents) => `${plural(isles, 'island', 'islands')} · ${plural(agents, 'agent', 'agents')}`,
  'proj.run': 'Working', 'proj.wait': 'Waiting', 'proj.stop': 'Stopped',
  'proj.nWaiting': (n) => `${n} waiting for you`, 'proj.nErrors': (n) => plural(n, 'error', 'errors'),
  'proj.nActive': (n) => `${n} working`, 'proj.nAgents': (n) => plural(n, 'agent', 'agents'),
  'proj.empty': 'empty', 'proj.allDone': 'all done', 'proj.calm': 'calm',
  'proj.renameTitle': 'Rename (or double-click the name)', 'proj.renameAria': (name) => `Rename ${name}`,
  'proj.renamePlaceholder': (auto) => `Empty = ${auto}`, 'proj.renameFailed': 'Could not save the new name',
  'proj.folderName': (x) => `Folder name: ${x}`,
  'proj.removeTitle': 'Remove this project from the list and from disk',
  'proj.removeAria': (name) => `Remove ${name}`,
  'proj.confirmRemove': (name) => `Delete the logs of “${name}”?`,
  'agents.title': (name) => `${name} island`,
  'agents.hidden': (n) => `${plural(n, 'finished agent', 'finished agents')} hidden · `,
  'agents.shown': (n) => `${plural(n, 'finished agent', 'finished agents')} also shown · `,
  'agents.show': 'show', 'agents.hide': 'hide',
  'crumb.all': '🗺️ Archipelago',
  'drawer.mainAgent': 'main agent', 'drawer.lastSeen': (x) => `last active ${x}`,
  'drawer.task': 'Task', 'drawer.project': 'Project', 'drawer.folder': 'Folder', 'drawer.parent': 'Parent',
  'drawer.children': 'Subagents', 'drawer.started': 'Started', 'drawer.id': 'ID',
  'drawer.actSum': (n, m) => `${plural(n, 'event', 'events')} · last ${m} min`,
  'drawer.sparkTip': (n, a, b) => `${plural(n, 'event', 'events')} · ${a}–${b}`,
  'log.task': (x) => `Task: ${x}`, 'log.joined': 'joined',
  'hover.task': 'Task:', 'hover.tool': 'Tool:', 'hover.last': 'Last said:',
  'feed.waiting': 'is waiting for you ✋', 'feed.done': 'finished 🎉', 'feed.error': 'hit an error',
  'feed.task': (x) => `new task: ${x}`,
  'pal.waiting': 'Waiting for you', 'pal.projects': 'Projects', 'pal.agents': 'Agents', 'pal.commands': 'Commands',
  'pal.empty': 'Nothing found',
  'cmd.all': 'Back to the whole archipelago', 'cmd.light': (x) => `Lighting: ${x}`, 'cmd.quality': (x) => `Quality: ${x}`,
  'cmd.soundOff': 'Mute sounds', 'cmd.soundOn': 'Turn sounds on',
  'cmd.cineOff': 'Turn off the cinematic camera', 'cmd.cineOn': 'Turn on the cinematic camera',
  'cmd.help': 'Show help', 'cmd.clear': 'Clear finished',
  'toast.light': (x) => `Lighting: ${x}`, 'toast.notifyDenied': 'The browser did not allow notifications',
  'conn.live': 'live', 'conn.lost': 'connection lost, retrying…',
  'load.webgl': 'The 3D map could not start in this browser (WebGL 2 is required).',
  'map.aria': 'Archipelago map: every island is a project, every animal an agent. Drag to rotate, scroll to zoom; use the panel on the left for the list.',
  'map.thrown': (name) => `${name} is airborne! Let go to throw 🌀`,
  'species.fox': 'Fox', 'species.panda': 'Panda', 'species.octopus': 'Octopus', 'species.owl': 'Owl',
  'species.turtle': 'Turtle', 'species.penguin': 'Penguin', 'species.lion': 'Lion', 'species.frog': 'Frog',
  'species.koala': 'Koala', 'species.tiger': 'Tiger', 'species.rabbit': 'Rabbit', 'species.raccoon': 'Raccoon',
  'species.whale': 'Whale', 'species.hedgehog': 'Hedgehog', 'species.bee': 'Bee', 'species.butterfly': 'Butterfly',

};

/** Look up a string; function entries receive the extra arguments. Unknown keys are returned as is. */
export function t(key, ...args) {
  const v = STRINGS[key];
  if (v === undefined) return key;
  return typeof v === 'function' ? v(...args) : v;
}

export const KEYS = Object.keys(STRINGS);
