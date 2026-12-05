#!/usr/bin/env node
import { main } from '../src/cli.js';

try {
  const code = main(process.argv.slice(2));
  if (typeof code === 'number') process.exitCode = code;
} catch (err) {
  process.stderr.write(`rewind: ${err && err.stack ? err.stack : err}\n`);
  process.exitCode = 1;
}
