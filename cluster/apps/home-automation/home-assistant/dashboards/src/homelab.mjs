// Homelab (admins only): infrastructure reachability, ArgoCD apps, pending
// updates, the screens' health and unavailable devices, in the Nixie theme.
// Usage: node homelab.mjs > dashboard-homelab.json (generate.mjs runs it).
import { heading, stat } from './kit.mjs';

// [entity, name, icon, url]
const INFRA = [
  ['binary_sensor.argocd', 'ArgoCD', 'mdi:rocket-launch', 'https://argocd.arsenikki.casa'],
  ['binary_sensor.authentik', 'Authentik', 'mdi:shield-account', 'https://authentik.arsenikki.casa'],
  ['binary_sensor.longhorn', 'Longhorn', 'mdi:database', 'https://longhorn.arsenikki.casa'],
  ['binary_sensor.plex_server', 'Plex', 'mdi:plex', null],
  ['binary_sensor.opnsense', 'Router (gw)', 'mdi:router-network', null],
  ['binary_sensor.truenas', 'TrueNAS', 'mdi:nas', 'https://truenas.arsenikki.casa'],
  ['binary_sensor.proxmox_router', 'Proxmox router', 'mdi:server', 'https://router.proxmox.arsenikki.casa:8006'],
  ['binary_sensor.proxmox_minipc', 'Proxmox mini PC', 'mdi:server', null],
  ['binary_sensor.proxmox_nas', 'Proxmox NAS', 'mdi:server', null],
];
const online = (e) => [`{{ 'Online' if is_state('${e}', 'on') else 'OFFLINE' }}`];
const infra = [
  heading('Infrastructure', 'mdi:server-network'),
  ...INFRA.map(([e, name, icon, url]) => stat(e, name, icon, {
    state_content: online(e),
    ...(url ? { button_action: { tap_action: { action: 'url', url_path: url } }, tap_action: { action: 'url', url_path: url } } : {}),
    styles: `.bubble-icon { color: {{ 'var(--primary-color)' if is_state('${e}', 'on') else '#ff4d4d' }} !important; }`,
  })),
];

const APPS = `{% set items = state_attr('sensor.argocd_apps', 'items') or [] %}`;
const argocd = [
  heading('ArgoCD', 'mdi:rocket-launch'),
  stat('sensor.argocd_apps', 'Apps', 'mdi:rocket-launch', {
    full: true,
    state_content: [`${APPS}{% set ns = namespace(d=0, o=0) %}{% for a in items %}{% if a.status.get('health', {}).get('status', 'Healthy') != 'Healthy' %}{% set ns.d = ns.d + 1 %}{% endif %}{% if a.status.get('sync', {}).get('status', '') != 'Synced' %}{% set ns.o = ns.o + 1 %}{% endif %}{% endfor %}{{ items | count }} apps · {{ ns.d }} not healthy · {{ ns.o }} out of sync`],
    button_action: { tap_action: { action: 'url', url_path: 'https://argocd.arsenikki.casa' } },
  }),
  {
    type: 'markdown',
    content: `${APPS}{% set ns = namespace(rows='') %}{% for a in items | sort(attribute='metadata.name') %}{% set h = a.status.get('health', {}).get('status', 'Healthy') %}{% set sy = a.status.get('sync', {}).get('status', 'Unknown') %}{% if h != 'Healthy' or sy != 'Synced' %}{% set ns.rows = ns.rows ~ '| ' ~ a.metadata.name ~ ' | ' ~ sy ~ ' | ' ~ h ~ ' |\n' %}{% endif %}{% endfor %}`
      + "{% if ns.rows %}| App | Sync | Health |\n|:--|:--:|:--:|\n{{ ns.rows }}{% else %}All apps synced and healthy.{% endif %}",
  },
];

const updates = [
  heading('Updates', 'mdi:update'),
  {
    type: 'markdown',
    content: `{% set u = states.update | selectattr('state', 'eq', 'on') | list %}{% if u %}| Update | Installed | Latest |\n|:--|:--|:--|\n{% for x in u | sort(attribute='name') %}| {{ x.name | replace(' Firmware', '') | replace(' firmware', '') }} | {{ x.attributes.installed_version }} | {{ x.attributes.latest_version }} |\n{% endfor %}{% else %}Everything is up to date.{% endif %}`,
  },
];

// [prefix, name, icon, has battery]
const SCREENS = [
  ['kitchen_tablet', 'Kitchen tablet', 'mdi:tablet', true],
  ['bedroom_tablet', 'Bedroom tablet', 'mdi:tablet', true],
  ['living_room_projector', 'Projector', 'mdi:projector', false],
];
const screens = [
  heading('Screens', 'mdi:tablet-dashboard'),
  ...SCREENS.map(([p, name, icon, battery]) => stat(`binary_sensor.${p}_connectivity`, name, icon, {
    full: true,
    state_content: [`{{ 'Online' if is_state('binary_sensor.${p}_connectivity', 'on') else 'Offline' }} · seen {% set t = states('sensor.${p}_last_seen') | as_datetime %}{% if t is none %}?{% elif (now() - t).total_seconds() < 120 %}just now{% else %}{{ relative_time(t) }} ago{% endif %}`],
    ...(battery ? { sub_button: [
      { entity: `sensor.${p}_battery`, state_content: 'state', show_background: false,
        icon: `{{ 'mdi:battery-charging' if is_state('binary_sensor.${p}_charging', 'on') else 'mdi:battery' }}` },
    ] } : {}),
  })),
];

// Unavailable devices people would notice (lights, switches, sensors, players);
// Plex's per-client players come and go, and the kitchen recipe sensor is
// unavailable whenever no recipe is picked; both are left out.
const unavailable = [
  heading('Unavailable', 'mdi:alert-circle-outline'),
  {
    type: 'markdown',
    content: `{% set u = states | selectattr('state', 'eq', 'unavailable') | selectattr('domain', 'in', ['light', 'switch', 'sensor', 'binary_sensor', 'media_player', 'fan']) | rejectattr('entity_id', 'search', 'plex_') | rejectattr('entity_id', 'eq', 'sensor.kitchen_recipe') | list %}{% if u %}{% for x in u | sort(attribute='name') %}- {{ x.name }}\n{% endfor %}{% else %}Nothing unavailable.{% endif %}`,
  },
];

const view = {
  type: 'sections', title: 'Homelab', path: 'homelab', icon: 'mdi:server-network', theme: 'Nixie', max_columns: 3,
  sections: [infra, screens, argocd, updates, unavailable].map(cards => ({ type: 'grid', cards })),
};

process.stdout.write(JSON.stringify({ title: 'Homelab', views: [view] }, null, 1));
