import { availableParallelism } from 'node:os';
import { Worker, parentPort, workerData } from 'node:worker_threads';

// One outstanding task per worker bounds structured-clone overhead. Preserve
// plan order regardless of completion order (manifest hashes depend on it).
export async function parallelBuild(moduleUrl, name, tasks) {
  const count = Math.min(availableParallelism(), 4, tasks.length);
  if (count < 2) {
    const run = (await import(moduleUrl))[name];
    const results = [];
    for (const args of tasks) results.push(await run(...args));
    return results;
  }

  let next = 0;
  const results = new Array(tasks.length);
  const workers = [];
  try {
    await Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { moduleUrl, name },
      });
      workers.push(worker);
      worker.once('error', reject);
      worker.once('exit', code => reject(new Error(`${name} worker exited early (${code})`)));
      function dispatch() {
        if (next >= tasks.length) return resolve();
        const index = next++;
        worker.once('message', result => {
          results[index] = result;
          dispatch();
        });
        worker.postMessage(tasks[index]);
      }
      dispatch();
    })));
    return results;
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

if (parentPort && workerData?.moduleUrl && workerData?.name) {
  const module = import(workerData.moduleUrl);
  parentPort.on('message', async args => {
    const run = (await module)[workerData.name];
    parentPort.postMessage(await run(...args));
  });
}
