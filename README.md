# CourtVision NBA

Responsive NBA-Analyseplattform mit Next.js, React und TypeScript.

## Lokal starten

```bash
npm install
npm run dev
```

Die Entwicklungsoberfläche ist unter `http://localhost:5000` erreichbar.

## Demo-Modus

Die App verwendet ausschließlich klar gekennzeichnete, illustrative Daten.
Die angezeigten Matchups sind **kein echter NBA-Spielplan**; Projektionen und
Auswertungswerte sind Beispiele und keine tatsächlichen Prognosen. Es werden
keine Verletzungsmeldungen oder echten Spielergebnisse dargestellt.

## Aufbau für spätere Datenquellen

- `src/lib/nba/types.ts` enthält die Verträge für NBA-Daten und Prognosen.
- `src/lib/nba/demo-adapters.ts` stellt austauschbare Demo-Adapter bereit.
- `src/lib/nba/demo-data.ts` enthält ausschließlich Beispieldaten.
- `src/components/courtvision/` enthält die responsive Dashboard-Oberfläche.

Für einen Live-Betrieb müssen ein verifizierter NBA-Datenanbieter und eine
separate Prognose-Engine ergänzt werden. Bis dahin bleibt die App im Demo-Modus.
