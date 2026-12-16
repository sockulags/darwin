# Nattkörningar

## Vad Darwin lär sig

Darwin räknar återkommande fel och prioriterar nästa mätning. Modellerna finjusteras inte. En rättelse behöver passa en av de avgränsade försökstyperna. En enstaka preferens ändrar aldrig Agent OS direkt.

| Källa | Vad som räknas |
| --- | --- |
| Agent OS | `~/.agent-os/runs.jsonl` eller `AGENT_OS_BETA_LOG`. En revision med en tydlig rättelse i orsaken eller ett registrerat besök i verktyget för lärdomar. Ett verktygsbesök är en svag signal. |
| Valfria projekthookar | Codex och Claude Code skickar `UserPromptSubmit`. Gemini skickar `BeforeAgent`. Darwin söker efter svenska och engelska rättelser, till exempel ”Nej, du missade att verifiera …”. Agent- och verktygsmeddelanden sorteras bort när de är märkta. |
| Manuell | En post per klick i Nattkörning eller `node darwin.mjs correct verification`. |
| `--github` | De 100 senaste radkommentarerna i sockulags/agent-os. Bara kommentarer från sockulags om filer i betaområdet som börjar med `/darwin ` eller känns igen som rättelser. Kräver GitHub CLI. |

Samma kategori räknas en gång per session i hooken, per körning i loggen och per kommentar på GitHub. Källorna räknas separat. En korrigering som finns i flera källor kan därför räknas flera gånger. Klassificeringen är en lokal heuristik. Andra formuleringar kan missas. Okända ämnen syns som övriga och ger ingen automatisk ändring.

Darwin sparar kategori, källa och en SHA-256-kod för att undvika dubbletter. Rättelsens text, projektets namn och råa sessions-id sparas inte i Darwins signallogg. Agent OS och klienterna bestämmer själva vad deras egna loggar innehåller. Ingen bred genomsökning av chattar utförs. Privata exempel följer inte med i GitHub-utkast. En PR kan indirekt visa vilket problemområde som prioriterats.

## Vad som får ändras

- **Påminnelser** är ett automatiskt kodförsök på den aktuella betan. Darwin jämför ordlistorna för registrerade beslut och påminnelser. Bara ord ur den befintliga grammatiken kan läggas till i påminnelsen. Enstaka ord och kombinationer tävlar på ett övningsurval. Vinnaren måste även förbättra en separat uppsättning frågor, en historisk jämförelse från #62 och de oberoende exemplen. Inga nya missar tillåts. Ett nytt test av hooken måste först bli rött på oförändrad beta. När den aktuella testfilen finns eller ordlistorna redan stämmer hoppar Darwin över försöket.
- **Instruktioner** provas vid minst två registrerade signaler i samma kategori. `verification` väljer verifiering, `lesson` återkommande misstag, `scope` uppdragsgränser och `regression` reproduktion av fel. `acceptance`, `closure` och `scope` påverkar även prioriteringen av påminnelser. Varje instruktionsförsök gäller en fördefinierad omformulering i en enda verktygsfil i betan. Koden och uppgifterna finns i [policy.mjs](../src/night/policy.mjs).
- **Klienterna** får den offentliga instruktionen och sex syntetiska beslutsuppgifter utan facit. Varje klient bedömer original och förslag i ordningen ABBA. Uppgifterna visas i omvänd ordning i andra paret. Svaren måste vara giltiga listor med heltal. Darwin räknar poängen separat och kör aldrig modellgenererad kod. Alla valda klienter ska ge stabila svar, förbättras och klara samtliga fall på förslaget. Resultatet visar vilka handlingar klienterna valde i dessa övningar. Det säger inte hur många verkliga projekt som lyckas.
- **Budget** är högst ett instruktionsförsök, fyra uppgiftsanrop per klient och ett PR-utkast per körning. Det ger högst tolv uppgiftsanrop. Diagnostik och klienternas eventuella interna omförsök tillkommer. Inga egna API-nycklar behövs. Licensvillkor och kvoter gäller. En redan prövad, förkastad variant väntar på ny källkod, ny klientuppsättning eller nästa par signaler. Ett öppet, stängt eller mergat förslag för samma källfilsversion återanvänds aldrig som en ny PR.

## Granskning och drift

En verifierare arbetar på ett separat Git-worktree. Betans befintliga skripttester ska gå igenom före och efter. Darwin kör dessutom betans kontraktskontroll, projektets validator och diffkontroll. Ändringar begränsas till kandidatens tillåtna filer. Efter commit jämförs hela diffens kontrollsumma med den som verifierades. Källgrenen måste vara ny och basen ska fortfarande vara `agent/beta-skeleton` i sockulags/agent-os.

`--pr` skapar ett utkast efter lokala tester. GitHub kan då starta Validate. Först när kontrollen lyckats på samma PR-commit, basen fortfarande stämmer och GitHub bedömer grenen som möjlig att merga visas **Klar för granskning**. Darwin väntar i högst fem minuter på kontrollen. Ett äldre resultat är en ögonblicksbild. En ny körning kan kontrollera en tidigare PR igen. Vid fel efter push lämnas grenen kvar för granskning. Inget mergas eller publiceras som en release.

Schemat och mätningarna sparas i `~/.darwin/agent-os/`, eller under `DARWIN_HOME/agent-os/`. Varje försök har en egen `reports/<id>/report.json`. Ett verifierat förslag får även `candidate.patch`. Den lokala webben visar de senaste tolv körningarna. Stoppa schemat innan du flyttar eller raderar data. För att börja om med tom signalhistorik behöver du också välja en ny Agent OS-logg eller rotera den gamla. Darwin ändrar aldrig den loggen.

Använd en betrodd klon och en dator där klienterna får arbeta obevakat. Starta inte två olika scheman för samma konto. Git-kontroller och separata mappar är inget fullständigt sandlådeskydd. Webben lyssnar på 127.0.0.1. En statisk förhandsvisning kan förbereda kommandon och visa sparade rapporter men saknar åtkomst till dina filer och inloggningar.
