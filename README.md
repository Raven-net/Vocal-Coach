# VocalCoach — Sing- & Pitch-Trainer (Handy-App / PWA)

Eine mobile Web-App (PWA) im Yousician-Stil zum Einüben von Gesang zu mehrspurigen MIDI-Dateien — bereits fertig eingerichtet für **„Underneath the Tree (C-Dur Familien-Band)“** inkl. aller 7 Spuren, Akkorde, 14 Abschnitte und synchronisiertem Liedtext.

## Funktionen

- **Yousician-Pitch-Highway**: Zeigt die kommenden Gesangstöne als Balken auf einer Tonhöhen-Skala. Wenn der gesungene Ton über das Handymikrofon stimmt, färbt sich der Balken live **grün** (inkl. Richtungspfeilen ▲/▼ bei Abweichung und Pitch-Kurve).
- **7-Spur Band-Mixer**: Jede MIDI-Spur (**Gesang/Melodie**, **Klavier RH**, **Klavier LH**, **Gitarre 1**, **Gitarre 2**, **E-Bass**, **Schlagzeug**) lässt sich einzeln ein-/ausschalten, solo schalten und in der Lautstärke regeln — plus Schnell-Presets (*Alle + Gesang*, *Karaoke*, *Nur Klavier*, *Nur Melodie*).
- **Liedtext zuschaltbar**: Synchronisierte Karaoke-Zeile mit Wort-Fortschritt und Vorschau auf die nächste Zeile + Silben direkt an den Notenbalken.
- **Übe-Werkzeuge**: Tempo-Regler (50–115 %, z. B. 70–80 % zum Start), 14 anspringbare Song-Abschnitte, Abschnitts-Loop (🔁), 4-Schlag-Einzähler, Metronom, Toleranz-Stufen (*Leicht / Normal / Profi*), *Lautsprecher*- vs. *Kopfhörer*-Modus und Transponieren.
- **Weitere Lieder**: Über **„Meine Lieder“** lassen sich jederzeit weitere `.mid`-Dateien (und optional `.lrc`-Liedtexte) direkt auf dem Handy importieren und dauerhaft speichern.

## Auf dem Handy nutzen

> **Wichtig für das Handymikrofon:** Handy-Browser (Safari auf iPhone & Chrome auf Android) erlauben den Mikrofon-Zugriff nur über **HTTPS** (oder `localhost`).

### Option 1: Direkt im heimischen WLAN (sofort vom PC)

```bash
cd vocal-coach-app
npm run dev:https
```

1. Terminal zeigt eine Netzwerk-Adresse wie `https://192.168.x.x:5173`.
2. Diese Adresse auf dem Handy im Browser öffnen (die einmalige Warnung wegen des lokalen Zertifikats mit *„Erweitert → Weiter“* bestätigen).
3. **Tipp:** Im Browser auf **„Zum Home-Bildschirm hinzufügen“** tippen — dann startet die App im Vollbild wie eine echte Handy-App!

### Option 2: Dauerhaft ohne PC (kostenlos als PWA)

Den gebauten Ordner `vocal-coach-app/dist` (erstellt mit `npm run build`) einfach z. B. per Drag & Drop auf **Netlify Drop**, **Cloudflare Pages**, **Vercel** oder **GitHub Pages** hochladen. Dort hat die App automatisch ein echtes HTTPS-Zertifikat und funktioniert nach dem Hinzufügen zum Home-Bildschirm sogar **offline**!

## Entwicklungs-Befehle

```bash
npm install        # Abhängigkeiten installieren
npm run dev        # Lokal im Browser testen (http://localhost:5173)
npm run dev:https  # Mit HTTPS für Handys im selben WLAN
npm run build      # Produktions-Build erstellen (dist/)
npm test           # Automatisierte Tests (MIDI-Parser, YIN-Pitch, Scoring)
```
