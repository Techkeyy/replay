// Turns Jest's JSON result into one small file per job, without the test source or snapshots.
// Usage: node compact.mjs <jest-result.json> <out.json> key=value...
import fs from 'node:fs';

const [resultFile, outFile, ...pairs] = process.argv.slice(2);
const labels = Object.fromEntries(
  pairs.map((pair) => {
    const at = pair.indexOf('=');
    return [pair.slice(0, at), pair.slice(at + 1)];
  }),
);

// A missing result means Jest never finished. That is an error, never a pass.
let out = { ...labels, finished: false };
if (fs.existsSync(resultFile)) {
  const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
  const failedTests = [];
  for (const suite of result.testResults) {
    const file = suite.name.replaceAll('\\', '/').replace(/^.*\/(?=tests\/)/, '');
    const failed = suite.assertionResults.filter((test) => test.status === 'failed');
    for (const test of failed) failedTests.push(`${file} > ${test.fullName}`);
    if (suite.status === 'failed' && failed.length === 0) failedTests.push(`${file} > (did not run)`);
  }
  out = {
    ...labels,
    finished: true,
    passed: result.numPassedTests,
    failed: result.numFailedTests,
    skipped: result.numPendingTests + result.numTodoTests,
    total: result.numTotalTests,
    suites: result.numTotalTestSuites,
    failedTests,
  };
}
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 2));
