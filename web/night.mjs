const names = {
  discovery: 'Öppet experiment',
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
  awaiting: 'Inväntar agentsvar',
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
function discoveryResult(r, { safe, svg, local }) {
  const p = r.experiment,
    c = r.checks
  const demo = !local && p.seal === '623d33b19cfec18c61a8e8b87548b4c03cb0cf0b7605b9c4eecd9073c07738ba'
  const title = demo ? 'När videolänken tappar halva filnamnet' : p.title
  const summary = demo
    ? 'Ett # i en sökväg fick spelaren att öppna fel fil. Förslaget kodar varje del av sökvägen för sig.'
    : p.hypothesis
  const metric = (n, label) => `<div><b>${n}</b><span>${label}</span></div>`
  const sets = { holdout: 'Dolda fall', train: 'Övningsfall', control: 'Befintligt beteende' }
  const labels = demo
    ? [
        'Numrerad WebM i mapp med mellanslag',
        'Två inspelningar med samma inledning',
        'Mapp med # och fil med bokstavligt %20',
        'Olika klipp med é och #',
        'Vanlig MP4 i videomappen',
        'Mellanslag i mapp och filnamn',
        'Mellanslag och %20 i olika filnamn',
        'Inbäddad skärmbild är oförändrad',
      ]
    : []
  const score = (key) => p.outcomes.filter((item) => item[key]).length
  return `<article class="nightfeature discovery"><i class="crescent" aria-hidden="true"></i>
  <div><span class="nighttag">${svg('branch')} ${safe(r.target)} · ${safe(r.base.slice(0, 7))}</span>
  <h2>${safe(title)}</h2><p>${safe(summary)}</p>
  <div class="nightstats">${metric(score('before') + ' → ' + score('after'), 'Rätt av ' + p.outcomes.length + ' fall') + metric(count(p.holdout.after) + '/' + count(p.holdout.total), 'Dolda fall') + metric(count(c.candidate), 'Godkända tester')}</div></div>
  <div class="nightrow"><span class="state ${r.step === 'ready' ? 'passed' : ''}">${svg(r.step === 'ready' ? 'check' : 'clock')} ${status[r.step] ?? 'Verifierar'}</span>${pr(r.url, svg)}</div></article>
  <div class="nightanalysis discoveries"><section>
  <h3>Vad ändrades?</h3>
  <div class="casegrid casehead"><span>Testfall</span><span>Före</span><span>Efter</span></div>
  ${Object.entries(sets)
    .map(
      ([set, name]) =>
        `<details ${set === 'control' ? '' : 'open'}><summary>${name} · ${p.outcomes.filter((t) => t.set === set).length}</summary>${p.outcomes.map((item, i) => (item.set === set ? `<div class="casegrid"><span>${safe(labels[i] ?? item.name)}</span>${['before', 'after'].map((key) => (item[key] ? '<b class="hit">Rätt</b>' : '<b class="miss">Fel</b>')).join('')}</div>` : '')).join('')}</details>`,
    )
    .join('')}
  </section><section><h3>Så prövades hypotesen</h3>
  <p>${demo ? 'En agent byggde tillfälliga HTML-rapporter och jämförde spelarens filadress med den avsedda filen. Den som skrev ändringen fick bara se övningsfallen.' : safe(p.method)}</p>
  <p class="casepath">${p.files.map(safe).join('<br>')}</p>
  <div class="nightrow">Tester före och efter<b>${count(c.baseline)} → ${count(c.candidate)}</b></div>
  <div class="nightrow">Överhoppade per version<b>${count(c.skipped)}</b></div>
  <div class="nightrow">GitHub Validate<b>${r.ci === 'ready' ? 'Godkänd' : (status[r.ci] ?? 'Ej körd')}</b></div>
  <details><summary>Hypotes och granskning</summary><p>${safe(p.hypothesis)}</p><p>${safe(p.falsifier)}</p><p>${safe(p.reason)}</p><code class="casepath">SHA-256 · ${safe(p.seal)}</code></details>
  </section></div>`
}

function result(r, ctx) {
  const { svg, safe } = ctx
  const p = r.experiment
  const c = r.checks
  if (r.job === 'discovery' && c && p) return discoveryResult(r, ctx)
  if (r.step === 'rejected' && r.attempts?.some((a) => a.reason))
    return `<article class="nightevidence"><span class="nighttag">Förkastad · Ingen PR</span><h2>${safe(r.discovery?.title ?? 'Hypotesen höll inte')}</h2><p>${safe(r.attempts.find((a) => a.reason).reason)}</p></article>`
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
          reports: [await (await fetch('./data/discovery.json')).json(), data],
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
      ${reports.length ? `<select aria-label="Välj rapport" id="night-pick">${reports.map((x) => `<option value="${safe(x.key)}" ${r === x ? 'selected' : ''}>${stamp(x.started)} · ${x.job === 'discovery' ? 'Öppet försök · ' : ''}${status[x.step] ?? 'Pågår'}</option>`).join('')}</select>` : ''}</div>
      <button class="newidea" id="new-idea">${svg('plus')}<b>Ny korrigering</b><span>Låt Darwin välja vad som ska testas</span>${svg('arrow')}</button>
      ${r ? result(r, ctx) : '<div class="nightevidence"><h2>Inga rapporter ännu</h2><p>Välj schema eller starta ett försök direkt. Resultaten sparas lokalt.</p></div>'}
      <section class="signalbox"><div class="listhead"><h2>Signaler</h2>${local ? '<button id="add-signal">+ Kategori</button>' : ''}</div>
      ${local ? `<p>Underlag för öppna experiment · ${count(cache.ideas)} st. ${!schedule.providers && !watch ? 'Välj minst två klienter under Schema för att köra dem.' : ''}</p>` : ''}
      <p>${!local ? 'Rapporten visar ett sparat försök i Agent OS. Din dator är inte ansluten.' : signals.total ? count(signals.total) + ' lokala signaler. Två återkommande signaler kan starta ett försök med dina klienter.' : 'Inga kategorier registrerade. Darwin läser Agent OS körlogg automatiskt vid nästa körning.'}</p>
      ${Object.entries(signals.counts)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `<div class="nightrow">${names[k]}<b>${count(n)}</b></div>`)
        .join('')}
      <div class="nightlinks"><button id="listen">Så fångas korrigeringar</button>${r ? '<button id="night-json">Hämta rapport ↓</button>' : ''}</div></section>`
    $('night-settings').onclick = settings
    $('new-idea').onclick = () => {
      dialog(
        'Vad vill du rätta?',
        `<p>Beskriv vad som gick fel och vad du ville uppnå. Darwin väljer filer och utformar ett eget prov.</p>
        <p>Texten får delas med agenter och kan påverka ett offentligt förslag. Utelämna privata uppgifter och länkar.</p>
        ${
          local
            ? `<label for="idea-text">Delbar korrigering</label><textarea rows="4" id="idea-text" maxlength="900" placeholder="Jag kunde inte öppna inspelningen i rapporten."></textarea>
        <button id="submit-idea" class="primary">Lägg i kön</button><p role="status" id="night-error"></p>`
            : `<p>I den lokala appen kan du skriva här. I visningsläget kan du använda terminalen i Darwin-mappen.</p><pre>node darwin.mjs idea "Din rättelse här"</pre><p>På GitHub kan sockulags även skriva en kommentar som börjar med <code>/darwin </code> i Agent OS.</p>`
        }`,
      )
      if (local) {
        $('idea-text').focus()
        $('submit-idea').onclick = () => {
          const brief = $('idea-text').value.trim().replace(/\s+/g, ' ')
          if (brief.length < 10) return ($('night-error').textContent = 'Skriv minst tio tecken.')
          submit('idea', { brief })
        }
      }
    }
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
        `<p>Darwin läser omtag och lärdomar från <code>~/.agent-os/runs.jsonl</code>. För att även känna igen rättelser medan du skriver kan du installera en händelsehanterare i ett utvalt projekt.</p><pre>node darwin.mjs connect ../mitt-projekt</pre><p>Kontrollera och godkänn klienternas nya hooks. Darwin sparar kategori och kodade ord lokalt. Agenterna ser matchande offentliga filer. Inga chattmeddelanden läggs i förslaget.</p><pre>node darwin.mjs connect ../mitt-projekt --remove</pre>`,
      )
    if ($('add-signal'))
      $('add-signal').onclick = () => {
        dialog(
          'Vad behövde du rätta?',
          `<p>Välj den kategori som passar bäst. Bara kategorin registreras.</p><select id="topic" class="border">${Object.entries(
            names,
          )
            .slice(2)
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
      if ($('night-error'))
        $('night-error').textContent =
          action === 'idea'
            ? 'Kunde inte spara. Kontrollera att texten saknar länkar och känsliga uppgifter och att ingen körning pågår.'
            : e.message
    }
  }
  function settings() {
    const cfg = cache.schedule
    dialog(
      'Kör under natten',
      `<p>${local ? 'Schemat gäller när den här lokala Darwin-servern körs. Tiden gäller Stockholm.' : 'Kopiera kommandot och kör det i Darwin på datorn där klienterna är inloggade. Låt processen vara igång.'}</p>
    <label class="clientrow">Starttid<input type="time" id="night-time" required value="${safe(cfg.at)}"></label>
    <fieldset><legend>Klienter för nya experiment</legend>${Object.entries(clients)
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
            : 'Bara kodtester, inga modellanrop. Välj minst två klienter för att skapa egna experiment.'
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
