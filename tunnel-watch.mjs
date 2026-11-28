import { spawn } from 'child_process';

const SUB = process.env.LT_SUB || 'bekut-85-win';
const PORT = process.env.LT_PORT || '8765';

function start() {
  const p = spawn('cmd.exe', ['/c', 'npx', '--yes', 'localtunnel', '--port', PORT, '--subdomain', SUB], {
    stdio: 'ignore',
    windowsHide: true
  });
  p.on('exit', code => {
    console.log(`[${new Date().toISOString()}] tunnel exited (${code}), restarting in 4s`);
    setTimeout(start, 4000);
  });
  p.on('error', e => {
    console.log(`[${new Date().toISOString()}] spawn error ${e}, restarting in 6s`);
    setTimeout(start, 6000);
  });
}
console.log(`watchdog started: https://${SUB}.loca.lt -> localhost:${PORT}`);
start();
