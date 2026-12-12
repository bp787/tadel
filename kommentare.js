'use strict';

/* ---------- Kommentare an Terminen, von Hand archivieren, „nicht erbracht“ ----------
   Kommentare hängen am Termin (Feld `kommentare`): Telefonate, E-Mails, Gespräche,
   Ersatztermine oder Sonstiges. Sie werden sofort gespeichert, unabhängig vom Termin-Fenster.
   `archiviert: true` legt einen Termin von Hand ins Archiv, auch wenn ein Haken fehlt. */

const KOMMENTAR_ARTEN = [
  { key: 'telefonat', name: 'Telefonat', icon: '📞' },
  { key: 'mail', name: 'E-Mail', icon: '✉️' },
  { key: 'gespraech', name: 'Gespräch', icon: '🗣️' },
  { key: 'ersatz', name: 'Ersatztermin', icon: '🔁' },
  { key: 'sonstiges', name: 'Sonstiges', icon: '💬' },
];
const kommentarArt = (key) => KOMMENTAR_ARTEN.find((a) => a.key === key) || KOMMENTAR_ARTEN[KOMMENTAR_ARTEN.length - 1];

// Was ist bei diesem Termin nicht geleistet worden? Erst fällig, wenn der Termin vorbei ist oder im Archiv liegt.
// Vorbei = Ende der Reflexionsstunde (Datum + „bis“, sonst „von“) ist erreicht; ab dann rotes ✗ bis zum Haken
function reflexionVorbei(t) {
  const heute = heuteIso();
  if (t.datum !== heute) return t.datum < heute;
  const ende = t.bis || t.von;
  if (!ende) return false;
  const j = new Date();
  const jetzt = `${String(j.getHours()).padStart(2, '0')}:${String(j.getMinutes()).padStart(2, '0')}`;
  return jetzt >= ende;
}

function nichtErbracht(t) {
  const faellig = reflexionVorbei(t) || erledigt(t);
  if (!faellig) return [];
  const fehlt = [];
  if (!t.erschienen) fehlt.push('nicht erschienen');
  if (!t.unterschrieben) fehlt.push('Unterschrift fehlt');
  return fehlt;
}

async function aendereTermin(id, aenderung) {
  const alt = termine.find((x) => x.id === id);
  if (!alt) return null;
  const neu = { ...alt, ...aenderung(alt) };
  await speichere(neu);
  termine = termine.map((x) => (x.id === id ? neu : x));
  return neu;
}

// Von Hand ins Archiv bzw. zurück nach „Aktuell“
async function setzeArchiv(id, an) {
  const neu = await aendereTermin(id, () => ({ archiviert: an }));
  if (!neu) return;
  zeichne();
  if (an) {
    zeigeToast(`${neu.name} liegt jetzt im Archiv.`, () => setzeArchiv(id, false));
  } else if (erledigt(neu)) {
    zeigeToast(`${neu.name} bleibt im Archiv, weil beide Haken gesetzt sind.`);
  } else {
    zeigeToast(`${neu.name} ist wieder in der aktuellen Liste.`);
  }
}

// Kommentarbereich für einen Termin: Liste (neueste oben) und Eingabe. Zeichnet sich nach jeder Änderung selbst neu.
function kommentarBereich(id, { eingeklappt = false, nachAenderung = null } = {}) {
  const box = el('div', { class: 'kommentare' });
  let offen = !eingeklappt;

  function male() {
    const t = termine.find((x) => x.id === id);
    box.replaceChildren();
    if (!t) return;
    const liste = [...(t.kommentare || [])].sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || (b.erstellt || '').localeCompare(a.erstellt || ''));
    for (const k of liste) {
      const art = kommentarArt(k.art);
      box.append(el('div', { class: 'kommentar' },
        el('div', { class: 'kommentar-kopf' },
          el('span', { class: 'kommentar-art' }, `${art.icon} ${art.name}`),
          k.datum ? el('span', { class: 'kommentar-datum' }, datumKurz(k.datum)) : null,
          el('button', {
            type: 'button',
            class: 'kommentar-weg',
            'aria-label': 'Kommentar löschen',
            title: 'Löschen',
            onclick: async () => {
              if (!(await frage(`Diesen Kommentar löschen? „${k.text.slice(0, 60)}${k.text.length > 60 ? '…' : ''}“`, { ja: 'Löschen', gefahr: true }))) return;
              await aendereTermin(id, (alt) => ({ kommentare: (alt.kommentare || []).filter((x) => x.id !== k.id) }));
              male();
              zeichne();
              if (nachAenderung) nachAenderung();
            },
          }, '×')),
        el('p', { class: 'kommentar-text' }, k.text)));
    }

    if (!offen) {
      box.append(el('button', { type: 'button', class: 'btn btn-klein', onclick: () => { offen = true; male(); box.querySelector('textarea')?.focus(); } }, '＋ Kommentar'));
      return;
    }
    const artWahl = el('select', { class: 'kommentar-wahl', 'aria-label': 'Art des Kommentars' },
      ...KOMMENTAR_ARTEN.map((a) => el('option', { value: a.key }, `${a.icon} ${a.name}`)));
    const datum = el('input', { type: 'date', class: 'kommentar-tag', 'aria-label': 'Datum', value: heuteIso() });
    const text = el('textarea', { rows: '2', placeholder: 'z. B. Mutter angerufen, Ersatztermin Do 7:30 vereinbart', 'aria-label': 'Kommentar' });
    // Enter (ohne Umschalt) fügt hinzu und schickt nicht das Termin-Formular ab
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); hinzu(); } });
    async function hinzu() {
      const inhalt = text.value.trim();
      if (!inhalt) { text.focus(); return; }
      const neu = { id: neueId(), art: artWahl.value, datum: datum.value || heuteIso(), text: inhalt, erstellt: new Date().toISOString() };
      await aendereTermin(id, (alt) => ({ kommentare: [...(alt.kommentare || []), neu] }));
      offen = !eingeklappt;
      male();
      zeichne();
      if (nachAenderung) nachAenderung();
    }
    box.append(el('div', { class: 'kommentar-neu' },
      el('div', { class: 'kommentar-zeile' }, artWahl, datum),
      text,
      el('div', { class: 'kommentar-zeile' },
        el('button', { type: 'button', class: 'btn btn-klein btn-primary', onclick: hinzu }, 'Kommentar hinzufügen'),
        eingeklappt ? el('button', { type: 'button', class: 'btn btn-klein', onclick: () => { offen = false; male(); } }, 'Abbrechen') : null)));
  }

  male();
  return box;
}

// Gesamtübersicht oben in der Schülerübersicht: alle Termine, aktuelle UND archivierte,
// mit Zahlen und einer Tabelle; nicht Erbrachtes ist rot markiert
function schuelerZusammenfassung(seine) {
  const abschnitt = el("section", { class: "sch-abschnitt" }, el("h3", {}, "Gesamtübersicht (aktuell und Archiv)"));
  const n = seine.length;
  const imArchiv = seine.filter((t) => erledigt(t)).length;
  const kommentare = seine.reduce((s, t) => s + (t.kommentare?.length || 0), 0);
  const nichtErschienen = seine.filter((t) => nichtErbracht(t).includes("nicht erschienen")).length;
  const ohneUnterschrift = seine.filter((t) => nichtErbracht(t).includes("Unterschrift fehlt")).length;
  abschnitt.append(el("div", { class: "zf-zahlen" },
    el("span", { class: "zf-zahl" }, el("strong", {}, String(n)), " Tadel"),
    el("span", { class: "zf-zahl" }, el("strong", {}, String(n - imArchiv)), " aktuell · ", el("strong", {}, String(imArchiv)), " im Archiv"),
    el("span", { class: "zf-zahl" + (nichtErschienen ? " zf-fehlt" : "") }, el("strong", {}, seine.filter((t) => t.erschienen).length + "/" + n), " erschienen"),
    el("span", { class: "zf-zahl" + (ohneUnterschrift ? " zf-fehlt" : "") }, el("strong", {}, seine.filter((t) => t.unterschrieben).length + "/" + n), " unterschrieben"),
    kommentare ? el("span", { class: "zf-zahl" }, el("strong", {}, String(kommentare)), kommentare === 1 ? " Kommentar" : " Kommentare") : null,
  ));

  if (nichtErschienen || ohneUnterschrift) {
    const teile = [];
    if (nichtErschienen) teile.push(nichtErschienen + "× nicht erschienen");
    if (ohneUnterschrift) teile.push(ohneUnterschrift + "× Unterschrift fehlt");
    abschnitt.append(el("p", { class: "zf-titel" }, "Nicht erbracht: " + teile.join(", ")));
  } else if (seine.some((t) => reflexionVorbei(t) || erledigt(t))) {
    abschnitt.append(el("p", { class: "zf-ok" }, "✓ Alles erbracht"));
  }

  // Ein Feld: ✓ erledigt, ✗ nicht erbracht (rot), „offen“ = Termin noch nicht vorbei
  const feld = (t, an, fehltText) => {
    if (an) return el("td", { class: "zf-ja" }, "✓");
    if (nichtErbracht(t).includes(fehltText)) return el("td", { class: "zf-nein" }, "✗");
    return el("td", { class: "zf-offen" }, "offen");
  };
  const zeilen = [...seine].sort((a, b) => a.datum.localeCompare(b.datum)).flatMap((t) => [el("tr", { class: nichtErbracht(t).length ? "zf-zeile-fehlt" : "" },
    el("td", { class: "zf-datum" },
      el("button", {
        type: "button",
        class: "name-link",
        title: "Termin öffnen",
        onclick: () => { dlgSchueler.close(); oeffneDialog(t); },
      }, datumKurz(t.datum)),
      t.tadelDatum ? el("small", {}, "Tadel " + datumKurz(t.tadelDatum)) : null),
    feld(t, t.erschienen, "nicht erschienen"),
    feld(t, t.unterschrieben, "Unterschrift fehlt"),
    el("td", { class: "zf-stand" }, erledigt(t) ? (t.archiviert ? "📦 Archiv" : "Archiv") : "Aktuell"),
  ), kommentarZeile(t)].filter(Boolean));
  abschnitt.append(el("div", { class: "zf-tabelle-box" }, el("table", { class: "zf-tabelle" },
    el("thead", {}, el("tr", {},
      el("th", {}, "Termin"),
      el("th", { title: "erschienen" }, "Da"),
      el("th", { title: "unterschrieben" }, "Unt."),
      el("th", {}, "Stand"))),
    el("tbody", {}, ...zeilen))));
  abschnitt.append(el("p", { class: "hinweis" }, "Da = erschienen, Unt. = unterschrieben · ✗ = nicht erbracht · „offen“ = Reflexionsstunde noch nicht vorbei, danach ✗ bis zum Haken · 📦 = von Hand archiviert. Darunter stehen die Kommentare zum Termin. Ein Tipp aufs Datum öffnet den Termin."));
  return abschnitt;
}

// Kommentare eines Termins als eigene Zeile unter dem Termin in der Gesamtübersicht (älteste oben)
function kommentarZeile(t) {
  const liste = [...(t.kommentare || [])].sort((a, b) => (a.datum || "").localeCompare(b.datum || "") || (a.erstellt || "").localeCompare(b.erstellt || ""));
  if (!liste.length) return null;
  return el("tr", { class: "zf-kommentare" + (nichtErbracht(t).length ? " zf-zeile-fehlt" : "") },
    el("td", { colspan: "4" }, ...liste.map((k) => {
      const art = kommentarArt(k.art);
      return el("div", { class: "zf-kommentar" },
        el("span", { class: "zf-k-kopf" }, art.icon + " " + art.name + (k.datum ? " · " + datumKurz(k.datum) : "") + ": "),
        k.text);
    })));
}
