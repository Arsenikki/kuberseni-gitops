// OLED Nixie device dashboards (true black, amber nixie tubes), one per ROOM:
// - kitchen: lights, timer strip and recipe row on the left, growing into nixie tubes /
//   the full recipe while in use; nixie clock + music bar on the right, the album-art
//   player taking over the right column while music plays; the rooms row underneath.
// - bedroom: same right column; bedroom light, temperature/humidity, monitors and Assist on the left.
// - projector: one full-screen column, nixie clock or full-bleed album art, no volume bar (D-pad).
// The music bar/player control the All Rooms group; the rooms row picks where it plays.
// Usage: ROOM=kitchen|bedroom|projector node nixie.mjs > dashboard.json (generate.mjs runs all).
import fs from 'fs';
import { roomsRow, mixerPopup, ROOMS_PLAYER } from './rooms.mjs';
const dir = new URL('.', import.meta.url).pathname;
const recipeMd = fs.readFileSync(dir + 'recipe.md', 'utf8');

const ROOM = process.env.ROOM || 'kitchen';
const PROJ = ROOM === 'projector';
const TABLET = { kitchen: 'kitchen_tablet', bedroom: 'bedroom_tablet', projector: 'living_room_projector' }[ROOM];
const KIOSK = `switch.${TABLET}_ha_kiosk_mode`;
// The projector shows its own player (it is the living room's member of All Rooms in display mode).
const PLAYER = PROJ ? 'media_player.living_room_projector' : ROOMS_PLAYER;
const VOLHIDE = PROJ;
const LIBRARY = PROJ ? { action: 'more-info' }
  : { action: 'perform-action', perform_action: 'button.press', target: { entity_id: `button.${TABLET}_show_music_library` } };

// Theme: OLED Nixie
const AMBER = '#FF8A1E', AMBER2 = '#FFB15C', TEXT = '#FFC890', MUTED = 'rgba(255,170,100,0.45)';
const MONO = 'Share Tech Mono, monospace';
const BORDER = 'rgba(255,150,60,0.16)';
const CARD = `background: #000000; border-radius: 18px; border: 1px solid ${BORDER}; box-shadow: none`;
const VARS = `--primary-text-color: ${TEXT}; --secondary-text-color: ${MUTED}; --card-primary-color: ${TEXT}; --card-secondary-color: ${MUTED}; color: ${TEXT}; --ha-card-background: #000; font-family: ${MONO};`;
const imp = (css) => css.split(';').map(s => s.trim()).filter(Boolean).map(s => s + ' !important;').join(' ');
const cssToArr = (css) => css.split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf(':'); return { [s.slice(0, i).trim()]: s.slice(i + 1).trim() }; });
const rgbAmber = '255, 138, 30';

// Height maths (Jinja for card-mod, JS for button-card). Column = viewport minus header (unless kiosk) minus 16px padding.
const HDR_J = `{{ '0px' if is_state('${KIOSK}', 'on') else 'var(--header-height, 56px)' }}`;
const HDR_JS = `(states['${KIOSK}'] && states['${KIOSK}'].state === 'on' ? '0px' : 'var(--header-height, 56px)')`;
const colJ = (minus) => `calc(100vh - ${HDR_J} - 16px - ${minus}px)`;
const colJS = (minus) => `[[[ return 'calc(100vh - ' + ${HDR_JS} + ' - 16px - ${minus}px)'; ]]]`;

const GAP = 8, LIGHTS_H = 120, TIMER_SLIM = 104, TIMER_BIG = 300, RECIPE_ROW = 84, MUSIC_BAR = 104, ROOMS_H = 56;
// The right column starts with the rooms row (and, in the kitchen, the lights);
// the clock / player fill what is left below.
const TOP = ROOM === 'kitchen' ? ROOMS_H + GAP + LIGHTS_H + GAP : ROOMS_H + GAP;

// ---------------------------------------------------------------- shared bits
const PRE = `const a = entity.attributes, st = entity.state;
  const parse = (s) => { if (!s) return 0; const p = String(s).split(':').map(Number); return p[0] * 3600 + p[1] * 60 + (p[2] || 0); };
  let rem = 0;
  if (st === 'active' && a.finishes_at) rem = Math.max(0, Math.ceil((Date.parse(a.finishes_at) - Date.now()) / 1000));
  else if (st === 'paused') rem = parse(a.remaining);
  const pad = (n) => String(n).padStart(2, '0');
  const hh = Math.floor(rem / 3600), mm = Math.floor((rem % 3600) / 60), ss = Math.floor(rem % 60);
  const txt = (hh ? hh + ':' + pad(mm) : pad(mm)) + ':' + pad(ss);`;

// A nixie tube per character. Inside the glass: a fine anode mesh and the unlit
// cathodes as a faint tangle of digits behind the lit one. A digit that changed
// since the last render (or on first load) ignites: a short flicker up to full glow.
// Call sites keep the last string per key in window.__nixie, so only changed
// digits flicker. NIXIE_CSS holds the keyframes and goes into the field's HTML.
const NIXIE_CSS = '<style>@keyframes nxIgnite { 0% { opacity: 0; filter: blur(3px); } 18% { opacity: 0.9; filter: none; } 26% { opacity: 0.25; } 40% { opacity: 1; } 52% { opacity: 0.6; } 70%, 100% { opacity: 1; } }</style>';
const tube = (size, key) => `(c, i) => { const prev = ((window.__nixie = window.__nixie || {})['${key}'] || '')[i]; const ignite = prev !== c;
  if (c === ':') return '<div style="font-family:${MONO};font-size:${size * 0.8}rem;color:#FF9A3C;text-shadow:0 0 8px #FF7A00, 0 0 18px #FF5A00;padding:0 2px">:</div>';
  const ghost = ['0', '2', '3', '5', '6', '8', '9'].map(g => '<span style="position:absolute;font-family:${MONO};font-size:${size}rem;color:rgba(255,160,80,0.045)">' + g + '</span>').join('');
  return '<div style="position:relative;width:${size * 14}px;height:${size * 23}px;margin:0 ${size}px;border-radius:${size * 7}px ${size * 7}px ${size * 2.4}px ${size * 2.4}px;'
    + 'background:radial-gradient(circle, rgba(255,190,120,0.07) 0.7px, transparent 1px) 0 0 / 5px 5px, radial-gradient(ellipse at 50% 40%, rgba(255,140,40,0.08), #000 70%);'
    + 'border:1px solid rgba(255,190,120,0.18);box-shadow:inset 0 0 14px rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;overflow:hidden">' + ghost
    + '<span style="position:relative;font-family:${MONO};font-size:${size}rem;color:#FFB15C;text-shadow:0 0 6px #FF8A1E, 0 0 16px #FF6A00, 0 0 30px rgba(255,90,0,0.6);'
    + (ignite ? 'animation:nxIgnite 0.6s ease-out ' + (i * 0.07) + 's both' : '') + '">' + c + '</span></div>'; }`;

const pill = (label, action, filled = false, extra = {}) => ({
  type: 'custom:button-card', name: label, show_icon: !!extra.icon, icon: extra.icon, tap_action: action, ...(extra.hold ? { hold_action: extra.hold } : {}),
  styles: {
    card: [{ 'border-radius': '10px' }, { height: '46px' }, { padding: '0' }, { background: filled ? AMBER : '#000' }, { color: filled ? '#000' : AMBER2 },
      { border: `1px solid ${filled ? AMBER : 'rgba(255,170,90,0.40)'}` }, { 'box-shadow': 'none' }],
    name: [{ 'font-size': '1.05rem' }, { 'font-family': MONO }, { 'letter-spacing': '0.06em' }],
    icon: [{ width: '22px' }, { color: filled ? '#000' : AMBER2 }],
  },
});
const startAct = (m) => ({ action: 'perform-action', perform_action: 'script.kitchen_timer_start', data: { minutes: m } });
const pauseAct = { action: 'perform-action', perform_action: 'script.kitchen_timer_pause_resume' };
const cancelAct = { action: 'perform-action', perform_action: 'timer.cancel', target: { entity_id: 'timer.kitchen' } };
const presetCards = (withControls) => [
  ...[5, 10, 15, 30].map(m => pill(String(m), startAct(m))),
  ...(withControls
    ? [pill('+1', { action: 'perform-action', perform_action: 'script.kitchen_timer_add_minute' }),
       pill('', pauseAct, true, { icon: 'mdi:play-pause' }),
       pill('', cancelAct, false, { icon: 'mdi:stop' })]
    : []),
];

// ---------------------------------------------------------------- left column
const lightCard = (entity, name) => ({
  type: 'custom:mushroom-light-card', entity, name,
  use_light_color: false, show_brightness_control: true, show_color_temp_control: false, collapsible_controls: false,
  card_mod: { style: `ha-card { ${imp(CARD)} height: ${LIGHTS_H}px !important; justify-content: center; ${VARS} --rgb-state-light: ${rgbAmber}; --rgb-primary-color: ${rgbAmber}; }` },
});
const lights = { type: 'grid', columns: 2, square: false, cards: [lightCard('light.kitchen_all_lights', 'Kitchen'), lightCard('light.living_room_all_lights', 'Living room')] };

const timerSlim = {
  type: 'conditional', conditions: [{ condition: 'state', entity: 'timer.kitchen', state: 'idle' }],
  card: {
    type: 'custom:button-card', entity: 'timer.kitchen', show_icon: false, show_name: false, show_state: false,
    tap_action: { action: 'none' },
    custom_fields: {
      lbl: `<div style="font-family:${MONO};color:${MUTED};letter-spacing:0.3em;font-size:0.85rem">TIMER</div><div style="font-family:${MONO};color:${AMBER2};font-size:1.6rem;margin-top:2px;text-shadow:0 0 8px rgba(255,120,0,0.45)">00:00</div>`,
      p: { card: { type: 'grid', columns: 4, square: false, cards: presetCards(false) } },
    },
    styles: {
      card: [...cssToArr(CARD), { height: `${TIMER_SLIM}px` }, { padding: '0 18px' }],
      grid: [{ 'grid-template-areas': '"lbl p"' }, { 'grid-template-columns': 'auto minmax(0, 1fr)' }, { 'column-gap': '22px' }, { 'align-items': 'center' }, { height: '100%' }],
      custom_fields: { lbl: [{ 'justify-self': 'start' }, { 'text-align': 'left' }], p: [{ width: '100%' }] },
    },
  },
};

const timerBig = {
  type: 'conditional', conditions: [{ condition: 'state', entity: 'timer.kitchen', state_not: 'idle' }],
  card: {
    type: 'custom:button-card', entity: 'timer.kitchen', show_icon: false, show_name: false, show_state: false,
    tap_action: pauseAct, hold_action: cancelAct,
    custom_fields: {
      tubes: `[[[ ${PRE}
        const t = ${tube(4.6, 'timer')}; const tubes = txt.split('').map(t).join(''); window.__nixie.timer = txt;
        return '${NIXIE_CSS}' + '<div style="display:flex;align-items:center;justify-content:center">' + tubes + '</div>'
          + '<div style="text-align:center;font-family:${MONO};font-size:0.85rem;letter-spacing:0.3em;color:#C98B4E;margin-top:10px">' + (st === 'paused' ? 'PAUSED' : 'RUNNING') + '</div>'; ]]]`,
      p: { card: { type: 'grid', columns: 7, square: false, cards: presetCards(true) } },
    },
    styles: {
      card: [...cssToArr(CARD), { height: `${TIMER_BIG}px` }, { padding: '14px 18px' }],
      grid: [{ 'grid-template-areas': '"tubes" "p"' }, { 'grid-template-rows': '1fr auto' }, { 'row-gap': '10px' }, { height: '100%' }],
      custom_fields: { tubes: [{ 'align-self': 'center' }] },
    },
  },
};

const picker = {
  type: 'custom:mushroom-select-card', entity: 'input_select.kitchen_recipe', name: 'Recipe',
  icon: 'mdi:chef-hat', icon_color: 'orange', layout: 'horizontal', fill_container: true, secondary_info: 'none',
  tap_action: { action: 'none' }, hold_action: { action: 'none' }, double_tap_action: { action: 'none' },
  card_mod: { style: `ha-card { ${imp(CARD)} height: ${RECIPE_ROW}px !important; justify-content: center; ${VARS} --rgb-state-input-select: ${rgbAmber}; } ha-state-icon { color: ${AMBER} !important; }` },
};
const iconBtn = (icon, action, h = RECIPE_ROW) => ({
  type: 'custom:button-card', icon, show_name: false, tap_action: action,
  styles: { card: [...cssToArr(CARD), { height: `${h}px` }, { width: `${h}px` }], icon: [{ width: '30px' }, { color: AMBER2 }] },
});
const row = (cards, cols) => ({
  type: 'custom:button-card', show_icon: false, show_name: false, tap_action: { action: 'none' },
  custom_fields: Object.fromEntries(cards.map((c, i) => ['c' + i, { card: c }])),
  styles: {
    card: [{ background: 'none' }, { border: 'none' }, { 'box-shadow': 'none' }, { padding: '0' }, { overflow: 'visible' }],
    grid: [{ 'grid-template-areas': '"' + cards.map((_, i) => 'c' + i).join(' ') + '"' }, { 'grid-template-columns': cols }, { 'column-gap': `${GAP}px` }],
    custom_fields: Object.fromEntries(cards.map((_, i) => ['c' + i, [{ width: '100%' }]])),
  },
});

const recipeIdle = {
  type: 'conditional', conditions: [{ condition: 'state', entity: 'input_select.kitchen_recipe', state: 'None' }],
  card: row([picker, iconBtn('mdi:book-open-page-variant', { action: 'url', url_path: 'https://resepti.arsenikki.casa/' })], `minmax(0, 1fr) ${RECIPE_ROW}px`),
};
const recipeOpen = {
  type: 'conditional', conditions: [{ condition: 'state', entity: 'input_select.kitchen_recipe', state_not: 'None' }],
  card: {
    type: 'vertical-stack',
    cards: [
      row([picker, iconBtn('mdi:book-open-page-variant', { action: 'url', url_path: 'https://resepti.arsenikki.casa/' }),
        iconBtn('mdi:close', { action: 'perform-action', perform_action: 'script.kitchen_recipe_clear' })], `minmax(0, 1fr) ${RECIPE_ROW}px ${RECIPE_ROW}px`),
      {
        type: 'markdown', content: recipeMd,
        card_mod: { style: {
          '.': `ha-card { ${imp(CARD)} height: calc(100vh - ${HDR_J} - 16px - ${RECIPE_ROW + GAP * 2}px - {{ ${TIMER_BIG} if not is_state('timer.kitchen', 'idle') else ${TIMER_SLIM} }}px) !important; overflow-y: auto; font-size: 1.05rem; line-height: 1.55; padding: 4px 20px !important; ${VARS} }
            ha-markdown { padding-bottom: 20px; }`,
          'ha-markdown$': `h1, h2 { font-family: ${MONO}; font-weight: 400; color: ${TEXT}; }
            h1 { font-size: 1.9rem; line-height: 1.15; margin: 12px 0 6px; text-shadow: 0 0 10px rgba(255,120,0,0.35); }
            h2 { font-size: 1.2rem; margin: 18px 0 6px; color: ${AMBER}; letter-spacing: 0.08em; }
            strong { color: #FFE2C0; } li::marker { color: ${AMBER}; } em { color: ${MUTED}; }`,
        } },
      },
    ],
  },
};

// ---------------------------------------------------------------- right column
const isPlaying = [{ condition: 'state', entity: PLAYER, state: ['playing', 'paused'] }];
const notPlaying = [{ condition: 'state', entity: PLAYER, state_not: ['playing', 'paused'] }];

const clock = {
  type: 'conditional', conditions: notPlaying,
  card: {
    type: 'custom:button-card', entity: 'weather.forecast_home', triggers_update: 'all', show_icon: false, show_name: false, show_state: false,
    tap_action: { action: 'more-info' },
    custom_fields: {
      t: `[[[ const n = new Date(), s = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); const t = ${tube(6.4, 'clock')}; const tubes = s.split('').map(t).join(''); window.__nixie.clock = s;
        return '${NIXIE_CSS}' + '<div style="display:flex;align-items:center;justify-content:center">' + tubes + '</div>'; ]]]`,
      d: `[[[ const n = new Date(); const d = n.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
        const w = states['weather.forecast_home']; let ws = '';
        if (w && !['unknown', 'unavailable'].includes(w.state)) ws = '  ·  ' + Math.round(w.attributes.temperature) + '° ' + w.state.replace('partlycloudy', 'partly cloudy').replace('clear-night', 'clear').replace(/-/g, ' ').toUpperCase();
        return '<div style="font-family:${MONO};font-size:1.05rem;letter-spacing:0.22em;color:#C98B4E;margin-top:22px;text-align:center">' + d + ws + '</div>'; ]]]`,
    },
    styles: {
      card: PROJ
        ? [{ background: '#000' }, { border: 'none' }, { 'border-radius': '0' }, { 'box-shadow': 'none' }, { height: '100vh' }, { padding: '18px' }]
        : [...cssToArr(CARD), { height: colJS(TOP + MUSIC_BAR + GAP) }, { padding: '18px' }],
      grid: [{ 'grid-template-areas': '"." "t" "d" "."' }, { 'grid-template-rows': '1fr auto auto 1fr' }, { height: '100%' }],
    },
  },
};

const mediaBtn = (icon, service, filled = false) => pill('', { action: 'perform-action', perform_action: 'media_player.' + service, target: { entity_id: PLAYER } }, filled, { icon });
const musicBar = {
  type: 'conditional', conditions: notPlaying,
  card: {
    type: 'custom:button-card', entity: PLAYER, show_icon: false, show_name: false, show_state: false, tap_action: LIBRARY, hold_action: { action: 'more-info' },
    custom_fields: {
      lbl: `[[[ return '<div style="font-family:${MONO};color:${MUTED};letter-spacing:0.3em;font-size:0.85rem">MUSIC</div><div style="font-family:${MONO};color:${AMBER2};font-size:1.15rem;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + (entity.attributes.media_title || 'Tap for library') + '</div>'; ]]]`,
      c: { card: { type: 'grid', columns: 2, square: false, cards: [mediaBtn('mdi:play-pause', 'media_play_pause', true), pill('', LIBRARY, false, { icon: 'mdi:music-box-multiple' })] } },
    },
    styles: {
      card: [...cssToArr(CARD), { height: `${MUSIC_BAR}px` }, { padding: '0 18px' }],
      grid: [{ 'grid-template-areas': '"lbl c"' }, { 'grid-template-columns': 'minmax(0, 1fr) 170px' }, { 'column-gap': '18px' }, { 'align-items': 'center' }, { height: '100%' }],
      custom_fields: { lbl: [{ 'justify-self': 'stretch' }, { 'text-align': 'left' }, { 'min-width': '0' }] },
    },
  },
};

const PLAYER_H = PROJ ? '100vh' : colJ(TOP);
const playerBig = {
  type: 'conditional', conditions: isPlaying,
  card: {
    type: 'custom:mini-media-player', entity: PLAYER, name: PROJ ? 'Living Room' : 'Music', artwork: 'full-cover', source: 'icon', info: 'short',
    hide: { power: true, source: true, icon: true, name: false, info: false, controls: false, volume: VOLHIDE, mute: true, progress: false },
    tap_action: LIBRARY, hold_action: { action: 'more-info' },
    // mini-media-player only fires tap_action from the title area, not the artwork,
    // so the library also gets a round button in the artwork's top-right corner.
    ...(PROJ ? {} : { shortcuts: { columns: 1, buttons: [{ icon: 'mdi:music-box-multiple', type: 'service', id: 'button.press', data: { entity_id: LIBRARY.target.entity_id } }] } }),
    card_mod: { style: {
      '.': `ha-card { ${imp(CARD)} height: ${PLAYER_H} !important; min-height: ${PLAYER_H} !important; overflow: hidden; ${VARS} --mini-media-player-progress-height: 22px; --mmp-progress-height: 22px; --mini-media-player-accent-color: ${AMBER}; --mini-media-player-base-color: #FFE2C0; }
        ha-card::before { display: none !important; padding-top: 0 !important; }
        .mmp-player { position: relative !important; height: 100% !important; box-sizing: border-box !important; display: flex !important; flex-direction: column !important; justify-content: flex-end !important; padding: 14px 18px 34px !important; background: linear-gradient(to bottom, rgba(0,0,0,0.70) 0%, rgba(0,0,0,0.15) 25%, rgba(0,0,0,0.25) 55%, rgba(0,0,0,0.92) 92%) !important; }
        .mmp-player__adds { position: static !important; margin-left: 0 !important; }
        mmp-shortcuts { position: absolute !important; top: 46px !important; right: 16px !important; width: auto !important; z-index: 3; }
        .mmp__container { top: auto !important; bottom: 0 !important; margin-top: 0 !important; }
        .entity__info__name, .entity__info__media { font-family: ${MONO} !important; }`,
      'mmp-progress$': `.mmp-progress { top: auto !important; bottom: 0 !important; min-height: 40px !important; } .mmp-progress:before { background-color: rgba(0,0,0,0.6) !important; } .progress-bar, .mmp-progress[paused] .progress-bar { background-color: ${AMBER} !important; }`,
      'mmp-shortcuts$': `.mmp-shortcuts__button { min-width: 56px !important; width: 56px !important; height: 56px !important; margin: 0 !important; border-radius: 50% !important; background: rgba(0, 0, 0, 0.45) !important; border: 1px solid rgba(255, 170, 90, 0.40) !important; color: ${AMBER2} !important; --mdc-icon-size: 28px; } .mmp-shortcuts__button::before { display: none !important; }`,
      'mmp-media-controls$': `:host { position: static !important; display: block !important; width: 100% !important; margin-top: 6px !important; } .mmp-media-controls__volume { position: absolute !important; top: 116px !important; right: 30px !important; left: auto !important; width: 42vh !important; z-index: 2; transform-origin: top right; transform: rotate(-90deg); } .mmp-media-controls__media { width: 100% !important; max-width: none !important; justify-content: space-evenly !important; margin: 0 !important; } .mmp-media-controls__media ha-icon-button { --mdc-icon-button-size: 62px !important; --mdc-icon-size: 38px !important; width: 62px !important; height: 62px !important; color: #FFE2C0; }`,
    } },
  },
};

const rooms = roomsRow({
  on: { bg: AMBER, fg: '#000', border: AMBER }, off: { bg: '#000', fg: AMBER2, border: 'rgba(255,170,90,0.40)' },
  font: MONO, height: ROOMS_H, radius: 14, size: '1.05rem',
});

// ---------------------------------------------------------------- dashboard
// ---------------------------------------------------------------- bedroom left column
const bedLight = { ...lightCard('light.bedroom_light_01', 'Bedroom'), show_color_temp_control: true };
const TILES_H = `[[[ return 'calc((100vh - ' + ${HDR_JS} + ' - 16px - ${LIGHTS_H + GAP + GAP}px) / 2)'; ]]]`;
const tileStyle = (extra = []) => [...cssToArr(CARD), { height: TILES_H }, { padding: '18px' }, ...extra];
const reading = (entity, unit, label, digits = 1) => ({
  type: 'custom:button-card', entity, show_icon: false, show_name: false, show_state: false, tap_action: { action: 'more-info' },
  custom_fields: {
    v: `[[[ const n = parseFloat(entity.state); const v = isNaN(n) ? '--' : n.toFixed(${digits});
      return '<span style="font-family:${MONO};font-size:3.6rem;color:${AMBER2};text-shadow:0 0 8px ${AMBER}, 0 0 20px rgba(255,90,0,0.6)">' + v + '</span><span style="font-family:${MONO};font-size:1.4rem;color:${MUTED};margin-left:6px">${unit}</span>'; ]]]`,
    l: `<div style="font-family:${MONO};color:${MUTED};letter-spacing:0.3em;font-size:0.85rem">${label}</div>`,
  },
  styles: { card: tileStyle(), grid: [{ 'grid-template-areas': '"." "v" "l" "."' }, { 'grid-template-rows': '1fr auto auto 1fr' }, { height: '100%' }] },
});
const actionTile = (label, icon, action, entity) => ({
  type: 'custom:button-card', ...(entity ? { entity } : {}), name: label, icon, show_icon: true, show_state: false, tap_action: action,
  styles: {
    card: tileStyle([{ color: AMBER2 }]),
    grid: [{ 'grid-template-areas': '"." "i" "n" "."' }, { 'grid-template-rows': '1fr 54px auto 1fr' }, { height: '100%' }],
    img_cell: [{ height: '54px' }],
    icon: [{ width: '54px' }, { height: '54px' }, { color: AMBER2 }],
    name: [{ 'font-family': MONO }, { 'letter-spacing': '0.3em' }, { 'font-size': '0.95rem' }, { 'margin-top': '12px' }, { 'text-transform': 'uppercase' }],
  },
  ...(entity ? { state: [{ value: 'on', styles: { card: [{ background: AMBER }, { color: '#000' }], icon: [{ color: '#000' }] } }] } : {}),
});
const bedTiles = {
  type: 'grid', columns: 2, square: false, cards: [
    reading('sensor.bedroom_temp_sensor_temperature', '°C', 'TEMPERATURE'),
    reading('sensor.bedroom_temp_sensor_humidity', '%', 'HUMIDITY', 0),
    actionTile('Monitors', 'mdi:speaker', { action: 'toggle' }, 'switch.bedroom_speakers'),
    actionTile('Assist', 'mdi:microphone', { action: 'assist', start_listening: true }),
  ],
};

const projectorView = {
  type: 'panel', title: 'Projector', path: 'projector', icon: 'mdi:projector', background: '#000000',
  cards: [{ type: 'vertical-stack', card_mod: { style: ':host { display: block; box-sizing: border-box; padding: 0; background: #000; height: 100vh; overflow: hidden; }' }, cards: [clock, playerBig] }],
};

const VIEW = {
  kitchen: { title: 'Kitchen', path: 'kitchen', icon: 'mdi:silverware-fork-knife', left: [timerSlim, timerBig, recipeIdle, recipeOpen], top: [lights] },
  bedroom: { title: 'Bedroom', path: 'bedroom', icon: 'mdi:bed', left: [bedLight, bedTiles], top: [] },
}[ROOM] || { left: [], top: [] };
const kitchen = {
  type: 'panel', title: VIEW.title, path: VIEW.path, icon: VIEW.icon, background: '#000000',
  cards: [{
    type: 'grid', columns: 2, square: false,
    card_mod: { style: `:host { display: block; box-sizing: border-box; padding: 8px; background: #000; min-height: 100vh; }` },
    cards: [
      { type: 'vertical-stack', cards: VIEW.left },
      // The mixer drops down just below the rooms row (lower when HA's header shows).
      { type: 'vertical-stack', cards: [rooms, ...VIEW.top, clock, musicBar, playerBig, mixerPopup({ right: '8px', top: `${8 + ROOMS_H + 2}px`, topWithHeader: `${8 + ROOMS_H + 2 + 56}px`, kiosk: KIOSK, width: 'calc(50vw - 12px)' })] },
    ],
  }],
};

process.stdout.write(JSON.stringify(PROJ ? { title: 'Projector', views: [projectorView] } : { title: VIEW.title, views: [kitchen] }, null, 1));
