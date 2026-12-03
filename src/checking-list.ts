import type { ResultadoExamen } from "./examen";
import { fmtFechaEn } from "./fechas";
import { manualEnIngles, reglaEnIngles, textoEnIngles } from "./ingles";
import { sumarHabiles } from "./lc";
import type { ReglaPresentacion } from "./presentacion";
import type { LcInfo } from "./types";

/**
 * El papel que el examinador firma, y el aviso que el banco manda si rechaza.
 *
 * El examen produce hallazgos; esto los convierte en los dos documentos que de verdad salen del
 * escritorio: la hoja de revisión que queda en el expediente, y —cuando hay discrepancias— el
 * aviso del artículo 16, que tiene forma obligatoria y plazo.
 *
 * El artículo 16(c) es muy concreto sobre qué tiene que decir ese aviso: que el banco rechaza,
 * **cada** discrepancia por la que rechaza, y qué está haciendo con los documentos. El 16(d) da
 * el plazo: a más tardar al cierre del quinto día hábil siguiente al de la presentación. Y el
 * 16(f) es la razón por la que esto importa tanto: un banco que no avisa en forma y en plazo
 * **pierde el derecho a alegar que los documentos no cumplían**.
 *
 * Dos decisiones sobre estos textos:
 *
 * 1. **Van en inglés, fechas y hallazgos incluidos**, aunque el código esté en español. Los textos
 *    de los hallazgos los traduce `ingles.ts`, con un test que exige cobertura sobre el expediente
 *    real: una regla nueva sin traducir hace fallar la suite antes de llegar a un aviso. El aviso se transmite al banco
 *    presentador, que puede estar en Colombo o en Londres, y por telecomunicación (el MT734 de
 *    SWIFT existe justamente para esto). Un aviso en español no le sirve a quien lo recibe, y
 *    el 16(c) exige que diga cosas concretas: si el destinatario no las entiende, no las dijo.
 * 2. **Ninguno de los dos afirma nada que no sea verdad.** El aviso afirmaba «se cursa dentro
 *    del plazo del artículo 16(d)» de manera incondicional, incluso emitido tres semanas tarde.
 *    Esa frase es exactamente la que un tribunal o un banco corresponsal va a leer, y era falsa
 *    justo en el caso en que más importa. Ahora el texto dice en qué situación está de verdad,
 *    y cuando está tarde nombra el 16(f), que es la consecuencia.
 */

/* ──────────────────────────── la hoja de revisión ──────────────────────────── */

/**
 * Corta un párrafo a 96 columnas por palabras.
 *
 * Estos textos se pegan en un correo, se imprimen o se transmiten tal cual. Una línea de 300
 * caracteres —como el destino del 16(c)(iii), que sigue la letra del artículo y es larga— llega
 * cortada de cualquier manera del otro lado.
 */
function envolver(texto: string, columnas = 96): string[] {
  const out: string[] = [];
  let actual = "";
  for (const palabra of texto.split(/\s+/)) {
    if (actual === "") actual = palabra;
    else if (`${actual} ${palabra}`.length <= columnas) actual = `${actual} ${palabra}`;
    else {
      out.push(actual);
      actual = palabra;
    }
  }
  if (actual) out.push(actual);
  return out;
}

export interface EncabezadoChecking {
  /** quién presentó los documentos */
  presentador?: string | null;
  /** quién examina */
  examinador?: string | null;
  /** cuándo se presentaron */
  fechaPresentacion: Date;
}

const GRUPO: [RegExp, string][] = [
  [/^46A/, "Documents required (field 46A)"],
  [/^47A/, "Additional conditions (field 47A)"],
  [/^ISBP/, "Standard banking practice"],
  [/^UCP 600 14d/, "Consistency between documents"],
  [/^UCP 600/, "UCP 600 rules"],
  [/^(48|44C)/, "Time limits"],
  [/^(32B|39A|59)/, "Amount and beneficiary"],
];

function grupoDe(fuente: string): string {
  for (const [re, nombre] of GRUPO) if (re.test(fuente)) return nombre;
  return "Other";
}

const MARCA: Record<ReglaPresentacion["estado"], string> = {
  OK: "[ok]",
  DISCREPANCIA: "[DISCREPANCY]",
  FALTA: "[MISSING]",
  ATENCION: "[check]",
  SIN_DATO: "[no data]",
};

/**
 * La hoja de revisión, en texto plano.
 *
 * Se imprime, se archiva o se pega en un correo tal cual. Cada renglón lleva el campo o el
 * artículo que lo funda, porque es lo que el examinador necesita si después tiene que defender
 * su decisión. Y trae **todos** los renglones, no solo los hallazgos: la hoja es la constancia
 * de qué se miró, y una que solo listara problemas no dejaría ver qué quedó comprobado.
 */
export function checkingList(lc: LcInfo, r: ResultadoExamen, enc: EncabezadoChecking): string {
  const L: string[] = [];
  const linea = (s = "") => L.push(s);
  const num = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2 });

  linea("DOCUMENT EXAMINATION SHEET");
  linea("==========================");
  linea();
  linea(`Documentary credit    ${lc.numero}`);
  if (lc.bancoEmisor) linea(`Issuing bank          ${lc.bancoEmisor}`);
  if (lc.monto !== null && lc.monto !== undefined) {
    linea(`Amount                ${lc.moneda ?? ""} ${num(lc.monto)}`);
  }
  if (lc.vencimiento) linea(`Expiry                ${lc.vencimiento}`);
  if (enc.presentador) linea(`Presented by          ${enc.presentador}`);
  linea(`Date of presentation  ${fmtFechaEn(enc.fechaPresentacion)}`);
  linea(
    `Examination period    until ${fmtFechaEn(sumarHabiles(enc.fechaPresentacion, 5))} (5 banking days, UCP 600 art. 14(b))`,
  );
  linea();

  linea("RESULT");
  linea("------");
  linea(`Items examined        ${r.reglas.length}`);
  linea(`Discrepancies         ${r.discrepancias}`);
  linea(`Missing documents     ${r.faltan}`);
  linea(`To check by hand      ${r.atencion}`);
  if (r.diasParaPresentar !== null) {
    linea(
      r.diasParaPresentar >= 0
        ? `Presentation period   ${r.diasParaPresentar} days left`
        : `Presentation period   EXPIRED ${-r.diasParaPresentar} days ago`,
    );
  }
  if (r.feePorJuego !== null) linea(`Discrepancy fee       ${lc.moneda ?? ""} ${r.feePorJuego} per set`);
  linea();

  const grupos = new Map<string, ReglaPresentacion[]>();
  for (const cru of r.reglas) {
    const x = reglaEnIngles(cru);
    const g = grupoDe(x.fuente);
    const lista = grupos.get(g) ?? [];
    lista.push(x);
    grupos.set(g, lista);
  }
  for (const [g, items] of grupos) {
    linea(g.toUpperCase());
    linea("-".repeat(g.length));
    for (const x of items) {
      linea(`${MARCA[x.estado].padEnd(15)} ${x.fuente.padEnd(24)} ${x.regla}`);
      if (x.evidencia) linea(`${" ".repeat(16)}${x.evidencia}`);
    }
    linea();
  }

  if (r.avisosDeLectura.length > 0) {
    linea("HOW SOME FIGURES WERE READ");
    linea("--------------------------");
    for (const a of r.avisosDeLectura) linea(`  ${textoEnIngles(a)}`);
    linea();
  }

  if (r.manuales.length > 0) {
    linea("WHAT THIS EXAMINATION DOES NOT CHECK");
    linea("------------------------------------");
    linea("These cannot be settled by reading a scan. Check them on the paper before signing.");
    for (const cru of r.manuales) {
      const m = manualEnIngles(cru);
      linea(`  · ${m.que} (${m.fuente})`);
    }
    linea();
  }

  linea("Examined by: ".padEnd(40, ".") + `  ${enc.examinador ?? ""}`);
  linea("Date and signature: ".padEnd(40, "."));
  linea();
  linea("This sheet records the result of an assisted examination. The decision to honour, negotiate");
  linea("or refuse the presentation rests with the examiner who signs it.");
  return L.join("\n");
}

/* ─────────────────────────── el aviso de rechazo ─────────────────────────── */

/** Qué hace el banco con los documentos, en los términos del artículo 16(c)(iii). */
export type DestinoDocumentos =
  | "RETIENE_ESPERANDO_INSTRUCCIONES"
  | "RETIENE_ESPERANDO_DISPENSA"
  | "DEVUELVE"
  | "SEGUN_INSTRUCCIONES_PREVIAS";

/**
 * Los cuatro destinos son los del 16(c)(iii), y el texto de cada uno sigue de cerca la letra del
 * artículo: es lo único que el artículo admite decir, y una redacción propia que se aparte puede
 * hacer que el aviso no cumpla.
 */
const TEXTO_DESTINO: Record<DestinoDocumentos, string> = {
  RETIENE_ESPERANDO_INSTRUCCIONES: "We are holding the documents pending further instructions from you.",
  RETIENE_ESPERANDO_DISPENSA:
    "We are holding the documents until we receive a waiver from the applicant and agree to accept it, or until we receive further instructions from you prior to agreeing to accept a waiver.",
  DEVUELVE: "We are returning the documents to you.",
  SEGUN_INSTRUCCIONES_PREVIAS: "We are acting in accordance with instructions previously received from you.",
};

export interface AvisoRechazo {
  /** el texto listo para transmitir */
  texto: string;
  /** cuántas discrepancias se invocan */
  discrepancias: number;
  /** el último día hábil para transmitirlo (UCP 600 art. 16d) */
  limite: Date;
  /** true si al generarlo ya se pasó el plazo */
  fueraDePlazo: boolean;
}

/**
 * El motivo de rechazo de un hallazgo, redactado como motivo.
 *
 * El título de una regla dice lo que el crédito o las UCP **piden** —«Presentada dentro de 21 días del BL y
 * antes del vencimiento»—, que es lo que conviene leer en la mesa al lado de su estado. En un aviso de
 * rechazo ese mismo texto, solo, **afirma que la presentación cumple**: el campo 77J del MT734 salía con
 * «2. Presented within 21 days of the bill of lading date and before expiry» y «3. The total drawn does not
 * exceed the credit». El 16 (c) (ii) pide *«each discrepancy in respect of which the bank refuses»*, y la
 * lista es final (Opinión R 431: *«one opportunity in which to give the reason(s) for refusal»*): un motivo
 * que se lee al revés es un motivo mal dado.
 *
 * Cuatro formas, de la más específica a la general:
 *
 * - **las clásicas llevan el nombre que un banco les da** —presentación tardía, crédito vencido, embarque
 *   tardío, crédito excedido—, seguido de los hechos;
 * - **el documento que no está en el paquete**: «Not presented» y la línea del 46A;
 * - **el cruce entre documentos** (id `cruce-…`) ya dice el hecho en el título —«invoice says X, bill of
 *   lading says Y»— y va tal cual; su evidencia es un consejo al beneficiario y no va en un mensaje entre
 *   bancos;
 * - **el resto**: «Not complied with» delante de la exigencia, y lo que el documento dice si es breve.
 *
 * Los hechos son la evidencia hasta la primera raya: lo que sigue es la explicación o la cita, que en la mesa
 * sirve y en un 77J de cincuenta renglones no entra.
 */
const MOTIVOS_CLASICOS: [RegExp, string][] = [
  [/^plazo$/, "Late presentation"],
  [/^giro-vencimiento$/, "Presented after the expiry of the credit"],
  [/^ultimo-embarque$/, "Late shipment"],
  [/^(giro-saldo|fac-monto)$/, "Credit overdrawn"],
  [/^giro-parciales$/, "Partial drawing not allowed"],
  // la factura (art. 18)
  [/^(ucp-18a-i|fac-emisor)$/, "Invoice not issued by the beneficiary"],
  [/^ucp-18a-ii$/, "Invoice not made out in the name of the applicant"],
  [/^ucp-18a-iii$/, "Invoice not in the currency of the credit"],
  [/^ucp-18c$/, "Description of goods not as per credit"],
  [/^ucp-18c-incoterm$/, "Trade term not as per credit"],
  // el documento de transporte (arts. 19 a 27)
  [/^ucp-firma-transporte$/, "Transport document not signed as required"],
  [/^ucp-20a-iv$/, "Full set of originals not presented"],
  [/^ucp-20a-vi$/, "Transport document subject to a charter party"],
  [/^ucp-23a-iii$/, "Air transport document without a date of issuance"],
  [/^ucp-26a$/, "Goods loaded on deck"],
  [/^ucp-27$/, "Transport document not clean"],
  // el seguro (art. 28)
  [/^ucp-28e$/, "Insurance document dated later than the date of shipment"],
  [/^ucp-28f-i$/, "Insurance not in the currency of the credit"],
  [/^ucp-28f-ii$/, "Insufficient insurance cover"],
  // los ejemplares del 46A
  [/^46A\+\d+-ejemplares$/, "Number of originals and copies not as required"],
];

/** Hasta dónde entran los hechos en el motivo: más largo que esto es una explicación, no un hecho. */
const MAX_HECHOS = 160;

/**
 * Los hechos de una evidencia: lo que va antes de la primera raya.
 *
 * La raya separa el hecho de su explicación —«BL 08-nov → límite 30/11 · presentada 2/12 — el límite caía en
 * un día cerrado…»—, y dos formas la rompían. Una raya **dentro de una cita** es del papel y no nuestra:
 * «dice "ABC INSURANCE LTD — SIGNED BY ABC"» se cortaba en la mitad de la cita y el motivo salía con una
 * comilla abierta. Y cuando la evidencia usa la raya como dos puntos —«presentado — originales: 3, copias:
 * 1»— lo que queda antes es una palabra suelta, y «… - presented» al final de un motivo no dice nada. En los
 * dos casos no hay hechos breves que rescatar, y el motivo va sin ellos.
 */
function hechosDe(evidencia: string): string {
  let enCita = false;
  let corte = evidencia.length;
  for (let i = 0; i < evidencia.length; i++) {
    if (evidencia[i] === '"') enCita = !enCita;
    else if (!enCita && evidencia.startsWith(" — ", i)) {
      corte = i;
      break;
    }
  }
  const hechos = evidencia.slice(0, corte).trim();
  const esUnaPalabraSuelta = corte < evidencia.length && !/["\d]/.test(hechos) && hechos.split(/\s+/).length < 3;
  return esUnaPalabraSuelta || hechos.length > MAX_HECHOS ? "" : hechos;
}

/**
 * Las reglas que hablan del banco y no de los documentos.
 *
 * `aviso-16d` sale en DISCREPANCIA cuando el plazo para cursar el aviso ya venció: es lo que el examinador
 * tiene que ver primero, y **no es una discrepancia de la presentación**. Entraba igual en la lista —el
 * filtro era «todo lo que esté en DISCREPANCIA o en FALTA»—, así que el aviso de rechazo, el 77J del MT734,
 * el del MT750 y las condiciones del MT752 salían con «N. The deadline to give notice has passed: the bank
 * is precluded from claiming discrepancies», numerado entre los motivos y cursado a otro banco. El propio
 * aviso ya dice en qué situación está, en su párrafo del plazo: ahí va, y no entre lo que se le reprocha al
 * beneficiario. Y con el juego conforme y el examen corrido tarde, esa regla sola armaba un aviso de rechazo
 * sin ninguna discrepancia de verdad.
 */
const REGLAS_DEL_BANCO = /^aviso-16d$/;

/** Las reglas por las que se puede rechazar: las de los documentos que están en DISCREPANCIA o en FALTA. */
export function reglasInvocables(r: Pick<ResultadoExamen, "reglas">): ReglaPresentacion[] {
  return r.reglas.filter((x) => (x.estado === "DISCREPANCIA" || x.estado === "FALTA") && !REGLAS_DEL_BANCO.test(x.id));
}

/** Los motivos de rechazo de un examen, redactados: lo que va en el 77J y en las condiciones del MT752. */
export function motivosDeRechazo(r: Pick<ResultadoExamen, "reglas">): string[] {
  return reglasInvocables(r).map((x) => motivoDeRechazo(x));
}

export function motivoDeRechazo(regla: ReglaPresentacion, opciones: { conHechos?: boolean } = {}): string {
  const x = reglaEnIngles(regla);
  const hechos = opciones.conHechos === false ? "" : hechosDe(x.evidencia ?? "");
  if (regla.estado === "FALTA" && /^(Not in the set|No está en el paquete)\b/.test(x.evidencia ?? "")) {
    return `Not presented: ${x.regla}`;
  }
  const clasico = MOTIVOS_CLASICOS.find(([re]) => re.test(regla.id))?.[1];
  if (clasico) return hechos ? `${clasico}: ${hechos}` : clasico;
  /* El cruce se reconoce por su id y no por el verbo del título: «CERTIFICATE OF AUSTRALIAN ORIGIN…: states
     origin AUSTRALIAN» es la exigencia de un solo certificado, y por traer «states» salía como «Conflicting
     data» — un conflicto entre documentos que no existe. */
  if (/^cruce-/.test(regla.id)) return `Conflicting data: ${x.regla}`;
  return `Not complied with: ${x.regla}${hechos ? ` - ${hechos}` : ""}`;
}

/**
 * El aviso único del artículo 16(c).
 *
 * Tiene que decir tres cosas y las tres van, en este orden: que se rechaza, **cada** discrepancia
 * por la que se rechaza, y qué se hace con los documentos. Un aviso incompleto o tardío le hace
 * perder al banco el derecho a alegar el incumplimiento (art. 16f), así que el plazo se calcula y
 * el texto dice en qué situación está de verdad.
 *
 * Devuelve `null` si no hay nada que rechazar: un aviso sin discrepancias no existe.
 */
export function avisoDeRechazo(
  lc: LcInfo,
  r: ResultadoExamen,
  opciones: {
    fechaPresentacion: Date;
    hoy: Date;
    destino: DestinoDocumentos;
    presentador?: string | null;
    banco?: string | null;
  },
): AvisoRechazo | null {
  const motivos = reglasInvocables(r)
    // Cada discrepancia invocada va en inglés: el 16(c) exige que esté expresada, y una que el
    // destinatario no entiende no está expresada.
    .map((cruda) => ({ ...reglaEnIngles(cruda), cruda }));
  if (motivos.length === 0) return null;

  const limite = sumarHabiles(opciones.fechaPresentacion, 5);
  // El 16(d) dice «al cierre del quinto día hábil», así que el propio día del límite está en
  // plazo. Ambas fechas son de calendario, sin hora, y la comparación es por día.
  const fueraDePlazo = opciones.hoy.getTime() > limite.getTime();

  const L: string[] = [];
  const linea = (s = "") => L.push(s);

  linea(`NOTICE OF REFUSAL — DOCUMENTARY CREDIT ${lc.numero}`);
  linea();
  if (opciones.presentador) linea(`To:      ${opciones.presentador}`);
  if (opciones.banco) linea(`From:    ${opciones.banco}`);
  linea(`Date:    ${fmtFechaEn(opciones.hoy)}`);
  linea(`Presentation received on ${fmtFechaEn(opciones.fechaPresentacion)}`);
  linea();

  // i) que el banco rechaza honrar o negociar
  linea("Under article 16 of UCP 600 we hereby give notice that we are REFUSING to honour or");
  linea("negotiate the presentation referred to above, on account of the following discrepancies:");
  linea();

  // ii) cada discrepancia por la que rechaza
  motivos.forEach((m, i) => {
    // El motivo y no el título de la regla: el título es la exigencia, y solo afirmaría que cumple.
    const motivo = motivoDeRechazo(m.cruda, { conHechos: false });
    const esCruce = motivo.startsWith("Conflicting data: ");
    for (const [k, l] of envolver(motivo, 92).entries()) {
      linea(k === 0 ? `${String(i + 1).padStart(2, " ")}. ${l}` : `    ${l}`);
    }
    /* La evidencia de un cruce entre documentos es un consejo al beneficiario —«Align the description of
       the packages before presenting»—, que sirve en la mesa y no va en un aviso que firma un banco: el
       hecho ya está entero en el motivo. */
    if (m.evidencia && !esCruce) linea(`    ${m.evidencia}`);
    linea(`    (${m.fuente})`);
  });
  linea();

  // iii) qué hace con los documentos
  for (const l of envolver(`${TEXTO_DESTINO[opciones.destino]} (UCP 600 art. 16(c)(iii))`)) linea(l);
  linea();

  // El plazo, diciendo la verdad sobre en qué situación está este aviso.
  if (fueraDePlazo) {
    linea(`WARNING — The time limit under UCP 600 art. 16(d) expired on ${fmtFechaEn(limite)}.`);
    linea("This notice is being given after the time limit. Under art. 16(f) a bank that fails to act");
    linea("in accordance with article 16 is not entitled to claim that the documents do not constitute");
    linea("a complying presentation. Consider this before transmitting.");
  } else {
    linea(`This notice is given within the time limit of UCP 600 art. 16(d), which runs until`);
    linea(`${fmtFechaEn(limite)} — the fifth banking day following the day of presentation.`);
  }
  linea();

  // Dos avisos al que firma, que no son parte del 16(c) pero cambian lo que tiene que hacer.
  linea("Notes for the sender, not part of the notice:");
  linea("· This is the single notice required by art. 16(c). Any discrepancy not stated above cannot");
  linea("  be raised later in respect of this presentation.");
  linea("· The time limit above counts Saturdays and Sundays as non-banking days and does not know");
  linea("  about bank holidays in your jurisdiction. Check the calendar before relying on it.");

  return { texto: L.join("\n"), discrepancias: motivos.length, limite, fueraDePlazo };
}

/* ─────────────────────── el reloj del artículo 16 ─────────────────────── */

export interface PlazoDeAviso {
  /** el último día hábil para transmitir el aviso (art. 16d) */
  limite: Date;
  /** cuántos días hábiles quedan contando hoy; 0 = hoy es el último; negativo = ya venció */
  habilesRestantes: number;
  vencido: boolean;
}

/**
 * Cuánto falta para que se cierre el plazo del artículo 16(d).
 *
 * Es la cuenta que decide si el banco todavía puede rechazar. Al quinto día hábil siguiente a la
 * presentación, al cierre, el derecho se pierde (art. 16f) y los documentos quedan honrados por
 * omisión, con discrepancias y todo. Por eso el número tiene que estar a la vista y no escondido
 * dentro de un documento que hay que generar para enterarse.
 *
 * `habilesRestantes` cuenta el día de hoy: si hoy es el último día, devuelve 0, no 1. Y los
 * feriados bancarios no se conocen, así que un 1 puede ser en realidad un 0.
 */
export function plazoDeAviso(fechaPresentacion: Date, hoy: Date, feriados: Date[] = []): PlazoDeAviso {
  const limite = sumarHabiles(fechaPresentacion, 5, feriados);
  const esFeriado = (x: Date) =>
    feriados.some(
      (f) => f.getFullYear() === x.getFullYear() && f.getMonth() === x.getMonth() && f.getDate() === x.getDate(),
    );
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const h = dia(hoy);
  const l = dia(limite);

  if (h.getTime() > l.getTime()) {
    // cuántos hábiles se pasó, en negativo
    let pasados = 0;
    const cursor = new Date(l);
    while (cursor.getTime() < h.getTime()) {
      cursor.setDate(cursor.getDate() + 1);
      const dow = cursor.getDay();
      if (dow !== 0 && dow !== 6 && !esFeriado(cursor)) pasados += 1;
    }
    return { limite, habilesRestantes: -pasados, vencido: true };
  }

  let quedan = 0;
  const cursor = new Date(h);
  while (cursor.getTime() < l.getTime()) {
    cursor.setDate(cursor.getDate() + 1);
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6 && !esFeriado(cursor)) quedan += 1;
  }
  return { limite, habilesRestantes: quedan, vencido: false };
}
