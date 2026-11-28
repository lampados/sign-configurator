// Timing for the tests that guard the speed of the generator.
// The wall clock measures the machine, not the code: with every core busy on the other test files
// the same generation took 2 s alone and 9 s inside the suite (28 November 2026). CPU time counts
// only what this process computed. It needs one process per test file: `pool: 'forks'` in
// vite.config.ts. The best of a few runs leaves out the first-run costs (WASM, font parsing).
export async function cpuMs<T>(run: () => Promise<T>, runs = 2): Promise<{ ms: number; result: T }> {
  let best = Infinity;
  let result!: T;
  for (let k = 0; k < runs; k++) {
    const start = process.cpuUsage();
    result = await run();
    const used = process.cpuUsage(start);
    best = Math.min(best, (used.user + used.system) / 1000);
  }
  return { ms: best, result };
}
