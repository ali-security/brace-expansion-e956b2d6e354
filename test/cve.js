var test = require('tape');
var expand = require('..');
var fs = require('fs');

// CVE-2026-14257: `max` caps the number of results but not their length, so
// chaining many brace groups keeps the count under `max` while each result
// grows with the number of groups. Building 100k long results (and the
// intermediate arrays combined along the way) exhausted memory and crashed
// the process with an uncatchable out-of-memory error.
test('total expansion length is bounded', function(t) {
  var str = '{a,b}'.repeat(1500)
  var startTime = performance.now()
  var expanded = expand(str)
  var endTime = performance.now()

  var totalLength = expanded.reduce(function (sum, s) { return sum + s.length; }, 0)
  t.ok(
    totalLength <= 4_000_000,
    `Expected total length (${totalLength}) to be bounded`,
  )
  t.ok(expanded.length > 0, 'still returns a (truncated) result')
  t.ok(
    expanded.every(s => /^[ab]+$/.test(s)),
    'results are valid expansions',
  )
  t.ok(
    endTime - startTime < 5000,
    `Expected time (${endTime - startTime}ms) to be less than 5000ms`,
  )

  // The bound is a single accumulator, not a per-level limit, so it holds no
  // matter how many brace groups are chained - not `groups * maxLength`.
  for (var groups of [100, 1500, 5000]) {
    var total = expand('{a,b}'.repeat(groups)).reduce(
      function(sum, s) { return sum + s.length; },
      0,
    )
    t.ok(
      total <= 4_000_000,
      `Expected total length (${total}) to stay bounded at ${groups} groups`,
    )
  }

  t.end();
})

// Expanding the tail iteratively (rather than recursing once per brace group)
// keeps native stack depth constant, so deeply chained input that used to throw
// `RangeError: Maximum call stack size exceeded` around ~2,700 groups now
// returns a bounded result.
test('deep chaining does not overflow the stack', function(t) {
  var str = '{a,b}'.repeat(50_000)
  t.doesNotThrow(() => {
    var expanded = expand(str)
    t.ok(expanded.length > 0, 'still returns a (truncated) result')
    t.ok(
      expanded.reduce(function (sum, s) { return sum + s.length; }, 0) <= 4_000_000,
      'output stays bounded',
    )
  })

  t.end();
})

test('maxLength option bounds output size', function (t) {
  var str = '{a,b}'.repeat(1500)
  var expanded = expand(str, { maxLength: 100_000 })
  var totalLength = expanded.reduce(function (sum, s) { return sum + s.length; }, 0)
  t.ok(
    totalLength <= 100_000,
    `Expected total length (${totalLength}) to respect maxLength`,
  )

  // The `${...}` branch returns the whole remainder as a single literal, which
  // must be bounded the same way.
  var dollar = '${x}' + '{a,b}'.repeat(20)
  t.deepEqual(expand(dollar), [dollar], 'literal fits under the default maxLength')
  t.deepEqual(
    expand(dollar, { maxLength: 10 }),
    [],
    'literal longer than maxLength is dropped',
  )

  t.end();
})

// Escaped characters are held as long internal sentinels until the results are
// unescaped, and `maxLength` counted those, so escaped input was truncated far
// below the limit: the default options kept only about 30,000 of these 100,000
// results.
test('maxLength counts escaped characters once', function (t) {
  t.deepEqual(expand('{a,b}\\,\\,', { maxLength: 6 }), ['a,,', 'b,,'])
  t.deepEqual(expand('{a\\,,b\\}}', { maxLength: 4 }), ['a,', 'b}'])
  // The `{a},b}` rewrite holds its `}` as a sentinel too.
  t.deepEqual(expand('{a},b}', { maxLength: 3 }), ['a}', 'b'])

  var expanded = expand('{1..100000}' + '\\,'.repeat(5))
  t.equal(expanded.length, 100_000)
  t.equal(expanded[99_999], '100000,,,,,')

  t.end();
})
