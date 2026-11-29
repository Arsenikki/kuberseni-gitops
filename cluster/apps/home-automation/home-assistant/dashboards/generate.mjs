// Writes the device dashboards (YAML-mode dashboards in configuration.yaml read these
// files) from src/. Run after editing src/: node generate.mjs. CI fails if the output
// is stale. The JSON is valid YAML for Home Assistant's loader.
import { execFileSync } from 'child_process';
import fs from 'fs';
const dir = new URL('.', import.meta.url).pathname;
const DASHBOARDS = { 'kitchen-tablet': 'kitchen', 'bedroom-tablet': 'bedroom', 'living-room-projector': 'projector' };
for (const [file, room] of Object.entries(DASHBOARDS)) {
  const out = execFileSync('node', [dir + 'src/nixie.mjs'], { env: { ...process.env, ROOM: room } }).toString();
  fs.writeFileSync(`${dir}${file}.json`, JSON.stringify(JSON.parse(out), null, 2) + '\n');
}
