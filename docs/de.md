# Quartz Solar

Die Produktion deiner Solarmodule, alle 15 Minuten für die nächsten 48 Stunden
vorhergesagt, um die Waschmaschine, den Warmwasserspeicher oder die Poolpumpe
laufen zu lassen, wenn die Sonne da ist.

Die Prognose stammt von
[Quartz Solar](https://github.com/openclimatefix/open-source-quartz-solar-forecast),
der Open-Source-Solarprognose von
[Open Climate Fix](https://openclimatefix.org), einer **gemeinnützigen**
Organisation: ein Machine-Learning-Modell, trainiert mit etwa 25.000
Solaranlagen und gespeist mit der Wettervorhersage von Open-Meteo. Die
öffentliche API ist kostenlos und braucht weder Konto noch Schlüssel. Alles kommt
**ohne Gewähr**: eine Prognose, keine Messung, und ein kostenloser Dienst, der
sich ändern oder eingestellt werden kann.

Ohne die Hardware entwickelt: Rückmeldungen willkommen. Nicht mit Open Climate
Fix verbunden.

## Überblick

- Ein Gerät pro Anlage, **Quartz-Solarprognose**: die prognostizierte Leistung
  jetzt, die Energie von heute, vom Rest des Tages und von morgen, die
  Spitzenleistung von heute und ihre Uhrzeit.
- Ein Dashboard-Widget: die Prognosekurve von heute (oder heute und morgen)
  aller deiner Anlagen zusammen, mit den Energien und der Spitze.
- Ein Szenen-Auslöser: die prognostizierte Produktion übersteigt eine Schwelle
  für mindestens eine gewählte Zeit.
- Eine Szenen-Aktion: die sonnigsten Stunden innerhalb einer gewählten Zeit
  finden.

Die Geräte haben dieselben Funktionen wie die Forecast.Solar-Integration: Füge
beide hinzu, um die zwei Prognosen zu vergleichen.

## Voraussetzungen

- Gladys Assistant 5.2.0 oder neuer.
- Ein Haus mit Standort in Gladys (**Einstellungen > Zuhause**).
- Internetzugang vom Gladys-Rechner.

## Installation

1. Gehe in Gladys zu **Integrationen → Von GitHub installieren**.
2. Gib die Adresse des Repositorys ein:
   `https://github.com/guim31/gladys-quartz-solar`.
3. Erlaube den Zugriff auf den Standort der Häuser: Die Prognose braucht ihn.

## Konfiguration

Bis zu drei Anlagen, eine pro Modulgruppe mit gleicher Neigung und Ausrichtung
(ein Ost-West-Dach sind zwei Anlagen):

- **Spitzenleistung (kWp)**: die Summe der Module, `3,5` oder `3.5`. Leer: Die
  Anlage ist abgeschaltet.
- **Neigung (°)**: 0 = flach, 90 = senkrecht. Standard 35.
- **Ausrichtung (°)**: die Richtung, in die die Module zeigen, ab Norden: 90 =
  Osten, 180 = Süden, 270 = Westen.
- **Haus**: wo die Module sind. Leer: das erste Haus mit Standort.

**Sprache der Funktionsnamen**: wird beim Hinzufügen eines Geräts verwendet; die
Namen ändern sich danach nicht mehr.

Füge danach die Geräte über den Tab **Entdecken** hinzu.

## Das Prognosegerät

| Funktion                         | Einheit | Bedeutung                                                |
| -------------------------------- | ------- | -------------------------------------------------------- |
| Prognoseleistung jetzt           | W       | Die prognostizierte Leistung der laufenden Viertelstunde |
| Prognose Energie heute           | kWh     | Der ganze Tag, von Mitternacht bis Mitternacht           |
| Prognose Energie restlicher Tag  | kWh     | Von jetzt bis Mitternacht                                |
| Prognose Energie morgen          | kWh     | Der ganze morgige Tag                                    |
| Prognose Spitzenleistung heute   | W       | Die stärkste Viertelstunde von heute                     |
| Uhrzeit der Prognosespitze heute | Text    | Deren Uhrzeit (`10:15`), Gladys-Uhr; `-` ohne Sonne      |

Das Gerät ist schreibgeschützt. Seine Werte folgen der Uhr von Gladys: „heute“
beginnt um Mitternacht Ortszeit.

## Dashboard-Widget

**Solarprognose**: die prognostizierte Leistung von heute (oder heute und
morgen) als Kurve in kW, die Spitze markiert, mit Kacheln für jetzt, heute, den
Rest des Tages und morgen, dann die Uhrzeit der Spitze und des letzten Abrufs.
Einstellungen: die angezeigte Kurve und ob Kacheln und Statuszeilen erscheinen.
Das Widget addiert alle Anlagen.

## Szenen-Auslöser

### Die prognostizierte Solarproduktion übersteigt eine Schwelle

Alle Anlagen zusammen. Löst aus, wenn eine Viertelstunde beginnt, in der die
prognostizierte Leistung die **Schwelle** (250 W bis 5 kW) erreicht und
mindestens die gewählte **Zeit** (15 Minuten bis 3 Stunden) darüber bleibt:
genug, um eine Waschmaschine mit Sonne laufen zu lassen. Danach still bis zum
Ende dieser Phase, auch wenn eine neuere Prognose sie verlängert: einmal pro
sonniger Phase. Eine einzelne Viertelstunde unter der Schwelle zwischen zwei
darüber beendet die Phase nicht. Startet Gladys mehr als 10 Minuten nach Beginn
einer Viertelstunde, löst diese nichts aus, die nächste schon.

Variablen: die prognostizierte Leistung jetzt (W), das Ende der Phase (`HH:MM`),
ihre Dauer in Minuten und ihre Energie (kWh).

## Szenen-Aktion

### Die sonnigsten prognostizierten Stunden finden

Der Block der gewählten **Dauer** (30 Minuten bis 6 Stunden), ab jetzt
innerhalb der gewählten **Zeit** (6 bis 36 Stunden), in dem alle Anlagen
zusammen am meisten produzieren sollen. Ausgaben: ob er jetzt beginnt, sein
Startdatum und seine Startzeit, sein Ende, seine Energie (kWh), seine mittlere
Leistung (W) und die Minuten bis zum Beginn. Schlägt fehl (rot), wenn in dieser
Zeit keine Sonne vorhergesagt ist.

## Szenen-Beispiele

- _Mit Sonne waschen_: Auslöser „Produktion über 1,5 kW für mindestens 2
  Stunden“, Aktion: die Steckdose der Waschmaschine einschalten.
- _Den Geschirrspüler planen_: jeden Morgen um 8:00 „die sonnigsten 2 Stunden
  in den nächsten 12 Stunden finden“, dann bis zur zurückgegebenen Startzeit
  warten und die Steckdose einschalten.

## Aktualisierung und API-Nutzung

- Eine Anfrage pro Anlage und Stunde, die erste des Tages ab Mitternacht
  (Ortszeit), damit der Tag vollständig ist; vergangene Viertelstunden behalten
  die für sie erstellte Prognose.
- Die Prognose wird im Volume der Integration gespeichert: Ein Neustart verliert
  den Tag nicht und fragt nicht sofort erneut.
- Die gesendeten Koordinaten sind die des Hauses, **auf 0,01° (etwa 1 km)
  gerundet**.
- Nach einem Fehler: neuer Versuch nach 5, 10, 20, 40, dann 60 Minuten; die
  letzte Prognose bleibt in Gebrauch. Der Status wird nach 3 Stunden ohne
  Antwort rot.
- **Prognose jetzt lesen** (Seite der Integration) liest alle Anlagen sofort
  (höchstens alle 10 Minuten).

## Fehlerbehebung

- _„Kein Standort“_: Lege die Position des Hauses unter **Einstellungen > Zuhause**
  fest oder wähle ein Haus, das eine hat.
- _„Eine Spitzenleistung ist nicht lesbar“_: Schreib sie in kWp, nur mit
  Ziffern, `3,5` oder `3.5`.
- _Die Quartz-Solar-API antwortet nicht_: Der Dienst ist kostenlos und wird von
  einer gemeinnützigen Organisation betrieben; die letzte Prognose bleibt in
  Gebrauch. `LOG_LEVEL=debug` zeigt jede Anfrage.

## Einschränkungen

- Eine Prognose ohne Gewähr, von einem Modell, das vor allem mit britischen
  Anlagen trainiert wurde: Vergleiche sie ein paar Tage mit deinem
  Wechselrichter.
- Schatten, Schnee, ein abregelnder Wechselrichter und Batteriespeicher werden
  nicht modelliert.
- Keine Länderbeschränkung, aber die Qualität außerhalb Europas ist nicht
  dokumentiert.
- Die Szenenfilter vergleichen nur Gleichheiten: Schwellen und Dauern sind feste
  Listen.
