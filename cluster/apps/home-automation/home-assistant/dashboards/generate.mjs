// Writes the dashboards (YAML-mode dashboards in configuration.yaml read these files)
// from src/. Run after editing src/: node generate.mjs. CI fails if the output
// is stale. The JSON is valid YAML for Home Assistant's loader.
import { execFileSync } from 'child_process';
import fs from 'fs';
const dir = new URL('.', import.meta.url).pathname;
// file -> [script, ROOM]
const DASHBOARDS = {
  'dashboard-home': ['home.mjs'],
  'dashboard-media': ['media.mjs'],
  'dashboard-climate': ['climate.mjs'],
  'dashboard-homelab': ['homelab.mjs'],
  'dashboard-printing': ['printing.mjs'],
  'kitchen-tablet': ['nixie.mjs', 'kitchen'],
  'bedroom-tablet': ['nixie.mjs', 'bedroom'],
  'living-room-projector': ['nixie.mjs', 'projector'],
};
for (const [file, [script, room]] of Object.entries(DASHBOARDS)) {
  const out = execFileSync('node', [dir + 'src/' + script], { env: { ...process.env, ROOM: room || '' } }).toString();
  fs.writeFileSync(`${dir}${file}.json`, JSON.stringify(JSON.parse(out), null, 2) + '\n');
}
