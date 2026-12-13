// The polluter finder's command line (`npm run find-polluter`, see index.mjs for how to use it).
// Everything it does to the outside world (running a test runner, reading and writing files,
// printing) goes through `io`, so the tests can drive every path with a fake runner.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPolluters } from './minimize.mjs';

export const USAGE = 'Usage: npm run find-polluter -- <unit|e2e|api> "<victim test>" [--repeat=N] [--project=P]';

/** The real world: test runners as child processes, files on disk, output on the console. */
export function nodeIo() {
  const root = resolve(fileURLToPath(import.meta.url), '../../..');
  return {
    root,
    scratch: mkdtempSync(join(tmpdir(), 'find-polluter-')),
    run(command, commandArgs, { cwd = root, env = {} } = {}) {
      const result = spawnSync(command, commandArgs, { cwd, env: { ...process.env, CI: '', ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
      if (result.error) throw result.error;
      return result;
    },
    read: (path) => readFileSync(path, 'utf8'),
    write: (path, text) => writeFileSync(path, text),
    list: (dir) => readdirSync(dir),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Walks a Playwright JSON report's suites, calling `visit(id, spec)` with each test's id "file › describe › title". */
function eachSpec(suites, visit) {
  const walk = (suiteNode, titles) => {
    for (const spec of suiteNode.specs ?? []) visit([spec.file, ...titles, spec.title].join(' › '), spec);
    for (const child of suiteNode.suites ?? []) walk(child, child.title && child.title !== child.file ? [...titles, child.title] : titles);
  };
  for (const fileSuite of suites) walk(fileSuite, []);
}

// Each adapter: ids → every test id in run order; victimFails(subset) → did the victim fail when
// `subset` ran first? Ids are the names people see in that runner's own output.
const adapters = {
  unit: (io, victim) => {
    const [file] = victim.split(' > ');
    const listed = join(io.scratch, 'list.json');
    io.run('npx', ['vitest', 'list', file, `--json=${listed}`]);
    const ids = JSON.parse(io.read(listed)).map((t) => `${relative(io.root, t.file)} > ${t.name}`);
    // Vitest's -t matches the describe and test titles joined by spaces.
    const title = (id) => id.split(' > ').slice(1).join(' ');
    return {
      ids,
      victimFails(subset) {
        const out = join(io.scratch, 'result.json');
        const pattern = `^(${[...subset, victim].map((id) => escapeRegExp(title(id))).join('|')})$`;
        io.run('npx', ['vitest', 'run', file, '-t', pattern, '--reporter=json', `--outputFile=${out}`]);
        const results = JSON.parse(io.read(out)).testResults.flatMap((r) => r.assertionResults);
        const result = results.find((r) => r.fullName === title(victim));
        if (!result) throw new Error(`The victim didn't run; check its name against: npx vitest list ${file}`);
        return result.status !== 'passed';
      },
    };
  },

  e2e: (io, victim, option) => {
    const project = option('project', 'desktop');
    const listing = JSON.parse(io.run('npx', ['playwright', 'test', `--project=${project}`, '--list', '--reporter=json']).stdout);
    const ids = [];
    eachSpec(listing.suites, (id) => ids.push(id));
    return {
      ids,
      victimFails(subset) {
        const list = join(io.scratch, 'tests.txt');
        io.write(list, [...subset, victim].join('\n'));
        const out = join(io.scratch, 'result.json');
        io.run('npx', ['playwright', 'test', `--project=${project}`, `--test-list=${list}`, '--workers=1', '--retries=0', '--reporter=json'], {
          env: { PLAYWRIGHT_JSON_OUTPUT_NAME: out },
        });
        let status;
        eachSpec(JSON.parse(io.read(out)).suites, (id, spec) => {
          if (id === victim) status = spec.tests[0]?.results.at(-1)?.status;
        });
        if (!status) throw new Error(`The victim didn't run; check its name against: npx playwright test --project=${project} --list`);
        return status !== 'passed';
      },
    };
  },

  api: (io, victim) => {
    const backend = join(io.root, 'backend');
    const reports = join(backend, 'target/surefire-reports');
    // Classes in alphabetical order every time, so the order read back from the reports (sorted by
    // name) is the order they ran in, and a subset runs in the same relative order.
    const maven = (extra) =>
      io.run('mvn', ['-B', '-q', 'test', '-Djacoco.skip=true', '-Dsurefire.runOrder=alphabetical', '-Dsurefire.failIfNoSpecifiedTests=false', ...extra], {
        cwd: backend,
      });
    // The class order and each class's method order, from one full run.
    const read = () =>
      io
        .list(reports)
        .filter((f) => /^TEST-.*\.xml$/.test(f))
        .sort()
        .map((f) => io.read(join(reports, f)))
        .flatMap((xml) => [...xml.matchAll(/<testcase name="([^"(\[]+)[^"]*" classname="[^"]*\.([^".]+)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)])
        .map((m) => ({ id: `${m[2]}#${m[1]}`, failed: /<(failure|error)\b/.test(m[4] ?? '') }));
    maven([]);
    const ids = [...new Set(read().map((t) => t.id))];
    return {
      ids,
      victimFails(subset) {
        // Surefire's -Dtest=Class#a+b,Other#c keeps the normal class and method order.
        const byClass = new Map();
        for (const id of [...subset, victim]) {
          const [cls, method] = id.split('#');
          byClass.set(cls, [...(byClass.get(cls) ?? []), method]);
        }
        maven([`-Dtest=${[...byClass].map(([cls, methods]) => `${cls}#${[...new Set(methods)].join('+')}`).join(',')}`]);
        const runs = read().filter((t) => t.id === victim);
        if (!runs.length) throw new Error("The victim didn't run; give it as TestClass#method, as in target/surefire-reports.");
        return runs.some((t) => t.failed);
      },
    };
  },
};

/** Runs the finder for command-line `args`; resolves to the process's exit code. */
export async function main(args, io = nodeIo()) {
  const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
  const [suite, victim] = args.filter((a) => !a.startsWith('--'));
  const repeat = Math.max(1, Number(option('repeat', 1)) || 1);

  if (!Object.hasOwn(adapters, suite ?? '') || !victim) {
    io.error(USAGE);
    io.error('See scripts/find-polluter/index.mjs for how to name the victim in each suite.');
    return 2;
  }

  const adapter = adapters[suite](io, victim, option);
  const at = adapter.ids.indexOf(victim);
  if (at < 0) {
    io.error(`Couldn't find "${victim}". Tests in this suite look like:\n  ${adapter.ids.slice(0, 5).join('\n  ')}`);
    return 2;
  }
  const candidates = adapter.ids.slice(0, at);
  io.log(`${candidates.length} tests run before "${victim}". Weighing them in groups${repeat > 1 ? `, ${repeat} runs a group` : ''}.`);

  const fails = async (subset) => {
    for (let i = 0; i < repeat; i += 1) if (adapter.victimFails(subset)) return true;
    return false;
  };
  const onWeigh = (group, of) => io.log(group.length === 0 ? '  the victim on its own…' : `  ${group.length} of ${of} candidates, then the victim…`);

  const result = await findPolluters(candidates, fails, onWeigh);
  if (result.verdict === 'fails-alone') {
    io.log(`\nThe victim fails on its own, so no other test is to blame: fix it directly. (${result.runs} run)`);
    return 1;
  }
  if (result.verdict === 'not-reproduced') {
    io.log(`\nThe victim passed after all ${candidates.length} earlier tests, so none of them pollutes it.`);
    io.log('If it only fails sometimes, try --repeat=5; if it fails in CI only, look at parallel workers or timing instead.');
    return 0;
  }
  io.log(`\nFound in ${result.runs} runs. Running ${result.polluters.length === 1 ? 'this test' : 'these tests'} first makes the victim fail:`);
  for (const polluter of result.polluters) io.log(`  ${polluter}`);
  io.log('\nLook for state it leaves behind: module-level caches, mocks or timers not restored, storage, or shared beans.');
  return 1;
}
