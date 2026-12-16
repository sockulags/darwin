# Darwin

Vilka ändringar hjälper en agent? Darwin jämför två versioner på samma uppgifter, visar nya fel även när totalsiffran stiger och låter en oberoende granskare bedöma svar utan versionsnamn.

![Darwin visar ändrade och varierande utfall för 60 fall i Agent OS](docs/darwin.png)

## Kör lokalt

Du behöver Node.js 24 eller senare. Inga npm-paket, API-nycklar eller externa tjänster behövs för exemplen.

```sh
git clone https://github.com/sockulags/darwin.git
cd darwin
npm test
npm start
```

Öppna [Darwin](http://127.0.0.1:4173). Alla experiment i webbappen fungerar i webbläsaren. Filer du importerar ligger kvar tills du laddar om fliken.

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
