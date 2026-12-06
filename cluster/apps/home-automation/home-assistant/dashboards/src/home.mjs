// Home: the main (phone-first) dashboard in the Nixie theme.
// Hero (greeting, nixie time, weather) and status chips, a room grid whose tiles open
// Bubble Card pop-ups with everything in that room, the All Rooms player with the
// shared rooms row, and the house mode.
// Usage: node home.mjs > home.json (generate.mjs runs it).
import { roomsRow, mixer, mixerPopup, ROOMS_PLAYER } from './rooms.mjs';

const AMBER = '#FF8A1E', AMBER2 = '#FFB15C';
const MONO = 'Share Tech Mono, monospace';

// ---------------------------------------------------------------- printer
// Snapmaker U1 (packages/snapmaker_u1.yaml). The #printer pop-up turns the chamber
// light on while open (and back off if it did), for the camera.
const U1 = 'snapmaker_u1';
const U1_STATE = `sensor.${U1}_print_state`;
const u1Is = (...st) => [{ condition: 'state', entity: U1_STATE, state: st }];
// "Printing 45% · layer 30/110 · done 20:15", "Paused 45%", "Finished: remove the print", "Idle"
const u1Status = `{% set st = states('${U1_STATE}') %}{% set p = states('sensor.${U1}_print_progress') | float(0) | round(0) | int %}`
  + `{% set eta = states('sensor.${U1}_print_eta') %}`
  + `{% if st == 'printing' %}Printing {{ p }}% · layer {{ states('sensor.${U1}_current_layer') }}/{{ states('sensor.${U1}_total_layers') }}`
  + `{% if eta not in ['unknown', 'unavailable'] %} · done {{ as_timestamp(eta) | timestamp_custom('%H:%M') }}{% endif %}`
  + `{% elif st == 'paused' %}Paused {{ p }}%`
  + `{% elif is_state('input_boolean.${U1}_plate_clear', 'off') and st in ['complete', 'cancelled', 'error'] %}{{ 'Finished' if st == 'complete' else st | capitalize }}: remove the print`
  + `{% elif st in ['unknown', 'unavailable'] %}Offline{% else %}Idle{% endif %}`
  + `{% set q = states('sensor.${U1}_queue') | int(0) %}{% if q %} · {{ q }} queued{% endif %}`;
const printerRow = {
  type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: U1_STATE, name: 'Snapmaker U1', icon: 'mdi:printer-3d-nozzle', force_icon: true,
  scrolling_effect: false, state_content: [u1Status],
  button_action: { tap_action: { action: 'navigate', navigation_path: '#printer' } },
  tap_action: { action: 'navigate', navigation_path: '#printer' },
};
const u1Button = (entity, name, icon, extra = {}) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity, name, icon, grid_options: { columns: 4 },
  button_action: { tap_action: { action: 'perform-action', perform_action: 'button.press', target: { entity_id: entity } } },
  tap_action: { action: 'perform-action', perform_action: 'button.press', target: { entity_id: entity } }, ...extra,
});
const u1Temp = (entity, name, icon) => ({ type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity, name, icon, grid_options: { columns: 4 } });
const printerPopup = {
  type: 'custom:bubble-card', card_type: 'pop-up', hash: '#printer', name: 'Snapmaker U1', icon: 'mdi:printer-3d',
  entity: `switch.${U1}_work_light`, button_type: 'switch',
  open_action: { action: 'perform-action', perform_action: `script.${U1}_view_open` },
  close_action: { action: 'perform-action', perform_action: `script.${U1}_view_close` },
  cards: [
    { type: 'picture-entity', entity: `camera.${U1}_webcam`, camera_view: 'live', show_name: false, show_state: false, tap_action: { action: 'none' } },
    printerRow,
    { type: 'custom:bubble-card', card_type: 'separator', name: 'Temperatures', icon: 'mdi:thermometer' },
    u1Temp(`sensor.${U1}_t0_nozzle_temperature`, 'Nozzle', 'mdi:printer-3d-nozzle-heat'),
    u1Temp(`sensor.${U1}_bed_temperature`, 'Bed', 'mdi:radiator'),
    u1Temp(`sensor.${U1}_cavity`, 'Chamber', 'mdi:thermometer'),
    { type: 'custom:bubble-card', card_type: 'separator', name: 'Controls', icon: 'mdi:gesture-tap' },
    u1Button(`button.${U1}_pause_print`, 'Pause', 'mdi:pause', { visibility: u1Is('printing') }),
    u1Button(`button.${U1}_resume_print`, 'Resume', 'mdi:play', { visibility: u1Is('paused') }),
    u1Button(`button.${U1}_cancel_print`, 'Cancel', 'mdi:stop', {
      visibility: u1Is('printing', 'paused'),
      button_action: { tap_action: { action: 'perform-action', perform_action: 'button.press', target: { entity_id: `button.${U1}_cancel_print` }, confirmation: { text: 'Cancel the print?' } } },
      tap_action: { action: 'perform-action', perform_action: 'button.press', target: { entity_id: `button.${U1}_cancel_print` }, confirmation: { text: 'Cancel the print?' } },
    }),
    {
      type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity: `script.${U1}_plate_cleared`, name: 'Plate cleared', icon: 'mdi:check-circle-outline', grid_options: { columns: 6 },
      button_action: { tap_action: { action: 'perform-action', perform_action: `script.${U1}_plate_cleared` } },
      tap_action: { action: 'perform-action', perform_action: `script.${U1}_plate_cleared` },
      visibility: [{ condition: 'state', entity: `input_boolean.${U1}_plate_clear`, state: 'off' }, ...u1Is('complete', 'cancelled', 'error')],
    },
    { type: 'custom:bubble-card', card_type: 'separator', name: 'Queue', icon: 'mdi:tray-full' },
    {
      type: 'markdown',
      content: `{% set jobs = state_attr('sensor.${U1}_queue', 'queued_jobs') or [] %}{% if jobs %}{% for j in jobs %}{{ loop.index }}. {{ j.filename | regex_replace('\\\\.gcode$', '') }}\n{% endfor %}{% else %}Nothing queued. Send jobs to the printer's queue (Fluidd, or the slicing pipeline).{% endif %}`,
    },
    {
      type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity: `script.${U1}_start_next`, name: 'Start next job', icon: 'mdi:play-circle', grid_options: { columns: 6 },
      button_action: { tap_action: { action: 'perform-action', perform_action: `script.${U1}_start_next`, confirmation: { text: 'Is the plate clear? This starts the next queued job.' } } },
      tap_action: { action: 'perform-action', perform_action: `script.${U1}_start_next`, confirmation: { text: 'Is the plate clear? This starts the next queued job.' } },
      visibility: [{ condition: 'numeric_state', entity: `sensor.${U1}_queue`, above: 0 }, ...u1Is('standby', 'complete', 'cancelled', 'error')],
    },
  ],
};

// ---------------------------------------------------------------- rooms
// lights: what the room tile counts and the pop-up lists; group: the room's light group.
const ROOMS = [
  {
    hash: 'living-room', name: 'Living Room', icon: 'mdi:sofa', group: 'light.living_room_all_lights',
    temp: 'sensor.living_room_temp_sensor_temperature', hum: 'sensor.living_room_temp_sensor_humidity',
    lights: ['light.living_room_corner_light_01', 'light.living_room_corner_light_02', 'light.living_room_christmas_lights'],
    extra: () => [
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Media', icon: 'mdi:television' },
      { type: 'custom:bubble-card', card_type: 'media-player', entity: 'media_player.projector', name: 'Projector', cover_background: true },
      { type: 'custom:bubble-card', card_type: 'button', entity: 'switch.living_room_tv_speakers', name: 'TV speakers', icon: 'mdi:speaker', visibility: notUnavailable('switch.living_room_tv_speakers') },
    ],
  },
  {
    hash: 'kitchen', name: 'Kitchen', icon: 'mdi:silverware-fork-knife', group: 'light.kitchen_all_lights',
    lights: ['light.kitchen_led_strip_01', 'light.kitchen_led_strip_02', 'light.kitchen_countertop_lights'],
    extra: () => [
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Cooking', icon: 'mdi:chef-hat' },
      { type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: 'timer.kitchen', name: 'Timer', icon: 'mdi:timer-outline' },
      { type: 'custom:bubble-card', card_type: 'select', entity: 'input_select.kitchen_recipe', name: 'Recipe', icon: 'mdi:book-open-variant' },
    ],
  },
  {
    hash: 'bedroom', name: 'Bedroom', icon: 'mdi:bed', group: 'light.bedroom_light_01',
    temp: 'sensor.bedroom_temp_sensor_temperature', hum: 'sensor.bedroom_temp_sensor_humidity',
    lights: ['light.bedroom_light_01'], whiteTemp: true,
    extra: () => [
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Desk', icon: 'mdi:speaker' },
      {
        type: 'custom:bubble-card', card_type: 'button', entity: 'switch.bedroom_speakers', name: 'Monitors', icon: 'mdi:speaker',
        sub_button: [{ entity: 'sensor.bedroom_speakers_power', state_content: 'state', show_background: false, icon: 'mdi:flash' }],
      },
    ],
  },
  {
    hash: 'lobby', name: 'Lobby', icon: 'mdi:door', group: 'light.lobby_all_lights',
    temp: 'sensor.lobby_motion_sensor_02_temperature',
    lights: ['light.lobby_candle_light_01', 'light.lobby_candle_light_02', 'light.lobby_candle_light_03'],
    extra: () => [
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Motion', icon: 'mdi:motion-sensor' },
      {
        type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: 'binary_sensor.lobby_motion_sensor_01_occupancy', name: 'Motion',
        state_content: ['state', 'last-changed'],
        sub_button: [{ entity: 'binary_sensor.lobby_motion_sensor_02_occupancy', state_content: 'last-changed', show_background: false }],
      },
    ],
  },
  {
    hash: 'bathroom', name: 'Bathroom', icon: 'mdi:shower', group: 'light.bathroom_all_lights',
    lights: ['light.bathroom_light_01', 'light.bathroom_light_02'],
    extra: () => [
      { type: 'custom:bubble-card', card_type: 'select', entity: 'input_select.bathroom_light_tone', name: 'Light tone', icon: 'mdi:palette' },
    ],
  },
  {
    hash: 'office', name: 'Office', icon: 'mdi:desk',
    temp: 'sensor.office_temp_sensor_temperature', hum: 'sensor.office_temp_sensor_humidity',
    lights: [], extra: () => [
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Printer', icon: 'mdi:printer-3d' },
      printerRow,
      { type: 'custom:bubble-card', card_type: 'separator', name: 'Air', icon: 'mdi:air-filter' },
      {
        type: 'custom:bubble-card', card_type: 'button', button_type: 'slider', entity: 'fan.philips_air_purifier', name: 'Air purifier', styles: SOFT_FILL,
        sub_button: [{ entity: 'sensor.philips_air_purifier_pm2_5', icon: 'mdi:blur', state_content: 'state', show_background: false }],
      },
    ],
  },
];

// "light.living_room_corner_light_01" in Living Room -> "Corner light 1"
const lightName = (l, r) => {
  const words = l.split('.')[1].replace(r.hash.replace(/-/g, '_') + '_', '').split('_').map(w => /^\d+$/.test(w) ? String(+w) : w === 'led' ? 'LED' : w);
  const n = words.join(' ');
  return n[0].toUpperCase() + n.slice(1);
};
// Slider fill at half strength, so the label stays readable over it.
const SOFT_FILL = '.bubble-range-fill { opacity: 0.45 !important; }';
const notUnavailable = (entity) => [{ condition: 'state', entity, state_not: 'unavailable' }];
const lightsOn = (lights) => `[${lights.map(l => `'${l}'`).join(', ')}] | select('is_state', 'on') | list | count`;

const roomTile = (r) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: r.group || r.temp, name: r.name, icon: r.icon, force_icon: true,
  card_layout: 'large', grid_options: { columns: 6 }, scrolling_effect: false,
  state_content: [`{% set t = ${r.temp ? `states('${r.temp}') | float(none)` : 'none'} %}{% set n = ${r.lights.length ? lightsOn(r.lights) : 0} %}`
    + `{% set parts = ([(t | round(1)) ~ '°'] if t is not none else []) + ([n ~ ' on'] if n else (['off'] if ${r.lights.length} else [])) %}{{ parts | join(' · ') }}`],
  button_action: { tap_action: { action: 'navigate', navigation_path: `#${r.hash}` } },
  tap_action: { action: 'navigate', navigation_path: `#${r.hash}` },
  hold_action: { action: 'navigate', navigation_path: `#${r.hash}` },
  ...(r.group ? { sub_button: [{ entity: r.group, icon: 'mdi:lightbulb-group', show_background: true, tap_action: { action: 'toggle' } }] } : {}),
});

const popup = (r) => ({
  type: 'custom:bubble-card', card_type: 'pop-up', hash: `#${r.hash}`, name: r.name, icon: r.icon,
  ...(r.group ? { entity: r.group, button_type: 'switch' } : {}),
  ...(r.temp ? { sub_button: [{ entity: r.temp, state_content: 'state', show_background: false, icon: 'mdi:thermometer' }] } : {}),
  cards: [
    ...(r.temp ? [{ type: 'custom:bubble-card', card_type: 'separator', name: 'Climate', icon: 'mdi:thermometer' },
      { type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: r.temp, name: 'Temperature', icon: 'mdi:thermometer', grid_options: { columns: 6 } },
      ...(r.hum ? [{ type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: r.hum, name: 'Humidity', icon: 'mdi:water-percent', grid_options: { columns: 6 } }] : [])] : []),
    ...(r.lights.length ? [{ type: 'custom:bubble-card', card_type: 'separator', name: 'Lights', icon: 'mdi:lightbulb-group' }] : []),
    ...r.lights.map(l => ({
      type: 'custom:bubble-card', card_type: 'button', button_type: 'slider', entity: l, name: lightName(l, r), allow_light_slider_to_0: true, styles: SOFT_FILL,
      ...(r.whiteTemp ? { sub_button: [{ entity: l, sub_button_type: 'slider', light_slider_type: 'white_temp', icon: 'mdi:thermometer-lines' }] } : {}),
      visibility: notUnavailable(l),
    })),
    ...r.extra(),
  ],
});

// ---------------------------------------------------------------- hero + status
const tube = `(c) => c === ':' ? '<span style="font-family:${MONO};font-size:1.3rem;color:#FF9A3C;text-shadow:0 0 8px #FF7A00;padding:0 1px">:</span>'
  : '<span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:38px;margin:0 1px;border-radius:12px 12px 5px 5px;border:1px solid rgba(255,190,120,0.18);background:radial-gradient(ellipse at 50% 40%, rgba(255,140,40,0.08), #000 70%);font-family:${MONO};font-size:1.5rem;color:#FFB15C;text-shadow:0 0 6px #FF8A1E, 0 0 16px #FF6A00">' + c + '</span>'`;
const hero = {
  type: 'custom:button-card', entity: 'weather.forecast_home', triggers_update: 'all', show_icon: false, show_name: false, show_state: false,
  tap_action: { action: 'more-info' },
  custom_fields: {
    g: `[[[ const h = new Date().getHours(); const g = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
      return '<div style="font-size:1.6rem;font-weight:600;color:var(--primary-text-color)">' + g + '</div>'; ]]]`,
    d: `[[[ const n = new Date(); const d = n.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
      const w = entity; let ws = '';
      if (w && !['unknown', 'unavailable'].includes(w.state)) ws = ' · ' + Math.round(w.attributes.temperature) + '° ' + w.state.replace('partlycloudy', 'partly cloudy').replace('clear-night', 'clear').replace(/-/g, ' ');
      return '<div style="font-family:${MONO};letter-spacing:0.1em;font-size:0.8rem;line-height:1.4;color:var(--secondary-text-color);text-transform:uppercase;margin-top:4px;white-space:normal">' + d + '<br>' + ws.slice(3) + '</div>'; ]]]`,
    t: `[[[ const n = new Date(); const s = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); const t = ${tube};
      return '<div style="display:flex;align-items:center">' + s.split('').map(t).join('') + '</div>'; ]]]`,
  },
  styles: {
    card: [{ background: 'transparent' }, { border: 'none' }, { padding: '8px 4px' }],
    grid: [{ 'grid-template-areas': '"g t" "d t"' }, { 'grid-template-columns': '1fr auto' }, { 'align-items': 'center' }],
    custom_fields: { g: [{ 'justify-self': 'start' }], d: [{ 'justify-self': 'start' }, { 'text-align': 'left' }], t: [{ 'padding-left': '8px' }] },
  },
};

const ALL_LIGHTS = ROOMS.flatMap(r => r.lights);
// A template chip; with `when` it only shows while that condition holds.
const chip = ({ when, ...c }) => when ? { type: 'conditional', conditions: when, chip: { type: 'template', ...c } } : { type: 'template', ...c };
const status = {
  type: 'custom:mushroom-chips-card', alignment: 'start',
  chips: [
    chip({
      icon: 'mdi:lightbulb-group', icon_color: `{{ 'amber' if (${lightsOn(ALL_LIGHTS)}) else 'disabled' }}`,
      content: `{% set n = ${lightsOn(ALL_LIGHTS)} %}{{ n }} {{ 'light' if n == 1 else 'lights' }} on`,
      tap_action: { action: 'navigate', navigation_path: '#lights' },
    }),
    chip({
      icon: 'mdi:music', icon_color: 'amber', entity: ROOMS_PLAYER,
      content: `{{ state_attr('${ROOMS_PLAYER}', 'media_title') }}`,
      tap_action: { action: 'navigate', navigation_path: '#music' },
      when: [{ condition: 'state', entity: ROOMS_PLAYER, state: 'playing' }],
    }),
    chip({
      icon: 'mdi:lightning-bolt', icon_color: 'green', content: 'Off-peak now',
      entity: 'binary_sensor.octopus_energy_electricity_25l3278767_1200050996819_off_peak', tap_action: { action: 'more-info' },
      when: [{ condition: 'state', entity: 'binary_sensor.octopus_energy_electricity_25l3278767_1200050996819_off_peak', state: 'on' }],
    }),
    chip({
      icon: 'mdi:printer-3d-nozzle', entity: U1_STATE, tap_action: { action: 'navigate', navigation_path: '#printer' },
      icon_color: `{{ 'orange' if is_state('${U1_STATE}', 'paused') else 'amber' }}`,
      content: `{% set st = states('${U1_STATE}') %}{% if st == 'printing' %}{{ states('sensor.${U1}_print_progress') | float(0) | round(0) | int }}%{% elif st == 'paused' %}Paused{% else %}Remove print{% endif %}`,
      when: [{ condition: 'or', conditions: [
        { condition: 'state', entity: U1_STATE, state: ['printing', 'paused'] },
        { condition: 'and', conditions: [{ condition: 'state', entity: 'input_boolean.${U1}_plate_clear', state: 'off' }, { condition: 'state', entity: U1_STATE, state: ['complete', 'cancelled', 'error'] }] },
      ] }],
    }),
    chip({
      when: [{ condition: 'state', entity: 'sensor.philips_air_purifier_pm2_5', state_not: 'unavailable' }],
      icon: 'mdi:blur', entity: 'sensor.philips_air_purifier_pm2_5', tap_action: { action: 'more-info' },
      icon_color: `{% set v = states('sensor.philips_air_purifier_pm2_5') | float(0) %}{{ 'green' if v < 12 else 'amber' if v < 35 else 'red' }}`,
      content: `{{ states('sensor.philips_air_purifier_pm2_5') }} µg/m³`,
    }),
    chip({
      icon: `{{ 'mdi:home-account' if is_state('person.arseni_leskinen', 'home') else 'mdi:home-export-outline' }}`,
      icon_color: `{{ 'amber' if is_state('person.arseni_leskinen', 'home') else 'disabled' }}`,
      content: `{{ 'Home' if is_state('person.arseni_leskinen', 'home') else 'Away' }}`,
      entity: 'person.arseni_leskinen', tap_action: { action: 'more-info' },
    }),
  ],
};

// ---------------------------------------------------------------- music
const music = [
  { type: 'custom:bubble-card', card_type: 'media-player', entity: ROOMS_PLAYER, name: 'Music', cover_background: true, card_layout: 'large-2-rows' },
  roomsRow({
    on: { bg: AMBER, fg: '#000', border: AMBER }, off: { bg: 'transparent', fg: 'var(--primary-text-color)', border: 'var(--divider-color)' },
    font: 'inherit', height: 44, radius: 22, size: '0.9rem', icons: false,
  }),
];

// All lights pop-up (from the status chip) and the music pop-up.
const lightsPopup = {
  type: 'custom:bubble-card', card_type: 'pop-up', hash: '#lights', name: 'Lights', icon: 'mdi:lightbulb-group',
  cards: ROOMS.filter(r => r.lights.length).flatMap(r => [
    { type: 'custom:bubble-card', card_type: 'separator', name: r.name, icon: r.icon },
    ...r.lights.map(l => ({ type: 'custom:bubble-card', card_type: 'button', button_type: 'slider', entity: l, name: lightName(l, r), allow_light_slider_to_0: true, styles: SOFT_FILL, visibility: notUnavailable(l) })),
  ]),
};
const musicPopup = {
  type: 'custom:bubble-card', card_type: 'pop-up', hash: '#music', name: 'Music', icon: 'mdi:music',
  cards: [
    ...music,
    ...mixer(),
  ],
};

// One-tap moments (packages/house_moments.yaml), half width each.
const MOMENTS = [['script.house_movie', 'Movie', 'mdi:movie-open'], ['script.house_goodnight', 'Goodnight', 'mdi:weather-night']];
const moment = ([entity, name, icon]) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity, name, icon, grid_options: { columns: 6 },
  button_action: { tap_action: { action: 'perform-action', perform_action: entity } },
  tap_action: { action: 'perform-action', perform_action: entity },
});

// ---------------------------------------------------------------- view
const heading = (heading, icon) => ({ type: 'heading', heading, icon, heading_style: 'title' });
const home = {
  type: 'sections', title: 'Home', path: 'home', icon: 'mdi:home', theme: 'Nixie', max_columns: 3,
  sections: [
    { type: 'grid', cards: [hero, status] },
    { type: 'grid', cards: [heading('Rooms', 'mdi:floor-plan'), ...ROOMS.map(roomTile)] },
    { type: 'grid', cards: [heading('Music', 'mdi:music'), ...music, heading('House', 'mdi:home-automation'),
      ...MOMENTS.map(moment),
      { type: 'custom:bubble-card', card_type: 'select', entity: 'input_select.scene', name: 'House mode', icon: 'mdi:home-switch' }] },
    { type: 'grid', cards: [...ROOMS.map(popup), lightsPopup, musicPopup, mixerPopup(), printerPopup] },
  ],
};

process.stdout.write(JSON.stringify({ title: 'Home', views: [home] }, null, 1));
