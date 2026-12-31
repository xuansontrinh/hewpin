import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// https://firefox-source-docs.mozilla.org/testing/geckodriver/Flags.html
async function endpoint(driver) {
  for await (const line of createInterface({ input: driver.stdout })) {
    const address = line.match(/Listening on (127\.0\.0\.1:\d+)/);
    if (address) return `http://${address[1]}`;
  }
  throw new Error('geckodriver did not start');
}

// https://www.w3.org/TR/webdriver2/ (Element Screenshot captures just the film, without the player controls.)
export async function capture(html, folder, count, stepMs) {
  const driver = spawn('geckodriver', ['--port', '0'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 180_000 });
  driver.on('error', (error) => driver.stdout.destroy(error));
  try {
    let url = await endpoint(driver);
    async function request(path, data) {
      const response = await fetch(url + path, {
        method: data ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(30_000),
      });
      const { value } = await response.json();
      if (!response.ok) throw new Error(`Firefox ${path}: ${value.message}`);
      return value;
    }
    const prefs = { 'ui.prefersReducedMotion': 0, 'layout.css.devPixelsPerPx': '1.0' };
    const { sessionId } = await request('/session', {
      capabilities: { alwaysMatch: { 'moz:firefoxOptions': { args: ['-headless'], prefs } } },
    });
    url += `/session/${sessionId}`;
    try {
      await request('/window/rect', { width: 1200, height: 1000 });
      await request('/url', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
      const execute = (script, ...args) => request('/execute/sync', { script, args });
      const film = await execute(`
        document.querySelector('main').style.width = '720px';
        return document.getElementById('film');
      `);
      for (let frame = 0; frame < count; frame++) {
        await execute(
          `
          const seek = document.getElementById('seek');
          seek.value = arguments[0];
          seek.oninput();
          if (seek.valueAsNumber !== arguments[0]) {
            throw new Error('Demo player failed to seek');
          }
        `,
          frame * stepMs,
        );
        const image = await request(`/element/${Object.values(film)[0]}/screenshot`);
        writeFileSync(join(folder, `${frame}.png`), image, 'base64');
      }
    } finally {
      await fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(10_000) });
    }
  } finally {
    driver.kill();
  }
}
