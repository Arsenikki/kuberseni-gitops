// 3D Printing: the Snapmaker U1 on one page (desktop and phone), in the Nixie theme.
// Status and camera, tool heads, controls and queue, air (Top Cover and purifier),
// history, and the filament stock (Spoolman: the spool in each head, and the stock).
// Only entity IDs the package or the Home pop-up already use are hard-coded. The
// rest (T1-T3, loaded filament, file name, times, thumbnail, Top Cover) are found
// by ID pattern in templates, so a missing or renamed one just doesn't show.
// Never here: E-stop, reboot, select.*_print_file. Cancel and Start next ask first.
// Usage: node printing.mjs > dashboard-printing.json (generate.mjs runs it).
import { heading, stat, toggle, slider, select, history } from './kit.mjs';
import {
  U1, U1_STATE, U1_LIGHT, U1_NOZZLE, U1_BED, U1_CHAMBER, u1Is, u1Row, u1Popup, u1CameraCard,
  u1Pause, u1Resume, u1Cancel, u1PlateCleared, u1StartNext, u1QueueList,
} from './u1.mjs';

const PURIFIER = 'fan.philips_air_purifier';
const SPOOLMAN_URL = 'https://spoolman.arsenikki.casa';
const nav = (navigation_path) => ({ button_action: { tap_action: { action: 'navigate', navigation_path } }, tap_action: { action: 'navigate', navigation_path } });
// "21.5 °C" for an entity, or "–" when it is missing or unavailable.
// "2 h 05 min" for a duration entity (unit s, min or h), or "–".
const dur = (e, guard = 'true') => `{% if ${guard} and ${e} and ${e}.state is is_number %}{% set u = ${e}.attributes.get('unit_of_measurement') %}`
  + `{% set sec = (${e}.state | float * (3600 if u == 'h' else 60 if u == 'min' else 1)) | int %}`
  + `{{ sec // 3600 }} h {{ '%02d' | format(sec % 3600 // 60) }} min{% else %}{{ 'N/A' if not (${guard}) else '–' }}{% endif %}`;
const fmt = (e) => `{% if ${e} and ${e}.state not in ['unknown', 'unavailable'] %}{{ ${e}.state }}{% set u = ${e}.attributes.get('unit_of_measurement') %}{{ (' ' ~ u) if u else '' }}{% else %}–{% endif %}`;

// ---------------------------------------------------------------- status
// The camera wakes only while viewed and needs the chamber light, so it lives in a
// pop-up (light on while open, like the Home pop-up) rather than on the page.
const CAMERA = '#camera';
const cameraPopup = u1Popup(CAMERA, [
  u1CameraCard,
  u1Row(CAMERA, { tap_action: { action: 'none' }, button_action: { tap_action: { action: 'none' } } }),
  u1Pause, u1Resume, u1Cancel, u1PlateCleared,
]);
// File name, elapsed and remaining time, and the plate thumbnail, when the
// integration exposes them (matched by ID: *file*, *duration*, *remaining*, image.*).
const U1_SENSORS = `{% set u1 = states.sensor | selectattr('entity_id', 'match', 'sensor\\\\.${U1}_') | list %}`;
const job = {
  type: 'markdown',
  visibility: u1Is('printing', 'paused', 'complete', 'cancelled', 'error'),
  content: U1_SENSORS
    + `{% set file = u1 | selectattr('entity_id', 'search', 'file_?name$') | first %}`
    + `{% set took = u1 | selectattr('entity_id', 'search', 'print_duration$') | first %}`
    + `{% set left = u1 | selectattr('entity_id', 'search', 'time_remaining$') | first %}`
    + `{% set layer = states('sensor.${U1}_current_layer') | int(0) %}`
    + `{% set img = states.image | selectattr('entity_id', 'match', 'image\\\\.${U1}_') | first %}`
    + `{% if img and img.attributes.entity_picture %}<img src="{{ img.attributes.entity_picture }}" width="96" align="right">\n\n{% endif %}`
    + `{% if file and file.state not in ['unknown', 'unavailable', ''] %}**{{ file.state | regex_replace('\\\\.gcode$', '') }}**\n\n{% endif %}`
    + `Elapsed ${dur('took')} · left ${dur('left', 'layer >= 1')}`,
};
const status = [
  heading('Snapmaker U1', 'mdi:printer-3d'),
  u1Row(CAMERA, { grid_options: { columns: 12 } }),
  stat(`sensor.${U1}_print_progress`, 'Progress', 'mdi:progress-clock', { visibility: u1Is('printing', 'paused') }),
  stat(`sensor.${U1}_current_layer`, 'Layer', 'mdi:layers-triple', {
    visibility: u1Is('printing', 'paused'),
    state_content: [`{{ states('sensor.${U1}_current_layer') }}/{{ states('sensor.${U1}_total_layers') }}`],
  }),
  stat(`sensor.${U1}_print_eta`, 'Done at', 'mdi:clock-end', {
    visibility: u1Is('printing', 'paused'),
    state_content: [`{% set layer = states('sensor.${U1}_current_layer') | int(0) %}{% set eta = states('sensor.${U1}_print_eta') %}{{ 'N/A' if layer < 1 else (as_timestamp(eta) | timestamp_custom('%a %H:%M') if eta not in ['unknown', 'unavailable'] else '–') }}`],
  }),
  { type: 'custom:bubble-card', card_type: 'button', button_type: 'name', name: 'Camera', icon: 'mdi:cctv', grid_options: { columns: 6 }, ...nav(CAMERA) },
  job,
  cameraPopup,
];

// ---------------------------------------------------------------- tool heads
// One row per head that has entities (sensor.snapmaker_u1_t<N>_*): nozzle temp and
// target, and the loaded filament (the sensor with a `material` attribute) with a
// colour dot.
const heads = {
  type: 'markdown',
  content: U1_SENSORS + `{% set ns = namespace(rows='') %}{% for i in range(4) %}`
    + `{% set h = u1 | selectattr('entity_id', 'match', 'sensor\\\\.${U1}_t' ~ i ~ '_') | list %}{% if h %}`
    + `{% set temp = h | selectattr('entity_id', 'search', 'nozzle_temperature$') | first %}`
    + `{% set target = h | selectattr('entity_id', 'search', 'nozzle_target') | first %}`
    + `{% set fil = h | selectattr('attributes.material', 'defined') | first %}`
    + `{% set c = (fil.attributes.color | string | replace('#', '')) if fil and fil.attributes.color else '' %}`
    + `{% set dot = ('<font color="#' ~ c ~ '">●</font> ') if c else '' %}`
    + `{% set mat = (fil.attributes.material or 'empty') if fil else '–' %}`
    + `{% set ns.rows = ns.rows ~ '| T' ~ i ~ ' | ' ~ (temp.state ~ ' °C' if temp else '–') ~ ' | ' ~ (target.state ~ ' °C' if target else '–') ~ ' | ' ~ dot ~ mat ~ ' |\\n' %}`
    + `{% endif %}{% endfor %}`
    + `{% if ns.rows %}| Head | Nozzle | Target | Filament |\n|:--|--:|--:|:--|\n{{ ns.rows }}{% else %}No tool-head entities found.{% endif %}`,
};
const toolheads = [
  heading('Tool heads', 'mdi:printer-3d-nozzle'),
  heads,
  stat(U1_BED, 'Bed', 'mdi:radiator'),
  stat(U1_CHAMBER, 'Chamber', 'mdi:thermometer'),
];

// ---------------------------------------------------------------- controls, queue
const controls = [
  heading('Controls', 'mdi:gesture-tap'),
  u1Pause, u1Resume, u1Cancel, u1PlateCleared, u1StartNext,
  toggle(U1_LIGHT, 'Chamber light', 'mdi:lightbulb', { grid_options: { columns: 12 } }),
  heading('Queue', 'mdi:tray-full'),
  u1QueueList,
];

// ---------------------------------------------------------------- air
// Top Cover entities (*top_cover*) exist only while the cover is plugged in.
const topCover = {
  type: 'markdown',
  content: `{% set tc = states | selectattr('entity_id', 'search', '^[a-z_]+\\\\.${U1}_.*top_cover') | rejectattr('domain', 'in', ['button', 'number']) | list %}`
    + `{% if tc %}**Top Cover**\n\n{% for e in tc | sort(attribute='name') %}- {{ e.name | replace('Snapmaker U1 ', '') }}: ${fmt('e')}\n{% endfor %}`
    + `{% else %}Top Cover: no entities (not plugged in, or not exposed by the integration).{% endif %}`,
};
const air = [
  heading('Air', 'mdi:air-filter'),
  topCover,
  slider(PURIFIER, 'Air purifier', 'mdi:air-purifier', {
    sub_button: [{ entity: PURIFIER, sub_button_type: 'select', select_attribute: 'preset_modes', icon: 'mdi:tune-variant', show_arrow: false }],
  }),
  stat('sensor.philips_air_purifier_pm2_5', 'PM2.5', 'mdi:blur'),
  stat('sensor.philips_air_purifier_filter_remaining', 'Filter left', 'mdi:air-filter'),
];

// ---------------------------------------------------------------- history
const historySection = [
  heading('History', 'mdi:chart-line'),
  history('Temperatures, 24 h', [
    { entity: U1_NOZZLE, name: 'Nozzle T0' },
    { entity: U1_BED, name: 'Bed' },
    { entity: U1_CHAMBER, name: 'Chamber' },
  ]),
  { type: 'logbook', title: 'Recent prints, 7 days', target: { entity_id: [U1_STATE] }, hours_to_show: 168 },
];

// ---------------------------------------------------------------- filament stock
// Spoolman via packages/spoolman.yaml (rest_command + template, no HACS integration).
// Per head: the spool in it (colour dot, name, grams left) and a picker
// (input_select.u1_t<N>_spool, synced with input_number.u1_t<N>_spool_id). The
// assigned spools are deducted automatically when a print ends. Then the stock list.
const SPOOLS = 'sensor.spoolman_spools';
const dot = (s) => `{% set c = (${s}.color or '') | replace('#', '') %}{{ ('<font color="#' ~ c[:6] ~ '">●</font>') if c else '○' }}`;
const headCard = (i) => ({
  type: 'markdown',
  grid_options: { columns: 6 },
  content: `{% set s = state_attr('sensor.u1_t${i}_spool', 'spool') %}{% set id = states('input_number.u1_t${i}_spool_id') | int(0) %}`
    + `**T${i}** {% if s %}${dot('s')} {{ s.name }}\n\n{{ s.remaining }} g{{ ' ⚠' if s.remaining < 150 else '' }}`
    + `{{ (' · ' ~ s.material) if s.material else '' }}{{ (' · ' ~ s.vendor) if s.vendor else '' }}`
    + `{% elif id %}spool #{{ id }}\n\nnot in Spoolman{% else %}no spool\n\nnot deducted{% endif %}`,
});
const headPicker = (i) => select(`input_select.u1_t${i}_spool`, `T${i} spool`, 'mdi:printer-3d-nozzle', { grid_options: { columns: 6 } });
// All active spools, fewest grams first; the head it is in, and ⚠ under 100 g
// (under 150 g for a spool in a head), the same thresholds as the alerts.
const stockList = {
  type: 'markdown',
  content: `{% set sp = state_attr('${SPOOLS}', 'spools') %}{% if not has_value('${SPOOLS}') %}Spoolman is not reachable.\n\n`
    + `{% elif not sp %}No spools in Spoolman yet.\n\n{% else %}`
    + `{% set heads = namespace(m={}) %}{% for i in range(4) %}{% set id = states('input_number.u1_t' ~ i ~ '_spool_id') | int(0) %}`
    + `{% if id %}{% set heads.m = dict(heads.m, **{id | string: 'T' ~ i}) %}{% endif %}{% endfor %}`
    + `| | Spool | Left | Where |\n|:--|:--|--:|:--|\n`
    + `{% for s in sp | sort(attribute='remaining') %}{% set h = heads.m.get(s.id | string) %}`
    + `| ${dot('s')} | #{{ s.id }} {{ s.name }}{{ (' (' ~ s.material ~ ')') if s.material else '' }} `
    + `| {{ s.remaining }} g{{ ' ⚠' if s.remaining < (150 if h else 100) else '' }} | {{ h or s.location or '–' }} |\n{% endfor %}\n{% endif %}`
    + `[Open Spoolman](${SPOOLMAN_URL})`,
};
const filament = [
  heading('Filament stock', 'mdi:package-variant'),
  ...[0, 1, 2, 3].flatMap((i) => [headCard(i), headPicker(i)]),
  stat('sensor.spoolman_filament_remaining', 'In stock', 'mdi:weight-gram'),
  stat('sensor.spoolman_low_spools', 'Low (< 100 g)', 'mdi:alert-circle-outline'),
  stockList,
];

const section = (cards, extra = {}) => ({ type: 'grid', cards, ...extra });
const view = {
  type: 'sections', title: '3D Printing', path: 'printing', icon: 'mdi:printer-3d', theme: 'Nixie', max_columns: 3,
  sections: [
    section(status), section(toolheads), section(controls), section(air),
    section(historySection, { column_span: 2 }), section(filament),
  ],
};

process.stdout.write(JSON.stringify({ title: '3D Printing', views: [view] }, null, 1));
