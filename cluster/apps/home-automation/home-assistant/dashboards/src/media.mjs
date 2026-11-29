// Media: music (All Rooms), the living-room screen (projector + gaming PC stream),
// Plex and downloads, in the Nixie theme.
// Usage: node media.mjs > dashboard-media.json (generate.mjs runs it).
import { roomsRow, ROOMS_PLAYER } from './rooms.mjs';
import { AMBER, heading, separator, notUnavailable, stat, toggle, slider, select, action, mediaPlayer } from './kit.mjs';

const SPEAKERS = [
  ['media_player.kitchen_tablet', 'Kitchen'],
  ['media_player.bedroom', 'Bedroom'],
  ['media_player.q_series_soundbar', 'Living room · soundbar'],
  ['media_player.living_room_projector', 'Living room · projector'],
];

const music = [
  heading('Music', 'mdi:music'),
  mediaPlayer(ROOMS_PLAYER, 'All rooms', { card_layout: 'large-2-rows' }),
  roomsRow({
    on: { bg: AMBER, fg: '#000', border: AMBER }, off: { bg: 'transparent', fg: 'var(--primary-text-color)', border: 'var(--divider-color)' },
    font: 'inherit', height: 44, radius: 22, size: '0.9rem', icons: false,
  }),
  separator('Volume', 'mdi:volume-high'),
  ...SPEAKERS.map(([entity, name]) => slider(entity, name, 'mdi:speaker', { visibility: notUnavailable(entity) })),
];

const GAMING_ON = { condition: 'state', entity: 'input_boolean.living_room_gaming_active', state: 'on' };
const screen = [
  heading('Living room screen', 'mdi:projector'),
  mediaPlayer('media_player.projector', 'Projector'),
  separator('Gaming PC', 'mdi:controller'),
  toggle('input_boolean.living_room_gaming_active', 'Stream the gaming PC', 'mdi:controller', {
    button_action: { tap_action: { action: 'perform-action', perform_action: 'script.living_room_gaming_toggle' } },
    tap_action: { action: 'perform-action', perform_action: 'script.living_room_gaming_toggle' },
    state_content: [`{{ states('input_text.living_room_gaming_app') if is_state('input_boolean.living_room_gaming_active', 'on') else 'Off' }}`],
  }),
  select('input_select.living_room_gaming_profile', 'Stream profile', 'mdi:monitor-screenshot'),
  stat('input_datetime.living_room_gaming_started_at', 'Playing since', 'mdi:clock-start', { full: true, visibility: [GAMING_ON] }),
  action('Desktop mode', 'mdi:monitor', 'script.living_room_gaming_desktop'),
];

const PLEX_PLAYING = { condition: 'state', entity: 'sensor.arsenikki_state', state_not: ['unknown', 'unavailable', 'idle', 'off'] };
const plex = [
  heading('Plex', 'mdi:plex'),
  stat('sensor.arsenikki_full_title', 'Now playing', 'mdi:play-circle', { full: true, visibility: [PLEX_PLAYING],
    sub_button: [{ entity: 'sensor.arsenikki_progress', state_content: 'state', show_background: false, icon: 'mdi:progress-clock' },
      { entity: 'sensor.arsenikki_stream_resolution', state_content: 'state', show_background: false, icon: 'mdi:high-definition' }] }),
  stat('sensor.tautulli_watching', 'Watching', 'mdi:account-eye'),
  stat('sensor.tautulli_transcodes', 'Transcodes', 'mdi:swap-horizontal'),
  stat('sensor.arsenikki_library_movies', 'Movies', 'mdi:movie-open'),
  stat('sensor.arsenikki_library_tv_shows', 'Episodes', 'mdi:television-classic'),
  stat('sensor.tautulli_top_movie', 'Top movie', 'mdi:trophy'),
  stat('sensor.tautulli_top_tv_show', 'Top show', 'mdi:trophy-outline'),
];

const downloads = [
  heading('Downloads', 'mdi:download'),
  toggle('switch.qbittorrent_alternative_speed', 'Slow mode', 'mdi:speedometer-slow', {
    sub_button: [{ entity: 'sensor.qbittorrent_status', state_content: 'state', show_background: false }],
  }),
  stat('sensor.qbittorrent_download_speed', 'Down', 'mdi:download'),
  stat('sensor.qbittorrent_upload_speed', 'Up', 'mdi:upload'),
  stat('sensor.qbittorrent_active_torrents', 'Active', 'mdi:play-network'),
  stat('sensor.qbittorrent_errored_torrents', 'Errors', 'mdi:alert-circle-outline'),
  separator('Library', 'mdi:filmstrip-box-multiple'),
  stat('sensor.sonarr_queue', 'Sonarr queue', 'mdi:television-box'),
  stat('sensor.radarr_queue', 'Radarr queue', 'mdi:movie-roll'),
  stat('sensor.sonarr_upcoming', 'Upcoming', 'mdi:calendar-clock'),
  stat('sensor.radarr_disk_space_movies', 'Free space', 'mdi:harddisk'),
];

const media = {
  type: 'sections', title: 'Media', path: 'media', icon: 'mdi:play-box-multiple', theme: 'Nixie', max_columns: 4,
  sections: [music, screen, plex, downloads].map(cards => ({ type: 'grid', cards })),
};

process.stdout.write(JSON.stringify({ title: 'Media', views: [media] }, null, 1));
