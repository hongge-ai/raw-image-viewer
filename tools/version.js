/**
 * Step the patch digit by one. A field never reaches ten: the carry moves into
 * the next digit, so 0.1.9 is followed by 0.2.0 and 0.9.9 by 1.0.0.
 *
 * Kept free of side effects so that loading this file — from the tests, or by
 * accident — can never start a release.
 */
function nextVersion(version) {
  const digits = version.replace(/^v/i, '').split('.').map(Number);
  if (digits.length !== 3 || digits.some(n => !Number.isInteger(n) || n < 0 || n > 9)) {
    throw new Error(`unexpected version: ${version}`);
  }
  let [major, minor, patch] = digits;
  patch += 1;
  if (patch === 10) {
    patch = 0;
    minor += 1;
    if (minor === 10) {
      minor = 0;
      major += 1;
    }
  }
  return `${major}.${minor}.${patch}`;
}

module.exports = { nextVersion };
