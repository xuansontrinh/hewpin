import { describe, it, expect } from 'vitest';
import { SETTING_ICONS, refused, settingsOf, write, writerTask } from './hp-write-helpers.js';

const listing = (names: string[]) => new RegExp(names.map((n) => `(?=[\\s\\S]*\\b${n}\\b)`).join(''));

describe('set on a setting with known values', () => {
  it.each([
    ['profile', ['lean', 'balanced', 'thorough', 'deep', 'pending'], ['fast', 'Lean', 'large', 'deep and more']],
    ['tier', ['small', 'standard', 'large', 'pending'], ['huge', 'Small', 'lean', 'very large']],
  ])('takes the known %s names and refuses any other value, listing them', (key, names, others) => {
    const { repo } = writerTask();
    for (const name of names) {
      expect(settingsOf(write(repo, ['set', key, name]))).toContain(`${SETTING_ICONS[key]} ${key}: ${name}`);
    }
    for (const value of others) refused(repo, ['set', key, value], listing(names));
  });
});
