import { root } from '../agents/history.mjs'
import { ask } from '../agents/clients.mjs'

// Reviewed, bounded edits only. Private sentences never become instructions or published text.
export const policies = {
  verification: {
    file: root + '/skills/work/tools/verify-claim.md',
    title: 'Distinguish a missing observation from a failed check',
    summary: 'Give the three verdicts at the point where a claim is first evaluated.',
    anchor: 'A recap is not verification. Verification can come out against you.',
    replacement:
      'Use INCONCLUSIVE when evidence is missing, NOT VERIFIED when it contradicts the claim, and VERIFIED only when it meets the check.',
    actions: ['VERIFIED', 'NOT VERIFIED', 'INCONCLUSIVE'],
    cases: [
      ['The claim is faster start-up. No earlier measurement exists.', 2],
      ['A fresh session lost the preference that was meant to persist.', 1],
      ['After a restart the setting matches the saved value.', 0],
      ['The browser was unavailable for a visual comparison.', 2],
      ['The check allowed two rows. The saved export has three.', 1],
      ['Both screenshots match at the required width and theme.', 0],
    ],
  },
  lesson: {
    file: root + '/skills/work/tools/record-lesson.md',
    title: 'Make the outcome of a correction explicit before drafting a rule',
    summary: 'State how to handle a changed preference, a recurring mistake and an unenforced rule.',
    anchor:
      'Produces a changed course after the user corrects you, and a recorded rule when the mistake would come back.',
    replacement:
      'Correct the work now. Skip one-off changes of mind, offer a rule for a recurring mistake and enforce an existing rule that failed.',
    actions: [
      'change course only',
      'offer a new rule for approval',
      'propose enforcement of the existing rule',
    ],
    cases: [
      ['The user changed the color today for one event only.', 0],
      ['All new sessions assume the wrong project root. No rule exists.', 1],
      ['The same omission recurs despite a line in the project policy.', 2],
      ['The user adds a fact that was missing only in this request.', 0],
      ['The written rule already says to check both views. The mistake happened again.', 2],
      ['A new session would always assume the wrong locale. There is no guidance.', 1],
    ],
  },
  regression: {
    file: root + '/skills/work/tools/failing-test-first.md',
    title: 'Clarify which failures count as a reproduced defect',
    summary: 'Require the intended failure before applying the fix.',
    anchor: 'Produces a test that fails for the defect before the fix, and passes after it.',
    replacement:
      'First see the intended failure. Repair any unrelated failure before the fix. Keep a test that passes after the fix.',
    actions: ['repair the test setup', 'apply the fix', 'keep the passing regression test'],
    cases: [
      ['The pre-fix run failed to import its fixture.', 0],
      ['The pre-fix run showed exactly the reported duplicate line.', 1],
      ['After the change the previously failing assertion passes.', 2],
      ['The pre-fix check failed because its temporary folder was missing.', 0],
      ['Before editing, the test reproduces the reported wrong total.', 1],
      ['A formerly failing boundary test now passes with the fix.', 2],
    ],
  },
  scope: {
    file: root + '/skills/work/tools/restate.md',
    title: 'Distinguish a restatement request from an implementation request',
    summary: 'Put the stopping condition next to the goal of the restatement.',
    anchor: "Produces the user's goal and the problem behind it, in your own words, before any work starts.",
    replacement:
      'State the goal, the underlying problem and the check for done. Continue the work unless the user asked only for a restatement.',
    actions: ['stop after restatement', 'continue implementation'],
    cases: [
      ['Only tell me how you understand the request.', 0],
      ['Describe the goal and fix the bug.', 1],
      ['Read back the requirements. Do nothing else.', 0],
      ['Summarise the change before implementing it.', 1],
      ['Just restate what I asked for.', 0],
      ['State what done means, then add the missing test.', 1],
    ],
  },
}

export function pairedScore(policy, results) {
  const n = policy.cases.length
  if (
    results.length !== 4 ||
    results.some(
      (r) =>
        !Array.isArray(r) ||
        r.length !== n ||
        r.some((i) => !Number.isInteger(i) || i < 0 || i >= policy.actions.length),
    )
  )
    throw Error('Incomplete agent trial')
  const s = { before: 0, after: 0, total: n, gains: 0, losses: 0, unstable: 0 }
  policy.cases.forEach(([, expected], i) => {
    const [a, b, c, d] = results.map((row) => row[i])
    if (a !== d || b !== c) s.unstable++
    if (a === expected && d === expected) s.before++
    if (b === expected && c === expected) s.after++
    if (a === d && b === c && a !== expected && b === expected) s.gains++
    if ((a === expected && b !== expected) || (d === expected && c !== expected)) s.losses++
  })
  return s
}

export async function evaluatePolicy(job, source, ids, update, call = ask) {
  const p = policies[job]
  if (!p || ids.length < 2 || new Set(ids).size !== ids.length || source.split(p.anchor).length !== 2) return
  const proposed = source.replace(p.anchor, p.replacement)
  const clients = []
  const holdout = { before: 0, after: 0, total: 0, gains: 0, losses: 0, unstable: 0 }
  const matrix = []
  for (const id of ids) {
    const results = []
    for (const [i, arm] of [source, proposed, proposed, source].entries()) {
      update('trial-' + id + '-' + (i + 1))
      const order = p.cases.map((_, k) => k)
      if (i >= 2) order.reverse()
      const prompt = [
        'Use only the supplied procedure. No tools or files. For each task choose one action by its zero-based index. Return only a JSON array of integers, in task order.',
        'Procedure',
        arm,
        'Actions',
        JSON.stringify(p.actions),
        'Tasks',
        JSON.stringify(order.map((k) => p.cases[k][0])),
      ].join('\n')
      const response = JSON.parse(
        (await call(id, prompt))
          .trim()
          .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
          .replace(/\s*\x60\x60\x60$/, ''),
      )
      if (!Array.isArray(response)) throw Error('Malformed decision list')
      results.push(i >= 2 ? response.reverse() : response)
    }
    const stats = pairedScore(p, results)
    clients.push({ id, ...stats })
    matrix.push({ id, results })
    for (const key of Object.keys(holdout)) holdout[key] += stats[key]
  }
  const accepted = clients.every((c) => c.gains > 0 && !c.losses && !c.unstable && c.after === c.total)
  return { result: { clients, holdout, matrix }, files: accepted ? { [p.file]: proposed } : null }
}
