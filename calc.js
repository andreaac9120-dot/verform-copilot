// CALCOLATRICE – interfaccia. I calcoli sono tutti in calcolo.js. Salvataggio in IndexedDB (archivio "conf").
(() => {
  const VERSIONE = "0.2 di prova";
  const $ = s => document.querySelector(s), K = window.Calcolo;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const it = (x, d) => x === null || x === undefined ? "—" : x.toFixed(d).replace(".", ",");
  const val = x => x === null || x === undefined ? "" : String(x).replace(".", ",");
  const soloCifre = s => String(s || "").replace(/\D/g, "");
  const fmtNev = n => { const d = soloCifre(n); return d.length === 12 ? `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 8)} ${d.slice(8, 11)}-${d.slice(11)}` : d || "NEV mancante"; };
  const ICONA = { ok: "✅", warn: "⚠️", info: "ℹ️", ko: "❌" };
  const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const nuovoTreno = () => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), numero: "", data: oggi(), freno: null, grado: null, indice: null, gdp: null, percProgrammata: null, prestMax: null, lungMax: null, catLinea: "", locomotive: [], carri: [] });

  let S = { attivo: null, treni: [] }, R = { carri: {}, loco: {} }, norme = null, ris = null, dbOk = true;
  const T = () => S.treni.find(t => t.id === S.attivo);

  // ---------- Salvataggio ----------
  let coda = Promise.resolve();
  function salva() {
    const s = JSON.parse(JSON.stringify(S)), r = JSON.parse(JSON.stringify(R));
    coda = coda.then(() => Promise.all([DB.setConf("calcolatrice", s), DB.setConf("calcRubrica", r)])).then(() => { dbOk = true; $("#noDb").hidden = true; }).catch(() => { dbOk = false; $("#noDb").hidden = false; });
  }
  let toastT; function toast(t) { const e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 2800); }
  function chiudi() { $("#sheet").hidden = $("#scrim").hidden = true; modifica = null; }

  // ---------- Campi ----------
  const campo = (n, et, v, o = {}) => `<label class="${o.largo ? "largo" : ""}">${et}<input name="${n}" value="${esc(v)}" ${o.testo ? `type="${o.tipo || "text"}"` : 'type="text" inputmode="decimal" data-num'} ${o.intero ? 'data-int inputmode="numeric"' : ""} ${o.extra || ""}></label>`;
  const scelta = (n, et, v, op, o = {}) => `<label class="${o.largo ? "largo" : ""}">${et}<select name="${n}">${op.map(([k, t]) => `<option value="${esc(k)}"${String(v ?? "") === String(k) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  // Legge un modulo: numeri con virgola o punto; segna in rosso quelli non validi.
  function leggi(form) {
    const o = {}; let errore = null;
    for (const el of form.querySelectorAll("[name]")) {
      if (el.type === "checkbox") { o[el.name] = el.checked; continue; }
      if (el.dataset.num === undefined) { o[el.name] = el.value.trim(); continue; }
      const x = K.numero(el.value), max = Number(el.dataset.max || Infinity);
      const male = Number.isNaN(x) || (x !== null && ((el.dataset.int !== undefined && !Number.isInteger(x)) || x > max));
      el.classList.toggle("err", male); el.setAttribute("aria-invalid", male);
      if (male) { errore = errore || el; o[el.name] = null; } else o[el.name] = x;
    }
    return { o, errore };
  }

  // ---------- Disegno ----------
  function disegnaTreno() {
    const t = T(), rom = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
    $("#selTreno").innerHTML = S.treni.map(x => `<option value="${esc(x.id)}"${x.id === t.id ? " selected" : ""}>${esc(x.numero || "Senza numero")} · ${esc(x.data.split("-").reverse().join("/"))}</option>`).join("");
    $("#fTreno").innerHTML =
      campo("numero", "Numero treno", t.numero, { testo: 1 }) + campo("data", "Data", t.data, { testo: 1, tipo: "date" }) +
      scelta("freno", "Treno impostato in", t.freno, [["", "Scegli"], ["P", "P (viagg.)"], ["G", "G (merci)"]]) +
      campo("percProgrammata", "% frenata programmata", val(t.percProgrammata), { extra: 'data-max="250"' }) +
      scelta("grado", "Grado di frenatura", t.grado, [["", "Non indicato"], ...rom.map((r, i) => [i + 1, r])]) +
      scelta("indice", "Indice sussidiario", t.indice, [["", "Nessuno"], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => [i, i])]) +
      campo("gdp", "Grado di prestazione (1-31)", val(t.gdp), { intero: 1, extra: 'data-max="31"' }) +
      scelta("catLinea", "Categoria di linea", t.catLinea, [["", "Non indicata"], ...["A", "B1", "B2", "C2", "C3", "C4", "D2", "D3", "D4"].map(c => [c, c])]) +
      campo("prestMax", "Prestazione utilizzabile (t)", val(t.prestMax)) + campo("lungMax", "Lunghezza massima (m)", val(t.lungMax)) +
      `<p class="note largo">Grado e indice: inserisci i più severi del percorso. Il grado di frenatura è diverso dal grado di prestazione.</p>`;
  }
  const FR = { P: "P", G: "G", isolato: "ISOLATO" };
  function disegnaListe() {
    const t = T(), rc = ris.completo ? ris.carri : [];
    $("#nCarri").textContent = t.carri.length ? `(${t.carri.length})` : "";
    $("#loco").innerHTML = t.locomotive.map((l, i) => `<button class="item" type="button" data-loco="${i}"><span><b class="nev">${esc(l.sigla || "Senza sigla")}</b><small>${l.stato === "attiva" ? "Attiva" : "Trainante sé stessa"} · ${l.posizione === "coda" ? "in coda" : "in testa"} · ${it(l.massa, 1)} t · massa fren. ${it(l.mf, 1)} t</small></span><span class="tag ${l.freno === "isolato" ? "red" : "si"}">${FR[l.freno] || "?"}</span></button>`).join("") || `<div class="empty">Aggiungi almeno la locomotiva attiva.</div>`;
    $("#carri").innerHTML = t.carri.map((c, i) => {
      const male = !K.nevValido(c.nev), r = rc[i];
      return `<div class="carro"><button class="item" type="button" data-carro="${i}"><span><span class="pos">Pos. ${i + 1}${c.netto === 0 ? " · vuoto" : ""}</span><b class="nev${male ? " e-ko" : ""}">${esc(fmtNev(c.nev))}</b><small>${r ? `lordo ${it(r.lordo, 3)} t · massa fren. ${it(r.mf, 3)} t · ${r.catM18 || "oltre cat."}` : `tara ${it(c.tara, 3)} · netto ${it(c.netto, 3)} · massa fren. ${it(c.mf, 3)}`}</small></span><span class="tag ${c.freno === "isolato" ? "red" : "si"}">${FR[c.freno] || "?"}</span></button>
        <div class="sposta"><button type="button" data-su="${i}" aria-label="Sposta su il carro ${i + 1}"${i ? "" : " disabled"}>↑</button><button type="button" data-giu="${i}" aria-label="Sposta giù il carro ${i + 1}"${i < t.carri.length - 1 ? "" : " disabled"}>↓</button></div></div>`;
    }).join("") || `<div class="empty">Aggiungi i carri nell'ordine del treno, partendo dalla testa.</div>`;
  }
  function disegnaRisultato() {
    const n = l => ris.controlli.filter(c => c.liv === l).length;
    if (!ris.completo) {
      $("#ris").innerHTML = `<div class="empty"><b>Calcolo non completo.</b> Mancano:<ul>${ris.manca.slice(0, 8).map(m => `<li>${esc(m)}</li>`).join("")}</ul>${ris.manca.length > 8 ? `e altri ${ris.manca.length - 8} dati` : ""}</div>`;
    } else {
      const x = ris.tot, k = (e, v, s) => `<div><span>${e}</span><b>${v}</b>${s ? `<small>${s}</small>` : ""}</div>`;
      $("#ris").innerHTML = `<div class="esito ${n("ko") ? "e-ko" : "e-warn"}">${n("ko") ? `❌ ${n("ko")} irregolarità da risolvere` : "Nessuna irregolarità nei controlli eseguiti"} · ⚠️ ${n("warn")} da verificare</div><div class="convo">` +
        k("Massa frenata", x.perc + "%", `sigla di composizione: ${x.bfc.sigla}%`) + k("Massa rimorchiata", x.mr + " t", it(x.mrEsatta, 3) + " esatta") + k("Lunghezza", it(x.lunghezza, 1) + " m", `carri ${x.lungM18dm} dm`) +
        k("Massa treno", it(x.massaDaFrenare, 3) + " t", "locomotive comprese") + k("Massa frenata tot.", it(x.mf, 3) + " t", x.mfOccorrente !== null ? `occorrente ${it(x.mfOccorrente, 3)}` : "") + k("M. frenata carri M18", it(x.mfM18, 3) + " t", x.mfCarri !== x.mfM18 ? `nel calcolo ${it(x.mfCarri, 3)}` : "") +
        k("Assi", x.assi, `carri: ${x.assiCarichi} C · ${x.assiVuoti} V`) + k("Carri", x.carichi + x.vuoti, `${x.carichi} carichi · ${x.vuoti} vuoti`) + k("Freni dei carri", `P${x.distributori.P} G${x.distributori.G} Is${x.distributori.Is}`, "per carro") +
        k("Vel. min. dei carri", x.velCarri === null ? "—" : x.velCarri + " km/h", "non è la velocità del treno") + k("Categoria M18", x.catM18 || "—", "da confermare sui cartigli") + k("Freni a mano", x.mfMano === null ? "—" : it(x.mfMano, 3) + " t", "") + `</div>` +
        `<table class="bfc"><caption>Quadri 7 e 8 del BFC (t)</caption><tr><th></th><th>Loc.</th><th>Veicoli</th><th>Totale</th></tr><tr><th>Da frenare</th><td>${x.bfc.massaLoco}</td><td>${x.bfc.massaVeicoli}</td><td>${x.bfc.massa}</td></tr><tr><th>Frenata</th><td>${x.bfc.mfLoco}</td><td>${x.bfc.mfVeicoli}</td><td>${x.bfc.mf}</td></tr></table>`;
    }
    $("#ctl").innerHTML = ris.controlli.map(c => `<div class="ctl"><span class="ic">${ICONA[c.liv]}</span><div><b>${esc(c.titolo)}</b><div>${esc(c.testo)}</div><div class="meta">${esc(c.fonte)}</div></div></div>`).join("") || `<p class="note">I controlli compaiono quando i dati sono completi.</p>`;
    $("#norme").textContent = norme ? `Caricato: ${norme.nome || "file norme"} (${norme.data || "senza data"}). Contiene ${norme.locomotive.length} locomotive e le tabelle di prestazione.` : "Non caricato. Contiene prestazioni, organi di attacco e dati delle locomotive: resta solo in questo dispositivo.";
  }
  function aggiorna(tutto) { ris = K.calcola(T(), norme); if (tutto) disegnaTreno(); disegnaListe(); disegnaRisultato(); salva(); }

  // ---------- Fogli di inserimento ----------
  let modifica = null;
  function apriFoglio(html) { $("#sheetIn").innerHTML = html; $("#sheet").hidden = $("#scrim").hidden = false; $("#sheet").scrollTop = 0; }
  function foglioLoco(i) {
    const l = i === null ? { sigla: "", gruppo: "", stato: "attiva", posizione: "testa", freno: "", massa: null, mf: null, lunghezza: null, assi: null } : T().locomotive[i];
    modifica = { tipo: "loco", i };
    const gr = norme ? Object.keys(norme.prestazioni) : [];
    apriFoglio(`<form id="fVoce" class="campi" autocomplete="off"><div class="sh-title largo">${i === null ? "Nuova locomotiva" : "Locomotiva"}</div>
      ${norme ? scelta("modello", "Dati dal file norme", "", [["", "Scegli il modello"], ...norme.locomotive.map((m, k) => [k, m.nome])], { largo: 1 }) : ""}
      ${campo("sigla", "Sigla e numero", l.sigla, { testo: 1 })}${norme ? scelta("gruppo", "Gruppo per prestazione", l.gruppo, [["", "Non indicato"], ...gr.map(g => [g, g])]) : ""}
      ${scelta("stato", "Stato", l.stato, [["attiva", "Attiva"], ["trainante", "Trainante sé stessa"]])}${scelta("posizione", "Posizione", l.posizione, [["testa", "In testa"], ["coda", "In coda"]])}
      ${scelta("freno", "Freno", l.freno, [["", "Scegli"], ["P", "P"], ["G", "G"], ["isolato", "Isolato"]])}${campo("mf", "Massa frenata (t) nella posizione usata", val(l.mf), { extra: 'data-max="300"' })}
      ${campo("massa", "Massa reale (t)", val(l.massa), { extra: 'data-max="300"' })}${campo("lunghezza", "Lunghezza (m)", val(l.lunghezza), { extra: 'data-max="60"' })}${campo("assi", "Assi", val(l.assi), { intero: 1, extra: 'data-max="16"' })}
      <p class="note largo" id="nota"></p>${bottoni(i)}</form>`);
  }
  function foglioCarro(i, base) {
    const c = i === null ? { nev: "", tara: null, netto: null, assi: null, lunghezza: null, freno: T().freno || "", autocontinuo: false, mf: null, mfResidua: null, mfMano: null, vel: null, ...base } : T().carri[i];
    modifica = { tipo: "carro", i };
    apriFoglio(`<form id="fVoce" class="campi" autocomplete="off"><div class="sh-title largo">Carro in posizione ${i === null ? T().carri.length + 1 : i + 1}</div>
      ${campo("nev", "NEV (12 cifre)", c.nev ? fmtNev(c.nev) : "", { testo: 1, largo: 1, extra: 'inputmode="numeric"' })}<p class="note largo" id="nota"></p>
      ${campo("tara", "Tara (t)", val(c.tara), { extra: 'data-max="200"' })}${campo("netto", "Netto (t), 0 se vuoto", val(c.netto), { extra: 'data-max="400"' })}
      ${campo("lunghezza", "Lunghezza (m)", val(c.lunghezza), { extra: 'data-max="60"' })}${campo("assi", "Assi", val(c.assi), { intero: 1, extra: 'data-max="32"' })}
      ${scelta("freno", "Freno", c.freno, [["", "Scegli"], ["P", "P"], ["G", "G"], ["isolato", "Isolato"]])}${scelta("tipoMf", "Tipo di freno", c.autocontinuo ? "a" : "f", [["f", "Valore iscritto"], ["a", "Autocontinuo (A)"]])}
      ${campo("mf", "Massa frenata (t)", val(c.mf), { extra: 'data-max="400"' })}${campo("mfResidua", "Residua, se isolato in parte (t)", val(c.mfResidua), { extra: 'data-max="400"' })}
      ${campo("mfMano", "Freno a mano (t), 0 se assente", val(c.mfMano), { extra: 'data-max="200"' })}${campo("vel", "Velocità max (km/h)", val(c.vel), { intero: 1, extra: 'data-max="200"' })}
      <p class="note largo">Vuoto-carico: scrivi il valore della posizione effettiva della leva. Autocontinuo: scrivi il massimo iscritto, l'app usa la massa lorda fino a quel valore.</p>
      ${bottoni(i, true)}</form>`);
  }
  const bottoni = (i, altro) => `<div class="btns largo"><button class="small-btn" type="submit" value="ok">Salva</button>${altro && i === null ? `<button class="small-btn alt" type="submit" value="altro">Salva e aggiungi</button>` : ""}<button class="small-btn alt" type="button" data-cmd="chiudi">Annulla</button>${i !== null ? `<button class="small-btn alt e-ko" type="button" data-cmd="togli">Elimina</button>` : ""}</div>`;

  function salvaVoce(form, azione) {
    const { o, errore } = leggi(form), t = T(), m = modifica;
    if (errore) { errore.focus(); return toast("Valore non valido: usa la virgola per i decimali e controlla l'unità"); }
    if (m.tipo === "loco") {
      const l = { sigla: o.sigla.toUpperCase(), gruppo: o.gruppo || (m.i !== null ? t.locomotive[m.i].gruppo : "") || "", stato: o.stato, posizione: o.posizione, freno: o.freno, mf: o.mf, massa: o.massa, lunghezza: o.lunghezza, assi: o.assi };
      if (m.i === null) t.locomotive.push(l); else t.locomotive[m.i] = l;
      if (l.sigla) R.loco[l.sigla] = { ...R.loco[l.sigla], gruppo: l.gruppo, massa: l.massa, lunghezza: l.lunghezza, assi: l.assi, ...(l.freno === "P" ? { mf_p: l.mf } : l.freno === "G" ? { mf_g: l.mf } : {}) };
      chiudi(); return aggiorna();
    }
    const c = { nev: soloCifre(o.nev), tara: o.tara, netto: o.netto, lunghezza: o.lunghezza, assi: o.assi, freno: o.freno, autocontinuo: o.tipoMf === "a", mf: o.mf, mfResidua: o.freno === "isolato" ? o.mfResidua : null, mfMano: o.mfMano, vel: o.vel };
    if (c.nev && !K.nevValido(c.nev) && !confirm("La cifra di controllo del NEV non torna. Salvare lo stesso?")) return;
    if (m.i === null) t.carri.push(c); else t.carri[m.i] = c;
    // Rubrica: solo i dati che stanno scritti sul carro. La massa frenata si ricorda solo se è il massimo dell'autocontinuo.
    if (K.nevValido(c.nev)) R.carri[c.nev] = { tara: c.tara, lunghezza: c.lunghezza, assi: c.assi, mfMano: c.mfMano, autocontinuo: c.autocontinuo, mf: c.autocontinuo ? c.mf : null };
    aggiorna();
    if (azione === "altro") { foglioCarro(null); $("#fVoce [name=nev]").focus(); toast(`Carro ${t.carri.length} salvato`); } else chiudi();
  }
  // Precompilazione: riempie solo i campi ancora vuoti
  function riempi(form, d) { let n = 0; for (const [k, v] of Object.entries(d)) { const el = form.querySelector(`[name=${k}]`); if (el && v !== null && v !== undefined && v !== "" && !el.value) { el.value = val(v); n++; } } return n; }
  function cambiato(el) {
    const f = $("#fVoce"), nota = $("#nota");
    if (el.name === "nev") {
      const d = soloCifre(el.value); if (d.length === 12) el.value = fmtNev(d);
      nota.className = "note largo"; nota.textContent = "";
      if (!d) return;
      if (!K.nevValido(d)) { nota.classList.add("e-ko"); nota.textContent = d.length !== 12 ? `Il NEV ha ${d.length} cifre invece di 12.` : "La cifra di controllo non torna: rileggi il numero."; return; }
      const r = R.carri[d]; nota.textContent = "NEV valido.";
      if (r && modifica.i === null) { const n = riempi(f, { tara: r.tara, lunghezza: r.lunghezza, assi: r.assi, mfMano: r.mfMano, ...(r.autocontinuo ? { mf: r.mf } : {}) }); if (r.autocontinuo) f.tipoMf.value = "a"; if (n) nota.textContent = "NEV valido. Dati ripresi dall'ultimo inserimento: ricontrollali sul carro."; }
    }
    if (modifica.tipo === "loco") {
      if (el.name === "modello" && el.value !== "") {
        const m = norme.locomotive[Number(el.value)];
        for (const k of ["massa", "lunghezza", "assi"]) if (m[k]) f[k].value = val(m[k]);
        f.gruppo.value = m.gruppo; if (!f.sigla.value) f.sigla.value = m.nome;
      }
      if (el.name === "modello" || el.name === "freno") { const m = f.modello && f.modello.value !== "" ? norme.locomotive[Number(f.modello.value)] : R.loco[f.sigla.value.trim().toUpperCase()]; if (m && (f.freno.value === "P" || f.freno.value === "G")) { const v = f.freno.value === "P" ? m.mf_p : m.mf_g; f.mf.value = val(v); nota.textContent = v ? "Massa frenata ripresa dai dati salvati: ricontrollala." : ""; } }
      if (el.name === "sigla") { const r = R.loco[el.value.trim().toUpperCase()]; if (r) { riempi(f, { massa: r.massa, lunghezza: r.lunghezza, assi: r.assi, mf: f.freno.value === "P" ? r.mf_p : f.freno.value === "G" ? r.mf_g : null }); if (f.gruppo && r.gruppo && !f.gruppo.value) f.gruppo.value = r.gruppo; nota.textContent = "Dati ripresi dall'ultimo inserimento: ricontrollali."; } }
    }
  }

  // ---------- Riepilogo da copiare ----------
  function riepilogo() {
    const t = T(), x = ris.tot, R1 = [`CALCOLATRICE DI PROVA - NON È UN DOCUMENTO DI SCORTA`, `Treno ${t.numero || "—"} del ${t.data.split("-").reverse().join("/")} · freno ${t.freno || "—"}`];
    t.locomotive.forEach(l => R1.push(`Loc. ${l.sigla} · ${l.stato} · ${l.posizione} · freno ${l.freno} · massa ${val(l.massa)} t · frenata ${val(l.mf)} t`));
    t.carri.forEach((c, i) => R1.push(`${i + 1}. ${fmtNev(c.nev)} · tara ${it(c.tara, 3)} · netto ${it(c.netto, 3)} · frenata ${ris.completo ? it(ris.carri[i].mf, 3) : val(c.mf)} · ${FR[c.freno] || "—"} · ${val(c.lunghezza)} m · ${val(c.assi)} assi`));
    if (x) R1.push(`Massa rimorchiata ${x.mr} t (${it(x.mrEsatta, 3)}) · lunghezza ${it(x.lunghezza, 1)} m · assi ${x.assi}`, `Massa treno ${it(x.massaDaFrenare, 3)} t · massa frenata ${it(x.mf, 3)} t · ${x.perc}%`, `BFC: da frenare ${x.bfc.massaLoco} + ${x.bfc.massaVeicoli} = ${x.bfc.massa} t · frenata ${x.bfc.mfLoco} + ${x.bfc.mfVeicoli} = ${x.bfc.mf} t · sigla ${x.bfc.sigla}%`);
    else R1.push("CALCOLO NON COMPLETO: mancano dati");
    ris.controlli.filter(c => c.liv === "ko" || c.liv === "warn").forEach(c => R1.push(`${c.liv === "ko" ? "[IRREGOLARE]" : "[VERIFICARE]"} ${c.titolo}: ${c.testo}`));
    return R1.join("\n");
  }

  // ---------- Eventi ----------
  document.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset, t = T();
    if (d.cmd === "nuovo") { const n = nuovoTreno(); S.treni.unshift(n); S.attivo = n.id; aggiorna(true); }
    else if (d.cmd === "elimina") { if (!confirm(`Eliminare il treno ${t.numero || "senza numero"} con i suoi ${t.carri.length} carri?`)) return; S.treni = S.treni.filter(x => x !== t); if (!S.treni.length) S.treni.push(nuovoTreno()); S.attivo = S.treni[0].id; aggiorna(true); }
    else if (d.cmd === "addLoco") foglioLoco(null);
    else if (d.cmd === "addCarro") foglioCarro(null);
    else if (d.cmd === "inverti") { if (t.carri.length > 1 && confirm("Invertire l'ordine dei carri? Le locomotive restano dove sono.")) { t.carri.reverse(); aggiorna(); } }
    else if (d.cmd === "chiudi") chiudi();
    else if (d.cmd === "togli") { if (!confirm("Eliminare questa voce?")) return; (modifica.tipo === "loco" ? t.locomotive : t.carri).splice(modifica.i, 1); chiudi(); aggiorna(); }
    else if (d.cmd === "copia") { const x = riepilogo(); try { await navigator.clipboard.writeText(x); toast("Riepilogo copiato"); } catch (_) { apriFoglio(`<div class="sh-title">Riepilogo</div><textarea class="riep" readonly>${esc(x)}</textarea><button class="btn" type="button" data-cmd="chiudi">Chiudi</button>`); $("#sheetIn textarea").select(); } }
    else if (d.loco) foglioLoco(Number(d.loco));
    else if (d.carro) foglioCarro(Number(d.carro));
    else if (d.su || d.giu) { const i = Number(d.su || d.giu), j = i + (d.su ? -1 : 1); [t.carri[i], t.carri[j]] = [t.carri[j], t.carri[i]]; aggiorna(); const f = document.querySelector(`[data-${d.su ? "su" : "giu"}="${j}"]`); if (f) f.focus(); }
  });
  $("#scrim").addEventListener("click", () => { if (!modifica || confirm("Chiudere senza salvare?")) chiudi(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#sheet").hidden && (!modifica || confirm("Chiudere senza salvare?"))) chiudi(); });
  $("#sheet").addEventListener("submit", e => { e.preventDefault(); salvaVoce(e.target, e.submitter && e.submitter.value); });
  $("#sheet").addEventListener("change", e => { if (modifica) cambiato(e.target); });
  $("#fTreno").addEventListener("submit", e => e.preventDefault());
  $("#fTreno").addEventListener("change", () => {
    const { o, errore } = leggi($("#fTreno")), t = T();
    if (o.gdp === 0) o.gdp = null;
    Object.assign(t, o, { freno: o.freno || null, grado: o.grado ? Number(o.grado) : null, indice: o.indice ? Number(o.indice) : null, data: o.data || t.data });
    if (errore) toast("Valore non valido: il campo in rosso non viene usato");
    $("#selTreno").selectedOptions[0].textContent = `${t.numero || "Senza numero"} · ${t.data.split("-").reverse().join("/")}`;
    aggiorna();
  });
  $("#selTreno").addEventListener("change", e => { S.attivo = e.target.value; aggiorna(true); });
  $("#fNorme").addEventListener("change", async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    let p; try { p = JSON.parse(await f.text()); } catch (_) { return toast("File non leggibile"); }
    const err = K.controllaNorme(p); if (err.length) return toast("File non importato: " + err[0]);
    norme = p; try { await DB.setConf("norme", p); toast("File norme importato"); } catch (_) { toast("File caricato, ma non salvato nel dispositivo"); }
    aggiorna(true);
  });

  // ---------- Avvio ----------
  (async () => {
    $("#ver").textContent = VERSIONE;
    try {
      const tema = await DB.getConf("tema"); if (tema) document.documentElement.setAttribute("data-theme", tema);
      const s = await DB.getConf("calcolatrice"); if (s && Array.isArray(s.treni) && s.treni.length) S = s;
      R = (await DB.getConf("calcRubrica")) || R; norme = (await DB.getConf("norme")) || null;
    } catch (_) { $("#noDb").hidden = false; }
    if (!S.treni.length) S.treni.push(nuovoTreno());
    if (!T()) S.attivo = S.treni[0].id;
    aggiorna(true);
  })();
})();
