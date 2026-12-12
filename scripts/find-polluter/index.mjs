#!/usr/bin/env node
// Finds which tests make another test fail when they run before it. See minimize.mjs for how
// (the Heavy Pill puzzle: weigh groups of tests at once, log2(N) halvings for N candidates).
//
//   npm run find-polluter -- unit "<file> > <describe> > <test>"
//   npm run find-polluter -- e2e  "<file> › <describe> › <test>" --project=desktop
//   npm run find-polluter -- api  "<TestClass>#<method>"
//
// Options:
//   --repeat=N   run each group N times and count the victim as failing if any run fails; use it
//                when the victim only fails some of the time (default 1)
//   --project=P  Playwright project (e2e only; default desktop)
//
// Candidates are the tests that run before the victim in a normal run of that suite:
// - unit: earlier tests in the victim's own file. Vitest gives every file a fresh module graph,
//   so only tests in the same file share module state (caches, mocks, timers).
// - e2e:  earlier tests in the same project, run in one worker in their usual order. Each test
//         gets a fresh browser context, so this finds state kept in the worker or on the server.
// - api:  earlier test methods in the same JVM, classes in alphabetical order (the finder runs Maven
//         that way, so a failure seen in a normal run may need --repeat). Spring reuses one application
//         context across test classes, so a bean or static field one test changes can leak.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPolluters } from './minimize.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const scratch = mkdtempSync(join(tmpdir(), 'find-polluter-'));

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const [suite, victim] = args.filter((a) => !a.startsWith('--'));
const repeat = Math.max(1, Number(option('repeat', 1)) || 1);

function run(command, commandArgs, { cwd = root, env = {} } = {}) {
  const result = spawnSync(command, commandArgs, { cwd, env: { ...process.env, CI: '', ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.error) throw result.error;
  return result;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Each adapter: list() → every test id in run order; victimFails(subset) → did the victim fail
// when `subset` ran first? Ids are the names people see in that runner's own output.
const adapters = {
  unit: () => {
    const [file] = victim.split(' > ');
    const listed = join(scratch, 'list.json');
    run('npx', ['vitest', 'list', file, `--json=${listed}`]);
    const ids = JSON.parse(readFileSync(listed, 'utf8')).map((t) => `${relative(root, t.file)} > ${t.name}`);
    // Vitest's -t matches the describe and test titles joined by spaces.
    const title = (id) => id.split(' > ').slice(1).join(' ');
    return {
      ids,
      victimFails(subset) {
        const out = join(scratch, 'result.json');
        const pattern = `^(${[...subset, victim].map((id) => escapeRegExp(title(id))).join('|')})$`;
        run('npx', ['vitest', 'run', file, '-t', pattern, '--reporter=json', `--outputFile=${out}`]);
        const results = JSON.parse(readFileSync(out, 'utf8')).testResults.flatMap((r) => r.assertionResults);
        const result = results.find((r) => r.fullName === title(victim));
        if (!result) throw new Error(`The victim didn't run; check its name against: npx vitest list ${file}`);
        return result.status !== 'passed';
      },
    };
  },

  e2e: () => {
    const project = option('project', 'desktop');
    const listing = JSON.parse(run('npx', ['playwright', 'test', `--project=${project}`, '--list', '--reporter=json']).stdout);
    const ids = [];
    const walk = (suiteNode, titles) => {
      for (const spec of suiteNode.specs ?? []) ids.push([spec.file, ...titles, spec.title].join(' › '));
      for (const child of suiteNode.suites ?? []) walk(child, child.title && child.title !== child.file ? [...titles, child.title] : titles);
    };
    for (const fileSuite of listing.suites) walk(fileSuite, []);
    return {
      ids,
      victimFails(subset) {
        const list = join(scratch, 'tests.txt');
        writeFileSync(list, [...subset, victim].join('\n'));
        const out = join(scratch, 'result.json');
        run('npx', ['playwright', 'test', `--project=${project}`, `--test-list=${list}`, '--workers=1', '--retries=0', '--reporter=json'], {
          env: { PLAYWRIGHT_JSON_OUTPUT_NAME: out },
        });
        let status;
        const find = (suiteNode, titles) => {
          for (const spec of suiteNode.specs ?? []) {
            if ([spec.file, ...titles, spec.title].join(' › ') === victim) status = spec.tests[0]?.results.at(-1)?.status;
          }
          for (const child of suiteNode.suites ?? []) find(child, child.title && child.title !== child.file ? [...titles, child.title] : titles);
        };
        for (const fileSuite of JSON.parse(readFileSync(out, 'utf8')).suites) find(fileSuite, []);
        if (!status) throw new Error(`The victim didn't run; check its name against: npx playwright test --project=${project} --list`);
        return status !== 'passed';
      },
    };
  },

  api: () => {
    const backend = join(root, 'backend');
    const reports = join(backend, 'target/surefire-reports');
    // Classes in alphabetical order every time, so the order read back from the reports (sorted by
    // name) is the order they ran in, and a subset runs in the same relative order.
    const maven = (extra) =>
      run('mvn', ['-B', '-q', 'test', '-Djacoco.skip=true', '-Dsurefire.runOrder=alphabetical', '-Dsurefire.failIfNoSpecifiedTests=false', ...extra], {
        cwd: backend,
      });
    // The class order and each class's method order, from one full run.
    const read = () =>
      readdirSync(reports)
        .filter((f) => /^TEST-.*\.xml$/.test(f))
        .sort()
        .map((f) => readFileSync(join(reports, f), 'utf8'))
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

if (!adapters[suite] || !victim) {
  console.error('Usage: npm run find-polluter -- <unit|e2e|api> "<victim test>" [--repeat=N] [--project=P]');
  console.error('See scripts/find-polluter/index.mjs for how to name the victim in each suite.');
  process.exit(2);
}

const adapter = adapters[suite]();
const at = adapter.ids.indexOf(victim);
if (at < 0) {
  console.error(`Couldn't find "${victim}". Tests in this suite look like:\n  ${adapter.ids.slice(0, 5).join('\n  ')}`);
  process.exit(2);
}
const candidates = adapter.ids.slice(0, at);
console.log(`${candidates.length} tests run before "${victim}". Weighing them in groups${repeat > 1 ? `, ${repeat} runs a group` : ''}.`);

const fails = async (subset) => {
  for (let i = 0; i < repeat; i += 1) if (adapter.victimFails(subset)) return true;
  return false;
};
const onWeigh = (group, of) =>
  console.log(group.length === 0 ? '  the victim on its own…' : `  ${group.length} of ${of} candidates, then the victim…`);

const result = await findPolluters(candidates, fails, onWeigh);
if (result.verdict === 'fails-alone') {
  console.log(`\nThe victim fails on its own, so no other test is to blame: fix it directly. (${result.runs} run)`);
  process.exit(1);
}
if (result.verdict === 'not-reproduced') {
  console.log(`\nThe victim passed after all ${candidates.length} earlier tests, so none of them pollutes it.`);
  console.log('If it only fails sometimes, try --repeat=5; if it fails in CI only, look at parallel workers or timing instead.');
  process.exit(0);
}
console.log(`\nFound in ${result.runs} runs. Running ${result.polluters.length === 1 ? 'this test' : 'these tests'} first makes the victim fail:`);
for (const polluter of result.polluters) console.log(`  ${polluter}`);
console.log('\nLook for state it leaves behind: module-level caches, mocks or timers not restored, storage, or shared beans.');
process.exit(1);
