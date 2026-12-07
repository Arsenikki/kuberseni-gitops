// Shared "rooms" row for the dashboards: tap a chip to toggle which rooms the All
// Rooms group plays in (packages/music_rooms.yaml); a Display chip appears while
// the living room is on (living room on the projector instead of the soundbar).
// Holding any chip opens the mixer (mixerPopup, which every dashboard with the
// row includes): each room on its own line with its volume and on/off.
// theme: { on: {bg, fg, border}, off: {bg, fg, border}, font, height, radius, size, icons (default true) }
export const ROOMS_PLAYER = 'media_player.all_rooms';

export const roomsRow = (theme) => {
  const chip = (entity, name, icon, extra = {}) => ({
    type: 'custom:button-card', entity, name, icon, show_icon: theme.icons !== false, show_state: false, layout: 'icon_name',
    tap_action: { action: 'toggle' }, hold_action: { action: 'navigate', navigation_path: '#mixer' },
    ...extra,
    styles: {
      card: [{ height: `${theme.height}px` }, { padding: '0 10px' }, { 'border-radius': `${theme.radius}px` }, { 'box-shadow': 'none' },
        { background: theme.off.bg }, { color: theme.off.fg }, { border: `1px solid ${theme.off.border}` }],
      name: [{ 'font-family': theme.font }, { 'font-size': theme.size }, { 'letter-spacing': '0.04em' }],
      icon: [{ width: '24px' }, { height: '24px' }, { color: theme.off.fg }],
      img_cell: [{ width: '24px' }, { height: '24px' }],
      grid: theme.icons === false
        ? [{ 'grid-template-areas': '"n"' }, { 'grid-template-columns': '1fr' }]
        : [{ 'grid-template-areas': '"i n"' }, { 'grid-template-columns': 'min-content min-content' }, { 'justify-content': 'center' }, { 'column-gap': '12px' }],
    },
    state: [{
      value: 'on',
      styles: {
        card: [{ background: theme.on.bg }, { color: theme.on.fg }, { border: `1px solid ${theme.on.border}` }],
        icon: [{ color: theme.on.fg }],
      },
    }],
  });
  const display = chip('input_boolean.music_living_room_display', 'Display', 'mdi:projector', {
    // While the projector boots and its player joins, say so.
    name: `[[[ const on = entity.state === 'on';
      const g = (states['${ROOMS_PLAYER}'] || { attributes: {} }).attributes.group_members || [];
      return on && !g.includes('media_player.living_room_projector') ? 'Starting…' : 'Display'; ]]]`,
    triggers_update: [ROOMS_PLAYER],
  });
  return {
    type: 'horizontal-stack',
    cards: [
      chip('input_boolean.music_room_kitchen', 'Kitchen', 'mdi:silverware-fork-knife'),
      chip('input_boolean.music_room_bedroom', 'Bedroom', 'mdi:bed'),
      chip('input_boolean.music_room_living_room', 'Living room', 'mdi:sofa'),
      { type: 'conditional', conditions: [{ condition: 'state', entity: 'input_boolean.music_room_living_room', state: 'on' }], card: display },
    ],
  };
};

// The mixer: master volume, then one line per room with its volume slider and an
// on/off button (the living room also has Display). The living room's slider is
// whichever of its two players plays (soundbar, or the projector with Display on).
const SOFT_FILL = '.bubble-range-fill { opacity: 0.45 !important; }';
const toggleAction = (entity_id) => ({ action: 'perform-action', perform_action: 'input_boolean.toggle', target: { entity_id } });
const roomButton = (room) => ({ entity: `input_boolean.music_room_${room}`, icon: 'mdi:power', tap_action: toggleAction(`input_boolean.music_room_${room}`) });
const displayButton = { entity: 'input_boolean.music_living_room_display', icon: 'mdi:projector', tap_action: toggleAction('input_boolean.music_living_room_display') };
const showDisplay = (state) => [{ condition: 'state', entity: 'input_boolean.music_living_room_display', state }];
const line = (entity, name, icon, sub_button, visibility) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'slider', entity, name, icon, styles: SOFT_FILL, sub_button,
  tap_action: { action: 'none' }, double_tap_action: { action: 'none' }, hold_action: { action: 'none' },
  ...(visibility ? { visibility } : {}),
});
// A quiet label like the dashboards' MUSIC / TIMER labels, not a button.
const label = {
  type: 'custom:button-card', name: 'ROOMS', show_icon: false, tap_action: { action: 'none' },
  styles: { card: [{ background: 'none' }, { border: 'none' }, { 'box-shadow': 'none' }, { padding: '2px 6px 4px' }],
    name: [{ 'justify-self': 'start' }, { 'font-family': 'Share Tech Mono, monospace' }, { 'font-size': '0.85rem' }, { 'letter-spacing': '0.3em' }, { color: 'var(--secondary-text-color)' }] },
};
export const mixer = () => [
  line(ROOMS_PLAYER, 'All rooms', 'mdi:speaker-multiple', []),
  line('media_player.kitchen_tablet', 'Kitchen', 'mdi:silverware-fork-knife', [roomButton('kitchen')]),
  line('media_player.bedroom', 'Bedroom', 'mdi:bed', [roomButton('bedroom')]),
  line('media_player.q_series_soundbar', 'Living room', 'mdi:sofa', [displayButton, roomButton('living_room')], showDisplay('off')),
  line('media_player.living_room_projector', 'Living room', 'mdi:projector', [displayButton, roomButton('living_room')], showDisplay('on')),
];
// anchor (tablets): { right, width, and bottom, or top + topWithHeader + kiosk (the
// kiosk-mode switch: HA's header is hidden while it is on) } CSS lengths. The mixer then opens as
// an overlay just above the rooms row, as wide as it, without dimming or blurring
// the dashboard, as if the row grew upwards; a tap anywhere else closes it. It is
// only up briefly, so it is translucent (blurred) rather than OLED black.
// Without anchor it is Bubble's usual pop-up (a bottom sheet on phones).
export const mixerPopup = (anchor) => ({
  type: 'custom:bubble-card', card_type: 'pop-up', hash: '#mixer', name: 'Rooms', icon: 'mdi:tune-vertical', show_header: false,
  ...(anchor ? {
    popup_mode: 'adaptive-dialog', hide_backdrop: true, bg_blur: '0', bg_opacity: '96', shadow_opacity: '0', close_by_clicking_outside: true,
    styles: `.bubble-pop-up:not(.editor) { inset-inline-start: auto !important; left: auto !important; right: ${anchor.right} !important;
      ${anchor.top ? `top: \${hass.states['${anchor.kiosk}']?.state === 'on' ? '${anchor.top}' : '${anchor.topWithHeader}'} !important; bottom: auto !important;` : `top: auto !important; bottom: ${anchor.bottom} !important;`} width: ${anchor.width} !important; max-width: none !important;
      border-radius: 18px !important; border: 1px solid rgba(255, 150, 60, 0.22) !important; background: rgba(8, 5, 2, 0.5) !important; backdrop-filter: blur(8px) !important; -webkit-backdrop-filter: blur(8px) !important; overflow: hidden; }
      .bubble-pop-up-background { background: transparent !important; opacity: 1 !important; }
      .bubble-backdrop, .backdrop { display: none !important; }`,
  } : {}),
  cards: [label, ...mixer()],
});
