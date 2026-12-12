import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, nodeIo, USAGE, type Io } from '../../scripts/find-polluter/cli.mjs';

// The polluter finder's command line (`npm run find-polluter`), driven through a fake `io`: each fake
// runner below behaves like Vitest, Playwright or Maven would on a suite with a planted polluter, and
// reads and writes its files in memory.

const ROOT = '/repo';

interface Fake {
  io: Io;
  out: string[];
  err: string[];
  runs: string[][];
}

/** An io whose `run` is `runner`, with files kept in a Map. */
function fakeIo(runner: (command: string, args: string[], files: Map<string, string>, env: Record<string, string>) => string | void): Fake {
  const files = new Map<string, string>();
  const out: string[] = [];
  const err: string[] = [];
  const runs: string[][] = [];
  const io: Io = {
    root: ROOT,
    scratch: '/scratch',
    run(command, args, options = {}) {
      runs.push([command, ...args]);
      return { status: 0, stdout: runner(command, args, files, options.env ?? {}) ?? '', stderr: '' };
    },
    read: (path) => {
      const text = files.get(path);
      if (text === undefined) throw new Error(`no file ${path}`);
      return text;
    },
    write: (path, text) => void files.set(path, text),
    list: (dir) => [...files.keys()].filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1)),
    log: (line) => void out.push(line),
    error: (line) => void err.push(line),
  };
  return { io, out, err, runs };
}

/** Vitest: tests in one file, the victim failing when every polluter ran before it. */
function vitest(titles: string[], { polluters = [] as string[], alone = false, victim = '', drop = false } = {}) {
  return fakeIo((_command, args, files) => {
    const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))!.split('=')[1]!;
    if (args[1] === 'list') {
      files.set(option('json'), JSON.stringify(titles.map((name) => ({ file: `${ROOT}/tests/unit/a.test.ts`, name }))));
      return;
    }
    const pattern = new RegExp(args[args.indexOf('-t') + 1]!);
    const ran = titles.filter((name) => pattern.test(name.split(' > ').join(' ')));
    const failed = alone || (polluters.length > 0 && polluters.every((p) => ran.includes(p)));
    const assertionResults = ran
      .filter((name) => !(drop && name === victim))
      .map((name) => ({ fullName: name.split(' > ').join(' '), status: name === victim && failed ? 'failed' : 'passed' }));
    files.set(option('outputFile'), JSON.stringify({ testResults: [{ assertionResults }] }));
  });
}

const id = (title: string) => `tests/unit/a.test.ts > ${title}`;

describe('find-polluter on the command line', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('arguments', { tags: ['negative'] }, () => {
    it.each([[[]], [['nope', 'x']], [['unit']], [['toString', 'x']], [['--repeat=2']]])('prints how to use it for %j', async (args) => {
      const { io, err, runs } = fakeIo(() => {});
      expect(await main(args, io)).toBe(2);
      expect(err[0]).toBe(USAGE);
      expect(runs).toEqual([]);
    });

    it('says when the victim is not in the suite, with examples of names that are', async () => {
      const { io, err } = vitest(['s > one', 's > two']);
      expect(await main(['unit', id('s > missing')], io)).toBe(2);
      expect(err[0]).toBe(`Couldn't find "${id('s > missing')}". Tests in this suite look like:\n  ${id('s > one')}\n  ${id('s > two')}`);
    });
  });

  describe('unit tests (Vitest)', () => {
    const titles = ['cache > fills (once)', 'cache > a.b*c', 'cache > clears', 'cache > reads', 'cache > victim'];

    it('finds the polluter, even when titles hold regular expression characters', async () => {
      const { io, out, runs } = vitest(titles, { polluters: ['cache > fills (once)'], victim: 'cache > victim' });
      expect(await main(['unit', id('cache > victim')], io)).toBe(1);
      expect(out[0]).toBe(`4 tests run before "${id('cache > victim')}". Weighing them in groups.`);
      expect(out).toContain('  the victim on its own…');
      expect(out).toContain('  4 of 4 candidates, then the victim…');
      expect(out).toContain('\nFound in 4 runs. Running this test first makes the victim fail:');
      expect(out).toContain(`  ${id('cache > fills (once)')}`);
      expect(runs[0]).toEqual(['npx', 'vitest', 'list', 'tests/unit/a.test.ts', '--json=/scratch/list.json']);
      expect(runs[1]).toContain('^(cache victim)$');
      expect(runs[2]).toContain('^(cache fills \\(once\\)|cache a\\.b\\*c|cache clears|cache reads|cache victim)$');
    });

    it('finds two tests that only pollute together', async () => {
      const { io, out } = vitest(titles, { polluters: ['cache > a.b*c', 'cache > reads'], victim: 'cache > victim' });
      expect(await main(['unit', id('cache > victim')], io)).toBe(1);
      expect(out).toContain(`\nFound in ${out.filter((l) => l.endsWith('then the victim…') || l.endsWith('own…')).length} runs. Running these tests first makes the victim fail:`);
      expect(out).toContain(`  ${id('cache > a.b*c')}`);
      expect(out).toContain(`  ${id('cache > reads')}`);
    });

    it('blames nobody when the victim fails on its own', { tags: ['negative'] }, async () => {
      const { io, out } = vitest(titles, { alone: true, victim: 'cache > victim' });
      expect(await main(['unit', id('cache > victim')], io)).toBe(1);
      expect(out[out.length - 1]).toBe('\nThe victim fails on its own, so no other test is to blame: fix it directly. (1 run)');
    });

    it('says so when nothing before the victim pollutes it', { tags: ['negative'] }, async () => {
      const { io, out } = vitest(titles, { victim: 'cache > victim' });
      expect(await main(['unit', id('cache > victim')], io)).toBe(0);
      expect(out.slice(-2)).toEqual([
        '\nThe victim passed after all 4 earlier tests, so none of them pollutes it.',
        'If it only fails sometimes, try --repeat=5; if it fails in CI only, look at parallel workers or timing instead.',
      ]);
    });

    it('stops with a hint when the victim did not run', { tags: ['negative'] }, async () => {
      const { io } = vitest(titles, { victim: 'cache > victim', drop: true });
      await expect(main(['unit', id('cache > victim')], io)).rejects.toThrow("The victim didn't run; check its name against: npx vitest list tests/unit/a.test.ts");
    });
  });

  describe('--repeat, for a victim that only fails some of the time', () => {
    /** Fails on every second run that has the polluter before it. */
    function flaky() {
      let seen = 0;
      const titles = ['s > polluter', 's > other', 's > victim'];
      return fakeIo((_command, args, files) => {
        const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))!.split('=')[1]!;
        if (args[1] === 'list') return void files.set(option('json'), JSON.stringify(titles.map((name) => ({ file: `${ROOT}/tests/unit/a.test.ts`, name }))));
        const pattern = new RegExp(args[args.indexOf('-t') + 1]!);
        const polluted = pattern.test('s polluter') && (seen += 1) % 2 === 0;
        files.set(option('outputFile'), JSON.stringify({ testResults: [{ assertionResults: [{ fullName: 's victim', status: polluted ? 'failed' : 'passed' }] }] }));
      });
    }

    it('runs each group up to N times and counts any failure', async () => {
      const { io, out } = flaky();
      expect(await main(['unit', id('s > victim'), '--repeat=2'], io)).toBe(1);
      expect(out[0]).toBe(`2 tests run before "${id('s > victim')}". Weighing them in groups, 2 runs a group.`);
      expect(out).toContain(`  ${id('s > polluter')}`);
    });

    it('misses it with one run a group, which is why --repeat exists', async () => {
      const { io } = flaky();
      expect(await main(['unit', id('s > victim')], io)).toBe(0);
    });

    it('treats a --repeat that is not a number as 1', { tags: ['negative'] }, async () => {
      const { io, out } = flaky();
      expect(await main(['unit', id('s > victim'), '--repeat=often'], io)).toBe(0);
      expect(out[0]).toMatch(/Weighing them in groups\.$/);
    });
  });

  describe('end-to-end tests (Playwright)', () => {
    const victim = 'nav.spec.ts › menu › victim';
    /** One file with a describe block, a nameless block, an empty one and a block titled with the file name. */
    const listing = (status: (title: string, ran: string[]) => string | undefined, ran: string[] = []) => ({
      suites: [
        {
          title: 'nav.spec.ts',
          file: 'nav.spec.ts',
          specs: [{ file: 'nav.spec.ts', title: 'top', tests: [{ results: [{ status: status('top', ran) }] }] }],
          suites: [
            { title: 'nav.spec.ts', file: 'nav.spec.ts', specs: [{ file: 'nav.spec.ts', title: 'same-name block', tests: [{ results: [{ status: 'passed' }] }] }] },
            { title: '', specs: [{ file: 'nav.spec.ts', title: 'nameless block', tests: [] }] },
            // A describe block with only nested blocks in it: Playwright leaves out its `specs`.
            { title: 'wrapper', suites: [] },
            {
              title: 'menu',
              specs: [
                { file: 'nav.spec.ts', title: 'opens', tests: [{ results: [{ status: 'passed' }] }] },
                { file: 'nav.spec.ts', title: 'victim', tests: status('victim', ran) ? [{ results: [{ status: 'failed' }, { status: status('victim', ran) }] }] : [] },
              ],
            },
          ],
        },
      ],
    });

    function playwright(polluter: string | null, { drop = false } = {}) {
      return fakeIo((_command, args, files, env) => {
        if (args.includes('--list')) return JSON.stringify(listing(() => 'passed'));
        const ran = files.get(args.find((a) => a.startsWith('--test-list='))!.split('=')[1]!)!.split('\n');
        const status = (title: string) => (drop && title === 'victim' ? undefined : title === 'victim' && polluter && ran.includes(polluter) ? 'failed' : 'passed');
        files.set(env.PLAYWRIGHT_JSON_OUTPUT_NAME!, JSON.stringify(listing(status, ran)));
      });
    }

    it('lists tests by file, describe and title, skipping blocks with no name of their own', async () => {
      const { io, out, runs } = playwright('nav.spec.ts › same-name block');
      expect(await main(['e2e', victim, '--project=mobile'], io)).toBe(1);
      expect(out[0]).toBe(`4 tests run before "${victim}". Weighing them in groups.`);
      expect(out).toContain('  nav.spec.ts › same-name block');
      expect(runs[0]).toEqual(['npx', 'playwright', 'test', '--project=mobile', '--list', '--reporter=json']);
      expect(runs[1]).toEqual(['npx', 'playwright', 'test', '--project=mobile', '--test-list=/scratch/tests.txt', '--workers=1', '--retries=0', '--reporter=json']);
    });

    it('uses the desktop project by default and reads the last retry', async () => {
      const { io, runs } = playwright(null);
      expect(await main(['e2e', victim], io)).toBe(0);
      expect(runs[0]).toContain('--project=desktop');
    });

    it('stops with a hint when the victim did not run', { tags: ['negative'] }, async () => {
      const { io } = playwright(null, { drop: true });
      await expect(main(['e2e', victim], io)).rejects.toThrow("The victim didn't run; check its name against: npx playwright test --project=desktop --list");
    });
  });

  describe('API tests (JUnit, through Maven)', () => {
    const reports = `${ROOT}/backend/target/surefire-reports`;
    const all = { ATest: ['first', 'second'], BTest: ['third', 'victim'] } as Record<string, string[]>;

    /** Surefire's XML for the methods that ran; `failed` lists ids whose run failed. */
    const xml = (cls: string, methods: string[], failed: string[]) =>
      `<testsuite>${methods
        .map((m) =>
          failed.includes(`${cls}#${m}`)
            ? `<testcase name="${m}()" classname="com.example.${cls}" time="0.1"><failure message="x"/></testcase>`
            : `<testcase name="${m}" classname="com.example.${cls}" time="0.1"/>`,
        )
        .join('')}</testsuite>`;

    function maven(polluter: string | null, { drop = false } = {}) {
      return fakeIo((command, args, files) => {
        expect(command).toBe('mvn');
        for (const path of [...files.keys()]) if (path.startsWith(reports)) files.delete(path);
        files.set(`${reports}/notes.txt`, 'not a report');
        const only = args.find((a) => a.startsWith('-Dtest='));
        const chosen = only
          ? Object.fromEntries(only.slice('-Dtest='.length).split(',').map((part) => [part.split('#')[0]!, part.split('#')[1]!.split('+')]))
          : all;
        const ran = Object.entries(chosen).flatMap(([cls, methods]) => methods.map((m) => `${cls}#${m}`));
        const failed = polluter && ran.includes(polluter) ? ['BTest#victim'] : [];
        for (const [cls, methods] of Object.entries(chosen)) {
          files.set(`${reports}/TEST-com.example.${cls}.xml`, xml(cls, drop && only ? methods.filter((m) => m !== 'victim') : methods, failed));
        }
      });
    }

    it('weighs test methods across classes, in alphabetical class order', async () => {
      const { io, out, runs } = maven('ATest#second');
      expect(await main(['api', 'BTest#victim'], io)).toBe(1);
      expect(out[0]).toBe('3 tests run before "BTest#victim". Weighing them in groups.');
      expect(out).toContain('  ATest#second');
      expect(runs[0]).toEqual(['mvn', '-B', '-q', 'test', '-Djacoco.skip=true', '-Dsurefire.runOrder=alphabetical', '-Dsurefire.failIfNoSpecifiedTests=false']);
      expect(runs).toContainEqual([...runs[0]!, '-Dtest=ATest#first+second,BTest#third+victim']);
      expect(runs).toContainEqual([...runs[0]!, '-Dtest=BTest#victim']);
    });

    it('stops with a hint when the victim did not run', { tags: ['negative'] }, async () => {
      const { io } = maven(null, { drop: true });
      await expect(main(['api', 'BTest#victim'], io)).rejects.toThrow("The victim didn't run; give it as TestClass#method, as in target/surefire-reports.");
    });
  });

  describe('the real io', () => {
    it('runs commands, reads and writes files in its own scratch folder, and prints', () => {
      const io = nodeIo();
      expect(io.root).toMatch(/aboutshane$|\/[^/]+$/);
      expect(io.run('node', ['-e', 'process.stdout.write(process.env.CI + "|" + process.env.EXTRA)'], { env: { EXTRA: 'yes' } }).stdout).toBe('|yes');
      expect(io.run('node', ['-p', 'process.cwd()']).stdout.trim()).toBe(io.root);
      io.write(`${io.scratch}/note.txt`, 'hello');
      expect(io.read(`${io.scratch}/note.txt`)).toBe('hello');
      expect(io.list(io.scratch)).toEqual(['note.txt']);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      io.log('out');
      io.error('err');
      expect(log).toHaveBeenCalledWith('out');
      expect(error).toHaveBeenCalledWith('err');
    });

    it('throws when a command cannot start', { tags: ['negative'] }, () => {
      expect(() => nodeIo().run('no-such-command-for-find-polluter', [])).toThrow(/ENOENT/);
    });
  });

  it('npm run find-polluter sets the exit code from what it found', async () => {
    const proc = (globalThis as unknown as { process: { argv: string[]; exitCode?: number } }).process;
    const argv = proc.argv;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    proc.argv = ['node', 'index.mjs'];
    try {
      await import('../../scripts/find-polluter/index.mjs');
      expect(proc.exitCode).toBe(2);
      expect(error).toHaveBeenCalledWith(USAGE);
    } finally {
      proc.argv = argv;
      proc.exitCode = undefined;
    }
  });
});
