# Nattkörningar

## Hur en korrigering blir ett experiment

Darwin kan bilda en ny hypotes utan en färdig experimentmall. Den hämtar `agent/beta-skeleton` på nytt och söker i Agent OS, inklusive CLI, båda pluginpaketen, arbetsflöden, verktyg, betan och dokumentationen. Alla mätningar gäller den hämtade committen. Inga modellvikter ändras.

| Källa | Vad agenterna kan se |
| --- | --- |
| **Ny korrigering** i den lokala appen eller `node darwin.mjs idea` från standard input | Den delbara texten. Ett enda underlag räcker. Skriv en rad med 10–900 tecken och utelämna länkar, kunddata och hemligheter. Enkel filtrering kan missa känslig information. |
| Projekthookar via `connect` | Codex och Claude Code skickar `UserPromptSubmit`, Gemini skickar `BeforeAgent`. Vid en identifierad rättelse får agenterna relevanta avsnitt ur det offentliga repot. |
| `~/.agent-os/runs.jsonl` eller `AGENT_OS_BETA_LOG` | En revision med en tydlig rättelse i orsaken ger samma typ av matchning. Ett loggat besök i verktyget för lärdomar ger endast en kategorisignal. |
| `--github` | Darwin läser de 100 senast uppdaterade radkommentarerna och 100 senast uppdaterade ärende- och PR-kommentarerna. Endast sockulags räknas. En kommentar som börjar med `/darwin ` lämnar en delbar text. Övriga identifierade rättelser matchas lokalt. |

Vid automatisk insamling känner Darwin igen svenska och engelska rättelser, exempelvis ”Kunde inte se…” och ”You missed…”. Den räknar en kategori per session och använder en lokal nyckel för att jämföra upp till 45 kodade ord per rättelse med ord i publika filer. Råa chattmeddelanden, projektsökvägar och sessions-id följer inte med. Matchningen kan missa en formulering eller välja fel område, särskilt när ett svenskt ord saknas i det engelska repot. En utebliven träff leder till att försöket avstår. Modellens val av ämne och offentliga utdrag kan avslöja vilken del av Agent OS du arbetat med. Skydda `match.key` och `ideas.jsonl` tillsammans. Delbara rättelser sparas i klartext. Klienternas och Agent OS egna loggar hanteras separat.

### Fyra roller

1. **Utforskaren** får rättelsen eller lokalt valda offentliga utdrag och en lista över textfiler. Den väljer högst sex filer och anger en hypotes och vad som skulle motbevisa den.
2. **Testförfattaren** skriver ett nytt Node-program och 3–20 fall med förväntade observationer. Utfallet får vara ett tal, en text eller ett booleskt värde. Program och förväntningar låses före ändringen. Betan måste ge ett stabilt fel i både övningsfall och dolda fall. Alla kontroller måste fungera från början.
3. **Utvecklaren** ser hypotesen, underlaget i repot och endast övningsfallen med resultat. Den föreslår små exakta ersättningar. Darwin mäter två gånger per version och kör sedan originalet en gång till. Alla fall måste lyckas på förslaget och omkörningarna ska vara identiska.
4. **Granskaren** ser även provprogrammet, mätvärden och diff. Den kan förkasta en förbättring trots full poäng, exempelvis om ett dolt fall upprepar en övning. Så stoppades ett första försök med en otydlig genväg till betans installationsguide.

Ett nytt underlag går före omförsök. Vid ett underkänt experiment kan nästa försök använda motiveringen för att bilda en annan hypotes. Efter två underkännanden för samma korrigering och bascommit väntar Darwin på ny kod eller en ny rättelse. Ett ämne som redan gett en PR ska inte få ännu en PR för samma text. Ett försök som avstår före en hypotes eller saknar tillräckligt underlag läggs åt sidan på den basen.

### Körning och isolering

Använd Node 24, Git och en betrodd klon. På Linux används `/usr/bin/bwrap` med användarnamnrymder och `prlimit`. På andra plattformar eller när Bubblewrap saknas används Docker med Linux-containrar. Hämta då först `docker pull node:24-bookworm`. Sätt `DARWIN_ISOLATION=docker` för att välja Docker även på Linux. En trasig isolering stoppar försöket. Inget genererat prov körs direkt i värdsystemet.

Prov och tester får separata processer utan nätverk, hemligheter eller arbetskopians Git-metadata. De kan läsa en kopia av spårade filer och skriva temporärt under `/tmp`. Tid, utdata och resurser är begränsade. Kör på en separat utvecklingsmaskin om det behövs. Isolering och oberoende granskning kan inte bevisa att en föreslagen ändring är säker eller korrekt i produktion.

Utforskaren läser vanliga textfiler upp till 500 kB. Darwin ändrar befintliga filer genom högst 16 ersättningar inom totalt 24 000 tecken. Tester, arbetsflöden under `.github`, manifest för paket, inställningar för agenter, centrala kontroller och utfasad kod är skyddade. En pluginfärdighet ska få en motsvarande dokumentationsändring. Se [urvalsreglerna](../src/discovery/protocol.mjs). Ändringar av skyddade filer och nya beroenden kräver separat arbete.

Med `--providers codex,claude,gemini` går de fyra rollerna i turordning till separata anrop via dina lokala klienter. Minst två olika klienter behövs. Kontrollera sessionerna med `node darwin.mjs doctor --live`. Varje klient använder sina befintliga rättigheter och kvoter.

En agentvärd kan i stället köra `node darwin.mjs night ../agent-os --github --pr --exchange MAPP`. Använd en ny privat mapp per försök. Vid status `awaiting` och slutkod 2 får en ny agent bara filen efter `REQUEST` och skriver sitt JSON-svar till `ANSWER`. Kör om samma kommando för nästa roll, högst fyra svar. Låt varje agent se enbart sitt underlag. Värden ansvarar för att separera agenterna. Ändrad fråga, inläst svar, rättelse eller bas stoppar återupptagandet. Utan klienter eller agentvärd kan bara de äldre kodproven köras.

### Spela upp ett verkligt experiment

[PR #70](https://github.com/sockulags/agent-os/pull/70) löser ett problem med lokala videofiler i HTML-rapporten. Ett `#` i en sökväg kunde få spelaren att välja fel fil. Den delbara försöksfrågan var en tolkning av en kommentar om en osynlig interaktiv vy. Det går inte att avgöra om videofelet orsakade den ursprungliga upplevelsen.

```sh
git -C ../agent-os fetch origin refs/pull/70/head
node darwin.mjs repeat ../agent-os web/data/discovery.json examples/discovery/video.json
```

Darwin kontrollerar provets SHA-256, bas, förälder och diff, mäter på båda committarna och jämför med rapporten. Detta upprepar det avgränsade experimentet. Det skapar ingen PR och startar inga modellsessioner. [Mätvärdena](../examples/discovery/observations.json) visar 4 av 8 rätt före och 8 av 8 efter. Fyra ordinarie tester hoppades över i båda versionerna eftersom de krävde webbläsare, Python eller Lizard. GitHub Validate kontrollerade PR-committen separat.

## Befintliga specialfall

- **Påminnelser** är ett automatiskt kodförsök på den aktuella betan. Darwin jämför ordlistorna för registrerade beslut och påminnelser. Bara ord ur den befintliga grammatiken kan läggas till i påminnelsen. Enstaka ord och kombinationer tävlar på ett övningsurval. Vinnaren måste även förbättra en separat uppsättning frågor, en historisk jämförelse från #62 och de oberoende exemplen. Inga nya missar tillåts. Ett nytt test av hooken måste först bli rött på oförändrad beta. När den aktuella testfilen finns eller ordlistorna redan stämmer hoppar Darwin över försöket.
- **Instruktioner** provas vid minst två registrerade signaler i samma kategori. `verification` väljer verifiering, `lesson` återkommande misstag, `scope` uppdragsgränser och `regression` reproduktion av fel. `acceptance`, `closure` och `scope` påverkar även prioriteringen av påminnelser. Varje instruktionsförsök gäller en fördefinierad omformulering i en enda verktygsfil i betan. Koden och uppgifterna finns i [policy.mjs](../src/night/policy.mjs).
- **Klienterna** får den offentliga instruktionen och sex syntetiska beslutsuppgifter utan facit. Varje klient bedömer original och förslag i ordningen ABBA. Uppgifterna visas i omvänd ordning i andra paret. Svaren måste vara giltiga listor med heltal. Dessa instruktionsförsök använder bara klienternas val av svar. Alla valda klienter ska ge stabila svar, förbättras och klara samtliga fall på förslaget. Resultatet visar vilka handlingar klienterna valde i dessa övningar. Det säger inte hur många verkliga projekt som lyckas.
- **Budget** för specialfallen är högst ett instruktionsförsök, fyra uppgiftsanrop per klient och ett PR-utkast per körning. Det ger högst tolv uppgiftsanrop. Diagnostik och klienternas eventuella interna omförsök tillkommer. Inga egna API-nycklar behövs. Licensvillkor och kvoter gäller. En redan prövad, förkastad variant väntar på ny källkod, ny klientuppsättning eller nästa par signaler. Ett öppet, stängt eller mergat förslag för samma källfilsversion återanvänds aldrig som en ny PR.

## Granskning och drift

En verifierare arbetar på ett separat Git-worktree. I öppna experiment körs samtliga spårade `*.test.mjs` före och efter, med samma antal godkända prov och samma överhoppade fall. Darwin kör dessutom betans kontraktskontroll, projektets validator och diffkontroll. Ändringar begränsas till kandidatens tillåtna filer. Efter commit jämförs hela diffens kontrollsumma med den som verifierades. Källgrenen måste vara ny och basen ska fortfarande vara `agent/beta-skeleton` i sockulags/agent-os.

`--pr` skapar ett utkast efter lokala tester. GitHub kan då starta Validate. Först när kontrollen lyckats på samma PR-commit, basen fortfarande stämmer och GitHub bedömer grenen som möjlig att merga visas **Klar för granskning**. Darwin väntar i högst fem minuter på kontrollen. Ett äldre resultat är en ögonblicksbild. En ny körning kan kontrollera en tidigare PR igen. Vid fel efter push lämnas grenen kvar för granskning. Inget mergas eller publiceras som en release.

Schemat och mätningarna sparas i `~/.darwin/agent-os/`, eller under `DARWIN_HOME/agent-os/`. Varje försök har en egen `reports/<id>/report.json`. Öppna experiment sparar `experiment.json`. Vid godkänd verifiering sparas också `verification.json` och `candidate.patch`. Den lokala webben visar de senaste tolv körningarna. Stoppa schemat innan du flyttar eller raderar data. För att börja om med tom signalhistorik behöver du också välja en ny Agent OS-logg eller rotera den gamla. Darwin ändrar aldrig den loggen.

Använd en betrodd klon och en dator där klienterna får arbeta obevakat. Starta inte två olika scheman för samma konto. Git-kontroller och separata mappar är inget fullständigt sandlådeskydd. Webben lyssnar på 127.0.0.1. En statisk förhandsvisning kan förbereda kommandon och visa sparade rapporter men saknar åtkomst till dina filer och inloggningar.
