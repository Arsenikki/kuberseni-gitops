// Snapmaker U1 building blocks (packages/snapmaker_u1.yaml), shared by the Home
// dashboard's #printer pop-up and the 3D Printing dashboard.
// Never on a dashboard: E-stop, reboot, select.*_print_file (it starts a print
// right away). Cancel and Start next job always ask first.
export const U1 = 'snapmaker_u1';
export const U1_STATE = `sensor.${U1}_print_state`;
export const U1_LIGHT = `switch.${U1}_work_light`;
export const U1_CAMERA = `camera.${U1}_webcam`;
export const U1_QUEUE = `sensor.${U1}_queue`;
export const U1_PLATE = `input_boolean.${U1}_plate_clear`;
export const U1_NOZZLE = `sensor.${U1}_t0_nozzle_temperature`;
export const U1_BED = `sensor.${U1}_bed_temperature`;
export const U1_CHAMBER = `sensor.${U1}_cavity`;
export const u1Is = (...st) => [{ condition: 'state', entity: U1_STATE, state: st }];
// After a finish, failure or cancel, until someone taps Plate cleared.
export const u1NeedsClearing = [{ condition: 'state', entity: U1_PLATE, state: 'off' }, ...u1Is('complete', 'cancelled', 'error')];

// "Preparing", "Printing 45% · layer 30/110 · done 20:15", "Paused 45%", "Finished: remove the print", "Idle"
export const u1Status = `{% set st = states('${U1_STATE}') %}{% set p = states('sensor.${U1}_print_progress') | float(0) | round(0) | int %}`
  + `{% set layer = states('sensor.${U1}_current_layer') | int(0) %}`
  + `{% set eta = states('sensor.${U1}_print_eta') %}`
  + `{% if st == 'printing' %}{% if layer < 1 %}Preparing{% else %}Printing {{ p }}% · layer {{ layer }}/{{ states('sensor.${U1}_total_layers') }}`
  + `{% if eta not in ['unknown', 'unavailable'] %} · done {{ as_timestamp(eta) | timestamp_custom('%H:%M') }}{% endif %}{% endif %}`
  + `{% elif st == 'paused' %}Paused {{ p }}%`
  + `{% elif is_state('${U1_PLATE}', 'off') and st in ['complete', 'cancelled', 'error'] %}{{ 'Finished' if st == 'complete' else st | capitalize }}: remove the print`
  + `{% elif st in ['unknown', 'unavailable'] %}Offline{% else %}Idle{% endif %}`
  + `{% set q = states('${U1_QUEUE}') | int(0) %}{% if q %} · {{ q }} queued{% endif %}`;

// The status row; tapping it opens the pop-up with the camera.
export const u1Row = (hash, extra = {}) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity: U1_STATE, name: 'Snapmaker U1', icon: 'mdi:printer-3d-nozzle', force_icon: true,
  scrolling_effect: false, state_content: [u1Status],
  button_action: { tap_action: { action: 'navigate', navigation_path: hash } },
  tap_action: { action: 'navigate', navigation_path: hash }, ...extra,
});

const tap = (perform_action, extra = {}) => {
  const a = { action: 'perform-action', perform_action, ...extra };
  return { button_action: { tap_action: a }, tap_action: a };
};
export const u1Button = (entity, name, icon, extra = {}) => ({
  type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity, name, icon, grid_options: { columns: 4 },
  ...tap('button.press', { target: { entity_id: entity } }), ...extra,
});
export const u1Temp = (entity, name, icon, extra = {}) => ({ type: 'custom:bubble-card', card_type: 'button', button_type: 'state', entity, name, icon, grid_options: { columns: 4 }, ...extra });

export const u1Pause = u1Button(`button.${U1}_pause_print`, 'Pause', 'mdi:pause', { visibility: u1Is('printing') });
export const u1Resume = u1Button(`button.${U1}_resume_print`, 'Resume', 'mdi:play', { visibility: u1Is('paused') });
export const u1Cancel = u1Button(`button.${U1}_cancel_print`, 'Cancel', 'mdi:stop', {
  visibility: u1Is('printing', 'paused'),
  ...tap('button.press', { target: { entity_id: `button.${U1}_cancel_print` }, confirmation: { text: 'Cancel the print?' } }),
});
export const u1PlateCleared = {
  type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity: `script.${U1}_plate_cleared`, name: 'Plate cleared', icon: 'mdi:check-circle-outline', grid_options: { columns: 6 },
  ...tap(`script.${U1}_plate_cleared`),
  visibility: u1NeedsClearing,
};
export const u1StartNext = {
  type: 'custom:bubble-card', card_type: 'button', button_type: 'name', entity: `script.${U1}_start_next`, name: 'Start next job', icon: 'mdi:play-circle', grid_options: { columns: 6 },
  ...tap(`script.${U1}_start_next`, { confirmation: { text: 'Is the plate clear? This starts the next queued job.' } }),
  visibility: [{ condition: 'numeric_state', entity: U1_QUEUE, above: 0 }, ...u1Is('standby', 'complete', 'cancelled', 'error')],
};
export const u1QueueList = {
  type: 'markdown',
  content: `{% set jobs = state_attr('${U1_QUEUE}', 'queued_jobs') or [] %}{% if jobs %}{% for j in jobs %}{{ loop.index }}. {{ j.filename | regex_replace('\\\\.gcode$', '') }}\n{% endfor %}{% else %}Nothing queued. Send jobs to the printer's queue (Fluidd, or the slicing pipeline).{% endif %}`,
};
export const u1CameraCard = { type: 'picture-entity', entity: U1_CAMERA, camera_view: 'live', show_name: false, show_state: false, tap_action: { action: 'none' } };

// A pop-up that turns the chamber light on while it is open, for the camera, and
// back off if it did (scripts in the package; a 10 min backstop undoes it too).
export const u1Popup = (hash, cards) => ({
  type: 'custom:bubble-card', card_type: 'pop-up', hash, name: 'Snapmaker U1', icon: 'mdi:printer-3d',
  entity: U1_LIGHT, button_type: 'switch',
  open_action: { action: 'perform-action', perform_action: `script.${U1}_view_open` },
  close_action: { action: 'perform-action', perform_action: `script.${U1}_view_close` },
  cards,
});
