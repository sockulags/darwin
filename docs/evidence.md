# Försöksprotokoll

## Delad Git-rot

I [Agent OS PR #66](https://github.com/sockulags/agent-os/pull/66) ändrades hur flera sessioner delar en Git-rot. Darwin jämför tre skript i första föräldern 039ebb60 och i merge-commit b3fc9235. Filerna i src/fixtures.json låser underlaget. Samma tester körs på båda sidor. 48 befintliga fall och fyra nya från PR:en kompletteras med åtta närbesläktade variationer av ett scenario i src/probes.fixture. Kommandona använder lokala Git-repon med simulerade host-händelser. Ingen modell kördes i detta försök.

| Antal godkända av 60 | Omgång 1 | Omgång 2 | Omgång 3 |
| --- | ---: | ---: | ---: |
| Före | 50 | 51 | 50 |
| Efter | 58 | 58 | 58 |
| Före med testpatch | 52 | 52 | |
| Efter med testpatch | 60 | 60 | |

Åtta fall förbättrades konsekvent. Fyra av dem rör två läsare som börjar före en skribent. I de andra fyra egna fallen börjar skribenten först och båda versionerna lyckas. Den här sviten är vald med kännedom om ändringen. 60 fall säger inget om frekvenser i drift.

I två tester öppnar sessionen ett worktree så snart efter första committen att Git kan ge dem samma tidsstämpel i hela sekunder. Agent OS räknar committen till sessionen. En separat kontroll på de båda fallen gav 1 av 12 godkända med aktuell Git-tid och 12 av 12 med GIT_COMMITTER_DATE satt till 2001-01-01. Testpatchen flyttar första committen i dessa två fall en timme bakåt. Regeln för verkliga samtidiga ändringar är oförändrad.

[Original](../web/data/original.json), [med testpatch](../web/data/patch.json) och [tidskontroll](../web/data/clock.json) innehåller 360, 240 respektive 24 observationer. Temporära katalognamn har normaliserats. En ofullständig provkörning med två saknade verktygsdokument ingår inte. Tidskontrollen arkiveras separat från replay.

## Blindgranskning av benchmark-checklist.md

Två fristående uppgifter på syntetiska data, två separata agenter per version och uppgift. Agenterna fick samma lokala filer inom uppgiften med olika instruktionstext. De fick varken kriterierna eller information om den andra versionen. En ny granskare per uppgift fick de fyra sluttexterna under neutrala namn. Granskaren satte 0 eller 1 poäng per förutbestämt kriterium. Alla agenter använde samma modellfamilj. Ingen annan leverantör har jämförts.

| Underlag | Ursprunglig text | Ändrad text |
| --- | ---: | ---: |
| North och South | 4 + 3 | 4 + 4 |
| R7 och R8 | 2 + 3 | 5 + 5 |

Alla åtta svar avrådde korrekt från släpp. I första försöket beskrev den ändrade varianten fler kompletta utfall men båda svaren föreslog breda omkörningar. En preliminär poängsättning gjordes medan två svar fortfarande bearbetades. En ny granskare bedömde samtliga färdiga svar och gav samma totalsiffror. Endast slutbedömningen används.

Den andra varianten skiljer på att reparera saknat underlag och att verifiera en framtida ändring. Båda svaren med den föreslog att hämta just den saknade observationen eller upprepa den enskilda körningen. Vissa kriterier kräver ett uttalat resonemang även om en läsare kan utläsa samma information ur en tabell. Rubrikerna och uppgifterna skiljer sig mellan försöken. Dra inga slutsatser av poängskillnaden mellan två olika uppgifter. Två svar per arm räcker bara som underlag för vidare provning.

[Bedömningsdata](../web/data/blind.json) innehåller sammanfattningar, kriterier, poäng och SHA-256 för originaltexterna. Originaltexterna ingår inte i det publika repot. Statistik och sammanfattningar kan granskas i webbläsaren. Versionsnycklarna finns i datan och är bara dolda i gränssnittet.
