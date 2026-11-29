// Climate & Energy: temperature and humidity per room, the air purifier, and
// electricity (rate, off-peak, latest day's use and cost), in the
// Nixie theme.
// Usage: node climate.mjs > dashboard-climate.json (generate.mjs runs it).
import { AMBER, heading, stat, slider, history } from './kit.mjs';

const ROOMS = [
  ['Living Room', 'mdi:sofa', 'sensor.living_room_temp_sensor_temperature', 'sensor.living_room_temp_sensor_humidity'],
  ['Bedroom', 'mdi:bed', 'sensor.bedroom_temp_sensor_temperature', 'sensor.bedroom_temp_sensor_humidity'],
  ['Office', 'mdi:desk', 'sensor.office_temp_sensor_temperature', 'sensor.office_temp_sensor_humidity'],
  ['Lobby', 'mdi:door', 'sensor.lobby_motion_sensor_02_temperature', null],
];

const climate = [
  heading('Climate', 'mdi:thermometer'),
  ...ROOMS.map(([name, icon, temp, hum]) => stat(temp, name, icon, {
    ...(hum ? { sub_button: [{ entity: hum, state_content: 'state', show_background: false, icon: 'mdi:water-percent' }] } : {}),
  })),
  history('Temperature, 24 h', ROOMS.map(([name, , temp]) => ({ entity: temp, name }))),
  history('Humidity, 24 h', ROOMS.filter(r => r[3]).map(([name, , , hum]) => ({ entity: hum, name }))),
];

const air = [
  heading('Air', 'mdi:air-filter'),
  slider('fan.philips_air_purifier', 'Air purifier', 'mdi:air-purifier', {
    sub_button: [{ entity: 'fan.philips_air_purifier', sub_button_type: 'select', select_attribute: 'preset_modes', icon: 'mdi:tune-variant', show_arrow: false }],
  }),
  stat('sensor.philips_air_purifier_pm2_5', 'PM2.5', 'mdi:blur'),
  stat('sensor.philips_air_purifier_filter_remaining', 'Filter left', 'mdi:air-filter'),
  history('PM2.5, 48 h', [{ entity: 'sensor.philips_air_purifier_pm2_5', name: 'PM2.5' }], 48),
];

// Octopus: the rate sensors are in GBP; the price charts are in p/kWh.
const E = 'octopus_energy_electricity_25l3278767_1200050996819';
const pence = `{{ (states('sensor.${E}_current_rate') | float(0) * 100) | round(1) }} p/kWh`;
// Octopus publishes half-hourly use a day or two late; the charges cover the
// latest complete day. The tariff is flat, so there is no price chart.
const usageChart = {
  type: 'custom:apexcharts-card', graph_span: '24h', span: { start: 'day', offset: '-2d' },
  header: { show: true, title: 'Use per half hour, 2 days ago (kWh)' },
  yaxis: [{ min: 0, decimals: 2 }],
  apex_config: { chart: { height: 240, foreColor: 'var(--secondary-text-color)' }, grid: { borderColor: 'rgba(255, 150, 60, 0.12)' }, legend: { show: false } },
  series: [
    { entity: `sensor.${E}_previous_accumulative_consumption`, name: 'Use', type: 'column', color: AMBER,
      data_generator: 'return (entity.attributes.charges || []).map(c => [new Date(c.start).getTime(), c.consumption]);' },
  ],
};
const energy = [
  heading('Electricity', 'mdi:lightning-bolt'),
  stat(`sensor.${E}_current_rate`, 'Rate now', 'mdi:currency-gbp', { state_content: [pence],
    sub_button: [{ entity: `binary_sensor.${E}_off_peak`, name: 'Off-peak', show_name: true, state_content: 'state', icon: 'mdi:weather-night' }], full: true }),
  stat(`sensor.${E}_previous_accumulative_consumption`, 'Used (latest day)', 'mdi:flash'),
  stat(`sensor.${E}_previous_accumulative_cost`, 'Cost (latest day)', 'mdi:cash'),
  usageChart,
];

const view = {
  type: 'sections', title: 'Climate & Energy', path: 'climate', icon: 'mdi:home-thermometer', theme: 'Nixie', max_columns: 3,
  sections: [climate, air, energy].map(cards => ({ type: 'grid', cards })),
};

process.stdout.write(JSON.stringify({ title: 'Climate & Energy', views: [view] }, null, 1));
