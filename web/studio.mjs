import { nightView } from './night.mjs'
import { helix } from './helix.mjs'
import { compare } from './pairs.mjs'

const $ = (id) => document.getElementById(id)
const svg = (name, cls = '') => `<svg aria-hidden="true" class="${cls}"><use href="#${name}"/></svg>`
const brands = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini' }
const names = Object.keys(brands)
const logo = (id) => svg(id, 'logo ' + id)
const tick = svg('check', 'tick')
const states = {
  missing: 'Saknas',
  login: 'Logga in',
  ready: 'Ansluten',
  session: 'Session hittad',
  failed: 'Anrop misslyckades',
  offline: 'Ej kontrollerad',
}
const github = 'https://github.com/sockulags/agent-os'
const providers = names
  .map(
    (id) =>
      `<button data-id="${id}">${logo(id)}<span>${brands[id]}${id === 'codex' ? '<small> (OpenAI)</small>' : ''}</span><i></i></button>`,
  )
  .join('')
const safe = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const grid = (title, body) =>
  `<div class="topline"><h1>${title}</h1><button class="primary" id="new">${svg('plus')}Ny körning</button></div>${body}`
const external = (href, txt) =>
  `<a class="open-link" target="_blank" rel="noopener" href="${href}">${txt} ${svg('out')}</a>`
const steps = {
  fetch: 'Hämtar beta',
  clients: 'Kontrollerar klienter',
  baseline: 'Provar befintliga tester',
  candidate: 'Verifierar förslaget',
  publish: 'Förbereder PR',
  pushed: 'Gren skapad',
  verified: 'Verifierad',
  complete: 'Klar',
  blocked: 'Stoppad',
}
const stepTitle = (key) =>
  steps[key] ??
  (key?.startsWith('request-')
    ? 'Hämtar svar från ' + (brands[key.split('-')[1]] ?? 'agent')
    : key?.startsWith('mutation-')
      ? 'Prövar ett avsiktligt fel'
      : 'Startar')
const local = location.hostname === '127.0.0.1' && document.querySelector('meta[name=darwin-local]')
async function state() {
  if (!local) return {}
  try {
    const res = await fetch('/api/state')
    return res.ok ? await res.json() : {}
  } catch {
    return {}
  }
}
export async function setup({ experiments, trials, blind, select, modal, download }) {
  let backend = await state(),
    index = 0,
    checks = [],
    poll,
    filter = 'all'
  const saved = await (await fetch('./data/campaign.json')).json()
  const reverse = await (await fetch('./data/reverse.json')).json()
  const main = $('studio')
  const campaign = () => (backend.run?.step === 'complete' ? backend.run : saved)
  const post = async (path, payload) => {
    const res = await fetch('/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Darwin': backend.token },
      body: JSON.stringify(payload),
    })
    if (!res.ok)
      throw Error(
        res.status === 409 ? 'En körning pågår redan.' : 'Starta om den lokala servern och ladda om sidan.',
      )
    return res.json()
  }
  function dialog(title, html) {
    const div = document.createElement('div')
    div.className = 'dialogcontent'
    div.innerHTML = html
    modal(title, div)
  }
  function clients() {
    dialog(
      'Dina klienter',
      `<p>${backend.token ? 'Darwin använder CLI-klienterna på den här datorn. Ett provanrop kan använda licensens kvot.' : 'Förhandsvisningen har ingen anslutning till din dator. Starta Darwin lokalt för att kontrollera dina inloggningar.'}</p>
      <div id="clientlist"></div>
      <pre>node darwin.mjs doctor --live
node darwin.mjs serve --repo ../agent-os</pre>
      ${backend.token ? '<button class="primary" id="ping">Testa anslutningar</button>' : ''}
      <p>Logga in med <code>codex login</code>, <code>claude auth login</code> eller <code>gemini</code>. Välj Google-inloggning i Gemini. Organisationens villkor avgör tillgången.</p>`,
    )
    showChecks()
    if ($('ping'))
      $('ping').onclick = async (e) => {
        e.target.disabled = true
        e.target.textContent = 'Provar klienterna…'
        try {
          checks = await post('check', { live: true })
          showChecks()
          e.target.textContent = 'Testa igen'
        } catch (err) {
          e.target.textContent = err.message
        } finally {
          e.target.disabled = false
        }
      }
  }
  function showChecks() {
    const html = names
      .map((id) => {
        const c = checks.find((x) => x.id === id)
        const label = states[c?.state ?? 'offline']
        const b = $('providers').querySelector('[data-id="' + id + '"]')
        b.title = label
        b.querySelector('i').className = c?.state ?? 'offline'
        return `<div class="clientrow">${logo(id)}${brands[id]} <small>${safe(c?.version ?? '')}</small><span>${label}</span></div>`
      })
      .join('')
    if ($('clientlist')) $('clientlist').innerHTML = html
  }
  function newRun() {
    if (backend.active) {
      location.hash = 'runs'
      return
    }
    const live = !!backend.token
    dialog(
      'Ny körning',
      `<p>Pröva två historiska fel från #61 och #62 mot <code>agent/beta-skeleton</code>.</p>
      <fieldset><legend>Välj agenter</legend>${names.map((id) => `<label class="clientrow">${logo(id)}${brands[id]}<input type="checkbox" value="${id}" checked></label>`).join('')}</fieldset>
      <label class="clientrow">${svg('pull')}Skapa PR-utkast efter verifiering<input type="checkbox" id="pr"></label>
      <p id="calls"></p>
      ${live ? '' : '<p>Kör kommandot i din lokala Darwin-mapp. Förhandsvisningen har ingen tillgång till dina licenser.</p><pre id="cmd"></pre>'}
      <button class="primary" id="start">${live ? 'Starta körning' : 'Kopiera kommando'}</button>
      <p role="status" id="feedback"></p>`,
    )
    let options
    const refresh = () => {
      const ids = [...$('body').querySelectorAll('fieldset input:checked')].map((e) => e.value)
      options = { providers: ids.join(','), pr: $('pr').checked }
      $('calls').textContent = ids.length
        ? `${ids.length * 2} uppgifter skickas via dina lokala klienter. ${options.pr ? 'Darwin väljer ett ledigt testpar och får skapa en gren och ett PR-utkast på GitHub.' : 'Förslaget sparas lokalt.'}`
        : 'Välj minst en agent.'
      $('start').disabled = !ids.length
      if (!live)
        $('cmd').textContent = ids.length
          ? 'node darwin.mjs campaign ../agent-os --providers ' +
            options.providers +
            (options.pr ? ' --pr' : '')
          : ''
      $('feedback').textContent = ''
    }
    $('body')
      .querySelectorAll('input')
      .forEach((el) => (el.onchange = refresh))
    refresh()
    $('start').onclick = async () => {
      if (!live) {
        try {
          await navigator.clipboard.writeText($('cmd').textContent)
          $('feedback').textContent = 'Kommandot kopierat.'
        } catch {
          $('feedback').textContent = 'Markera och kopiera kommandot ovan.'
        }
        return
      }
      $('start').disabled = true
      try {
        await post('run', options)
        $('modal').close()
        backend.active = true
        backend.run = null
        location.hash = 'runs'
        update()
      } catch (err) {
        $('feedback').textContent = err.message
        $('start').disabled = false
      }
    }
  }
  $('providers').innerHTML = providers
  $('providers')
    .querySelectorAll('button')
    .forEach((b) => (b.onclick = clients))
  $('clients').onclick = clients
  $('repo').onclick = () =>
    dialog(
      'sockulags / agent-os',
      `<p>Alla historiska körningar använder samma projekt. Nya PR-utkast går till betagrenen.</p>
    ${external(github + '/tree/agent/beta-skeleton', 'agent/beta-skeleton')} ${external(github + '/pulls', 'Pull requests')}`,
    )
  $('settings').onclick = () => {
    dialog(
      'Inställningar',
      `<p>${backend.token ? 'Lokal körning är aktiverad.' : 'Visningsläge. Kör detta från Darwin-mappen för att ansluta en lokal kopia av Agent OS.'}</p>
    <pre>node darwin.mjs serve --repo ../agent-os</pre>
    <p>Pull requests är avstängda som standard. Du väljer vid varje körning om Darwin får skapa ett utkast.</p>
    <button class="primary" id="manage">Hantera klienter</button>${external('https://github.com/sockulags/darwin#readme', 'Installationsguide')}`,
    )
    $('manage').onclick = clients
  }
  function experiment(id, name) {
    const d = experiments.get(id)
    const { rows, allPass, totals } = compare(d)
    const context = id === 'context'
    return {
      name,
      icon: context ? 'sliders' : 'branch',
      source: context ? 'Filväljare' : 'Node.js',
      type: 'console',
      line: context ? 'eval/context · ' + d.B.slice(0, 7) : 'agent/beta-skeleton · ' + d.B.slice(0, 7),
      status: totals.mixed ? 'Varierar' : 'Verifierad',
      n: allPass[1],
      max: rows.length,
      url: '#' + (id === 'original' ? 'original' : id),
      tag: context ? 'eval/context' : 'agent/beta-skeleton',
      info:
        rows.length +
        ' testfall   ·   ' +
        d.repeats +
        ' omgångar' +
        (id === 'patch' ? '   ·   Med testpatch' : ''),
      values: [
        [allPass.join(' → '), 'Godkända'],
        ['+' + totals.win, 'Förbättrade'],
        [totals.loss, 'Försämrade'],
      ],
    }
  }
  function historyRow(d) {
    const c = d.checks
    return {
      name: d.tasks[0].phrase === 'avsluta undersökningen' ? 'Ombytta språk' : 'Stopp eller exempel?',
      icon: 'pull',
      source: d.source === 'cli' ? 'Lokala CLI' : 'Sparade svar',
      type: 'layers',
      line: (d.url ? 'PR #' + d.url.split('/').pop() : 'Lokal') + ' · ' + d.base.slice(0, 7),
      status: 'Verifierad',
      n: c.candidate,
      max: c.candidate,
      url: d === saved ? '#history' : d === reverse ? '#reverse' : '#latest',
      tag: d.target,
      info:
        (d.url ? 'PR #' + d.url.split('/').pop() + '   ·   ' : '') +
        '2 historiska fel   ·   ' +
        d.tasks.flatMap((t) => t.results).length +
        ' agentsvar',
      values: [
        [c.baseline + ' → ' + c.candidate, 'Godkända'],
        ['+' + c.mutations.length, 'Nya tester'],
        [c.mutations.length + ' / ' + c.mutations.length, 'Fångade fel'],
      ],
    }
  }
  const review = (t, i) => ({
    name: t.title,
    icon: 'compare',
    source: 'Blindtest',
    type: 'layers',
    line: 'Försök ' + (i + 1) + ' · ' + t.criteria.length + ' kriterier',
    status: 'Granskad',
    n: t.notes.length,
    max: t.notes.length,
    url: '#review-' + i,
  })
  function rows() {
    return [
      ...(campaign() === saved ? [] : [historyRow(campaign())]),
      historyRow(saved),
      historyRow(reverse),
      experiment('patch', 'Delad Git-rot'),
      experiment('context', 'Kontextval'),
      experiment('original', 'Delad Git-rot · Original'),
      ...trials.map(review),
    ]
  }
  function runs(all) {
    const records = rows()
    const shown = all ? records.filter((r) => filter === 'all' || r.status === filter) : records.slice(0, 5)
    return `<section class="list">
      ${all ? `<div class="listhead"><h2>Alla resultat</h2><select id="filter" class="border" aria-label="Filtrera körningar"><option value="all">Alla statusar</option><option>Verifierad</option><option>Granskad</option><option>Varierar</option></select></div>` : `<div class="listhead"><h2>Senaste körningar</h2><a href="#runs">Visa alla ${svg('arrow')}</a></div>`}
      <div class="run heading"><span>Körning</span><span>Källa</span><span>Utfall</span><span>Status</span></div>
      ${shown
        .map(
          (r) => `<a href="${r.url}" class="run">
        <span class="runtitle"><i>${svg(r.icon)}</i><span><b>${safe(r.name)}</b><small>${r.line}</small></span></span>
        <span class="source">${svg(r.type)}${r.source}</span>
        <span class="outcome" title="${r.status === 'Granskad' ? 'Granskade svar' : 'Godkända tester'}"><i style="--pct:${(r.n / r.max) * 100}%"></i>${r.n} / ${r.max}</span>
        <span class="status">${r.status === 'Verifierad' ? tick : `<i class="${r.status === 'Granskad' ? 'blue' : 'yellow'}"></i>`}${r.status}</span>
      </a>`,
        )
        .join('')}</section>`
  }
  function card() {
    const slides = [
      historyRow(campaign()),
      experiment('patch', 'Delad Git-rot'),
      experiment('context', 'Kontextval'),
    ]
    const item = slides[index]
    $('feature').className = item.icon === 'pull' ? 'historical' : ''
    $('feature').innerHTML = `<div class="featurebody">
      <canvas aria-hidden="true"></canvas>
      <div class="copy">
        <span class="ref">${svg('branch')}${item.tag}</span>
        <div class="featuretitle"><h2>${item.name}</h2><span>${tick}${item.status}</span></div>
        <div class="meta">${item.info}</div>
        <div class="numbers">${item.values.map(([v, k]) => `<div><b>${v}</b>${k}</div>`).join('')}</div>
      </div></div>
      <div class="featurefoot"><a href="${item.url}">Visa resultat ${svg('out')}</a>
      <div class="pips">${slides.map((slide, i) => `<button aria-label="Visa ${slide.name}" aria-pressed="${i === index}" data-n="${i}"></button>`).join('')}</div>
      <button aria-label="Föregående" data-n="${(index + 2) % 3}">${svg('left')}</button>
      <button aria-label="Nästa" data-n="${(index + 1) % 3}">${svg('right')}</button></div>`
    const canvas = $('feature').querySelector('canvas')
    helix(canvas)
    if (matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
      const host = $('feature')
      host.onpointermove = (e) => {
        const box = host.getBoundingClientRect()
        canvas.style.transform =
          'translate(' +
          ((e.clientX - box.x) / box.width - 0.5) * 16 +
          'px,' +
          ((e.clientY - box.y) / box.height - 0.5) * 12 +
          'px)'
      }
      host.onpointerleave = () => (canvas.style.transform = '')
    }
    $('feature')
      .querySelectorAll('button')
      .forEach(
        (el, i) =>
          (el.onclick = () => {
            index = Number(el.dataset.n)
            card()
            $('feature').querySelectorAll('button')[i].focus({ preventScroll: true })
          }),
      )
  }
  function history(d) {
    const c = d.checks
    const info =
      d === reverse
        ? 'Två nya Codex-agenter i chatten prövade samma fel med språken ombytta. Förslaget är lokalt.'
        : d.source === 'cli'
          ? 'Lokala klienter · ' + d.clients.map((c) => brands[c.id]).join(', ')
          : 'Fyra separata Codex-agenter i chatten lämnade två svar per uppgift. Körningen använde deras sparade svar.'
    main.innerHTML = grid(
      'Historik',
      `<div class="historynav"><a href="#history" aria-current="${d === saved}">PR #68</a><a href="#reverse" aria-current="${d === reverse}">Ombytta språk</a>${campaign() !== saved ? '<a href="#latest" aria-current="' + (d === campaign()) + '">Min körning</a>' : ''}</div><div class="summary"><div><div class="ref">${svg('branch')}${d.target} · ${d.base.slice(0, 7)}</div>
      <h2>${historyRow(d).name}</h2><p>${info}</p></div>
      <div>${d.url ? external(github + '/pull/' + Number(d.url.split('/').pop()), 'PR #' + Number(d.url.split('/').pop())) : ''}<button id="evidence">${svg('download')}Rapport</button></div></div>
      <p class="historyintro">Betasviten gick från ${c.baseline} till ${c.candidate} godkända tester. De två nya testerna upptäcker var sitt avsiktligt återinfört fel. Beteendet i Agent OS är oförändrat.</p>
      ${d.tasks
        .map(
          (t, i) => `<article class="replay">
       <div class="listhead"><h2>${t.title}</h2>${external(github + '/pull/' + t.pr, '#' + t.pr)}</div>
       <div class="tabs">${t.results.map((r, j) => `<button data-i="${i}" data-j="${j}" aria-pressed="${t.selected === r.id}">${d.source === 'cli' ? brands[r.id] : 'Svar ' + (j + 1)}${t.selected === r.id ? ' · valt' : ''}</button>`).join('')}</div>
       <div id="replay-${i}"></div>
       <p>${tick} De ${c.mutations[i].unchangedPassed} befintliga testerna i filen missade felet när stödet för ”${safe(t.phrase ?? (i ? 'avbryt körningen' : 'stop the investigation'))}” togs bort. Det nya testet fångade det.</p></article>`,
        )
        .join('')}`,
    )
    $('evidence').onclick = () => download(d, 'campaign')
    const panel = document.createElement('details')
    panel.className = 'diff'
    const title = document.createElement('summary')
    title.textContent = 'Visa föreslagna tester'
    const pre = document.createElement('pre')
    pre.textContent = d.testCode ?? ''
    panel.append(title, pre)
    if (d.testCode) main.querySelector('.historyintro').after(panel)
    const result = (i, j) => {
      const t = d.tasks[i],
        r = t.results[j]
      const text = (value) => ({ close: 'Avsluta', interrupt: 'Avbryt', null: 'Fortsätt' })[value]
      $('replay-' + i).innerHTML = ['negative', 'positive']
        .map(
          (key, k) => `<div class="sample"><b>${safe(r.pair[key])}</b>
      <div>${['before', 'fixed', 'beta'].map((rev, n) => `<span class="${r[rev][k] === r.beta[k] ? 'correct' : 'wrong'}"><a target="_blank" rel="noopener" href="${github}/commit/${[t.before, t.fix, d.base][n]}">${['Före', 'Rättning', 'Beta'][n]} ${svg('out')}</a>${text(r[rev][k])}</span>`).join('')}</div></div>`,
        )
        .join('')
    }
    d.tasks.forEach((t, i) =>
      result(
        i,
        t.results.findIndex((r) => r.id === t.selected),
      ),
    )
    main.querySelectorAll('[data-i]').forEach(
      (b) =>
        (b.onclick = () => {
          for (const tab of b.parentNode.children) tab.setAttribute('aria-pressed', tab === b)
          result(+b.dataset.i, +b.dataset.j)
        }),
    )
  }
  function progress() {
    const d = backend.run
    if (!d && !backend.active) return ''
    return `<div class="progress" role="status"><b>${backend.active ? stepTitle(d?.step) : d?.step === 'complete' ? 'Körning klar' : 'Körningen stoppades'}</b>
    <p>${
      backend.active
        ? 'Du kan lämna vyn medan Darwin arbetar.'
        : d?.step === 'complete'
          ? '<a href="#latest">Granska resultatet ↗</a>'
          : stepTitle(d?.stoppedAt) +
            ' · ' +
            (d?.stoppedAt === 'clients'
              ? d.clients
                  .filter((c) => c.state !== 'session')
                  .map((c) => brands[c.id] + ' – ' + states[c.state])
                  .join(', ')
              : 'Se detaljer i terminalen.')
    }</p></div>`
  }
  const openNight = nightView({ main, svg, dialog, post, download, safe, local: !!backend.token })
  function render() {
    const hash = location.hash.slice(1)
    const lab = ['context', 'patch', 'original', 'experiment'].includes(hash)
    const reviews = hash === 'blind' || hash.startsWith('review-')
    const section =
      hash === 'night'
        ? 'night'
        : reviews
          ? 'blind'
          : lab || hash === 'runs'
            ? 'runs'
            : ['latest', 'history', 'reverse'].includes(hash)
              ? 'history'
              : 'overview'
    $('lab').hidden = !lab
    $('blind').hidden = !reviews
    main.hidden = lab || reviews
    document.querySelectorAll('nav a').forEach((a) => {
      if (a.hash === '#' + section) {
        a.setAttribute('aria-current', 'page')
        document.title = 'Darwin · ' + a.textContent
      } else a.removeAttribute('aria-current')
    })
    if (lab) {
      if (hash !== 'experiment') select(hash)
      return
    }
    if (reviews) {
      const i = Number(hash.split('-')[1])
      if (Number.isInteger(i) && trials[i]) blind(i)
      return
    }
    if (section === 'night') {
      main.replaceChildren()
      return openNight()
    }
    if (section === 'history') history(hash === 'history' ? saved : hash === 'reverse' ? reverse : campaign())
    else if (section === 'runs') {
      main.innerHTML = grid('Körningar', progress() + runs(true))
      $('filter').value = filter
      $('filter').onchange = (e) => {
        filter = e.target.value
        render()
      }
    } else {
      main.innerHTML = grid(
        'Översikt',
        '<section id="feature" aria-label="Utvalda resultat"></section>' +
          '<a class="tonight" href="#night">' +
          svg('moon') +
          '<b>Nattkörning</b><span>Rapport och schema</span>' +
          svg('arrow') +
          '</a>' +
          runs(false),
      )
      card()
    }
    $('new').onclick = newRun
    if (backend.active) $('new').textContent = 'Visa körning'
  }
  async function update() {
    clearTimeout(poll)
    const next = await state()
    if (next.token) {
      backend = next
      if (location.hash === '#runs') render()
    }
    if (backend.active) poll = setTimeout(update, 2000)
  }
  if (backend.token) {
    $('mode').querySelector('span').textContent = 'Lokalt'
    $('mode').className = 'connected'
    post('check', { live: false })
      .then((data) => {
        checks = data
        showChecks()
      })
      .catch(() => {})
    if (backend.active) update()
  }
  showChecks()
  return render
}
