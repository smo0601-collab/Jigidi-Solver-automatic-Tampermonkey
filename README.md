# Jigidi Auto Solver (Tampermonkey)

Experimentelles Userscript, das ein [Jigidi](https://www.jigidi.com)-Puzzle automatisch löst: Es liest aus Jigidis eigenen Zeichenaufrufen, welches Teil wo liegt, und zieht jedes Teil per simulierter Maus an seine richtige Position.

> **Status: experimentell.** Version 2.0 ist gegen eine nachgebaute Spielseite getestet (siehe [Tests](#tests)) und lief auch auf Jigidi selbst erfolgreich. Jigidi kann sein Verhalten jederzeit ändern, dann muss das Script angepasst werden.

## Installation

1. Einen Userscript-Manager installieren, z. B. [Tampermonkey](https://www.tampermonkey.net/) (getestet mit Firefox).
2. Das Script installieren: [`jigidi-auto-solver.user.js`](https://raw.githubusercontent.com/smo0601-collab/Jigidi-Solver-automatic-Tampermonkey/main/jigidi-auto-solver.user.js) öffnen, Tampermonkey bietet die Installation an. Fertige Versionen stehen unter [Releases](../../releases).
3. Bei Jigidi **einloggen** (nur dann speichert Jigidi den Fortschritt) und den **Zen Mode** aktivieren, siehe [Hinweise](#hinweise).
4. Andere Jigidi-Scripts (z. B. den *Jigidi Bingo Solver*) für die Seite **deaktivieren**. Beide verändern dieselben Zeichenfunktionen und stören sich gegenseitig.

## Benutzung

1. Ein Puzzle bei Jigidi öffnen und warten, bis es gestartet ist.
2. Im Seitenpanel auf **Auto-Solve** klicken. Die Seite wird nicht neu geladen.
3. **Stop** oder Esc hält an, ein weiterer Klick auf **Auto-Solve** macht an derselben Stelle weiter.

Während des Laufs ist die eigene Maus über dem Puzzle gesperrt, damit sie kein Teil mitreißt. Liegt der Tab im Hintergrund, pausiert das Script.

**Tempo:** `auto` (Standard) wird bei Erfolg schneller und nach Fehlgriffen langsamer. `turbo` darf noch schneller werden, `vorsichtig` bleibt immer langsam.

**Protokoll (optional):** Unter „Protokoll“ im Panel aufklappbar. Gespeichert wird nur auf Wunsch: einmalig mit **Speichern (.txt)** oder per Häkchen automatisch nach jedem Lauf. Voreingestellt ist aus.

## So funktioniert es

- Das Script liest `putImageData` und `drawImage` mit (`@grant none`, `document-start`). Die Reihenfolge der Teilebilder entspricht der Position in der Lösung, die Transformation beim Zeichnen verrät die Lage jedes Teils.
- Verbundene Teile werden zu **Blöcken** zusammengefasst. Aus ihren Abständen misst das Script das genaue Raster, getrennt nach Breite und Höhe.
- Es zieht immer einen Block, der direkt an den Hauptblock grenzt, und richtet ihn am Nachbarteil aus. So summieren sich keine Rundungsfehler, und jeder Block braucht nur einen Zug.
- Nach jedem Zug zeigt die Bewegung, welche Teile wirklich zusammenhängen. Fehlgriffe werden erkannt und korrigiert.
- Am Ende steht eine **Rüttelprobe**: Der Hauptblock wird ein Stück bewegt. Was nicht mitkommt, hängt nicht fest und wird neu gezogen.

## Bekannte Grenzen

- Funktioniert nur, solange Jigidi die Teile per Canvas 2D und `putImageData` erzeugt.
- Gedrehte Teile werden nicht unterstützt.
- Das fertige Puzzle muss auf den sichtbaren Bereich passen, sonst vorher herauszoomen.

## Tests

`test/mock.html` ist ein vereinfachter Nachbau der Spielseite (kein Jigidi-Code). Mit installiertem [Playwright](https://playwright.dev):

```
node test/run.mjs           # feste Fälle, u. a. 588 Teile
node test/zufall.mjs 60     # zufällige Puzzles
node test/interaktion.mjs   # Stoppen, Fortsetzen, Mausstörung
node test/protokoll.mjs     # Protokoll nur auf Wunsch
```

Die Tests zeigen, dass die Logik stimmt. Ob sich Jigidi genauso verhält wie der Nachbau, zeigen sie nicht.

## Diagnose-Scripts

Unter [`tools/`](tools) liegen drei kleine Scripts, die nichts verändern und nur messen, wie Jigidi zeichnet und welche Eingaben es annimmt. Sie sind hilfreich, wenn das Script nach einer Jigidi-Änderung nicht mehr funktioniert. Immer nur eines davon aktivieren und alle anderen Jigidi-Scripts ausschalten.

| Script | Zeigt |
| --- | --- |
| `diagnose-1-aufrufe.user.js` | Anzahl der Zeichenaufrufe, Kontexttypen, Worker, WebGL |
| `diagnose-2-zeichenaufrufe.user.js` | Jeden einzelnen `putImageData`- und `drawImage`-Aufruf |
| `diagnose-3-eingabe.user.js` | Welche Eingabe-Handler Jigidi anmeldet, wie echte Eingaben ankommen |

## Hinweise

- **Fairness:** Automatisches Lösen verfälscht Bestenlisten. Aktiviere in deinen Jigidi-Einstellungen den [Zen Mode](https://www.jigidi.com/a/zen-mode/), dann erscheint keine Zeit in den Ranglisten.
- **Risiko:** Jigidi kann automatisierte Zugriffe erkennen und Konten sperren. Nutzung auf eigene Gefahr, ohne Gewähr.
- Gedacht für den eigenen Gebrauch, etwa bei Puzzles, die man sonst kaum lösen kann (z. B. einfarbige Bilder). Das Script ist nicht mit Jigidi verbunden oder von Jigidi unterstützt.

## Danksagung

Die Grundidee, Jigidis `putImageData` zu überschreiben, stammt aus den Userscripts von [Dan Q](https://danq.me) und dem [Jigidi Bingo Solver](https://github.com/f-o/Jigidi-Bingo-Solver) von f-o (MIT-Lizenz). Dieses Script ist eine eigene Neuentwicklung mit anderem Ansatz (automatisches Ziehen statt Hilfsanzeige).

## Lizenz

[MIT](LICENSE)
