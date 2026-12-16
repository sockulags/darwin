// One identity per case. Never select one of several conflicting observations.
const requireThat = (ok, message) => {
  if (!ok) throw Error(message)
}
const present = (value) => typeof value === 'string' && value.trim() && value.length < 2048
export const identity = (item) => JSON.stringify([item.file, item.name])
export const label = {
  win: 'Förbättrat',
  loss: 'Försämrat',
  mixed: 'Varierande',
  fail: 'Underkänt i båda',
  ok: 'Godkänt i båda',
}

export function compare(input) {
  const { runs, repeats } = input
  requireThat(Number.isInteger(repeats) && repeats > 0 && repeats <= 100, 'Ogiltigt antal omgångar.')
  requireThat(Array.isArray(runs) && runs.length === repeats * 2, 'Saknar par av A och B.')
  const reference = input.cases ?? runs[0]?.results
  requireThat(Array.isArray(reference) && reference.length && reference.length <= 2500, 'Välj 1–2 500 fall.')
  const cases = new Map()
  for (const r of reference) {
    requireThat(
      present(r?.file) && present(r.name) && !cases.has(identity(r)),
      'Saknat eller upprepat testnamn.',
    )
    cases.set(identity(r), { file: r.file, name: r.name, line: r.line, group: r.group, obs: [[], []] })
  }
  const seen = new Set()
  for (const run of runs) {
    const { round, arm, results } = run
    const ix = ['A', 'B'].indexOf(arm)
    requireThat(
      ix >= 0 && Number.isInteger(round) && round > 0 && round <= repeats && !seen.has(arm + round),
      'Förväntade en körning per version och omgång.',
    )
    seen.add(arm + round)
    requireThat(Array.isArray(results) && results.length === cases.size, 'Antalet testfall skiljer sig.')
    for (const t of results) {
      const row = cases.get(identity(t))
      requireThat(row && !row.obs[ix][round - 1], 'Okänt eller dubblerat testfall.')
      requireThat(['pass', 'fail'].includes(t.status), 'Endast pass och fail kan jämföras.')
      requireThat(t.ms == null || (Number.isFinite(t.ms) && t.ms >= 0), 'Ogiltig körtid.')
      requireThat(t.error == null || typeof t.error === 'string', 'Ogiltig fellogg.')
      row.obs[ix][round - 1] = t
    }
  }
  const rows = [...cases.values()]
  const totals = { win: 0, loss: 0, mixed: 0, fail: 0, ok: 0 }
  const allPass = [0, 0]
  for (const row of rows) {
    row.hits = row.obs.map((series) => series.filter((o) => o.status === 'pass').length)
    const [a, b] = row.hits
    row.hits.forEach((hits, i) => {
      if (hits === repeats) allPass[i]++
    })
    row.kind = row.hits.some((n) => n > 0 && n < repeats)
      ? 'mixed'
      : a < b
        ? 'win'
        : b < a
          ? 'loss'
          : a
            ? 'ok'
            : 'fail'
    totals[row.kind]++
  }
  const order = Object.keys(totals)
  rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name, 'sv'))
  return { rows, totals, allPass }
}

// New failures, including intermittent failures, take priority over aggregate gains.
export function decision(input) {
  const { rows, totals } = compare(input)
  const regressions = rows
    .filter((r) => r.hits[0] === input.repeats && r.hits[1] < input.repeats)
    .map((r) => r.name)
  const status = regressions.length
    ? 'reject'
    : input.repeats < 2 || totals.mixed
      ? 'inconclusive'
      : totals.win
        ? input.A && input.A === input.B
          ? 'inconclusive'
          : 'review'
        : 'no-gain'
  return { status, regressions, totals }
}
