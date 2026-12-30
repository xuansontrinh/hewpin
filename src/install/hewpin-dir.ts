import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_CONFIG } from '../core/config.js';
import { inspect } from '../core/legacy.js';

export function scaffoldHewpinDir(stateDir: string, configPath: string): void {
  const dirs = new Set([stateDir, dirname(configPath)]);
  for (const dir of dirs) inspect(dirname(dir), join(dir, '.gitignore'));
  for (const dir of dirs) {
    mkdirSync(dir, { recursive: true });
    const ignore = join(dir, '.gitignore');
    if (!existsSync(ignore)) writeFileSync(ignore, '*\n', 'utf8');
  }
  mkdirSync(join(stateDir, 'tasks'), { recursive: true });
  mkdirSync(join(stateDir, 'state'), { recursive: true });
  if (!existsSync(configPath)) writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8');
}
