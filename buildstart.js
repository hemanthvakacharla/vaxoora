// BuildStart — reboot the portal with fresh code, then open it in Chrome.
// Run: npm run buildstart   (add "buildstart": "node buildstart.js" to package.json — done)
import { execSync, spawn } from 'node:child_process';

const URL = 'http://localhost:3000';
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// 1. Stop any running server (ignore "no process" exit code).
try { run('pkill -f "node.*server.js"'); } catch {}

// 2-4. Deps + clean demo state. DB auto-migrates on boot.
run('npm install');
run('npm run demo:reset && npm run demo:seed');

// 5. Start the server (detached from this script's stdout so it keeps our logs).
const srv = spawn('npm', ['start'], { stdio: 'inherit' });
srv.on('exit', (code) => process.exit(code ?? 0));

// 6. Wait for /version to answer, then open Chrome.
const deadline = Date.now() + 30_000;
const waitAndOpen = () => {
  try {
    const out = execSync(`curl -s ${URL}/version`).toString();
    if (out.includes('"version"')) {
      console.log('\nBuildStart: up ->', out.trim());
      spawn('open', ['-a', 'Google Chrome', URL]);   // macOS; opens a new Chrome tab/page
      return;
    }
  } catch {}
  if (Date.now() < deadline) setTimeout(waitAndOpen, 500);
  else console.error('BuildStart: server did not answer /version in 30s');
};
setTimeout(waitAndOpen, 1000);
