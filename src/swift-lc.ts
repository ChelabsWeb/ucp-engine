import type { CamposDoc, RequisitosLC } from "./consistencia";
import { anioDeDosCifras, fmtFecha } from "./fechas";
import { parseTolerancia } from "./lc";
import type { LcInfo } from "./types";

/**
 * Parser DETERMINISTA de cartas de crédito en formato SWIFT (MT700 / MT710; un MT707 —enmienda—
 * tiene otra semántica en el campo 21 y NO se parsea con esto).
 *
 * Caso de referencia CSU2025099: el banco avisador (Litoral) reenvía por mail el mensaje SWIFT tal
 * cual, con los campos numerados (31D, 44C, 46A, 47A, 48…). Eso no necesita IA: se parsea y
 * listo — gratis, exacto y sin alucinaciones. La IA queda para las LC escaneadas o en prosa.
 *
 * Soporta las dos formas habituales:
 *   :31D:250630URUGUAY                      (raw)
 *   31D: Date and Place of Expiry\n 250630 URUGUAY   (como lo imprimen los bancos)
 */

export interface CampoSwift {
  tag: string;
  lineas: string[];
}

const RE_TAG = /^\s*:?(\d{2}[A-Z]?)\s*:\s*(.*)$/;
/* la primera línea de un campo "impreso" es su nombre en inglés (sin dígitos) */
const RE_ETIQUETA = /^['"]?[A-Za-z][A-Za-z' ",./&()-]*$/;

/** ¿Parece un mensaje SWIFT? Al menos tres campos MT7xx conocidos. */
export function esMensajeSwift(texto: string): boolean {
  const tags = new Set<string>();
  for (const l of texto.split(/\r?\n/)) {
    const m = RE_TAG.exec(l);
    if (m && CONOCIDOS.has(m[1])) tags.add(m[1]);
  }
  return tags.size >= 3;
}

// incluye los campos propios del MT707 (enmienda): 26E número, 30 fecha, 31E nuevo vencimiento,
// 33B/34B monto, 46B/47B agregados y 79 texto libre — sin ellos el tokenizador los pegaba al campo anterior
const CONOCIDOS = new Set([
  "27",
  "40A",
  "40B",
  "40E",
  "20",
  "21",
  "23",
  "26E",
  "30",
  "31C",
  "31D",
  "31E",
  "32B",
  "33B",
  "34B",
  "39A",
  "39B",
  "39C",
  "41A",
  "41D",
  "42C",
  "42A",
  "42D",
  "42P",
  "43P",
  "43T",
  "44A",
  "44E",
  "44F",
  "44B",
  "44C",
  "44D",
  "45A",
  "46A",
  "46B",
  "47A",
  "47B",
  "48",
  "49",
  "50",
  "51A",
  "52A",
  "52D",
  "53A",
  "57A",
  "57D",
  "59",
  "71B",
  "71D",
  "72Z",
  "78",
  "79",
]);

/**
 * Los nombres impresos de los campos MT700/710.
 *
 * Son los del estándar SWIFT, no una invención de cada banco: el que imprime el mensaje pone el
 * nombre oficial. Sirven para separar el nombre del VALOR cuando vienen pegados en un renglón,
 * que es como salen de un PDF. Un nombre que no esté acá no rompe nada: ese campo queda con el
 * título adelante, igual que antes.
 */
const NOMBRE_DEL_CAMPO: Record<string, string> = {
  "27": "Sequence of Total",
  "40A": "Form of Documentary Credit",
  "40B": "Form of Documentary Credit",
  "40E": "Applicable Rules",
  "20": "Sender's Reference",
  "21": "Documentary Credit Number",
  "23": "Reference to Pre-Advice",
  "26E": "Number of Amendment",
  "30": "Date of Amendment",
  "31C": "Date of Issue",
  "31D": "Date and Place of Expiry",
  "31E": "New Date of Expiry",
  "32B": "Currency Code, Amount",
  "33B": "Currency Code, Amount",
  "34B": "Currency Code, Amount",
  "39A": "Percentage Credit Amt Tolerance",
  "39B": "Maximum Credit Amount",
  "39C": "Additional Amounts Covered",
  "41A": "Available With...By... - BIC",
  "41D": "Available With...By... - Name&Addr",
  "42C": "Drafts at...",
  "42A": "Drawee - FI BIC",
  "42D": "Drawee - Name & Address",
  "42P": "Deferred Payment Details",
  "43P": "Partial Shipments",
  "43T": "Transhipment",
  "44A": "Place of Taking in Charge/Dispatch",
  "44E": "Port of Loading/Airport of Dep.",
  "44F": "Port of Discharge/Airport of Dest",
  "44B": "Place of Final Destination/Delivery",
  "44C": "Latest Date of Shipment",
  "44D": "Shipment Period",
  "45A": "Description of Goods and/or Services",
  "46A": "Documents Required",
  "46B": "Documents Required",
  "47A": "Additional Conditions",
  "47B": "Additional Conditions",
  "48": "Period for Presentation in Days",
  "49": "Confirmation Instructions",
  "50": "Applicant",
  "51A": "Applicant Bank - FI BIC",
  "52A": "Issuing Bank - FI BIC",
  "52D": "Issuing Bank - Name & Address",
  "53A": "Reimbursement Bank - FI BIC",
  "57A": "'Advise Through' Bank - FI BIC",
  "57D": "'Advise Through' Bank - Name & Addr",
  "59": "Beneficiary - Name & Address",
  "71B": "Charges",
  "71D": "Charges",
  "72Z": "Sender to Receiver Information",
  "78": "Instr to Payg/Accptg/Negotg Bank",
  "79": "Narrative",
};

/**
 * Le devuelve los renglones a un SWIFT que llegó en una sola línea.
 *
 * Así sale de un PDF, que es como el banco avisa el crédito: por mail, con el mensaje adjunto.
 * Al extraer ese texto **los saltos de línea no existen** —lo que en el papel se ve como renglones
 * es el renderizado— y el parser determinista no reconocía nada: cero campos, `parseMT700` null,
 * y el crédito se iba al camino de la IA, que cuesta y alucina, para leer un mensaje que es
 * perfectamente estructurado.
 *
 * Hace dos cosas, las dos necesarias:
 *   1. corta antes de cada tag conocido, que es lo que `tokenizarSwift` espera encontrar al
 *      principio de un renglón;
 *   2. separa el NOMBRE impreso del campo de su valor. Sin esto el número de crédito sale como
 *      «Documentary Credit Number LCMRDN25000471», y así se compara contra los documentos.
 *
 * Si el mensaje ya tenía sus renglones, lo devuelve intacto: se nota porque ya tokeniza.
 */
export function normalizarSwiftDePdf(texto: string): string {
  if (tokenizarSwift(texto).length >= 3) return texto;
  const tags = [...texto.matchAll(/(?:^|\s)(\d{2}[A-Z]?)\s*:\s*/g)].filter((m) => CONOCIDOS.has(m[1] ?? ""));
  if (tags.length < 3) return texto;

  const partes: string[] = [];
  for (const [i, m] of tags.entries()) {
    const tag = m[1] ?? "";
    const desde = (m.index ?? 0) + m[0].length;
    const hasta = i + 1 < tags.length ? (tags[i + 1]?.index ?? texto.length) : texto.length;
    let valor = texto.slice(desde, hasta).trim();
    const nombre = NOMBRE_DEL_CAMPO[tag];
    /* El nombre se compara sin distinguir mayúsculas ni cuántos espacios hay: los bancos lo
       imprimen con el mismo texto pero no siempre con el mismo espaciado. */
    if (nombre) {
      const re = new RegExp(`^${nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}\\s*`, "i");
      valor = valor.replace(re, "").trim();
    }
    partes.push(`     ${tag}: ${nombre ?? ""}`.trimEnd());
    /*
     * Y los renglones de ADENTRO del campo: en el PDF quedaron como una tirada de espacios, que
     * es la sangría con que el banco imprime cada línea. Tres o más seguidos eran un salto.
     *
     * No es cosmético. El 42A trae el librado en cuatro líneas —BIC, banco, sucursal, ciudad— y
     * la letra a la vista lo copia TEXTUAL, sin el título: con los espacios pegados saldría
     * «CIBKCNBJ110             CHINA CITIC BANK…» impreso en un papel que va al banco. Lo mismo
     * las direcciones del 50 y el 59.
     */
    for (const linea of valor.split(/\s{3,}/)) {
      const l = linea.trim();
      if (l) partes.push(`          ${l}`);
    }
  }
  return partes.join("\n");
}

/** Separa el mensaje en campos {tag, lineas}. Lo que no pertenece a un campo se ignora. */
export function tokenizarSwift(texto: string): CampoSwift[] {
  const campos: CampoSwift[] = [];
  let actual: CampoSwift | null = null;
  for (const cruda of texto.split(/\r?\n/)) {
    const m = RE_TAG.exec(cruda);
    /*
     * Una etiqueta que no conocemos TAMBIÉN abre campo, siempre que venga en forma raw.
     *
     * `CONOCIDOS` es una lista escrita a mano y el formato crece —SR2026 agrega el 45H (posición
     * arancelaria) y el 44I (incoterm), y el 49G/49H ya existe—. Antes, la línea de un campo que no
     * estuviera en la lista caía al `if (actual)` del final y se agregaba, con su etiqueta adentro,
     * al campo que estuviera abierto. Por el orden de un MT700 ese campo suele ser el 45A, que es de
     * donde salen la cantidad del embarque y la descripción de la mercadería de los artículos 18 (c)
     * y 14 (e): el texto ajeno terminaba justo donde menos se tolera.
     *
     * El corte son los dos puntos del principio. En raw —`:49G:…`— la etiqueta es inequívoca. En la
     * forma impresa no se puede arriesgar: una condición del 47A que diga «12:00 NOON» calza con el
     * mismo patrón, y ahí la lista sigue mandando.
     */
    const raw = /^\s*:/.test(cruda);
    if (m && (CONOCIDOS.has(m[1]) || raw)) {
      actual = { tag: m[1], lineas: [] };
      campos.push(actual);
      const resto = m[2].trim();
      // SOLO en la forma impresa (sin ':' inicial) lo que sigue al tag es el NOMBRE del campo; en la
      // forma raw ":59:CEREALSUR S.A" es el valor (revisión 8-sep: se descartaba "IRREVOCABLE", "SIGHT"…)
      if (resto && !(!raw && RE_ETIQUETA.test(resto))) actual.lineas.push(resto);
      continue;
    }
    // fin del bloque de texto SWIFT (trailer) → no seguir capturando
    if (/^-{5,}\s*Message Trailer/i.test(cruda) || /^\{CHK:/.test(cruda.trim())) {
      actual = null;
      continue;
    }
    if (actual) {
      const l = cruda.trim();
      if (l) actual.lineas.push(l);
    }
  }
  return campos;
}

const campo = (cs: CampoSwift[], tag: string): string[] | null => cs.find((c) => c.tag === tag)?.lineas ?? null;
const texto = (cs: CampoSwift[], tag: string): string => (campo(cs, tag) ?? []).join(" ").replace(/\s+/g, " ").trim();

/** YYMMDD → "30-jun-25"; null si no es una fecha. */
export function fechaSwift(v: string | undefined | null): string | null {
  const m = /(\d{2})(\d{2})(\d{2})/.exec(v ?? "");
  if (!m) return null;
  const y = anioDeDosCifras(Number(m[1])),
    mo = Number(m[2]) - 1,
    d = Number(m[3]);
  const f = new Date(y, mo, d);
  if (f.getMonth() !== mo || f.getDate() !== d) return null;
  return fmtFecha(f);
}

/** "#54.150,00#" · "USD54150,00" · "54,150.00" → 54150. Coma decimal SWIFT, puntos de miles. */
export function montoSwift(v: string): { moneda: string | null; monto: number | null } {
  const moneda = /(?<![A-Za-z])([A-Z]{3})(?![A-Za-z])/.exec(v.replace(/\(.*?\)/g, ""))?.[1] ?? null;
  const num = /([\d][\d.,']*)/.exec(v.replace(/[A-Z()#: ]+(?=\d)/g, " "))?.[1] ?? null;
  if (!num) return { moneda, monto: null };
  let s = num.replace(/'/g, "");
  // SWIFT puro: la coma es el decimal ("54150,00"). Forma impresa: "#54.150,00#" o, en bancos
  // anglosajones, "54,150.00" — con los dos separadores, el ÚLTIMO es el decimal (revisión 8-sep)
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    // solo comas: decimal si el último grupo tiene 1-2 dígitos ("54150,00"); si no, miles ("1,234,567")
    s = /,\d{1,2}$/.test(s) ? s.replace(/,(?=\d{3}(,|$))/g, "").replace(",", ".") : s.replace(/,/g, "");
  }
  // sin coma: "54,150.00" no aplica; "54150.00" → tal cual; "54.150" (miles europeos) → ambiguo: si el
  // grupo tras el punto tiene 3 dígitos y no hay más puntos, se toma como miles
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return { moneda, monto: Number.isFinite(n) ? n : null };
}

/**
 * Lista "+1) … +2) …" (46A/47A) → ítems; las líneas de continuación se pegan al anterior.
 *
 * Y también parte los ítems que vienen PEGADOS en un mismo renglón, porque así llega el campo
 * cuando el crédito se extrae de un PDF: el banco lo avisa por mail con el SWIFT adjunto, y al
 * sacar ese texto los saltos de línea no existen —lo que se ve como renglones es el renderizado—.
 * Separando solo por línea, los once documentos del 46A entraban como uno, y el motor desestimaba
 * los otros diez con «el crédito no lo pide, así que no se examina»: cero discrepancias sobre un
 * paquete del que no miró casi nada, que es la peor forma de fallar que tiene este motor.
 */
export function listaSwift(lineas: string[] | null): string[] {
  if (!lineas) return [];
  const out: string[] = [];
  /*
   * Un ítem nuevo adentro del renglón, en las dos formas que usan los bancos:
   *
   *   «+3)CERTIFICATE OF ORIGIN»   el marcador del SWIFT, que va pegado al texto;
   *   «3. PACKING LIST / WEIGHT»   numeración corrida, que necesita espacio y MAYÚSCULA detrás.
   *
   * La segunda pide las tres condiciones juntas porque sin ellas se parten «NO.12,HARBOUR ROAD» y
   * «DTD 04.03.2025», que también llevan dígitos con punto y no abren ningún ítem. La primera no
   * las necesita: el «+» delante ya es inequívoco.
   *
   * **Y el punto de atrás no puede ser el de un número.** «…TO BE SHIPPED BEFORE 31.08.97. SHIPMENT OF
   * 100 PCT…» se partía delante del «97.»: el año de dos dígitos quedaba leído como el ítem noventa y
   * siete, el «97» desaparecía del ítem de verdad —que terminaba en «BEFORE 31.08.»— y el 47A pasaba a
   * tener **dos condiciones donde el crédito escribió una**. Lo encontró el laudo DOCDEX 204, cuyo 47A
   * es un calendario de embarques con tres fechas abreviadas.
   *
   * Es la **cuarta vez que la numeración rompe algo** —el «3.» metido en la clave de un certificado, el
   * «B/LS» del apareo, el «19.06.2018» de TA 896rev— y la tercera en esta misma función. El corte es
   * angosto por lo mismo que los anteriores: un punto precedido por un dígito pertenece al número, no
   * a la frase. Un «ACCEPTABLE. 2. PACKING LIST» sigue partiéndose, porque ahí el punto cierra una
   * palabra.
   */
  const partidas = lineas.flatMap((l) =>
    l.split(/(?:(?<=\s)|(?<=(?<![0-9])\.))(?=\d{1,2}[.)]\s+[A-Z])|(?<=\s)(?=\+\d{1,2}\))/),
  );
  for (const l of partidas) {
    /*
     * Un renglón que arranca con una fecha no abre ningún ítem.
     *
     * «…AS PER PURCHASE ORDER NO. RCPL/5174 DATED / 19.06.2018 AND P.I. NO. KID-1819/0054C…» es una
     * línea de continuación corriente, y el «19.» se leía como el número del ítem diecinueve: el
     * motor quedaba con una exigencia fantasma que sale **FALTA** —el crédito parecía pedir un
     * documento que nadie presentó— y encima **le comía el «19» al ítem de verdad**, así que el texto
     * de la exigencia también quedaba mal. Lo encontró la Opinión TA 896rev, cuyo 46A pide que la
     * factura certifique la orden de compra con su fecha.
     *
     * El corte es «dígitos, punto, dos dígitos, punto»: el token entero es una fecha y no un número
     * de ítem. Es la misma forma angosta que arregló `parseFecha` con «JUL.16».
     *
     * **La otra salida, que no se tomó:** exigir que el número sea el siguiente de la serie. Es más
     * general —atraparía cualquier arranque numérico, no solo una fecha— y rompe el 46A que saltea un
     * número, que lo escribe el banco emisor y nadie controla. Y exigir MAYÚSCULA detrás del número,
     * como hace el `split` de arriba, rompería «3. 3/3 ORIGINAL BILLS OF LADING», que es redacción
     * normal.
     */
    const arrancaConFecha = /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(l);
    const m = arrancaConFecha ? null : (/^\+?\s*(\d{1,2})[).]\s*(.*)$/.exec(l) ?? /^\+\s*(.*)$/.exec(l));
    if (m) out.push((m[2] ?? m[1]).trim());
    else if (out.length) out[out.length - 1] = `${out[out.length - 1]} ${l}`.replace(/\s+/g, " ");
    else out.push(l);
  }
  return out.map((s) => s.replace(/\s+/g, " ").replace(/\s+\./g, ".").trim()).filter(Boolean);
}

/** "Sender : NUBKGB2LXXX \n NORTHERN UNION BANK \n LONDON GB" → el nombre (línea siguiente al BIC). */
function senderDelHeader(texto: string): string | null {
  const lineas = texto.split(/\r?\n/);
  const i = lineas.findIndex((l) => /^\s*Sender\s*:/i.test(l));
  if (i === -1) return null;
  for (const l of lineas.slice(i + 1, i + 4)) {
    const t = l.trim();
    if (t && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(t) && !/^Receiver/i.test(t)) return t;
  }
  return null;
}

/** El nombre de un banco en 52A/57A: la línea que no es BIC (8 u 11 mayúsculas/dígitos). */
function nombreBanco(lineas: string[] | null): string | null {
  if (!lineas) return null;
  const sinBic = lineas.filter((l) => !ES_BIC.test(l.trim()));
  return sinBic[0]?.trim() || null;
}

/** La forma de un BIC: ocho caracteres, u once con el código de sucursal. */
const ES_BIC = /^[A-Z0-9]{8}([A-Z0-9]{3})?$/;

/**
 * El BIC de un campo de banco (52A, 57A, 41A), que es la primera línea.
 *
 * Hace falta además del nombre porque el nombre varía —«BANCO LITORAL (URUGUAY) S.A.» contra
 * «BANCO LITORAL URUGUAY SA»— y el BIC no. Con él se puede decir qué papel juega el banco que
 * examina, que es lo que decide qué le exigen las UCP.
 */
function bicDeCampo(lineas: string[] | null): string | null {
  return lineas?.map((l) => l.trim()).find((l) => ES_BIC.test(l)) ?? null;
}

/**
 * Con quién está disponible el crédito, como BIC, cuando el crédito lo nombra por el **41D**.
 *
 * El 41A trae el BIC y no hay nada que resolver. El 41D trae un nombre, y hasta acá el motor lo dejaba en
 * `null`: un banco designado por nombre quedaba como avisador o como «no nombrado», y perdía justo las dos
 * cosas que un designado necesita leer — que si honra le reembolsan (12 a y 7 c) y que su examen lo cubre
 * si el juego se pierde (35). Salió del caso TA 945rev, cuya reconstrucción tuvo que usar 41A para que la
 * regla del artículo 35 corriera.
 *
 * Se resuelve **solo con lo que el mismo mensaje dice**, de dos maneras:
 *
 * 1. **El nombre es el de un banco que el mensaje nombra con su BIC.** La impresión del MT 700 pone el
 *    nombre debajo del BIC en el 52A, el 57A y el encabezado; si el nombre del 41D es el de uno de ellos,
 *    el BIC es ese. La comparación ignora puntuación y espacios —«BANCO LITORAL (URUGUAY) S.A.» contra
 *    «BANCO LITORAL URUGUAY SA»— y nada más: una palabra distinta no casa.
 * 2. **«ADVISING BANK».** Es el destinatario del mensaje. Cuando además hay un 57A con **otro** banco,
 *    «el avisador» puede ser cualquiera de los dos y no se resuelve.
 *
 * Lo que **no** se hace, a propósito:
 *
 * - **No se lee un BIC escrito en el 41D.** «CITIBANK» y «DEUTSCHE» tienen la forma de un BIC de ocho, y
 *   tomarlos por uno inventaría un banco.
 * - **No se compara contra el nombre del banco que examina.** El banco declara su BIC y no su nombre, y
 *   un parecido de nombres no alcanza para decirle a un banco que el artículo 35 lo cubre.
 * - **«ISSUING BANK» no se resuelve**: el emisor ya sale del 52A, y contarlo como designado lo pondría de
 *   banco reclamante en el reembolso.
 *
 * Si nada casa devuelve `null`, y `papel.ts` dice que el crédito nombra a un banco sin BIC en vez de
 * callarse.
 */
function bicDelDisponibleCon(cs: CampoSwift[], textoSwift: string): string | null {
  const del41A = bicDeCampo(campo(cs, "41A"));
  if (del41A) return del41A;

  const nombre = (campo(cs, "41D") ?? []).map((l) => l.trim()).find((l) => l && !/^BY\s/i.test(l));
  if (!nombre) return null;

  const receptor = bancoDelHeader(textoSwift, "Receiver");
  const del57A = campo(cs, "57A");

  const ocho = (bic: string | null) => bic?.slice(0, 8) ?? null;
  if (/^(the\s+)?advising\s+bank$/i.test(nombre)) {
    const candidatos = new Set([ocho(receptor.bic), ocho(bicDeCampo(del57A))].filter((b): b is string => !!b));
    return candidatos.size === 1 ? [...candidatos][0] : null;
  }

  const llano = (t: string | null) => (t ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const buscado = llano(nombre);
  if (buscado.length < 4) return null;

  const nombrados = [
    { bic: bicDeCampo(campo(cs, "52A")), nombre: nombreBanco(campo(cs, "52A")) },
    { bic: bicDeCampo(del57A), nombre: nombreBanco(del57A) },
    bancoDelHeader(textoSwift, "Sender"),
    receptor,
  ];
  const casan = new Set(
    nombrados.filter((b) => b.bic && llano(b.nombre) === buscado).map((b) => ocho(b.bic) as string),
  );
  return casan.size === 1 ? [...casan][0] : null;
}

/** El BIC y el nombre de un banco del encabezado: «Receiver : BIC», y el nombre en la línea siguiente. */
function bancoDelHeader(texto: string, cual: "Sender" | "Receiver"): { bic: string | null; nombre: string | null } {
  const lineas = texto.split(/\r?\n/);
  const i = lineas.findIndex((l) => new RegExp(`^\\s*${cual}\\s*:`, "i").test(l));
  if (i === -1) return { bic: null, nombre: null };
  let bic: string | null = null;
  for (const l of [lineas[i].replace(/^.*?:/, ""), ...lineas.slice(i + 1, i + 3)]) {
    const t = l.trim();
    if (!t) continue;
    if (/^(Sender|Receiver)\s*:/i.test(t) || /^\d{2}[A-Z]?:/.test(t)) break;
    if (!bic) {
      if (!ES_BIC.test(t)) break;
      bic = t;
    } else return { bic, nombre: t };
  }
  return { bic, nombre: null };
}

/** El BIC del destinatario del mensaje, del encabezado. */
function receptorDelHeader(texto: string): string | null {
  const i = texto.search(/Receiver\s*:/i);
  if (i < 0) return null;
  for (const l of texto.slice(i).split("\n").slice(0, 3)) {
    const t = l.replace(/^.*Receiver\s*:/i, "").trim();
    if (ES_BIC.test(t)) return t;
  }
  return null;
}

export interface LcSwift {
  /** lo que va a la operación (letters_of_credit) */
  lc: LcInfo;
  /** lo que exige (para cotejar con el checklist) */
  requisitos: RequisitosLC;
  /** los campos comparables (para la matriz de consistencia) */
  campos: CamposDoc;
  /** extras útiles que la operación todavía no modela */
  extra: {
    tipoMensaje: string | null; // MT700 / MT710 …
    /**
     * El 45A ENTERO, sin el recorte en el incoterm que lleva `campos.mercaderia`.
     *
     * Ese recorte es correcto para comparar descripciones contra los documentos, pero hay créditos
     * que ponen el incoterm en el punto 3 y la CANTIDAD en el 4 —«3.UNIT PRICE: USD780/MT CFR
     * XINGANG,CHINA 4.QUANTITY: 500MTS (+/-5%)»— y ahí se perdía la cantidad: la regla del art. 30
     * no corría y un embarque corto o excedido pasaba en silencio.
     */
    bienes: string | null;
    /**
     * El 42A / 42D COMPLETO, renglón por renglón.
     *
     * `lc.librado` pasa por `nombreBanco` y se queda con la primera línea que no es un BIC, que es
     * lo que la matriz necesita para comparar nombres. Pero la LETRA A LA VISTA copia el campo
     * TEXTUAL y sin su título —«va todo lo del campo, sin considerar el título Drawee - FI BIC»,
     * según quien la escribe a mano— y ahí el BIC y la sucursal hacen falta: son por donde el
     * banco emisor rutea el giro.
     */
    libradoLineas: string[];
    fechaEmision: string | null;
    /**
     * El 31D trae fecha **y lugar**: «250630 URUGUAY».
     *
     * Dónde vence no es un adorno: si el crédito vence en el país del emisor, los documentos no
     * alcanzan con salir a tiempo, tienen que **llegar** allá antes de esa fecha, y el courier son
     * entre tres y cinco días que nadie descuenta hasta que es tarde. Estaba en romai y se perdió al
     * armar el motor; vuelve porque la regla que lo usa —«vence afuera»— es del beneficiario, que es
     * quien manda los papeles.
     */
    lugarVencimiento: string | null;
    formaCredito: string | null; // IRREVOCABLE …
    confirmacion: string | null; // WITHOUT / CONFIRM
    disponibleCon: string | null; // 41D/41A
    /** 52A: el BIC del banco emisor */
    bicEmisor: string | null;
    /** 57A: el BIC del banco a través del cual se avisa */
    bicAvisador: string | null;
    /**
     * El BIC del banco con el que el crédito está disponible: el del 41A, o el del banco que el 41D nombra
     * cuando el mismo mensaje dice cuál es (ver `bicDelDisponibleCon`).
     */
    bicDisponibleCon: string | null;
    /** el BIC a quien se mandó el mensaje, del encabezado */
    bicReceptor: string | null;
    /**
     * 53A: el banco al que el designado le reclama su reembolso.
     *
     * Si está, el artículo 13 se aplica: el crédito tiene que decir si el reembolso se sujeta a las
     * URR 725, y hay una condición que no puede poner.
     */
    bancoReembolsador: string | null;
    /** 78: instrucciones al banco pagador, aceptante o negociador */
    instruccionesAlBanco: string | null;
    giros: string | null; // 42C: SIGHT / 90 DAYS …
    parciales: string | null;
    transbordo: string | null;
    condicionesAdicionales: string[]; // 47A
    cargos: string | null; // 71D/71B
    aplicante: string[]; // 50 completo (dirección incluida)
    beneficiario: string[]; // 59 completo
    reglas: string | null; // 40E
    /** 72Z y 79: de acá sale si el mensaje dice que el crédito operativo sigue (art. 11 a) */
    infoAlDestinatario: string | null;
    /**
     * El destino **por el campo que lo nombra**: el 44F (puerto de descarga) y el 44B (lugar de destino
     * final), cada uno por su lado.
     *
     * `campos.puertoDestino` los funde —el 44F, y si no está el 44B— porque para comparar contra el
     * documento alcanza con un lugar. Pero **qué campo eligió el que redactó** es un dato del crédito: un
     * conocimiento marítimo pedido hacia un «place of final destination» es lo que la Opinión R 355 llama
     * un crédito inoperable, y eso solo se ve con los dos separados. Opcionales: un crédito cargado a mano
     * (`revisarLcInfo`) no los tiene.
     */
    puertoDescarga?: string | null;
    lugarDestinoFinal?: string | null;
    /**
     * El origen **por el campo que lo nombra** —44E (puerto de carga) y 44A (lugar de recepción)— y el
     * 39A **como vino**.
     *
     * `campos.puertoEmbarque` funde los dos primeros y `lc.tolerancia` se queda con el mayor de los dos
     * números del 39A, que es lo que el examen necesita. El crédito transferido no examina: **copia**. Un
     * «10/00» devuelto como «10/10», o un lugar de recepción escrito en el campo del puerto de carga, es
     * un crédito distinto del que emitió el banco (38 g).
     */
    puertoCarga?: string | null;
    lugarRecepcion?: string | null;
    toleranciaImporte?: string | null;
  };
}

/** El lugar del 31D, que viene pegado a la fecha: «250630 URUGUAY» → «URUGUAY». */
export function lugarDe(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const sinFecha = t.replace(/^\s*\d{6}\s*/, "").trim();
  return sinFecha || null;
}

const seguro = (valor: string | null | undefined, confianza = 1): { valor: string; confianza: number } =>
  valor && valor.trim() ? { valor: valor.trim(), confianza } : { valor: "", confianza: 0 };

/**
 * Parsea un MT700/MT710. Devuelve null si el texto no tiene la pinta de un SWIFT.
 * Confianza 1 en lo parseado (es determinista); 0 en lo que no aparece.
 */
export function parseMT700(textoSwift: string): LcSwift | null {
  if (!esMensajeSwift(textoSwift)) return null;
  const cs = tokenizarSwift(textoSwift);

  const numero = texto(cs, "21") || texto(cs, "20");
  const vencimientoRaw = texto(cs, "31D");
  const vencimiento = fechaSwift(vencimientoRaw);
  const limiteEmbarque = fechaSwift(texto(cs, "44C"));
  const emision = fechaSwift(texto(cs, "31C"));
  const { moneda, monto } = montoSwift(texto(cs, "32B"));

  // tolerancia: 39A "10/10" (más/menos) → la mayor; si no, buscarla en 47A ("TOLERANCE OF 10 PCT MORE OR LESS")
  /*
   * Las condiciones adicionales salen del **47A y del 47B**, que son el mismo campo con dos etiquetas.
   *
   * El 47B ya estaba en `CONOCIDOS` —se agregó para que el tokenizador no lo pegara al campo anterior—
   * pero **su contenido no lo leía nadie**: `condicionesAdicionales` salía solo del 47A, así que un
   * crédito que escribe ahí sus condiciones las tenía parseadas y tiradas. Es la misma forma que el campo
   * 48 que el intérprete descartaba cuando no traía un número: el dato llega y se pierde.
   *
   * Y no es hipotético. El crédito del laudo **DOCDEX 246** pone ahí la exigencia de dos embarques —*«Read
   * two shipments are required as follows: 1st shipment covering 1x20 FCL container…»*— y el de *Malayan
   * Banking Berhad v Punjab National Bank* su cláusula **47B-G**, la que excluye el conocimiento del
   * transitario. Con el 47B sin leer, esas cláusulas no pasan por `revisarCredito`, no salen como
   * verificación manual y `PARAMETROS_DEL_CREDITO` no las ve: el crédito queda examinado como si no las
   * tuviera.
   *
   * Lo encontró el primer caso del banco de pruebas que escribió una condición en el 47B en vez de
   * normalizarla al 47A, que es lo que las reconstrucciones venían haciendo sin notarlo.
   */
  const condiciones = [...listaSwift(campo(cs, "47A")), ...listaSwift(campo(cs, "47B"))];
  let tolerancia: number | null = null;
  const t39 = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(texto(cs, "39A"));
  if (t39) tolerancia = Math.max(Number(t39[1]), Number(t39[2])) / 100;
  else {
    /*
     * Con o sin la palabra «tolerance». La mayoría de los créditos la escribe «5 PCT MORE OR LESS IN
     * QUANTITY AND AMOUNT ACCEPTABLE», y la búsqueda pedía la palabra: sin 39A, esa condición no se
     * leía y el examen rechazaba lo que el crédito admite. Se pide además un porcentaje al lado, para
     * que «SHIPMENT MORE OR LESS IN EQUAL LOTS» no invente una tolerancia.
     */
    const PORCENTAJE =
      /(?:\d+(?:[.,]\d+)?|\b(?:two|three|five|ten|fifteen|twenty))\s*(?:%|pct|per\s*cent|percent|por\s*ciento)/i;
    const c = condiciones.find(
      (x) => /toleran/i.test(x) || (/more\s+or\s+less|plus\s+or\s+minus|\+\s*\/\s*-|±/i.test(x) && PORCENTAJE.test(x)),
    );
    if (c) tolerancia = parseTolerancia(c.replace(/pct/i, "%"));
  }

  /*
   * A qué se aplica la tolerancia, que el crédito dice y antes se ignoraba.
   *
   * «IN QUANTITY ONLY» con «AMOUNT NOT TO BE EXCEEDED» al lado es redacción corriente, y meterla en
   * un solo número que se aplicaba al importe admitía un giro 10 % por encima del monto. El 39A es
   * la tolerancia del importe del crédito, así que cuando viene por ahí rige para los dos salvo que
   * el 47A diga otra cosa.
   */
  const textoTolerancia = condiciones.filter((x) => /toleran|more or less/i.test(x)).join(" ");
  const soloCantidad = /\b(in\s+)?quantity\s+only\b|\bonly\s+in\s+quantity\b|\bsolo\s+en\s+cantidad\b/i.test(
    textoTolerancia,
  );
  const soloImporte =
    /\b(in\s+)?(value|amount)\s+only\b|\bonly\s+in\s+(value|amount)\b|\bsolo\s+en\s+(valor|importe)\b/i.test(
      textoTolerancia,
    );
  const toleranciaAplicaA = soloCantidad ? "CANTIDAD" : soloImporte ? "IMPORTE" : "AMBAS";

  /*
   * El campo 48 se guarda **con su texto** cuando no trae un número, y eso no es un detalle.
   *
   * Antes el parser le extraía el número y, si no lo encontraba, dejaba el plazo vacío: el texto del
   * campo se perdía acá y el motor examinaba como si el crédito no hubiera fijado plazo. Con eso, el
   * crédito de *Deutsche Bank v CIMB* —«48: DOCUMENTS TO BE PRESENTED WITHIN LETTER OF CREDIT
   * VALIDITY»— llegaba al examen indistinguible de un crédito sin campo 48, y el motor producía la
   * discrepancia de tardía que el Commercial Court declaró inválida: USD 9.959.452,57.
   *
   * Lo que decide qué significa esa redacción es `plazoHastaElVencimiento` en `lc.ts`; lo único que
   * hace el parser es **no perder el dato**, que es su trabajo.
   */
  const texto48Crudo = texto(cs, "48").trim();
  /*
   * **El plazo de presentación escrito en el 47A, cuando el campo 48 no vino.**
   *
   * «DOCUMENTS MUST BE PRESENTED WITHIN 10 DAYS AFTER THE DATE OF SHIPMENT» es una condición adicional
   * corriente en créditos que no usan el 48. Sin leerla, el examen caía en los 21 días del 14 (c) y una
   * presentación a los quince días contra un crédito que dio diez pasaba sin marcar, que es la
   * discrepancia más corriente del negocio. El 48 manda cuando está; esto solo llena su ausencia.
   */
  const plazoEnEl47A = texto48Crudo
    ? null
    : (condiciones
        .map((c) =>
          /\bpresent\w*\b[^.;]{0,60}?\bwithin\s+(\d{1,3})\s*(?:calendar\s+)?days\s+(?:after|from|of)\b[^.;]{0,40}?\b(?:shipment|b\/?l|bills? of lading|transport document|on board)\b[^.;]*/i.exec(
            c,
          ),
        )
        .find((m) => m) ?? null);
  const texto48 = texto48Crudo || (plazoEnEl47A?.[0] ?? "").trim();
  const dias = plazoEnEl47A ? plazoEnEl47A[1]! : (/(\d{1,3})/.exec(texto48)?.[1] ?? null);
  const plazoPresentacion = dias
    ? `${dias} días desde la fecha de embarque (${plazoEnEl47A ? "condición del 47A" : "campo 48"})`
    : texto48;

  const docs = listaSwift(campo(cs, "46A"));
  const bienes = (campo(cs, "45A") ?? []).join(" ").replace(/\s+/g, " ").trim();
  const cant = /(\d[\d.,]*)\s*(MTS?|MT|TONS?|TONNES?|KGS?|KILOS?|MTON)\b/i.exec(bienes);
  const incoterm = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/.exec(bienes)?.[1] ?? null;
  const puertoEmb = texto(cs, "44E") || texto(cs, "44A");
  const puertoDest = texto(cs, "44F") || texto(cs, "44B");
  const aplicante = campo(cs, "50") ?? [];
  const beneficiario = campo(cs, "59") ?? [];
  // el emisor es 52A; en un MT700 directo no viene 52A y el emisor es el Sender del header
  const bancoEmisor = nombreBanco(campo(cs, "52A") ?? campo(cs, "52D")) ?? senderDelHeader(textoSwift);
  const bancoAvisador = nombreBanco(campo(cs, "57A") ?? campo(cs, "57D"));
  const parciales = texto(cs, "43P") || null;

  const lc: LcInfo = {
    numero: numero || "—",
    bancoEmisor: bancoEmisor ?? "—",
    bancoAvisador: bancoAvisador ?? "—",
    vencimiento: vencimiento ?? "—",
    limiteEmbarque: limiteEmbarque ?? "—",
    plazoPresentacion: plazoPresentacion || "—",
    /* el 48 sin interpretar: ver `plazoPresentacionTexto` en `types.ts` */
    plazoPresentacionTexto: texto48 || null,
    tolerancia,
    toleranciaAplicaA,
    documentosExigidos: docs.length ? docs : null,
    condicionesAdicionales: condiciones.length ? condiciones : null,
    fechaEmision: emision,
    monto,
    moneda,
    giros: texto(cs, "42C") || null,
    librado: nombreBanco(campo(cs, "42D") ?? campo(cs, "42A")),
    // La primera línea del 59 es la razón social; de la segunda en adelante, la dirección.
    beneficiario: beneficiario[0]?.trim() || null,
    beneficiarioDireccion: beneficiario.slice(1).join(", ").replace(/\s+/g, " ").trim() || null,
    // un solo HS en el 45A → va a los ítems; con varios (carga mixta) no se adivina cuál es de cuál
    hsCode: (() => {
      const hs = [...bienes.matchAll(/HS\s*CODE\s*(?:NO\.?)?\s*[:.]?\s*([\d.]{4,12})/gi)].map((m) => m[1]);
      return hs.length === 1 ? hs[0] : null;
    })(),
  };
  const requisitos: RequisitosLC = {
    documentosExigidos: docs,
    limiteEmbarque: seguro(limiteEmbarque),
    vencimiento: seguro(vencimiento),
    plazoPresentacion: seguro(plazoPresentacion),
    toleranciaCantidad: seguro(tolerancia != null ? `±${Math.round(tolerancia * 1000) / 10}%` : null),
    parcialesPermitidos: seguro(parciales),
  };
  const campos: CamposDoc = {
    exportador: seguro(beneficiario[0]),
    importador: seguro(aplicante[0]),
    montoTotal: seguro(monto != null ? String(monto) : null),
    moneda: seguro(moneda),
    cantidad: seguro(cant?.[1] ?? null),
    unidad: seguro(cant?.[2] ?? null),
    /* Recortada en el primer incoterm a propósito: esto se compara contra la descripción de los
       documentos y ahí el «CFR COLOMBO INCOTERMS 2020» sobra. El 45A entero va en `extra.bienes`,
       porque hay créditos que ponen la cantidad DESPUÉS del incoterm. */
    mercaderia: seguro(bienes.split(/\s(?=CFR|CIF|FOB|HS CODE|INCOTERM)/i)[0]?.replace(/^\+?\s*\d\)\s*/, "") ?? null),
    puertoEmbarque: seguro(puertoEmb),
    puertoDestino: seguro(puertoDest),
    fechaEmbarque: seguro(limiteEmbarque),
    incoterm: seguro(incoterm),
    numeroDoc: seguro(numero),
  };
  const tipoMensaje = /FIN\s*(7\d\d)/.exec(textoSwift)?.[1] ?? null;
  return {
    lc,
    requisitos,
    campos,
    extra: {
      tipoMensaje: tipoMensaje ? `MT${tipoMensaje}` : null,
      bienes: bienes || null,
      libradoLineas: (campo(cs, "42D") ?? campo(cs, "42A") ?? []).map((l) => l.trim()).filter(Boolean),
      fechaEmision: emision,
      lugarVencimiento: lugarDe(vencimientoRaw),
      formaCredito: texto(cs, "40B") || texto(cs, "40A") || null,
      confirmacion: texto(cs, "49") || null,
      disponibleCon: texto(cs, "41D") || texto(cs, "41A") || null,
      /*
       * Los BIC de los bancos que el crédito nombra, y el del destinatario del mensaje.
       *
       * De acá sale qué papel juega el banco que examina —emisor, designado, avisador— y eso decide
       * qué le exigen las UCP: el emisor tiene que honrar una presentación conforme (art. 7 a), un
       * designado que no confirmó **no** está obligado (art. 12 a) y un avisador que no está
       * designado no examina para honrar (art. 9). Son conclusiones distintas sobre el mismo juego
       * de papeles.
       */
      bicEmisor: bicDeCampo(campo(cs, "52A")),
      bicAvisador: bicDeCampo(campo(cs, "57A")),
      bicDisponibleCon: bicDelDisponibleCon(cs, textoSwift),
      bicReceptor: receptorDelHeader(textoSwift),
      bancoReembolsador: bicDeCampo(campo(cs, "53A")) ?? nombreBanco(campo(cs, "53A")),
      instruccionesAlBanco: texto(cs, "78") || null,
      giros: texto(cs, "42C") || null,
      parciales,
      transbordo: texto(cs, "43T") || null,
      condicionesAdicionales: condiciones,
      cargos: texto(cs, "71D") || texto(cs, "71B") || null,
      aplicante,
      beneficiario,
      reglas: texto(cs, "40E") || null,
      infoAlDestinatario: [texto(cs, "72Z"), texto(cs, "72"), texto(cs, "79")].filter(Boolean).join(" ") || null,
      puertoDescarga: texto(cs, "44F") || null,
      lugarDestinoFinal: texto(cs, "44B") || null,
      puertoCarga: texto(cs, "44E") || null,
      lugarRecepcion: texto(cs, "44A") || null,
      toleranciaImporte: texto(cs, "39A") || null,
    },
  };
}
