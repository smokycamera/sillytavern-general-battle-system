import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const report = JSON.parse(readFileSync(process.argv[2] ?? 'artifacts/review/full-tests.json', 'utf8'));
const failures = report.testResults.flatMap(file => file.assertionResults.filter(t => t.status === 'failed').map(t => {
  const relative = file.name.replaceAll('\\','/').match(/(?:engine\/tests|panel\/src)\/.*$/)?.[0] ?? file.name;
  return relative + '::' + t.fullName;
}));
assert.ok(report.numTotalTests >= 1580, 'Expected the complete suite including layered-city tests');
assert.equal(report.numFailedTests, failures.length, 'Unaccounted suite/process failure');
assert.equal(report.numRuntimeErrorTestSuites ?? 0, 0, 'Runtime-error suite is not a baseline test failure');
assert.deepEqual(failures, [], 'The full suite must pass');
console.log(JSON.stringify({total: report.numTotalTests, passed: report.numPassedTests}, null, 2));
