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

import { main } from './cli.mjs';

process.exitCode = await main(process.argv.slice(2));
