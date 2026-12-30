// node tests/run.mjs
import { tests } from './logic.js';
let failed = 0;
for (const t of tests) { try { await t.fn(); console.log(`pass  ${t.id}  ${t.name}`); } catch (e) { failed += 1; console.log(`FAIL  ${t.id}  ${t.name}\n      ${e.message}`); } }
console.log(`\n${tests.length - failed} of ${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
