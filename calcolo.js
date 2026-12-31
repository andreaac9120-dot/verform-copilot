// Motore di calcolo della formazione treno: funzioni pure, nessuna interfaccia. Funziona nel browser e in Node (tests/).
// Fonte delle regole: PGOS (norme di interfaccia RFI), articoli indicati in ogni controllo.
// Regola di fondo: se un dato manca o la norma è ambigua il risultato è "warn", mai un via libera.
// Masse in kg e lunghezze in mm (interi) all'interno; tonnellate e metri in ingresso e in uscita.
(function (root) {
  "use strict";
  const CATEGORIE = [["A", 16, 5], ["B1", 18, 5], ["B2", 18, 6.4], ["C2", 20, 6.4], ["C3", 20, 7.2], ["C4", 20, 8], ["D2", 22.5, 6.4], ["D3", 22.5, 7.2], ["D4", 22.5, 8], ["E5", 25, 8.8]];
  const NUM = x => typeof x === "number" && Number.isFinite(x);
  const kg = t => Math.round(t * 1000);
  const mm = m => Math.round(m * 1000);
  const somma = (L, f) => L.reduce((a, x) => a + f(x), 0);
  const f3 = k => (k / 1000).toFixed(3).replace(".", ",");
  const f1 = m => (m / 1000).toFixed(1).replace(".", ",");
  const f2 = x => x.toFixed(2).replace(".", ",");

  // Numero scritto a mano: virgola o punto come separatore decimale. "" → null, non valido → NaN.
  function numero(s) {
    const v = String(s ?? "").trim().replace(/\s/g, "");
    if (!v) return null;
    return /^\d+([.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : NaN;
  }
  // Cifra di autocontrollo del NEV (pesi 2-1 alternati).
  function nevValido(n) {
    const d = String(n ?? "").replace(/\D/g, "");
    if (d.length !== 12) return false;
    let s = 0;
    for (let i = 0; i < 11; i++) { const p = Number(d[i]) * (i % 2 ? 1 : 2); s += p > 9 ? p - 9 : p; }
    return (10 - s % 10) % 10 === Number(d[11]);
  }
  // Tabella 36: vale il più severo fra grado principale e indice sussidiario.
  function minimo36(grado, indice) {
    const v = g => g <= 2 ? 10 : g <= 5 ? 15 : g === 6 ? 20 : g === 7 ? 25 : g === 8 ? 30 : 35;
    return Math.max(v(grado), indice ? v(indice) : 0);
  }
  // Tabella 37: massa frenata minima (t) nei 10 assi di coda; null = non richiesta.
  function minimo37(grado, indice, codaVuota) {
    const g = Math.max(grado, indice || 0);
    if (g <= 2) return null;
    const r = g <= 4 ? [25, 20] : g <= 6 ? [33, 20] : [44, 30];
    return codaVuota ? r[1] : r[0];
  }
  function categoria(ma, ml) { const c = CATEGORIE.find(x => ma <= x[1] && ml <= x[2]); return c ? c[0] : null; }

  // Categoria come compare nel M18: solo A, B2, C3, D4; in C3 fino a 20,5 t/asse se il cartiglio lo consente (PGOS art. 116 c. 5).
  function categoriaM18(ma, ml) { const c = [["A", 16, 5], ["B2", 18, 6.4], ["C3", 20.5, 7.2], ["D4", 22.5, 8]].find(x => ma <= x[1] && ml <= x[2]); return c ? c[0] : null; }

  // Dati mancanti: finché ce ne sono non si dichiara nessuna percentuale.
  function mancanti(t) {
    const M = [];
    const manca = (cond, dove, cosa) => { if (cond) M.push(`${dove}: ${cosa}`); };
    const pos = x => NUM(x) && x > 0, nn = x => NUM(x) && x >= 0;
    manca(t.freno !== "P" && t.freno !== "G", "Treno", "tipo di freno");
    manca(!t.locomotive.some(l => l.stato === "attiva"), "Locomotive", "nessuna locomotiva attiva");
    manca(!t.carri.length, "Carri", "nessun carro");
    t.locomotive.forEach((l, i) => {
      const n = l.sigla || `Locomotiva ${i + 1}`;
      manca(!pos(l.massa), n, "massa"); manca(!pos(l.lunghezza), n, "lunghezza"); manca(!pos(l.assi), n, "assi");
      manca(!["P", "G", "isolato"].includes(l.freno), n, "posizione freno");
      manca(l.freno !== "isolato" && !nn(l.mf), n, "massa frenata");
    });
    t.carri.forEach((c, i) => {
      const n = `Carro ${i + 1}`;
      manca(!pos(c.tara), n, "tara"); manca(!nn(c.netto), n, "netto"); manca(!pos(c.lunghezza), n, "lunghezza"); manca(!pos(c.assi), n, "assi");
      manca(!["P", "G", "isolato"].includes(c.freno), n, "posizione freno");
      manca(c.freno !== "isolato" && !nn(c.mf), n, "massa frenata");
    });
    return M;
  }

  function mfVeicolo(v, lordo) {
    if (v.freno === "isolato") return NUM(v.mfResidua) ? kg(v.mfResidua) : 0;
    return v.autocontinuo ? Math.min(lordo, kg(v.mf)) : kg(v.mf);
  }

  /* treno: { freno:"P"|"G", grado, indice, percProgrammata, lungMax, prestMax, gdp, catLinea,
       locomotive:[{sigla,gruppo,stato:"attiva"|"trainante",posizione:"testa"|"coda",massa,mf,freno,lunghezza,assi}],
       carri:[{nev,tara,netto,assi,lunghezza,freno:"P"|"G"|"isolato",autocontinuo,mf,mfResidua,mfMano,vel}] }
     norme (facoltativo, file privato): { prestazioni:{gruppo:{gdp:t}}, attacchi:{gdp:t}, dubbi:[], massa_max_discesa_VI } */
  function calcola(t, norme) {
    const manca = mancanti(t);
    const C = [];
    const add = (liv, titolo, testo, fonte) => C.push({ liv, titolo, testo, fonte: fonte || "" });

    // Controlli sul NEV: si fanno sempre
    const visti = new Map();
    t.carri.forEach((c, i) => {
      const n = String(c.nev || "").replace(/\D/g, "");
      if (!n) return add("warn", `Carro ${i + 1} senza NEV`, "Inserisci il numero del carro.");
      if (!nevValido(n)) add("ko", `Carro ${i + 1}: NEV non valido`, "La cifra di controllo non torna: rileggi il numero sul carro.");
      if (visti.has(n)) add("ko", `NEV ripetuto`, `Carri ${visti.get(n)} e ${i + 1} hanno lo stesso numero.`);
      visti.set(n, i + 1);
    });
    if (manca.length) return { completo: false, manca, controlli: C };

    // Veicoli nell'ordine reale: locomotive di testa, carri, locomotive di coda
    const loco = l => ({ loco: true, nome: l.sigla || "Locomotiva", stato: l.stato, posizione: l.posizione, lordo: kg(l.massa), mf: mfVeicolo(l, kg(l.massa)), freno: l.freno, lung: mm(l.lunghezza), assi: l.assi, gruppo: l.gruppo });
    const L = t.locomotive.map(loco);
    const testa = L.filter(l => l.posizione !== "coda"), coda = L.filter(l => l.posizione === "coda");
    const V = t.carri.map((c, i) => { const lordo = kg(c.tara) + kg(c.netto); return { nome: `carro ${i + 1}`, n: i + 1, lordo, vuoto: c.netto === 0, mf: mfVeicolo(c, lordo), freno: c.freno, lung: mm(c.lunghezza), assi: c.assi, mano: NUM(c.mfMano) ? kg(c.mfMano) : 0, manoNota: NUM(c.mfMano), vel: c.vel, parziale: c.freno === "isolato" && c.mfResidua > 0 }; });
    // Carri in G nei treni in P: massa frenata ridotta del 25% (art. 75 c. 2; all. IX bis artt. 4-5)
    const eff = v => (!v.loco && t.freno === "P" && v.freno === "G") ? v.mf * 0.75 : v.mf;
    const attive = L.filter(l => l.stato === "attiva"), trainanti = L.filter(l => l.stato === "trainante");

    // ---------- Masse ----------
    const mr = somma(V, v => v.lordo), mrT = Math.ceil(mr / 1000), MR = mrT * 1000;
    const daFrenare = mr + somma(L, l => l.lordo);
    const massaTreno = MR + somma(attive, l => l.lordo);
    const mfIscritta = somma(V, v => v.mf), mfCarri = somma(V, eff), mfTot = mfCarri + somma(L, l => l.mf);
    const p72 = Math.floor(mfTot * 100 / daFrenare), pRcf = trainanti.length ? null : Math.floor(mfTot * 100 / massaTreno);
    // BFC quadri 7, 8 e 10: tonnellate intere, massa per eccesso e massa frenata per difetto, poi il rapporto fra i totali.
    const su = L => Math.ceil(somma(L, l => l.lordo) / 1000), giu = L => Math.floor(somma(L, l => l.mf) / 1000);
    const bfc = { massaLoco: su(L), massaVeicoli: mrT, mfLoco: giu(L), mfVeicoli: Math.floor(mfCarri / 1000) };
    bfc.massa = bfc.massaLoco + bfc.massaVeicoli; bfc.mf = bfc.mfLoco + bfc.mfVeicoli; bfc.perc = Math.floor(bfc.mf * 100 / bfc.massa);
    const perc = Math.min(p72, pRcf === null ? p72 : pRcf, bfc.perc);
    bfc.sigla = Math.min(100, Math.floor(perc / 5) * 5);
    // ---------- Lunghezza e assi ----------
    const lungM18dm = somma(V, v => Math.ceil(v.lung / 100));
    const lungLoco = somma(L, l => l.lung), lungEsatta = somma(V, v => v.lung) + lungLoco, lungM18 = lungM18dm * 100 + lungLoco;
    const assiC = somma(V.filter(v => !v.vuoto), v => v.assi), assiV = somma(V.filter(v => v.vuoto), v => v.assi), assi = assiC + assiV + somma(L, l => l.assi);
    // Somma esatta e somma dei decimetri M18 possono stare ai due lati del limite: in quel caso non si decide.
    const lung = (lim, sottrai) => { const a = lungEsatta - (sottrai || 0), b = lungM18 - (sottrai || 0), k = mm(lim); return Math.max(a, b) <= k ? "ok" : Math.min(a, b) > k ? "ko" : "warn"; };

    // ---------- Massa rimorchiata ----------
    if (mr > 2500000) add("ko", "Massa rimorchiata oltre 2.500 t", `${mrT} t: oltre il massimo ammesso.`, "PGOS art. 60 c. 3");
    else if (mr > 1600000) add("warn", "Treno oltre 1.600 t", "Ammesso solo su linee autorizzate e a condizioni particolari. L'app NON controlla: linea, deroghe, serraggio degli attacchi, posizione e percentuale dei carri non a pieno carico, omogeneità della frenatura, carri articolati, assorbimento di corrente.", "PGOS art. 60 c. 3");
    else add("ok", "Massa rimorchiata entro 1.600 t", `${mrT} t`, "PGOS art. 60 c. 1");
    if (NUM(t.prestMax)) add(mrT <= t.prestMax ? "ok" : "ko", "Prestazione utilizzabile", `${mrT} t su ${t.prestMax} t`, "PGOS artt. 42 e 60");
    if (attive.length > 3) add("ko", "Più di tre locomotive attive", `${attive.length} attive`, "PGOS, trazione multipla");

    if (norme && NUM(t.gdp)) {
      const P = attive.map(l => norme.prestazioni && norme.prestazioni[l.gruppo] ? norme.prestazioni[l.gruppo][t.gdp] : null);
      const dub = (norme.dubbi || []).find(d => d.gdp === t.gdp && attive.some(l => l.gruppo === d.gruppo));
      if (P.every(NUM)) {
        const p = P.reduce((a, b) => a + b, 0), es = mr <= p * 1000 ? "ok" : mr <= (p + 5) * 1000 ? "warn" : "ko";
        add(dub && es === "ok" ? "warn" : es, `Prestazione massima al grado ${t.gdp}`, `${mrT} t su ${p} t${es === "warn" ? ": dentro l'eccedenza ammessa di 5 t" : ""}${dub ? ". " + dub.nota : ""}`, "PGOS art. 38, file norme");
      } else add("warn", "Prestazione non calcolata", "Il gruppo di una locomotiva attiva non è nella tabella del file norme.");
      const base = norme.attacchi && norme.attacchi[t.gdp], codaAtt = attive.map((l, i) => l.posizione === "coda" ? P[i] : 0);
      if (NUM(base) && codaAtt.every(NUM)) { const lim = base + 0.8 * codaAtt.reduce((a, b) => a + b, 0); add(mr <= lim * 1000 ? "ok" : "ko", `Organi di attacco al grado ${t.gdp}`, `${mrT} t su ${Math.floor(lim)} t, salvo valori particolari di linea`, "PGOS art. 61"); }
    } else add("warn", "Prestazione e attacchi non controllati sulla tabella", norme ? "Indica il grado di prestazione della linea." : "Importa il file norme e indica il grado di prestazione.", "PGOS artt. 38 e 61");
    if (norme && NUM(norme.massa_max_discesa_VI) && t.grado >= 6 && mr > norme.massa_max_discesa_VI * 1000)
      add("warn", "Massa in discesa di grado VI o più", `${mrT} t oltre ${norme.massa_max_discesa_VI} t: serve una deroga se il tratto è in discesa.`, "PGOS art. 73 c. 2");

    // ---------- Tipo di frenatura ----------
    const mfLorda = mfIscritta + somma(L, l => l.mf);
    const quota = tipo => { // quota % con e senza locomotive: la norma non dice se contarle
      const w = somma(V.filter(v => v.freno === tipo), v => v.mf), l = somma(L.filter(x => x.freno === tipo), x => x.mf);
      return mfLorda ? [w * 100 / mfLorda, (w + l) * 100 / mfLorda] : [0, 0];
    };
    let mista = false;
    const inG = V.filter(v => v.freno === "G"), inP = V.filter(v => v.freno === "P");
    const attTestaP = attive.filter(l => l.posizione !== "coda" && l.freno === "P");
    if (mr > 800000 && attTestaP.length) add("ko", "Locomotiva di testa in P oltre 800 t", "Con massa rimorchiata superiore a 800 t la locomotiva attiva in testa non può avere il freno in P.", "PGOS artt. 75-76");
    if (mr > 1600000) {
      const nonG = [...L, ...V].filter(v => v.freno !== "G");
      add(nonG.length || t.freno !== "G" ? "ko" : "ok", "Tutto il treno in G oltre 1.600 t", nonG.length ? `Non in G: ${nonG.map(v => v.nome).join(", ")}` : t.freno !== "G" ? "Il treno è impostato in P." : "Tutti i veicoli sono in G.", "PGOS art. 60 c. 3 c)");
    } else if (t.freno === "P" && mr > 1200000) {
      const primi = V.slice(0, 5).filter(v => v.freno !== "G"), altri = V.slice(5).filter(v => v.freno === "G");
      add(primi.length || altri.length ? "ko" : "ok", "Primi 5 veicoli in G, tutti gli altri in P", primi.length ? `Non in G fra i primi 5: ${primi.map(v => v.nome).join(", ")}` : altri.length ? `In G oltre il quinto: ${altri.map(v => v.nome).join(", ")}` : "Disposizione corretta.", "PGOS art. 75 c. 2");
    } else {
      const altro = t.freno === "P" ? "G" : "P", lim = t.freno === "P" ? 20 : 10, art = t.freno === "P" ? "PGOS art. 75 c. 2" : "PGOS art. 76";
      if ((altro === "G" ? inG : inP).length || L.some(l => l.freno === altro)) {
        const [senza, con] = quota(altro);
        if (con <= lim) add("ok", `Veicoli in ${altro} entro il ${lim}%`, `${f2(con)}% della massa frenata, locomotive comprese`, art);
        else if (senza <= lim) add("warn", `Veicoli in ${altro}: limite del ${lim}% da chiarire`, `${f2(senza)}% contando solo i carri, ${f2(con)}% con le locomotive. La norma non dice quale usare.`, art);
        else {
          mista = true;
          const ok = mr <= 1200000 && lung(660) === "ok";
          add(ok ? "warn" : "ko", "Frenatura continua mista", ok ? `Veicoli in ${altro} al ${f2(senza)}%: treno da considerare con freno tipo merci e da segnalare all'AdC con M40.` : `Veicoli in ${altro} al ${f2(senza)}%: la frenatura mista è ammessa solo fino a 1.200 t e 660 m.`, "PGOS art. 77");
        }
      }
    }

    // ---------- Lunghezza ----------
    const limL = t.freno === "P" || mista ? 660 : 1000;
    const esL = (lim, titolo, fonte, sottrai) => { const s = lung(lim, sottrai); add(s, titolo, `${f1(lungM18 - (sottrai || 0))} m su ${lim} m${s === "warn" ? ": risultato diverso fra somma esatta e decimetri M18, da verificare" : ""}`, fonte); };
    esL(limL, `Lunghezza per freno ${mista ? "misto" : t.freno}`, "PGOS art. 73, tab. 38");
    if (NUM(t.lungMax)) esL(t.lungMax, "Lunghezza massima della traccia", "dato inserito");
    if (mr > 1600000) {
      const lAtt = somma(attive, l => l.lung);
      esL(700, "Lunghezza oltre 1.600 t, senza locomotive attive", "PGOS art. 60 c. 3 a)", lAtt);
      const la = Math.max(lungEsatta, lungM18) - lAtt, i = la <= 500000 ? 0 : la <= 600000 ? 1 : 2, m100 = [65, 69, 72][i], m90 = [50, 53, 55][i];
      add(perc >= m100 ? "ok" : perc >= m90 ? "warn" : "ko", "Massa frenata per treni oltre 1.600 t", perc >= m100 ? `${perc}%: ammessi al massimo 100 km/h` : perc >= m90 ? `${perc}%: ammessi al massimo 90 km/h (per 100 serve ${m100}%)` : `${perc}%: sotto il minimo di ${m90}%`, "PGOS art. 60 c. 3 e)");
      if (attive.some(l => l.posizione === "coda")) add("ko", "Locomotiva attiva in coda oltre 1.600 t", "Le locomotive attive devono essere solo in testa, salvo deroghe.", "PGOS art. 60 c. 3 f)");
      const ad = V.filter(v => v.assi === 2); if (ad.length) add("ko", "Carri ad assi oltre 1.600 t", `Vietati: ${ad.map(v => v.nome).join(", ")}`, "PGOS art. 60 c. 3 j)");
    }

    // ---------- Percentuale di massa frenata ----------
    add(perc < 50 ? "ko" : "ok", "Minimo del 50% in partenza", `Effettiva ${perc}%`, "PGOS art. 72 c. 7");
    if (trainanti.length) add("warn", "Locomotiva trainante sé stessa", "I documenti e l'art. 70 usano masse diverse: percentuale calcolata con tutti i veicoli, da verificare.", "PGOS art. 70, all. IX bis art. 4");
    if (NUM(t.percProgrammata)) add(perc >= t.percProgrammata ? "ok" : "warn", "Percentuale programmata", perc >= t.percProgrammata ? `${perc}% su ${t.percProgrammata}%` : `${perc}% invece di ${t.percProgrammata}%: velocità da ricavare dalla Tabella B.`, "PGOS art. 72");
    add("warn", "Velocità massima non calcolata", "Manca la Tabella B di frenatura: ricava la velocità con la procedura ufficiale.", "PGOS art. 72 c. 3");

    // ---------- Parte rimorchiata, seconda metà, coda ----------
    const rim = [...V, ...coda], n = rim.length;
    const pct = (A, f) => { const m = somma(A, v => v.lordo); return m ? Math.floor(somma(A, f) * 100 / m) : 0; };
    const meta = [rim.slice(Math.floor(n / 2)), rim.slice(Math.ceil(n / 2))].filter(a => a.length);
    const codaVuota = V.slice(Math.floor(V.length / 2)).every(v => v.vuoto);
    let pRim = pct(rim, eff), pMeta = Math.min(...meta.map(a => pct(a, eff)));
    const frenata = coda.some(l => l.mf > 0);
    if (t.grado) {
      const m = minimo36(t.grado, t.indice);
      add(pRim >= m ? "ok" : "ko", "Massa frenata della parte rimorchiata", `${pRim}%, minimo ${m}%`, "PGOS art. 72, tab. 36");
      add(pMeta >= m ? "ok" : "ko", "Massa frenata della seconda metà", `${pMeta}%, minimo ${m}% (metà contata sui veicoli)`, "PGOS art. 72, tab. 36");
      if (V.every(v => v.manoNota)) {
        const fm = v => v.loco ? 0 : v.mano, a = pct(rim, fm), b = Math.min(...meta.map(x => pct(x, fm)));
        add(Math.min(a, b) >= m ? "ok" : "warn", "Freni a mano", `Parte rimorchiata ${a}%, seconda metà ${b}%, riferimento ${m}%${Math.min(a, b) >= m ? "" : ": applica la procedura di immobilizzazione dell'impresa"}`, "PGOS art. 74 c. 6");
      } else add("warn", "Freni a mano non controllati", "Manca la massa frenata a mano di uno o più carri (scrivi 0 se il freno non c'è).", "PGOS art. 74 c. 6");
      const m37 = minimo37(t.grado, t.indice, codaVuota);
      if (m37 !== null && assi >= 20 && !frenata) {
        let a = 0, sicura = 0, max = 0;
        for (let i = V.length - 1; i >= 0 && a < 10; i--) { a += V[i].assi; max += eff(V[i]); if (a <= 10) sicura += eff(V[i]); }
        add(sicura >= m37 * 1000 ? "ok" : max < m37 * 1000 ? "ko" : "warn", "Frenatura dei 10 assi di coda", sicura >= m37 * 1000 ? `${f3(sicura)} t, minimo ${m37} t` : `Fra ${f3(sicura)} e ${f3(max)} t, minimo ${m37} t`, "PGOS art. 72 c. 10, tab. 37");
      }
    } else add("warn", "Grado di frenatura non indicato", "Non controllati: minimi della parte rimorchiata e della seconda metà, 10 assi di coda, freni a mano.", "PGOS art. 72");

    const tutti = [...testa, ...V, ...coda];
    let serie = [], peggio = [];
    for (const v of [...tutti, null]) { if (v && v.mf <= 0) serie.push(v); else { if (somma(serie, x => x.assi) > 10 && serie.length > 1) peggio = serie; serie = []; } }
    add(peggio.length ? "ko" : "ok", "Assi consecutivi non frenati", peggio.length ? `${somma(peggio, x => x.assi)} assi: ${peggio.map(x => x.nome).join(", ")}` : "Mai più di 10", "PGOS art. 72 c. 8");
    const ult = tutti[tutti.length - 1], pri = tutti[0];
    add(ult.mf > 0 ? "ok" : "ko", "Freno attivo sull'ultimo veicolo", ult.mf > 0 ? ult.nome : `${ult.nome} non frenato`, "PGOS artt. 72 c. 9 e 74 c. 5");
    if (pri.mf <= 0) add("ko", "Freno non attivo sul primo veicolo", pri.nome, "PGOS art. 72 c. 9");
    if (!frenata) {
      const u2 = somma(V.slice(-2), eff), lim = codaVuota ? 10 : 17;
      add(u2 >= lim * 1000 ? "ok" : "warn", "Massa frenata in coda", `Ultimi due veicoli ${f3(u2)} t, di norma almeno ${lim} t`, "PGOS art. 72 c. 10");
    }
    const isolati = V.filter(v => v.freno === "isolato");
    if (isolati.length) add("info", "Carri isolati", `${isolati.map(v => v.nome + (v.parziale ? " (parziale)" : "")).join(", ")}: riporta i NEV nelle annotazioni del M18.`, "PGOS all. IX bis art. 3");

    // ---------- Carri: massa per asse e per metro ----------
    const linea = CATEGORIE.find(c => c[0] === t.catLinea);
    V.forEach(v => {
      v.ma = v.lordo / 1000 / v.assi; v.ml = v.lordo / v.lung; v.cat = categoria(v.ma, v.ml); v.catM18 = categoriaM18(v.ma, v.ml);
      if (!v.cat) add("ko", `${v.nome}: oltre ogni categoria`, `${f2(v.ma)} t/asse, ${f2(v.ml)} t/m`, "PGOS art. 116, tab. 49 bis");
      else if (linea && (v.ma > linea[1] || v.ml > linea[2])) add(linea[0][0] === "C" && v.ma <= 20.5 && v.ml <= linea[2] ? "warn" : "ko", `${v.nome}: oltre la categoria ${linea[0]}`, `${f2(v.ma)} t/asse e ${f2(v.ml)} t/m; limiti ${linea[1]} e ${linea[2]}`, "PGOS art. 116");
    });
    const fra = V.filter(v => v.ma > 20 && v.catM18 === "C3");
    if (fra.length) add("warn", "Carri fra 20 e 20,5 t per asse", `${fra.map(v => v.nome).join(", ")}: C3 solo se il cartiglio ammette 20,5 t per asse, altrimenti D4. Servono i provvedimenti della PE CTI 05/2025.`, "PGOS art. 116 c. 5, PE CTI 05/2025");
    if (!linea) add("warn", "Categoria di linea non indicata", "Massa per asse e per metro non confrontate con la linea.", "PGOS art. 116");
    add("info", "Limite di carico", "La categoria calcolata è solo geometrica: fa fede il cartiglio di ogni carro.", "PGOS artt. 116-117");
    const vel = V.map(v => v.vel).filter(NUM);

    const ord = { ko: 0, warn: 1, info: 2, ok: 3 };
    C.sort((a, b) => ord[a.liv] - ord[b.liv]);
    const cats = V.map(v => v.cat);
    return {
      completo: true, manca: [], controlli: C,
      carri: V.map(v => ({ n: v.n, lordo: v.lordo / 1000, mf: v.mf / 1000, mfCalcolo: eff(v) / 1000, ma: v.ma, ml: v.ml, cat: v.cat, catM18: v.catM18 })),
      tot: {
        mrEsatta: mr / 1000, mr: mrT, massaDaFrenare: daFrenare / 1000, massaTreno: trainanti.length ? null : massaTreno / 1000,
        mfM18: mfIscritta / 1000, mfCarri: mfCarri / 1000, mf: mfTot / 1000, perc, perc72: p72, percRcf: pRcf, bfc,
        mfOccorrente: NUM(t.percProgrammata) ? daFrenare * t.percProgrammata / 100000 : null,
        percRimorchiata: pRim, percMeta: pMeta, mista,
        lungM18dm, lunghezza: lungM18 / 1000, lungEsatta: lungEsatta / 1000, assi, assiCarichi: assiC, assiVuoti: assiV,
        carichi: V.filter(v => !v.vuoto).length, vuoti: V.filter(v => v.vuoto).length,
        distributori: { P: inP.length, G: inG.length, Is: isolati.length }, mfMano: V.every(v => v.manoNota) ? somma(V, v => v.mano) / 1000 : null,
        velCarri: vel.length === V.length ? Math.min(...vel) : null,
        catM18: V.some(v => !v.catM18) ? null : V.map(v => v.catM18).sort().pop(),
        catMax: cats.includes(null) ? null : CATEGORIE[Math.max(...cats.map(c => CATEGORIE.findIndex(x => x[0] === c)))][0]
      }
    };
  }

  // Controllo del file norme privato
  function controllaNorme(p) {
    const e = [], ob = x => x && typeof x === "object" && !Array.isArray(x);
    if (!ob(p) || p.formato !== "verform-copilot-norme" || p.versione_formato !== 1) return ["non è un file norme di VERFORM COPILOT"];
    const tab = (x, n) => { if (!ob(x) || !Object.keys(x).length || !Object.entries(x).every(([k, v]) => /^([1-9]|[12]\d|3[01])$/.test(k) && NUM(v) && v > 0)) e.push(`${n}: tabella non valida`); };
    if (!ob(p.prestazioni)) e.push("prestazioni mancanti"); else Object.entries(p.prestazioni).forEach(([g, x]) => tab(x, `prestazioni ${g}`));
    tab(p.attacchi, "organi di attacco");
    if (!Array.isArray(p.locomotive) || !p.locomotive.every(l => ob(l) && typeof l.nome === "string" && typeof l.gruppo === "string")) e.push("locomotive non valide");
    if (p.dubbi !== undefined && (!Array.isArray(p.dubbi) || !p.dubbi.every(d => ob(d) && typeof d.gruppo === "string" && NUM(d.gdp) && typeof d.nota === "string"))) e.push("dubbi non validi");
    return e;
  }

  const API = { calcola, numero, nevValido, minimo36, minimo37, categoria, controllaNorme, CATEGORIE };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.Calcolo = API;
})(typeof self !== "undefined" ? self : this);
