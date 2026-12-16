const names = {
  reminders: 'Beslut om acceptanskriterier',
  acceptance: 'Acceptanskriterier',
  scope: 'Mål och omfattning',
  closure: 'Avslut och avbrott',
  verification: 'Verifiering',
  regression: 'Regressionstester',
  lesson: 'Återkommande misstag',
  other: 'Övriga korrigeringar',
}
const status = {
  unverified: 'Kontrollera commit',
  ready: 'Klar för granskning',
  idle: 'Inga nya förslag',
  blocked: 'Stoppad',
  pending: 'Inväntar GitHub',
  ci: 'Inväntar GitHub',
  waiting: 'Kräver åtgärd',
  stale: 'Inaktuell version',
  conflict: 'Konflikt',
  closed: 'Stängd',
  merged: 'Mergad',
  'ci-failed': 'Kontroll misslyckades',
  'verified-local': 'Verifierad lokalt',
  rejected: 'Förkastad',
  existing: 'Redan föreslagen',
  'needs-login': 'Logga in',
  'needs-clients': 'Välj klienter',
  budget: 'Nästa natt',
  covered: 'Redan täckt',
  'already-tested': 'Redan testad',
  'branch-exists': 'Gren finns',
  verified: 'Verifierad',
}
const clients = { codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini' }
const stamp = (date) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(date))
const $ = (id) => document.getElementById(id)
const count = (n) => (Number.isSafeInteger(n) ? n : 0)
function pr(url, svg) {
  return /^https:\/\/github\.com\/sockulags\/agent-os\/pull\/\d+$/.test(url)
    ? `<a target="_blank" rel="noopener" class="open-link" href="${url}">PR #${url.split('/').pop()} ${svg('out')}</a>`
    : ''
}
function plot(variants, safe) {
  const best = Math.max(...variants.map((v) => v.after))
  return `<section class="nightplot"><h3>Urval på övningsfall</h3>${variants
    .map(
      (v, i) => `<div class="variant ${v.after === best ? 'best' : ''}">
  <span>${v.words.length === 1 ? safe(v.words[0]) : v.after === best ? 'Alla fem uttryck' : 'Fyra termer'}</span><div><i style="width:${(count(v.before) * 100) / count(v.total)}%"></i><b style="width:${(count(v.gains) * 100) / count(v.total)}%"></b></div><strong>${count(v.after)}/${count(v.total)}</strong></div>`,
    )
    .join('')}
  <div class="plotkeys"><span>Före</span><span>Vinst</span></div></section>`
}
function result(r, ctx) {
  const { svg, safe } = ctx
  const p = r.experiment
  const c = r.checks
  const attempts =
    r.attempts
      ?.map(
        (a) =>
          `<div class="nightrow"><span>${names[a.job]}</span><span>${safe(status[a.ci] ?? status[a.status] ?? 'Pågår')}</span>${pr(a.url, svg)}</div>`,
      )
      .join('') ?? ''
  if (!p || !c)
    return `<div class="nightevidence"><h2>${status[r.step] ?? 'Körning pågår'}</h2><p>${r.step === 'idle' ? 'Inga nya ändringar behövdes i den här körningen.' : r.step === 'blocked' ? 'Verifieringen avbröts. Kontrollera terminalen innan du försöker igen.' : 'Darwin prövar högst ett förslag till publicering per körning.'}</p>${attempts}</div>`
  const m = p.holdout
  const extra = p.independent
  const message =
    r.job === 'reminders'
      ? 'Frågor om ändrade acceptanskriterier saknade ibland påminnelsen om att inget beslut hade registrerats. Förslaget utökar påminnelsen. Själva beslutet lämnas orört.'
      : 'Två omgångar per version, med omvänd ordning i andra omgången. Varje klient måste förbättras utan nya missar eller variation.'
  const metric = (value, label) => `<div><b>${value}</b><span>${label}</span></div>`
  return `<article class="nightfeature"><i class="crescent" aria-hidden="true"></i>
    <div><span class="nighttag">${svg('branch')} ${safe(r.target)} · ${safe(r.base.slice(0, 7))}</span>
    <h2>${names[r.job]}</h2><p>${message}</p>
    <div class="nightstats">${metric(count(m.before) + ' → ' + count(m.after), 'Rätt av ' + count(m.total) + ' kontrollfall') + metric(count(m.losses), 'Försämrade') + metric(count(c.candidate), 'Betatester')}</div></div>
    <div class="nightrow"><span class="state ${r.step === 'ready' ? 'passed' : ''}">${svg(r.step === 'ready' ? 'check' : 'clock')} ${status[r.step] ?? 'Verifierar'}</span>${pr(r.url, svg)}</div>
  </article>
  <div class="nightanalysis">${p.variants ? plot(p.variants, safe) : `<section><h3>Klienter</h3>${p.clients.map((c) => `<div class="nightrow">${clients[c.id]}<span>${count(c.before)} → ${count(c.after)} rätt</span></div>`).join('')}</section>`}
    <section><h3>Oberoende kontroll</h3>
      ${
        extra
          ? `<div class="blindcount">${count(extra.after)} <small>av ${count(extra.total)}</small></div>
      <p>Två agenter tog fram egna exempel. Resultatet steg från ${count(extra.before)} till ${count(extra.after)} rätt. ${count(extra.total - extra.after)} formuleringar missas fortfarande.</p>`
          : `<p>${count(m.after)} av ${count(m.total)} val var stabilt rätt i båda omgångarna.</p>`
      }
      <div class="nightrow"><span>Betans testsvit</span><b>${count(c.baseline)} → ${count(c.candidate)}</b></div>
      <div class="nightrow"><span>GitHub Validate</span><b>${r.ci === 'ready' ? 'Godkänd' : (status[r.ci] ?? 'Ej körd')}</b></div>
      ${r.head ? `<div class="nightrow">Commit <code>${safe(r.head.slice(0, 12))}</code></div>` : ''}
    </section>
  </div>`
}
export function nightView(ctx) {
  const { main, svg, dialog, post, download, safe, local } = ctx
  let cache, selected, refresh
  async function load() {
    clearTimeout(refresh)
    const response = await fetch(local ? '/api/night' : './data/night.json')
    if (!response.ok) throw Error('Kunde inte läsa nattens rapport')
    const data = await response.json()
    cache = local
      ? data
      : {
          reports: [data],
          signals: data.signals,
          schedule: { at: '02:00', enabled: false, providers: '', pr: false },
        }
    if (location.hash !== '#night') return
    paint()
    if (
      cache.active ||
      (cache.reports[0] &&
        !cache.reports[0].finished &&
        Date.now() - Date.parse(cache.reports[0].started) < 3600000)
    )
      refresh = setTimeout(open, 3500)
  }
  function paint() {
    const { schedule, reports, signals, watch } = cache
    const r = reports.find((r) => r.key === selected) ?? reports[0]
    const active = watch || schedule.enabled
    const summary = local
      ? active
        ? 'Varje natt kl. ' + safe((watch || schedule).at) + ' · ' + safe((watch || schedule).zone)
        : 'Lokalt schema avstängt'
      : 'Sparad rapport · visningsläge'
    main.innerHTML = `<div class="topline"><h1>Nattkörning</h1><button id="night-settings" class="primary">${svg('clock')}${local ? 'Schema' : 'Kör lokalt'}</button></div>
      <div class="nightbar"><span>${svg('moon')}${summary}</span>
      ${reports.length ? `<select aria-label="Välj rapport" id="night-pick">${reports.map((x) => `<option value="${safe(x.key)}" ${r === x ? 'selected' : ''}>${stamp(x.started)} · ${status[x.step] ?? 'Pågår'}</option>`).join('')}</select>` : ''}</div>
      ${r ? result(r, ctx) : '<div class="nightevidence"><h2>Inga rapporter ännu</h2><p>Välj schema eller starta ett försök direkt. Resultaten sparas lokalt.</p></div>'}
      <section class="signalbox"><div class="listhead"><h2>Korrigeringar</h2>${local ? '<button id="add-signal">+ Lägg till</button>' : ''}</div>
      <p>${!local ? 'Den här mätningen bygger på offentlig Git-historik. Din dator är inte ansluten.' : signals.total ? count(signals.total) + ' lokala signaler. Två återkommande signaler kan starta ett försök med dina klienter.' : 'Inga lokala signaler ännu. Darwin läser Agent OS körlogg automatiskt vid nästa körning.'}</p>
      ${Object.entries(signals.counts)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `<div class="nightrow">${names[k]}<b>${count(n)}</b></div>`)
        .join('')}
      <div class="nightlinks"><button id="listen">Så fångas korrigeringar</button>${r ? '<button id="night-json">Hämta rapport ↓</button>' : ''}</div></section>`
    $('night-settings').onclick = settings
    if (r) {
      $('night-pick').onchange = (e) => {
        selected = e.target.value
        paint()
      }
      $('night-json').onclick = () => download(r, 'darwin-night')
    }
    $('listen').onclick = () =>
      dialog(
        'Korrigeringar i vardagen',
        `<p>Darwin läser omtag och lärdomar från <code>~/.agent-os/runs.jsonl</code>. För att även känna igen rättelser medan du skriver kan du installera en händelsehanterare i ett utvalt projekt.</p><pre>node darwin.mjs connect ../mitt-projekt</pre><p>Kontrollera och godkänn klienternas nya hooks. Endast kategori och en kod för dubbelräkning sparas lokalt. Inga chattmeddelanden läggs i förslaget.</p><pre>node darwin.mjs connect ../mitt-projekt --remove</pre>`,
      )
    if ($('add-signal'))
      $('add-signal').onclick = () => {
        dialog(
          'Vad behövde du rätta?',
          `<p>Välj den kategori som passar bäst. Bara kategorin registreras.</p><select id="topic" class="border">${Object.entries(
            names,
          )
            .slice(1)
            .map(([key, title]) => `<option value="${key}">${title}</option>`)
            .join(
              '',
            )}</select><button class="primary" id="submit-signal">Spara korrigering</button><p id="night-error" role="status"></p>`,
        )
        $('submit-signal').onclick = () => submit('correct', { topic: $('topic').value })
      }
  }
  async function submit(action, settings) {
    try {
      await post(action, settings)
      $('modal').close()
      if (action === 'night') selected = undefined
      await load()
    } catch (e) {
      if ($('night-error')) $('night-error').textContent = e.message
    }
  }
  function settings() {
    const cfg = cache.schedule
    dialog(
      'Kör under natten',
      `<p>${local ? 'Schemat gäller när den här lokala Darwin-servern körs. Tiden gäller Stockholm.' : 'Kopiera kommandot och kör det i Darwin på datorn där klienterna är inloggade. Låt processen vara igång.'}</p>
    <label class="clientrow">Starttid<input type="time" id="night-time" required value="${safe(cfg.at)}"></label>
    <fieldset><legend>Klienter för instruktionstester</legend>${Object.entries(clients)
      .map(
        ([id, title]) =>
          `<label class="clientrow">${svg(id, 'logo ' + id)}${title}<input type="checkbox" class="night-client" value="${id}" ${cfg.providers.split(',').includes(id) ? 'checked' : ''}></label>`,
      )
      .join('')}</fieldset>
    <label class="clientrow">Skapa verifierade PR-utkast<input type="checkbox" id="night-pr" ${cfg.pr ? 'checked' : ''}></label>
    ${local ? `<label class="clientrow">Aktivera varje natt<input type="checkbox" id="night-enabled" ${cfg.enabled ? 'checked' : ''}></label>` : '<pre id="watch-command"></pre>'}
    <p id="usage"></p><div class="split">${local ? '<button id="once">Kör nu</button>' : ''}<button id="night-save" class="primary">${local ? 'Spara schema' : 'Kopiera kommando'}</button></div><p role="status" id="night-error"></p>`,
    )
    const update = () => {
      const ids = [...document.querySelectorAll('.night-client:checked')].map((e) => e.value)
      const input = {
        enabled: !!$('night-enabled')?.checked,
        at: $('night-time').value,
        pr: $('night-pr').checked,
        providers: ids.join(','),
      }
      const valid = ids.length !== 1 && !!input.at
      $('night-save').disabled = !valid
      if ($('once')) $('once').disabled = !valid || cache.active
      $('usage').textContent =
        ids.length === 1
          ? 'Välj minst två klienter för oberoende prov.'
          : ids.length
            ? 'Högst ' + ids.length * 4 + ' uppgiftsanrop och ett PR-förslag per natt.'
            : 'Bara kodtester, inga modellanrop. Välj minst två klienter för att även pröva instruktioner.'
      if (!local)
        $('watch-command').textContent = valid
          ? 'node darwin.mjs watch ../agent-os --at ' +
            input.at +
            (ids.length ? ' --providers ' + input.providers : '') +
            (input.pr ? ' --pr' : '')
          : ''
      return input
    }
    $('body')
      .querySelectorAll('input')
      .forEach((e) => (e.oninput = update))
    update()
    if (local) $('once').onclick = () => submit('night', update())
    $('night-save').onclick = async () => {
      if (local) return submit('schedule', update())
      try {
        await navigator.clipboard.writeText($('watch-command').textContent)
        $('night-error').textContent = 'Kopierat.'
      } catch {
        $('night-error').textContent = 'Markera och kopiera kommandot ovan.'
      }
    }
  }
  function open() {
    load().catch(() => {
      if (location.hash === '#night')
        main.textContent = 'Rapporten kunde inte läsas. Kontrollera den lokala servern.'
    })
  }
  return open
}
