// Shared Bubble Card building blocks for the Nixie section dashboards (Media,
// Climate & Energy). Colours come from the Nixie theme.
export const AMBER = '#FF8A1E', AMBER2 = '#FFB15C';
export const MONO = 'Share Tech Mono, monospace';
// Slider fill at half strength, so the label stays readable over it.
export const SOFT_FILL = '.bubble-range-fill { opacity: 0.45 !important; }';

const bubble = (card_type, extra) => ({ type: 'custom:bubble-card', card_type, ...extra });
export const heading = (heading, icon) => ({ type: 'heading', heading, icon, heading_style: 'title' });
export const separator = (name, icon) => bubble('separator', { name, icon });
export const notUnavailable = (entity) => [{ condition: 'state', entity, state_not: 'unavailable' }];
// A read-only value; half width unless full is set.
export const stat = (entity, name, icon, { full = false, ...extra } = {}) =>
  bubble('button', { button_type: 'state', entity, name, icon, grid_options: { columns: full ? 12 : 6 }, ...extra });
export const toggle = (entity, name, icon, extra = {}) => bubble('button', { entity, name, icon, ...extra });
export const slider = (entity, name, icon, extra = {}) =>
  bubble('button', { button_type: 'slider', entity, name, icon, styles: SOFT_FILL, ...extra });
export const select = (entity, name, icon, extra = {}) => bubble('select', { entity, name, icon, ...extra });
export const action = (name, icon, perform_action, data = {}, extra = {}) =>
  bubble('button', { button_type: 'name', name, icon, button_action: { tap_action: { action: 'perform-action', perform_action, ...data } }, tap_action: { action: 'perform-action', perform_action, ...data }, ...extra });
export const mediaPlayer = (entity, name, extra = {}) => bubble('media-player', { entity, name, cover_background: true, ...extra });
// A history graph that sits in the theme (transparent card, amber first series).
export const history = (title, entities, hours_to_show = 24) => ({ type: 'history-graph', title, hours_to_show, entities });
