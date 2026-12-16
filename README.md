# Darwin

Darwin kör historiska uppgifter från Agent OS med Codex, Claude Code och Gemini CLI, kontrollerar agenternas förslag mot Git-historiken och kan öppna ett verifierat PR-utkast mot `agent/beta-skeleton`.

![Darwins översikt visar de två nya testerna i PR 68](docs/darwin.png)

## Låt Darwin arbeta på natten

Darwin 0.4 låter fyra agenter ta fram och pröva egna experiment i hela Agent OS. En agent föreslår en hypotes. En annan skriver ett mätprogram innan någon ändrar koden. Den som föreslår ändringen får bara se övningsfallen. En separat granskare kan stoppa förslaget även när alla tester är gröna.

I [PR #70](https://github.com/sockulags/agent-os/pull/70) hittade Darwin en trasig videosökväg i HTML-rapporter. Utfallet gick från 4 till 8 rätt på 8 fall, inklusive två dolda. [Spela upp försöket själv](docs/night.md#spela-upp-ett-verkligt-experiment). Den tidigare [PR #69](https://github.com/sockulags/agent-os/pull/69) om påminnelser är mergad i betan.

![Nattens rapport visar vad som förbättrades och vilka kontroller som passerade](docs/night.png)

Kör följande i Darwin-mappen med Node.js 24+ och en fullständig klon av Agent OS i `../agent-os`. Se [installationen](#kör-med-dina-klienter) för inloggningar.

```sh
node darwin.mjs doctor --live
node darwin.mjs serve --repo ../agent-os
```

Öppna [Nattkörning](http://127.0.0.1:4173/#night) och välj **Schema**. Välj tid och minst två inloggade klienter för egna experiment. Använd Bubblewrap på Linux eller förbered Docker med `docker pull node:24-bookworm`. Markera **Skapa verifierade PR-utkast** om Darwin får skapa grenar och utkast på GitHub. Markera **Aktivera varje natt** och spara. Schemat finns kvar efter en omstart. Servern måste vara igång när jobbet ska köras. Det räcker att datorn är vaken och ansluten. Du kan stänga webbläsaren.

Darwin läser automatiskt betans körlogg. För att fånga även direkta rättelser i vardagen kan du lägga till en hook i ett valt arbetsprojekt. Ersätt sökvägen med ditt projekt.

```sh
node darwin.mjs connect ../mitt-projekt
```

Granska klienternas konfigurationsfiler och godkänn hooken i respektive klient. Behåll de lokala sökvägarna utanför versionshanteringen. Kommandot lägger till en lyssnare i `.codex/hooks.json`, `.claude/settings.local.json` och `.gemini/settings.json`. Använd exempelvis `--providers codex,claude` för ett urval. Kör samma kommando med `--remove` för att ta bort lyssnaren före flytt av Darwin. Rättelser matchas lokalt mot offentliga filer. Använd **Ny korrigering** om du vill att agenterna ska få den exakta delbara texten.

Du kan även lägga en delbar rättelse i den lokala kön från terminalen.

```sh
node darwin.mjs idea "När jag öppnar rapporten går det inte att spela upp inspelningen."
```

För en separat molnkörning med `--github` kan sockulags skriva en offentlig kommentar i Agent OS som börjar med `/darwin `. Lokala köer och inloggningar följer inte automatiskt med till molnet.

### Kör utan webbserver

```sh
node darwin.mjs night ../agent-os
node darwin.mjs watch ../agent-os --at 02:00 --zone Europe/Stockholm --providers codex,claude,gemini --pr
```

Första raden kör ett lokalt kodförsök direkt. Den andra startar en process som väntar på varje natt, även när terminalen inte har fokus. Håll processen igång, exempelvis i en användartjänst på din dator. Avsluta med Ctrl+C. Välj antingen webbserverns schema eller `watch`. Jobben delar en spärr per lokalt datum och ett körlås. Om datorn vaknar inom fyra timmar efter vald tid, senast före midnatt, kan försöket fortfarande starta. `night` kan också köras med samma klienter och `--pr` från en egen schemaläggare. Varje manuellt anrop har en egen budget.

[Läs om rättelser, experiment, integritet och PR-kontroller](docs/night.md).

## Kör med dina klienter

Använd Node.js 24+, Git och en fullständig klon av Agent OS. Installera [Codex](https://developers.openai.com/codex/cli/), [Claude Code](https://code.claude.com/docs/en/setup) och [Gemini CLI](https://github.com/google-gemini/gemini-cli) lokalt. För att skapa en PR behöver du också [GitHub CLI](https://cli.github.com/), en Git-identitet och skrivrättigheter till sockulags/agent-os.

```sh
git clone https://github.com/sockulags/darwin.git
cd darwin
git clone --branch agent/beta-skeleton https://github.com/sockulags/agent-os.git ../agent-os

node darwin.mjs doctor
node darwin.mjs doctor --live
node darwin.mjs serve --repo ../agent-os
```

Öppna [Darwin lokalt](http://127.0.0.1:4173) och välj **Ny körning**. Markera en eller flera klienter. Du kan välja **Skapa PR-utkast efter verifiering** för den körningen. Standardvalet sparar en lokal patch. En statisk förhandsvisning kan förbereda ett kommando åt dig. Bara den uttryckligen aktiverade lokala servern kan starta klienterna.

- `doctor` kontrollerar installation och inloggningssätt. `doctor --live` skickar dessutom ett kort provanrop per klient med identifierad session. Det kan förbruka kvot. En hittad session kan ha löpt ut.
- Vid behov använder du `codex login` med ChatGPT, `claude auth login` med ditt Claude-konto och `gemini` med **Login with Google**. Kör `gh auth login` för GitHub. Behåll inloggningarna på datorn. Darwin har inget formulär för lösenord eller nycklar.
- Darwin väljer klienternas egna kontosessioner och skickar inte vidare API-nycklar från skalmiljön. Klienternas egna lokala inställningar, tillägg, eventuella avgifter och organisationens regler gäller fortfarande. Kontrollera att automatiserade anrop är tillåtna och att rätt konto används. Någon licens eller kostnadsfri kvot garanteras inte.

### Samma körning direkt från terminalen

```sh
node darwin.mjs campaign ../agent-os
node darwin.mjs campaign ../agent-os --providers codex,claude,gemini --pr
```

Varje kommando startar en ny körning. Det första skriver bara lokalt. Det andra får pusha en ny gren och skapa ett utkast. Du kan välja en delmängd, exempelvis `--providers gemini`. Två uppgifter per vald klient ger sex uppgiftsanrop med standardvalet. Ett fel i en vald klient stoppar körningen. Resultat, förslag och kontrollsummor sparas i en ny mapp under `.darwin/`. Använd `--out KATALOG` för en egen destination.

### Vad som verifieras

Kommandot `campaign` automatiserar regressionstester för två historiska fel i funktionen `userDecision`. Det första gällde en begäran om översättning som kunde avsluta arbetet. Det andra gällde ett artigt avbrott och en mening som även innehöll en ny uppgift. Stöd för andra feltyper kräver nya uppgiftsbeskrivningar och kontroller i [history.mjs](src/agents/history.mjs).

1. Darwin hämtar aktuell beta från det fasta GitHub-projektet och verifierar föräldrarna till rättningarna i [#61](https://github.com/sockulags/agent-os/pull/61) och [#62](https://github.com/sockulags/agent-os/pull/62). I ett temporärt arbetsutrymme får varje klient den historiska funktionen och en avgränsad uppgift.
2. Varje svar måste innehålla två korta textsträngar som följer uppgiftens regler. Darwin kör dem som data mot föräldern, rättningen och beta. Alla valda klienter måste återskapa felet och klara båda kontrollerna på rättningen och beta. Kortast godkända par väljs per uppgift. Vid lika längd avgör klientordningen.
3. Darwin bygger tester ur en fast mall och kör hela betans skripttestsvit före och efter. Två språkkommandon tas sedan tillfälligt bort ett i taget under verifieringen. De befintliga testerna i filen ska fortfarande vara gröna och det nya ska bli rött för just den mutationen. Ändringarna återställs. Bara den förväntade testfilen får ändras.
4. Kontraktskontroll, diffkontroll och jämförelse med betans aktuella commit krävs före publicering. Darwin skapar bara en ny `agent/`-gren och ett utkast. Granska GitHubs kontroller på exakt PR-commit före merge. Darwin mergar aldrig själv.

Med `--pr` väljer Darwin det första lediga språkparet. Finns redan en motsvarande gren eller test på betan provar Darwin nästa par med svenska och engelska ombytta. `--reverse` väljer det andra paret direkt. Om båda är upptagna stoppas PR-körningen före modellanrop. Utan `--pr` går ett öppet förslag att mäta på nytt mot betan.

Kör bara med betrodda kloner, klienter och lokala inställningar. Darwin kör betans tester som vanliga processer på din dator, inklusive Git. Nya temporära arbetskataloger och filtrerade miljövariabler är inget fullständigt sandlådeskydd. Resultaten innehåller agenternas text och en PR gör de valda exemplen offentliga. Skicka inga hemligheter. Håll den lokala servern på 127.0.0.1.

## Reproducera den första körningen

[PR #68](https://github.com/sockulags/agent-os/pull/68) bygger på fyra separata agentsvar sparade från Codex i chatten. 162 tester passerade på basen `30b0ce5` och 164 med förslaget. Båda mutationerna missades av de 22 befintliga testerna i den berörda filen. [Rapporten](web/data/campaign.json) visar varje observation. [Den andra körningen](web/data/reverse.json) använde två nya agenter på samma bas. De här mätningarna jämför inte leverantörernas modeller.

```sh
node darwin.mjs campaign ../agent-os --answers examples/history
```

Detta använder sparade svar och aktuell beta. Efter att motsvarande tester mergats stoppar Darwin en upprepning. Varje undermapp innehåller en fil per uppgift, `example.json` och `interrupt.json`. Sparade svar kan aldrig blandas med liveklienter i en körning.

## Utforska utan inloggning

```sh
npm test
npm start
```

Öppna [Darwin](http://127.0.0.1:4173). Dessa exempel behöver inga npm-paket, API-nycklar eller externa tjänster. Filer du importerar ligger kvar tills du laddar om fliken.

- **[Historik](http://127.0.0.1:4173/#history)** visar de sparade svaren, agenternas föreslagna indata, besluten på tre kodversioner och de nya testerna.
- **[Delad Git-rot](http://127.0.0.1:4173/#experiment)** visar 60 testfall från två versioner av Agent OS. Välj en stapel för att läsa loggen. Sök på `two early prompts` och växla mellan original och testpatch.
- **[Kontextval](http://127.0.0.1:4173/#context)** finns i menyn vid rubriken. Prova filnamnsvikt 4 och sedan 2. Följ vilket förslag som ger en ny miss och vilket som går vidare. Du kör en liten deterministisk filväljare med tre övningsfall och två separata kontrollfall.
- **[Blindgranskning](http://127.0.0.1:4173/#blind)** innehåller två försök med fyra agenter vardera. Bedöm sammanfattningarna innan du visar granskarens poäng för de fullständiga svaren.

## Jämför egna ändringar

```sh
node darwin.mjs run examples/context/plan.json
node darwin.mjs search examples/context/plan.json
```

Kommandot skriver sökvägen till en ny runs.json under .darwin. Välj **Importera** i webben eller kör `node darwin.mjs inspect SÖKVÄG`. Ett slutfört försök kan innehålla underkända fall. Processens slutkod gäller om mätningen kunde slutföras.

Kopiera [planen](examples/context/plan.json) och [drivrutinen](examples/context/driver.mjs) för att pröva egen kod. Ange ett unikt namn, indata och förväntat JSON-värde per fall. Drivrutinen är ett lokalt Node-program som läser ett objekt med `input`, `settings` och `round` från standard in och skriver ett JSON-värde på standard ut. Den kan anropa en egen agent eller utvärdera kod utan en modell. Darwin jämför resultatet med det förväntade värdet i föräldraprocessen. Ogiltig JSON, timeout eller krasch avbryter mätningen.

**Kör bara betrodda drivrutiner.** Varje anrop har en ny arbetskatalog men ärver dina behörigheter och miljövariabler. Verktyget tillhandahåller ingen säkerhetssandbox. En egen drivrutin kan använda betald kvot. Felmeddelanden kan innehålla både förväntade och faktiska data. Granska resultat innan du delar dem.

### Sökning och beslut

`run` jämför baseline och candidate på övningsfallen. `search` prövar ett fält i taget ur mutations. Varje generation behåller den ändring som har flest stabila vinster utan nya fel eller varierande utfall. Vid lika resultat vinner den första i planens ordning. Endast tidigare oprövade inställningar övervägs. Sökningen slutar vid ett stillastående resultat eller vid maxTrials.

Originalet och den valda kombinationen möts sedan på fallen med `split: "holdout"`. Dessa påverkar aldrig urvalet i samma sökning. När du har använt dem för att förbättra planen behöver du nya fall för en oberoende kontroll. Förslagen tillämpas aldrig automatiskt.

Med `--rounds N` väljer du antal omgångar och med `--out KATALOG` en ny målkatalog. Tre omgångar är standard. Kostnadstaket för en sökning är två gånger antalet omgångar gånger summan av maxTrials gånger antal övningsfall och antal kontrollfall. Exemplet gör högst 102 lokala anrop.

| Beslut | Regel |
| --- | --- |
| reject | B missar minst en gång på ett fall där A alltid lyckades. |
| inconclusive | Annan variation, färre än två omgångar eller en skenbar vinst med identiska inställningar. |
| review | Minst en stabil förbättring utan någon av spärrarna ovan. |
| no-gain | Inga stabila förbättringar. |

En stabil förbättring betyder underkänt i varje A och godkänt i varje B. Utfallet räknas en gång per fall. AB och BA växlar mellan omgångar. Saknade fall, oväntade fall och dubbletter i en fryst lista stoppar jämförelsen. För äldre resultat utan separat lista används första körningen som referens. Då går det inte att upptäcka fall som saknas i alla körningar.

## Kör ett eget blindförsök

1. Kopiera [studien](examples/blind/study.json), välj två instruktioner och skriv fem kriterier innan agenterna startar.
2. Kör `node darwin.mjs prepare examples/blind/study.json .darwin/notes`. Det skapar fyra slumpmässigt namngivna kataloger under work. Två får varje instruktion.
3. Ge varje agent bara innehållet i sin katalog och samma uppmaning, exempelvis ”Följ instructions.md och lös uppgiften i task.md. Skriv endast answer.md.” Använd nya konversationer. Anteckna modell och inställningar separat. Håll private.json borta från agenterna.
4. Kör `node darwin.mjs collect .darwin/notes`. Saknade svar eller ändrade instruktioner stoppar insamlingen. Endast review.json ska nå den fristående granskaren. Kontrollera att texterna själva inte röjer versionen.
5. Be granskaren spara ett JSON-objekt i scores.json. Varje nyckel ska vara ett svars-id från review.json och varje värde fem heltal i kriteriernas ordning, exempelvis `[1, 0, 1, 1, 0]`.
6. Kör `node darwin.mjs unblind .darwin/notes scores.json` och importera .darwin/notes/blind.json i webben. Den här filen innehåller hela svar och avslöjar versionerna. Använd enbart review.json för blind bedömning.

Du väljer själv agenterna. Dessa steg startar inga externa klienter och skyddar inte andra filer mot en agent som får åtkomst till hela datorn.

## Återskapa experiment 001

```sh
git clone --branch agent/beta-skeleton https://github.com/sockulags/agent-os.git ../agent-os
node darwin.mjs replay ../agent-os --rounds 3
node darwin.mjs replay ../agent-os --seed-patch --rounds 2
```

Git-historiken måste innehålla båda revisionerna. Darwin läser verifierade Git-objekt till temporära kataloger och ändrar inga filer i klonen. Kör helst med en temporär sökväg utan mellanslag på grund av betans URL-tolkning. Historisk replay är provad på Linux. Den ingår inte i den vanliga testsuiten.

[Läs försöksprotokollet](docs/evidence.md) för omfattning, begränsningar och kopplingen till [Agent OS PR #67](https://github.com/sockulags/agent-os/pull/67).

[Typsnitt och ikoner](docs/attribution.md)
