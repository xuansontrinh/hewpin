import { mkdirSync, writeFileSync } from 'node:fs';
import { buildPreview } from './demo-preview.mjs';
import { loadTimeline } from './demo/timeline.mjs';

// The public repository still has its original name until rollout. Actions supplies the deployment repository.
const project = process.argv[2];
if (project && !/^[\w.-]+\/[\w.-]+$/.test(project)) throw new Error('Expected owner/repository');
const repo = `https://github.com/${project ?? 'xuansontrinh/loopwright'}`;
const install = `${project ? repo : '../README.md'}#quick-start`;
const folder = new URL('../demo-site/', import.meta.url);
const html = buildPreview(loadTimeline(), { repo, install, label: project ? 'Install Hewpin' : 'Quick start' });
mkdirSync(folder, { recursive: true });
writeFileSync(new URL('index.html', folder), html);
console.log('Wrote demo-site/index.html');
