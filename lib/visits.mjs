import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'visits.json');
let queue = Promise.resolve();
let memoryTotal = 0;

function serial(task) {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
}

async function localVisit() {
  await mkdir(DATA_DIR, { recursive: true });
  let total = 0;
  try {
    const data = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    total = Math.max(0, Number(data.total) || 0);
  } catch {}
  total += 1;
  const temp = `${DATA_FILE}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify({ total, updatedAt: new Date().toISOString() }), 'utf8');
  await rename(temp, DATA_FILE);
  return { ok: true, total, storage: 'file' };
}

async function netlifyVisit() {
  const { getStore } = await import('@netlify/blobs');
  const store = getStore({ name: 'unknown-music', consistency: 'strong' });
  const previous = await store.get('visits', { type: 'json' });
  const total = Math.max(0, Number(previous && previous.total) || 0) + 1;
  await store.setJSON('visits', { total, updatedAt: new Date().toISOString() });
  return { ok: true, total, storage: 'netlify-blobs' };
}

/* 实例内存里的兜底：函数文件系统只读、Blobs 也不可用时，计数最多不准，不至于 500 */
function memoryVisit() {
  memoryTotal += 1;
  return { ok: true, total: memoryTotal, storage: 'memory' };
}

export function recordVisit() {
  return serial(async () => {
    const onNetlify = Boolean(
      process.env.NETLIFY_BLOBS_CONTEXT ||
        process.env.NETLIFY ||
        process.env.NETLIFY_DEV ||
        process.env.NETLIFY_LOCAL
    );
    /* Netlify 上先走 Blobs，本地先走 data/visits.json；前一种失败就顺延到下一种 */
    const attempts = onNetlify
      ? [netlifyVisit, localVisit, memoryVisit]
      : [localVisit, netlifyVisit, memoryVisit];
    let lastError;
    for (const attempt of attempts) {
      try {
        return await attempt();
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError;
  });
}
