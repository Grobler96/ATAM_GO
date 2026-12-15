// Run with: node tests/xmas.test.js   (no install needed)
const assert = require('assert');
const x = require('../xmas.js');

// A normal day: 15 Dec 18:00:00 -> 25 Dec 00:00:00 is 9 days 6 hours
let c = x.untilChristmas(new Date(2026, 11, 15, 18, 0, 0));
assert.deepStrictEqual(c, { days: 9, hours: 6, minutes: 0, seconds: 0, today: false });
assert.strictEqual(x.countdownWords(c), '9 days 06:00:00 to go');

// One day left says "1 day", and the seconds tick
c = x.untilChristmas(new Date(2026, 11, 23, 23, 59, 59));
assert.strictEqual(x.countdownWords(c), '1 day 00:00:01 to go');
c = x.untilChristmas(new Date(2026, 11, 24, 0, 0, 0));
assert.strictEqual(x.countdownWords(c), '1 day 00:00:00 to go');

// Christmas Day itself (from 00:00 to the end of the day)
for (const t of [new Date(2026, 11, 25, 0, 0, 0), new Date(2026, 11, 25, 9, 30, 0), new Date(2026, 11, 25, 23, 59, 59)]) {
  c = x.untilChristmas(t);
  assert.strictEqual(c.today, true);
  assert.strictEqual(x.countdownWords(c), 'It is Christmas Day!');
}

// Boxing Day counts to next year's 25 December (2027 is not a leap year: 364 days)
c = x.untilChristmas(new Date(2026, 11, 26, 0, 0, 0));
assert.strictEqual(c.today, false);
assert.strictEqual(c.days, 364);
assert.strictEqual(x.countdownWords(c), '364 days 00:00:00 to go');

// Early in the year counts to this year's
c = x.untilChristmas(new Date(2027, 0, 1, 0, 0, 0));
assert.strictEqual(c.days, 358);

// On / off: on by default, the choice is kept, and works with no storage at all
global.localStorage = { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; }, setItem(k, v) { this._d[k] = v; } };
assert.strictEqual(x.xmasOn(), true);
let heard = 0; x.subscribe(() => heard++);
x.setXmas(false);
assert.strictEqual(localStorage.getItem('atamgo.xmas'), 'off');
assert.strictEqual(x.xmasOn(), false);
x.setXmas(true);
assert.strictEqual(localStorage.getItem('atamgo.xmas'), 'on');
assert.strictEqual(x.xmasOn(), true);
assert.strictEqual(heard, 2);
global.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
x.setXmas(false);
assert.strictEqual(x.xmasOn(), false); // lasts until reload
x.setXmas(true);
assert.strictEqual(x.xmasOn(), true);

console.log('xmas tests passed');
