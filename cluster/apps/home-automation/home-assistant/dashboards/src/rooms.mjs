// Shared "rooms" row for the tablet dashboards: toggles which rooms the All Rooms
// group plays in (packages/music_rooms.yaml), plus a Display button while the
// living room is on (living room on the projector instead of the soundbar).
// theme: { on: {bg, fg, border}, off: {bg, fg, border}, font, height, radius, size, icons (default true) }
export const ROOMS_PLAYER = 'media_player.all_rooms';

export const roomsRow = (theme) => {
  const chip = (entity, name, icon, extra = {}) => ({
    type: 'custom:button-card', entity, name, icon, show_icon: theme.icons !== false, show_state: false, layout: 'icon_name',
    tap_action: { action: 'toggle' }, hold_action: { action: 'none' },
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
