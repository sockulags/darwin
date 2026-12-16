import { simulate } from './lab.mjs'
import { compare, label, decision } from './pairs.mjs'

const $ = (id) => document.getElementById(id)
function el(tag, content = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = content
  if (cls) node.className = cls
  return node
}
function button(title, act, cls = '') {
  const node = el('button', title, cls)
  node.onclick = act
  return node
}
function icon(name) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(node.namespaceURI, 'use')
  use.setAttribute('href', '#' + name)
  node.append(use)
  node.setAttribute('aria-hidden', 'true')
  return node
}
function modal(title, ...nodes) {
  $('modal').querySelector('h2').textContent = title
  $('body').replaceChildren(...nodes)
  $('modal').showModal()
}
$('close').onclick = () => $('modal').close()
$('modal').onclick = (e) => {
  if (e.target === $('modal') && e.offsetX < 0) $('modal').close()
}
const experiments = new Map()
let chosen = 'original',
  current,
  rows,
  totals,
  allPass,
  clock,
  trials,
  example
const link = (text, url) => Object.assign(el('a', text), { href: url, target: '_blank', rel: 'noopener' })
function method() {
  modal(
    'Så räknar Darwin',
    el(
      'p',
      'Staplarna visar samma fall i samma ordning för A och B. Varje fall måste vara godkänt i samtliga omgångar för att räknas till höger. Klicka på en stapel eller en siffra för att granska fallen.',
    ),
    el(
      'p',
      'En stabil förbättring kräver att A misslyckas varje gång och B lyckas varje gång. Det omvända ger en försämring. När en version varierar visas fallet separat, även vid en ny enstaka miss.',
    ),
    el(
      'p',
      'De 60 fallen i Delad Git-rot omfattar 48 tidigare tester, fyra nya i PR #66 och åtta besläktade scenarier med två läsare och en skribent. Git-kommandona är verkliga och värdhändelserna simulerade. AB och BA växlar mellan omgångarna.',
    ),
    el(
      'p',
      'Bedömningen i blindgranskningen gäller andra uppgifter. Två agenter per version fick samma uppgift i var sin katalog. En separat granskare fick deras texter och fem kriterier utan versionsnamn. Alla använde samma modellfamilj. Resultaten räcker inte för en generell effektuppskattning.',
    ),
    link('Granska Agent OS-förslaget ↗', 'https://github.com/sockulags/agent-os/pull/67'),
  )
}
$('help').onclick = $('method').onclick = method
function download(data, name) {
  const a = el('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
$('export').onclick = () => download(current, 'darwin-' + chosen)
$('load').onclick = () => {
  const input = el('input')
  input.type = 'file'
  input.accept = '.json'
  input.setAttribute('aria-label', 'Välj resultatfil')
  const error = el('p')
  error.setAttribute('role', 'alert')
  input.onchange = async () => {
    try {
      const file = input.files[0]
      if (!file) return
      if (file.size > 15e6) throw Error('Filen får vara högst 15 MB.')
      const data = JSON.parse(await file.text())
      if (data?.schema === 'darwin-blind/v1') {
        validateBlind(data)
        trials.push(data)
        $('modal').close()
        blind(trials.length - 1)
        location.hash = 'blind'
        return
      }
      compare(data)
      const id = 'local' + experiments.size
      data.title = String(data.title || file.name).slice(0, 100)
      experiments.set(id, data)
      $('pick').add(new Option(data.title, id))
      $('modal').close()
      select(id)
      location.hash = 'experiment'
    } catch (e) {
      error.textContent = 'Kunde inte läsa filen. ' + e.message
      input.value = ''
    }
  }
  modal(
    'Importera en körning',
    el(
      'p',
      'Välj runs.json eller blind.json från Darwin. Data stannar i den här fliken och försvinner när du laddar om sidan. Du kan också importera en fil från föregående version.',
    ),
    el('pre', 'node darwin.mjs search examples/context/plan.json'),
    input,
    error,
  )
}
function inspect(index) {
  $('query').value = $('type').value = ''
  render()
  const item = $('case' + index)
  item.open = true
  item.querySelector('summary').focus({ preventScroll: true })
  item.scrollIntoView({ block: 'center' })
  hideTip()
}
function hideTip() {
  $('tip').hidden = true
  document.querySelectorAll('.stripes .active').forEach((n) => n.classList.remove('active'))
}
function chart() {
  $('bars').replaceChildren()
  const many = rows.length > 120
  for (const [arm, title] of ['Före', 'Efter'].entries()) {
    const bar = el('div', '', 'bar')
    const lead = el('strong', title)
    lead.prepend(el('i', arm ? 'B' : 'A'))
    const stripes = el('div', '', 'stripes')
    // Keep individual cases addressable, grouping them into rows in large suites.
    const cols = many ? Math.min(100, Math.ceil(rows.length / Math.ceil(rows.length / 100))) : rows.length
    stripes.style.setProperty('--n', cols)
    for (const [i, row] of rows.entries()) {
      const hits = row.hits[arm]
      const text = row.name + ' · ' + hits + '/' + current.repeats + ' godkända · ' + title
      const tile = button('', () => inspect(i), hits === 0 ? 'f' : hits === current.repeats ? 'p' : 'm')
      if (many) tile.style.height = '10px'
      tile.setAttribute('aria-label', text)
      tile.tabIndex = i === 0 ? 0 : -1
      tile.dataset.index = i
      tile.onkeydown = (e) => {
        if (e.key === 'Escape') hideTip()
        const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1
        if (stripes.children[next]) {
          e.preventDefault()
          tile.tabIndex = -1
          stripes.children[next].tabIndex = 0
          stripes.children[next].focus()
        }
      }
      tile.onfocus = tile.onmouseenter = () => {
        hideTip()
        document.querySelectorAll('[data-index="' + i + '"]').forEach((n) => n.classList.add('active'))
        const tip = $('tip'),
          box = tile.getBoundingClientRect()
        tip.textContent = text
        tip.hidden = false
        tip.style.left =
          Math.max(
            6,
            Math.min(innerWidth - tip.offsetWidth - 6, box.x - tip.offsetWidth / 2 + box.width / 2),
          ) + 'px'
        tip.style.top = Math.max(4, box.y - tip.offsetHeight - 12) + 'px'
      }
      tile.onblur = tile.onmouseleave = hideTip
      stripes.append(tile)
    }
    const ratio = el('b', allPass[arm] + '/' + rows.length)
    ratio.title = 'Godkända i varje omgång'
    bar.append(lead, stripes, ratio)
    $('bars').append(bar)
  }
  $('totals').replaceChildren()
  const names = { win: 'förbättrade', loss: 'försämrade', mixed: 'varierande', fail: 'underkända i båda' }
  for (const [kind, text] of Object.entries(names)) {
    const n = totals[kind]
    const b = button(n === 1 ? label[kind].toLowerCase() : text, () => {
      $('type').value = kind
      $('query').value = ''
      render()
      $('records').scrollIntoView({ block: 'start' })
    })
    b.prepend(el('b', n))
    $('totals').append(b)
  }
}
function log(row) {
  const box = el('div', '', 'log')
  row.obs.forEach((series, j) => {
    const col = el('div')
    col.append(el('h3', j ? 'B · Efter' : 'A · Före'))
    series.forEach((o, i) => {
      col.append(
        el(
          'p',
          'Omgång ' +
            (i + 1) +
            ' · ' +
            (o.status === 'pass' ? 'Godkänt' : 'Underkänt') +
            (o.ms == null ? '' : ' · ' + o.ms + ' ms'),
        ),
      )
      if (o.error) col.append(el('pre', o.error))
    })
    box.append(col)
  })
  return box
}
function render() {
  const q = $('query').value.toLocaleLowerCase('sv').trim(),
    kind = $('type').value
  const list = document.createDocumentFragment()
  let shown = 0
  for (const [idx, row] of rows.entries()) {
    if (kind && kind !== row.kind) continue
    if (q && !(row.name + ' ' + row.file + ' ' + (row.group ?? '')).toLocaleLowerCase('sv').includes(q))
      continue
    const d = el('details', '', 'case'),
      s = el('summary', '', 'grid'),
      name = el('div')
    d.id = 'case' + idx
    name.append(el('strong', row.name), el('small', row.file + (row.line ? ' · ' + row.line : '')))
    s.append(name)
    row.obs.forEach((series, i) => {
      const cell = el('div', '', 'cell')
      cell.dataset.arm = i ? 'B' : 'A'
      if (series.length > 4) cell.textContent = row.hits[i] + '/' + series.length
      else
        for (const o of series)
          cell.append(el('i', o.status === 'pass' ? '✓' : '×', o.status === 'fail' ? 'f' : 'p'))
      cell.setAttribute(
        'aria-label',
        cell.dataset.arm + ' ' + row.hits[i] + ' av ' + series.length + ' godkända',
      )
      s.append(cell)
    })
    s.append(el('span', label[row.kind], 'kind ' + row.kind), icon('down'))
    d.append(s)
    d.ontoggle = () => {
      if (d.open && d.childElementCount === 1) d.append(log(row))
    }
    list.append(d)
    shown++
  }
  if (!shown)
    list.append(
      el('p', 'Inga matchande fall.'),
      button(
        'Visa alla',
        () => {
          $('query').value = $('type').value = ''
          render()
        },
        'solid',
      ),
    )
  $('rows').replaceChildren(list)
  $('count').textContent = '(' + shown + ')'
}
function callout(title, action) {
  const d = el('details', '', 'notice')
  const s = el('summary')
  s.append(icon('clock'), el('span', title), el('u', action + ' ↗'))
  d.append(s)
  $('detail').append(d)
  return d
}
function controls() {
  const form = el('form', '', 'runner')
  function choice(name, title, values, selected) {
    const select = el('select', '', 'border')
    select.name = name
    for (const n of values) select.add(new Option(n, n, false, n === selected))
    const label = el('label', title)
    label.append(select)
    form.append(label)
    return select
  }
  const limit = choice('budget', 'Max antal förslag', [1, 2, 3, 4, 5], current.controls?.limit ?? 5)
  const weight = choice('weight', 'Filnamnets vikt', [0, 1, 2, 3, 4], current.controls?.weight ?? 2)
  form.append(el('button', 'Kör sökning', 'solid'))
  const status = el(
    'output',
    current.controls
      ? 'Körningen är klar. ' + allPass[1] + ' av ' + rows.length + ' kontrollfall godkända.'
      : 'Ändra en inställning och kör exemplet lokalt i din webbläsare.',
  )
  status.setAttribute('aria-live', 'polite')
  form.append(status)
  form.onsubmit = (e) => {
    e.preventDefault()
    const result = simulate(example, +limit.value, +weight.value)
    experiments.set('context', result)
    select('context')
    document.querySelector('.runner button').focus({ preventScroll: true })
  }
  return form
}
function describe() {
  $('detail').replaceChildren()
  if (['original', 'patch'].includes(chosen)) {
    const rate = (mode) => {
      const xs = clock.filter((r) => r.mode === mode).flatMap((r) => r.results)
      return xs.filter((t) => t.status === 'pass').length + ' av ' + xs.length
    }
    const note = callout('Två tester påverkas av när första committen skapas.', 'Visa tidskontroll')
    note.append(
      el(
        'p',
        'Git sparar tid i hela sekunder. Agent OS räknar en commit från samma sekund som sessionens start till sessionens arbete i ett nytt worktree. I de två testerna kunde även första committen räknas dit.',
      ),
      el(
        'p',
        'I en separat kontroll gick ' +
          rate('now') +
          ' försök igenom med aktuell tid. Med en äldre första commit gick ' +
          rate('old') +
          ' igenom. Båda versionerna ingår. Testpatchen flyttar första committen en timme bakåt bara i dessa två fall.',
      ),
      button('Visa de två fallen ↓', () => {
        $('type').value = ''
        $('query').value = 'two early prompts'
        render()
        $('records').scrollIntoView()
      }),
    )
  }
  if (chosen === 'context') $('detail').append(controls())
  const plan = current.search
  if (
    plan &&
    Array.isArray(plan.trials) &&
    plan.trials.every(
      (t) =>
        t &&
        typeof t === 'object' &&
        typeof t.field === 'string' &&
        Number.isInteger(t.generation) &&
        Array.isArray(t.regressions),
    )
  ) {
    const note = callout(
      'Darwin provade ' + plan.trials.length + ' ändringar före slutkontrollen.',
      'Visa sökningen',
    )
    note.open = true
    note.append(
      el(
        'p',
        'Varje steg ändrar en inställning. Tabellen nedan visar endast slutkontrollen på separata fall. En människa avgör om förslaget ska användas.',
      ),
    )
    if (chosen === 'context')
      note.append(
        el(
          'p',
          'I det här lokala exemplet väljer en sökfunktion vilken fil agenten ska läsa först. fold ignorerar versaler och gemener. pathWeight styr hur tungt filnamnet väger. Tre övningsfall och två separata kontrollfall ingår.',
        ),
      )
    const path = el('ol', '', 'path')
    for (const t of plan.trials) {
      const what = t.kept ? 'Vald' : t.status === 'reject' ? 'Ny miss i ' + (t.regressions ?? []) : 'Ej vald'
      const step = el('li')
      step.append(
        el('span', 'G' + t.generation),
        el('code', t.field + ' = ' + JSON.stringify(t.value)),
        el('b', what),
      )
      path.append(step)
    }
    note.append(path, el('pre', JSON.stringify(plan.selected, null, 2)))
  }
  if (!['original', 'patch'].includes(chosen)) {
    const result = decision(current)
    const message = {
      review: 'Förbättring att granska',
      reject: 'Avstå från bytet',
      inconclusive: 'Mer underlag behövs',
      'no-gain': 'Ingen stabil vinst',
    }
    $('detail').append(
      el(
        'p',
        message[result.status] +
          (result.regressions.length ? ' · Ny miss i ' + result.regressions.join(', ') : ''),
        'help',
      ),
    )
  }
}
function select(key) {
  chosen = key
  current = experiments.get(key)
  ;({ rows, totals, allPass } = compare(current))
  const git = key === 'original' || key === 'patch'
  $('pick').value = git ? 'original' : key
  $('title').textContent = git ? 'Delad Git-rot' : current.title
  $('subtitle').textContent =
    (git ? 'Agent OS beta  /  PR #66' : key === 'context' ? 'Automatisk sökning' : 'Lokal import') +
    '  ·  ' +
    rows.length +
    ' fall  ·  ' +
    current.repeats +
    (current.repeats === 1 ? ' omgång' : ' omgångar')
  $('modes').hidden = !git
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.value === key)
  $('type').value = $('query').value = ''
  hideTip()
  chart()
  render()
  describe()
}
for (const [v, k] of Object.entries(label)) $('type').add(new Option(k, v))
$('type').onchange = $('query').oninput = render
$('pick').onchange = (e) => {
  select(e.target.value)
  location.hash = chosen === 'context' ? 'context' : 'experiment'
}
for (const b of $('modes').children)
  b.onclick = () => {
    const q = $('query').value,
      k = $('type').value
    select(b.value)
    $('query').value = q
    $('type').value = k
    render()
  }

function validateBlind(data) {
  const valid = (s) => typeof s === 'string' && s.trim()
  const binary = (m) => m === 0 || m === 1
  const notes = data.notes
  if (
    !valid(data.title) ||
    !valid(data.question) ||
    !Array.isArray(data.criteria) ||
    data.criteria.length !== 5 ||
    !data.criteria.every(valid) ||
    !Array.isArray(notes) ||
    notes.length < 4 ||
    notes.length > 24 ||
    notes.filter((t) => t.arm === 'A').length !== notes.length / 2 ||
    !notes.every(
      (n) =>
        ['A', 'B'].includes(n.arm) &&
        valid(n.sha256) &&
        valid(n.summary) &&
        Array.isArray(n.marks) &&
        n.marks.length === 5 &&
        n.marks.every(binary),
    )
  )
    throw Error('Ofullständig blindgranskning.')
}
const reviews = new Map()
function blind(index = 0) {
  const root = $('blind')
  const trial = trials[index]
  if (!reviews.has(trial))
    reviews.set(trial, {
      revealed: false,
      order: trial.notes.toSorted((a, b) => a.sha256.localeCompare(b.sha256)),
      marks: new Map(),
    })
  const state = reviews.get(trial)
  const custom = index > 1
  const head = el('div', '', 'pagehead'),
    tabs = el('div', '', 'tabs reviewtabs')
  trials.forEach((t, i) => {
    const b = button('Försök ' + (i + 1), () => blind(i))
    b.setAttribute('aria-pressed', index === i)
    tabs.append(b)
  })
  head.append(el('h1', trial.title), tabs)
  const list = el('ol', '', 'criteria')
  trial.criteria.forEach((c) => list.append(el('li', c)))
  const reveal = button(
    state.revealed ? 'Dölj bedömningen' : 'Visa bedömningen',
    () => {
      state.revealed = !state.revealed
      blind(index)
    },
    'solid',
  )
  const bar = el('div', '', 'split')
  bar.append(el('h3', trial.notes.length + ' separata svar'), reveal)
  const grid = el('div', '', 'blindgrid')
  root.replaceChildren(
    head,
    el('p', trial.question, 'help'),
    el(
      'p',
      custom
        ? 'Markera uppfyllda kriterier och jämför sedan med granskaren.'
        : 'Välj de kriterier du tycker att varje svar uppfyller. Texterna är förkortade sammanfattningar. Den oberoende granskaren bedömde originalen utan att känna till versionerna.',
      'help',
    ),
    list,
    bar,
  )
  if (state.revealed) {
    const sum = (arm) =>
      trial.notes
        .filter((t) => t.arm === arm)
        .flatMap((t) => t.marks)
        .reduce((a, b) => a + b, 0)
    if (custom) {
      const max = (trial.notes.length * 5) / 2
      root.append(el('p', 'A ' + sum('A') + '/' + max + ' · B ' + sum('B') + '/' + max, 'help'))
    } else
      root.append(
        el(
          'p',
          'Ursprunglig checklista ' +
            sum('A') +
            '/10  ·  ' +
            (index ? 'Reviderad' : 'Första förslaget') +
            ' ' +
            sum('B') +
            '/10. Samtliga avrådde från bytet.',
          'help',
        ),
        el(
          'p',
          index
            ? 'Den reviderade texten skiljer på att komplettera saknade data och att verifiera en kodändring. Uppgifterna är olika i de två försöken. Jämför versionerna inom varje försök.'
            : 'Förslaget bad om matchade fall och omgångar. Båda svaren med förslaget begärde en bred omkörning. Detta ledde till försöket med R8.',
          'help',
        ),
      )
  }
  if (
    state.revealed &&
    state.marks.size === state.order.length &&
    [...state.marks.values()].some((s) => s.size)
  ) {
    const mine = (arm) =>
      trial.notes.filter((t) => t.arm === arm).reduce((sum, t) => sum + state.marks.get(t).size, 0)
    const max = (trial.notes.length * 5) / 2
    root.append(
      el(
        'p',
        'Dina markeringar · A ' +
          mine('A') +
          '/' +
          max +
          ' · B ' +
          mine('B') +
          '/' +
          max +
          '. Omarkerade kriterier räknas som noll.',
        'help',
      ),
    )
  }
  root.append(grid)
  state.order.forEach((note, i) => {
    const box = el('article', '', 'article')
    const version = custom
      ? note.arm
      : note.arm === 'A'
        ? 'A · Original'
        : index
          ? 'B · Reviderad'
          : 'B · Första förslaget'
    box.append(
      el('h3', 'Svar ' + (i + 1) + (state.revealed ? ' · ' + version : '')),
      el(custom ? 'pre' : 'p', note.summary),
    )
    const marks = state.marks.get(note) ?? new Set()
    state.marks.set(note, marks)
    const score = el('div', '', 'score')
    note.marks.forEach((v, n) => {
      const key = String.fromCharCode(65 + n)
      const b = button(key, () => {
        if (marks.has(n)) marks.delete(n)
        else marks.add(n)
        b.setAttribute('aria-pressed', marks.has(n))
      })
      b.setAttribute('aria-label', 'Svar ' + (i + 1) + ' · ' + trial.criteria[n])
      b.title = trial.criteria[n]
      b.setAttribute('aria-pressed', marks.has(n))
      b.disabled = state.revealed
      score.append(b)
    })
    box.append(score)
    if (state.revealed) {
      const points = el('p', 'Granskare ' + note.marks.reduce((a, b) => a + b, 0) + '/5  ·  ')
      note.marks.forEach((v, n) =>
        points.append(el('span', String.fromCharCode(65 + n) + (v ? '✓' : '×'), v ? 'mark' : 'mark f')),
      )
      box.append(points)
    }
    grid.append(box)
  })
  root.append(
    button('Nollställ egna val', () => {
      reviews.delete(trial)
      blind(index)
    }),
  )
}
function route() {
  const review = location.hash === '#blind'
  if (location.hash === '#context' && chosen !== 'context') select('context')
  if (location.hash === '#experiment' && chosen === 'context') select('original')
  $('lab').hidden = review
  $('blind').hidden = !review
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === (review ? '#blind' : '#experiment')) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  hideTip()
  scrollTo(0, 0)
}
async function boot() {
  await Promise.all(
    ['original', 'patch', 'clock', 'context', 'blind', 'plan'].map(async (name) => {
      const response = await fetch('./data/' + name + '.json')
      if (!response.ok) throw Error(name)
      const data = await response.json()
      if (name === 'plan') example = data
      else if (name === 'clock') clock = data
      else if (name === 'blind') trials = data
      else {
        compare(data)
        experiments.set(name, data)
      }
    }),
  )
  select('original')
  blind()
  route()
  window.addEventListener('hashchange', route)
}
boot().catch((error) =>
  modal(
    'Kunde inte läsa experimentet',
    el('p', 'Starta Darwin med npm start eller ladda om förhandsvisningen.'),
    el('pre', error.message),
  ),
)
