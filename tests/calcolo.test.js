// node tests/calcolo.test.js — dati inventati, nessun treno reale.
const assert = require("assert"), K = require("../calcolo.js");
let n = 0; const prova = (t, f) => { f(); n++; console.log("ok  " + t); };
const nev = i => { const b = "318045000" + String(i).padStart(2, "0"); for (let d = 0; d < 10; d++) if (K.nevValido(b + d)) return b + d; };
const carro = (i, o) => ({ nev: nev(i), tara: 20, netto: 40, assi: 4, lunghezza: 15, freno: "P", autocontinuo: false, mf: 50, mfMano: 20, vel: 100, ...o });
const loco = o => ({ sigla: "L1", gruppo: "X", stato: "attiva", posizione: "testa", massa: 80, mf: 90, freno: "G", lunghezza: 19, assi: 4, ...o });
const treno = (nc, o, oc) => ({ freno: "P", grado: 3, catLinea: "D4", locomotive: [loco()], carri: Array.from({ length: nc }, (_, i) => carro(i, typeof oc === "function" ? oc(i) : oc)), ...o });
const liv = (r, t) => { const c = r.controlli.find(x => x.titolo.startsWith(t)); return c ? c.liv : null; };

prova("numeri con virgola o punto", () => { assert.equal(K.numero("24,65"), 24.65); assert.equal(K.numero("24.65"), 24.65); assert.equal(K.numero(""), null); assert.ok(Number.isNaN(K.numero("1.234,5"))); assert.ok(Number.isNaN(K.numero("-3"))); });
prova("cifra di controllo NEV", () => { assert.ok(K.nevValido("21 81 2471 217-3")); assert.ok(!K.nevValido("21 81 2471 217-4")); assert.ok(!K.nevValido("123")); });
prova("tabella 36: vale il più severo fra grado e indice", () => { assert.equal(K.minimo36(2, null), 10); assert.equal(K.minimo36(3), 15); assert.equal(K.minimo36(2, 6), 20); assert.equal(K.minimo36(9), 35); });
prova("tabella 37", () => { assert.equal(K.minimo37(2), null); assert.equal(K.minimo37(4, null, false), 25); assert.equal(K.minimo37(6, null, true), 20); assert.equal(K.minimo37(2, 7, false), 44); });
prova("categorie: limiti compresi", () => { assert.equal(K.categoria(16, 5), "A"); assert.equal(K.categoria(16.01, 5), "B1"); assert.equal(K.categoria(22.5, 8), "D4"); assert.equal(K.categoria(25.1, 5), null); });
prova("dati mancanti: nessuna percentuale", () => { const t = treno(3); t.carri[1].tara = null; const r = K.calcola(t); assert.equal(r.completo, false); assert.deepEqual(r.manca, ["Carro 2: tara"]); assert.equal(r.tot, undefined); });
prova("massa rimorchiata per eccesso (esempio PGOS 927,345 → 928)", () => { const t = treno(1, {}, { tara: 27.345, netto: 900 }); assert.equal(K.calcola(t).tot.mr, 928); });
prova("massa già intera: non aumenta", () => assert.equal(K.calcola(treno(10)).tot.mr, 600));
prova("percentuale per difetto", () => { const t = treno(1, { locomotive: [loco({ massa: 50, mf: 100, freno: "P" })] }, { tara: 900, netto: 0, mf: 285 }); assert.equal(K.calcola(t).tot.perc, 40); /* 385/950 = 40,5 */ });
prova("lunghezza M18: 14,32 m → 144 dm", () => { const r = K.calcola(treno(1, {}, { lunghezza: 14.32 })); assert.equal(r.tot.lungM18dm, 144); assert.equal(r.tot.lunghezza, 33.4); });
prova("autocontinuo: massa lorda fino al massimo iscritto", () => { const t = treno(2, {}, i => ({ autocontinuo: true, mf: 58, netto: i ? 50 : 20 })); const c = K.calcola(t).carri; assert.equal(c[0].mf, 40); assert.equal(c[1].mf, 58); });
prova("isolato totale e parziale", () => { const t = treno(3, {}, i => i === 1 ? { freno: "isolato" } : i === 2 ? { freno: "isolato", mfResidua: 25 } : {}); const r = K.calcola(t); assert.equal(r.carri[1].mf, 0); assert.equal(r.carri[2].mf, 25); assert.equal(liv(r, "Freno attivo sull'ultimo"), "ok"); assert.equal(r.tot.distributori.Is, 2); });
prova("carri in G nel treno in P: -25% nel calcolo, intero nel M18", () => { const r = K.calcola(treno(20, {}, i => i < 2 ? { freno: "G" } : {})); assert.equal(r.tot.mfM18, 1000); assert.equal(r.tot.mfCarri, 975); });
prova("1.200 t esatte: regola dei primi 5 non attiva; oltre sì", () => {
  assert.equal(liv(K.calcola(treno(20)), "Primi 5"), null);
  assert.equal(liv(K.calcola(treno(21)), "Primi 5"), "ko");
  assert.equal(liv(K.calcola(treno(21, {}, i => i < 5 ? { freno: "G" } : {})), "Primi 5"), "ok");
  assert.equal(liv(K.calcola(treno(21, {}, i => i < 6 ? { freno: "G" } : {})), "Primi 5"), "ko");
});
prova("locomotiva in P: vietata solo oltre 800 t", () => { const L = { locomotive: [loco({ freno: "P" })] }; assert.equal(liv(K.calcola(treno(13, L)), "Locomotiva di testa in P"), null); assert.equal(liv(K.calcola(treno(14, L)), "Locomotiva di testa in P"), "ko"); });
prova("quota G oltre 20%: frenatura mista", () => { const r = K.calcola(treno(10, {}, i => i < 4 ? { freno: "G" } : {})); assert.equal(liv(r, "Frenatura continua mista"), "warn"); assert.ok(r.tot.mista); });
prova("quota G a cavallo del 20% secondo le locomotive: si chiede verifica", () => assert.equal(liv(K.calcola(treno(10, {}, i => i < 2 ? { freno: "G" } : {})), "Veicoli in G: limite"), "warn"));
prova("lunghezza in P: 660 compreso", () => { const L = { locomotive: [loco({ lunghezza: 60 })] }; assert.equal(liv(K.calcola(treno(40, L, { tara: 20, netto: 0 })), "Lunghezza per freno P"), "ok"); assert.equal(liv(K.calcola(treno(40, L, i => ({ netto: 0, lunghezza: i ? 15 : 15.1 }))), "Lunghezza per freno P"), "ko"); });
prova("lunghezza al limite solo per i decimetri: si chiede verifica", () => { const L = { locomotive: [loco({ lunghezza: 60 })] }; assert.equal(liv(K.calcola(treno(40, L, { netto: 0, lunghezza: 14.99 })), "Lunghezza per freno P"), "ok"); assert.equal(liv(K.calcola(treno(40, { locomotive: [loco({ lunghezza: 60.2 })] }, { netto: 0, lunghezza: 14.99 })), "Lunghezza per freno P"), "warn"); });
prova("assi non frenati: 12 di più carri ko, un solo carro ok", () => {
  assert.equal(liv(K.calcola(treno(10, {}, i => i > 2 && i < 6 ? { freno: "isolato" } : {})), "Assi consecutivi"), "ko");
  assert.equal(liv(K.calcola(treno(10, {}, i => i > 2 && i < 5 ? { freno: "isolato" } : {})), "Assi consecutivi"), "ok");
  assert.equal(liv(K.calcola(treno(10, {}, i => i === 3 ? { freno: "isolato", assi: 12 } : {})), "Assi consecutivi"), "ok");
});
prova("ultimo isolato", () => assert.equal(liv(K.calcola(treno(10, {}, i => i === 9 ? { freno: "isolato" } : {})), "Freno attivo sull'ultimo"), "ko"));
prova("coda: 17 t, o 10 t se la metà posteriore è vuota", () => { assert.equal(liv(K.calcola(treno(10, {}, i => i > 7 ? { mf: 6 } : {})), "Massa frenata in coda"), "warn"); assert.equal(liv(K.calcola(treno(10, {}, i => i >= 5 ? { netto: 0, mf: 6 } : {})), "Massa frenata in coda"), "ok"); });
prova("sotto il 50%", () => assert.equal(liv(K.calcola(treno(10, {}, { mf: 20 })), "Minimo del 50%"), "ko"));
prova("oltre 1.600 t: tutto in G e percentuali per lunghezza", () => {
  const G = { freno: "G" }; const r = K.calcola(treno(30, G, G)); assert.equal(liv(r, "Tutto il treno in G"), "ok"); assert.equal(liv(r, "Massa frenata per treni oltre"), "ok"); assert.equal(liv(r, "Treno oltre 1.600"), "warn");
  assert.equal(liv(K.calcola(treno(30)), "Tutto il treno in G"), "ko");
  assert.equal(liv(K.calcola(treno(30, G, { freno: "G", mf: 35 })), "Massa frenata per treni oltre"), "warn");
});
prova("prestazione e attacchi dal file norme", () => {
  const N = { prestazioni: { X: { 10: 1000 } }, attacchi: { 10: 900 } }, c = (m) => K.calcola(treno(1, { gdp: 10 }, { tara: m, netto: 0, assi: 100, lunghezza: 500 }), N);
  assert.equal(liv(c(900), "Prestazione massima"), "ok"); assert.equal(liv(c(900), "Organi"), "ok"); assert.equal(liv(c(1003), "Prestazione massima"), "warn"); assert.equal(liv(c(1006), "Prestazione massima"), "ko"); assert.equal(liv(c(1003), "Organi"), "ko");
  assert.equal(liv(K.calcola(treno(1)), "Prestazione e attacchi non"), "warn");
});
prova("NEV errato e ripetuto", () => { const t = treno(3); t.carri[0].nev = "318045000001"; t.carri[2].nev = t.carri[1].nev; if (K.nevValido(t.carri[0].nev)) t.carri[0].nev = "318045000002"; const r = K.calcola(t); assert.equal(liv(r, "Carro 1: NEV"), "ko"); assert.equal(liv(r, "NEV ripetuto"), "ko"); });
prova("trainante sé stessa: massa rimorchiata invariata, verifica richiesta", () => { const r = K.calcola(treno(10, { locomotive: [loco(), loco({ sigla: "L2", stato: "trainante" })] })); assert.equal(r.tot.mr, 600); assert.equal(r.tot.massaDaFrenare, 760); assert.equal(r.tot.massaTreno, null); assert.equal(liv(r, "Locomotiva trainante"), "warn"); });
prova("linea C3: oltre 20 t/asse", () => { assert.equal(liv(K.calcola(treno(2, { catLinea: "C3" }, { netto: 61 })), "carro 1: oltre la categoria"), "warn"); assert.equal(liv(K.calcola(treno(2, { catLinea: "C3" }, { netto: 65 })), "carro 1: oltre la categoria"), "ko"); });
prova("BFC: tonnellate intere, massa per eccesso e frenata per difetto", () => {
  const r = K.calcola(treno(1, { locomotive: [loco({ massa: 80, mf: 80, freno: "P" })] }, { tara: 119.2, netto: 0, mf: 116.9 })).tot; // esatta 196,9/199,2 = 98,8 → 98; BFC 196/200 = 98
  assert.deepEqual([r.bfc.massa, r.bfc.mf, r.bfc.perc], [200, 196, 98]);
  const s = K.calcola(treno(1, { locomotive: [loco({ massa: 80, mf: 80, freno: "P" })] }, { tara: 119.2, netto: 0, mf: 115.9 })).tot; // esatta 98,3; BFC 195/200 = 97
  assert.equal(s.perc72, 98); assert.equal(s.perc, 97); assert.equal(s.bfc.sigla, 95);
});
prova("sigla: multiplo di 5 per difetto, massimo 100", () => { const f = mf => K.calcola(treno(10, {}, { mf })).tot; assert.ok(f(58).bfc.sigla % 5 === 0); assert.ok(f(70).perc > 105); assert.equal(f(70).bfc.sigla, 100); });
prova("categoria M18: A, B2, C3, D4; 20-20,5 t/asse da verificare", () => {
  const c = n => { const r = K.calcola(treno(2, {}, { netto: n })); return [r.tot.catM18, liv(r, "Carri fra 20")]; };
  assert.deepEqual(c(40), ["A", null]); assert.deepEqual(c(50), ["B2", null]); assert.deepEqual(c(58), ["C3", null]); assert.deepEqual(c(61.5), ["C3", "warn"]); assert.deepEqual(c(63), ["D4", null]);
});
prova("la velocità resta sempre da verificare", () => assert.equal(liv(K.calcola(treno(10)), "Velocità massima non"), "warn"));
console.log(`\n${n} prove superate`);
