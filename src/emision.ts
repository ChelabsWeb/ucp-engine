import { corto } from "./certificados";
import { claveDoc } from "./consistencia";
import { parseFecha } from "./fechas";
import { comparaISBP, TIPEO_PROHIBIDO } from "./isbp";
import { diasPresentacion, importeFluctuaPorElCredito, limitePresentacion, plazoHastaElVencimiento } from "./lc";
import { modoDeHonrar } from "./mt750";
import { A_LA_ORDEN_DE, CONSIGNADO_A, EXIGE_ENDOSO_EN_BLANCO, hastaLaDescripcion } from "./presentacion";
import type { LcSwift } from "./swift-lc";
import type { LcInfo } from "./types";

/**
 * ¿Este crédito se puede cumplir?
 *
 * El otro lado del negocio. Hasta acá el motor examina lo que llega; esto revisa lo que
 * el banco está por emitir, que es donde nacen buena parte de las discrepancias que
 * después alguien tiene que encontrar.
 *
 * Un crédito puede estar perfectamente redactado y ser imposible de cumplir: pedir un
 * embarque después de su propio vencimiento, exigir un documento que solo puede firmar el
 * ordenante, o poner condiciones que ningún documento acredita y que por regla se
 * descartan. La ISBP es explícita en que muchos de esos problemas se evitan revisando la
 * solicitud **antes** de emitir.
 *
 * Cada observación dice qué artículo la funda y, cuando hay uno, qué hacer.
 */

export type Gravedad = "IMPIDE" | "CONFLICTO" | "SE_DESCARTA" | "AVISO";

export interface Observacion {
  id: string;
  gravedad: Gravedad;
  fuente: string;
  /** qué se observó */
  que: string;
  /** en qué parte del crédito */
  donde: string;
  /** qué conviene hacer */
  sugerencia: string;
}

const obs = (
  id: string,
  gravedad: Gravedad,
  fuente: string,
  que: string,
  donde: string,
  sugerencia: string,
): Observacion => ({ id, gravedad, fuente, que, donde, sugerencia });

/** Palabras que el artículo 3 deja sin efecto práctico si califican a un emisor. */
const VAGOS = /\b(first class|well known|qualified|independent|official|competent|local)\b/i;

/**
 * Un documento que **el ordenante presenta él mismo**, que es peor que uno que él emite.
 *
 * Un certificado emitido por el ordenante y entregado al beneficiario deja el cobro a voluntad del
 * comprador; uno que el ordenante **presenta directo al banco emisor** deja al beneficiario sin manera de
 * saber si la presentación está completa, y sin nada que hacer si no está. El laudo DOCDEX 209 es ese
 * expediente: el beneficiario embarcó, presentó todo lo que estaba bajo su control, el consignatario
 * alcanzó a retirar un tercio de la mercadería —lo paró una orden judicial— y el panel decidió que *«the
 * issuing bank is not liable to pay under its credit»*, porque *«UCP and international standard banking
 * practice require the presentation of all documents as stipulated in the credit […] before the issuing
 * bank's obligation under the credit comes into effect»*.
 *
 * El beneficiario había invocado el artículo 9 (a) (ii) de las UCP 500 diciendo que presentó *«all
 * stipulated documents within the beneficiary's control»*. No alcanza: la obligación del emisor nace con
 * **todos** los documentos del crédito presentados.
 */
const PRESENTA_EL_ORDENANTE =
  /\bpresent\w*\s+(?:directly\s+)?by\s+(?:the\s+)?(applicant|buyer|importer|opener)\b|\b(applicant|buyer|importer|opener)\s+(?:will|shall|to|is to)\s+present\w*/i;

/** Un documento que solo puede emitir el ordenante: pedirlo deja el cobro en sus manos. */
const DEL_ORDENANTE =
  /\b(issued|signed|countersigned|approved|certified)\s+by\s+(the\s+)?(applicant|buyer|importer|opener)\b|applicant'?s?\s+(signature|certificate|approval|inspection)/i;

/**
 * Una cláusula que **deja al banco deducir del cobro** lo que el ordenante le reclame.
 *
 * El laudo DOCDEX 212 es el expediente: un crédito de USD 2.417.000 con la cláusula *«The opening bank
 * have the right to deduct the claim amount from the payment under negotiation mentioned above directly
 * with the applicant's applications»*, y el emisor se negó a pagar un vencimiento de USD 966.800 porque
 * *«the applicant had asked not to pay the bill due to serious quality problems of goods»*.
 *
 * El panel la detesta y la hace valer, que es la combinación que importa:
 *
 * > **It is most unusual (and certainly against the spirit of UCP 500)** for a letter of credit to contain
 * > a clause giving the issuing bank the right to deduct, at the instructions of the applicant, a claim
 * > amount from the payments under negotiations **against conforming documents.**
 *
 * > Furthermore, the wording of the clause **does not contain any specific information** regarding a
 * > possible maximum claim amount, latest date for a claim to be considered, or details regarding the
 * > conditions for such a claim to be acceptable.
 *
 * > a beneficiary who accepts a letter of credit containing a clause permitting the issuing bank to deduct
 * > certain amounts from payments under the letter of credit **does so at his own risk.** Though the
 * > condition in the credit is undesirable, our conclusion is that **the issuing bank is entitled to
 * > deduct** the claim amount from payments under the letter of credit.
 *
 * Lo que esto corrige es un **consejo** del motor, no un veredicto: la cláusula no menciona ningún
 * documento, así que salía como condición no documentaria «tenida por no puesta» (14 h) — o sea que el
 * motor le decía al banco que podía ignorar justo la cláusula que el panel hace valer. **Es la segunda vez
 * que el consejo del 14 (h) es el peligroso**: la primera fue el calendario de embarques del laudo 204.
 *
 * El freno es el fee de discrepancia, que es una deducción legítima y está en el crédito real del
 * expediente: lo que se busca es el derecho a deducir **un reclamo** o a deducir **por instrucción del
 * ordenante**, que es otra cosa.
 */
const DEDUCE_RECLAMO =
  /\b(?:deduct|withhold|set[\s-]?off|retain)\w*\b[^.;]{0,80}\b(?:claim|penalt|compensat|damage|liquidated|shortage)/i;
/*
 * Y al revés, porque el orden de la frase no cambia lo que la cláusula hace.
 *
 * Una cláusula penal se escribe «a penalty of 10 pct of the invoice value […] **will be deducted from the
 * payment**»: el reclamo va primero y la deducción después. Lo encontró el laudo DOCDEX 385, que es **la
 * tercera cara del consejo del 14 (h)** —después del calendario de embarques (204) y de la deducción por
 * instrucción del ordenante (212)— y acá el defecto era peor que en las otras dos, porque dependía de una
 * palabra: con «invoice value» adentro la cláusula mencionaba un documento y el motor se callaba; con
 * «value of the goods» salía **SE_DESCARTA**, o sea «los bancos la tienen por no puesta». El panel decide
 * lo contrario y cobra la penalidad.
 *
 * El razonamiento del panel es la regla general que faltaba, y conviene tenerla escrita:
 *
 * > The ICC Opinion R212 states that **a condition is not deemed to be non-documentary if the condition can
 * > be clearly linked to a document stipulated in the credit.**
 *
 * > the penalty clause in the credit was linked to the failure of the Claimant to ship goods within the
 * > latest date of shipment. As the latest shipment date was mentioned in the credit, **it was possible to
 * > calculate the penalty amount from the shipped on board date and hence the condition was not
 * > non-documentary as it had a linkage to the date of shipment**, which could be verified from the date of
 * > shipment, which was a documentary requirement of the credit.
 *
 * > It was decided that **the penalty clause was not non-documentary** due to its linkage to shipment date
 * > on the bill of lading. Furthermore, as the penalty condition applied, **the approval of the Claimant was
 * > not required.**
 */
const RECLAMO_SE_DEDUCE =
  /\b(?:claim|penalt|compensat|damage|liquidated|shortage)\w*\b[^.;]{0,120}\b(?:deduct|withh[eo]ld|set[\s-]?off|retain)/i;
const DEDUCE_POR_EL_ORDENANTE =
  /\b(?:deduct|withhold|set[\s-]?off|retain)\w*\b[^.;]{0,80}\b(?:applicant|buyer|importer|opener)/i;

/** ¿La cláusula deja deducir del cobro del beneficiario algo que no es un gasto bancario? */
function deduceDelCobro(c: string): boolean {
  if (/\bdiscrepanc\w*\s+fee|\bfee\b|\bcharges?\b|\bcommission/i.test(c)) return false;
  return DEDUCE_RECLAMO.test(c) || RECLAMO_SE_DEDUCE.test(c) || DEDUCE_POR_EL_ORDENANTE.test(c);
}

/**
 * ¿Lo que se deduce es una **penalidad** y no un reclamo del ordenante?
 *
 * Las dos entran por `deduceDelCobro` y no son la misma cláusula ni las resolvió el mismo panel. La del
 * laudo DOCDEX 212 deja deducir «the claim amount» por instrucción del ordenante —un importe que nadie
 * conoce al emitir— y es la que el panel llama «against the spirit of UCP 500». La del laudo DOCDEX 385
 * es una penalidad **fija** por embarque tardío, que se calcula desde la fecha de a bordo.
 *
 * El aviso decía lo mismo para las dos, con el texto y la cita de la primera: sobre una cláusula penal
 * el motor afirmaba que el crédito «deja deducir lo que el ordenante reclame» y le atribuía al panel una
 * frase que es de otro laudo. Lo encontró atar la regla al marcador, que obliga a leer el aviso al lado
 * de la cita.
 */
function esPenalidad(c: string): boolean {
  return /\bpenalt/i.test(c) && !/\bclaim/i.test(c) && !DEDUCE_POR_EL_ORDENANTE.test(c);
}

/** Frases que la práctica manda descartar porque no significan nada. */
const SIN_SIGNIFICADO = [
  {
    re: /third\s+party\s+documents?\s+(are\s+)?not\s+acceptable/i,
    que: "«third party documents not acceptable» no tiene significado y se descarta",
  },
  {
    /*
     * Y el patrón pedía «freight forwarder» o «house», así que **no reconocía la redacción más corta**.
     *
     * Medido contra seis formas reales: cuatro no matcheaban, incluidas las dos que tenemos de casos —el
     * crédito del laudo DOCDEX 312, «BILL OF LADING ISSUED BY CARRIER OR AGENT **(FORWARDER BL NOT
     * ACCEPTABLE)**», y el 47B-G de *Malayan Banking Berhad v Punjab National Bank*, «short form, blank
     * back, stale, **freight forwarder, house of bill of lading is not acceptable**»—. Es la forma que ya
     * apareció con el término de entrega escrito en palabras, con «METRIC TONS» y con el verbo del número
     * del crédito: **el motor reconocía una redacción y no la otra.**
     *
     * Las dos alternativas van con huecos **cerrados** y no con un `{0,60}` abierto, por dos motivos: lo
     * que costó `importeFluctuaPorElCredito` —dos huecos cuelgan el motor con un 47A largo— y que un hueco
     * ancho puentearía otra exclusión. «FORWARDERS CERTIFICATE ACCEPTABLE, SHORT FORM BILL OF LADING NOT
     * ACCEPTABLE» no es esta cláusula: ahí lo que se excluye es el conocimiento abreviado, y descartarlo
     * como si no significara nada sería inventar.
     */
    re: /(?:freight\s+)?forwarder'?s?\s*(?:,\s*house\s+of)?\s*(?:b\/?ls?|bills?\s+of\s+lading)\s*(?:is|are)?\s*not\s+acceptable|house\s*(?:of)?\s*(?:b\/?ls?|bills?\s+of\s+lading)\s*(?:is|are)?\s*not\s+acceptable/i,
    que: "«forwarder's B/L not acceptable» no dice nada sobre cómo debe emitirse el documento y se descarta: la Opinión TA 727rev decidió que «freight forwarder bills of lading» no tiene significado bajo las UCP 600 —ni para admitirlos ni para excluirlos—, la cláusula no excluye el artículo 14 (l) y «a document examiner is not expected to determine the status of the signing company» (laudo DOCDEX 312, unánime)",
  },
];

/**
 * La frase sin significado que una condición del 47A contiene, si contiene alguna.
 *
 * Lo necesita `verificaciones-manuales.ts`, y por el mismo motivo por el que ese módulo ya comparte
 * `PARAMETROS_DEL_CREDITO`: **no decir dos cosas distintas sobre la misma cláusula en dos pantallas.**
 * Antes de esto, un crédito con «forwarder's B/L not acceptable» salía de `revisarCredito` diciendo que la
 * cláusula se descarta y del examen diciendo «es una condición documentaria que el motor no sabe
 * verificar: leerla contra los papeles presentados». Y lo segundo es peor que una contradicción: le pide al
 * examinador justo lo que el laudo DOCDEX 312 dice que no se le pide —*«a document examiner is not expected
 * to determine the status of the signing company»*—.
 */
export function fraseSinSignificado(condicion: string): string | null {
  return SIN_SIGNIFICADO.find((x) => x.re.test(condicion))?.que ?? null;
}

/** Condiciones que el banco pone para su propia comodidad y que no deberían estar. */
const ADMINISTRATIVAS =
  /\b(not\s+to\s+be\s+stapled|do\s+not\s+staple|extra\s+cop(y|ies)\s+for\s+our\s+(file|record)|for\s+our\s+own\s+use)\b/i;

/**
 * Las cláusulas del 47A que **no son condiciones a cumplir** sino parámetros del propio crédito.
 *
 * Una tolerancia, un permiso de embarque parcial, una autorización de transbordo: no hay documento
 * que las acredite porque no hay nada que acreditar — configuran el crédito, igual que el monto o la
 * fecha de vencimiento, y las UCP las reconocen expresamente (arts. 30, 31, 20c). Tratarlas como
 * condiciones no documentarias era una contradicción visible: el motor **lee** la tolerancia del 47A
 * y la aplica al examen, y al mismo tiempo avisaba que el artículo 14(h) la tenía por no puesta.
 */
/*
 * Y un **calendario de embarques** también configura el crédito: es el artículo 32, no una condición
 * documentaria.
 *
 * Faltaba, y el efecto era el peor de los dos mundos: `revisarCredito` le decía al banco que la cláusula
 * era una condición no documentaria **tenida por no puesta** (14 h) —justo la cláusula cuyo incumplimiento
 * deja el crédito sin disponibilidad para esa cuota y las siguientes— y `verificaciones-manuales` la
 * sacaba como «leerla contra los papeles», que tampoco es: no hay papel que la acredite. Lo encontró el
 * laudo DOCDEX 204, cuyo 47A es un calendario de tres fechas y donde **dos de los seis rechazos** son
 * sobre él.
 */
/*
 * Y **los puertos escritos en el 47A** también configuran el crédito, que es la sexta cara de esta lista.
 *
 * El crédito del laudo DOCDEX 312 pone la ruta ahí y no en los campos 44E y 44F: *«Field 47A (Additional
 * Conditions) stipulates: Port of Loading: Any Country T Port; Port of Discharge: Port M, Country M»*. El
 * motor lo sacaba como condición **no documentaria tenida por no puesta** (14 h), y eso es el consejo
 * contrario al que corresponde: el puerto de carga que el crédito fija es justamente lo que el inciso
 * (a) (iii) de los artículos del transporte compara contra el documento. Aconsejarle a un banco que puede
 * ignorarlo es ofrecerle que se quede sin la comparación de la ruta.
 *
 * **Y queda un hueco declarado, que no se arregla acá:** el examen tampoco los **lee** de ahí —`lc.puerto*`
 * sale de los campos 44, no del 47A— así que en un crédito así la ruta no se compara con nada. Cablearlo es
 * cambiar el intérprete de SWIFT, no una regla, y hay ciento cuatro casos midiendo el apareo actual.
 */
/**
 * El calendario de embarques, que es lo que el artículo 32 gobierna.
 *
 * Vive en una constante porque la pregunta se hacía en **dos lugares** —`PARAMETROS_DEL_CREDITO`, para no
 * aconsejar que se tenga por no puesto, y la regla `emision-calendario`, para avisar del artículo 32— y
 * las dos copias se desincronizaron apenas apareció una redacción nueva: el crédito del laudo DOCDEX 246
 * dice *«1st shipment covering 1x20 FCL container **to be shipped not later than** 12 March 2004»* y solo
 * una de las dos la reconoció. Dos copias de la misma pregunta es cómo se desincronizan dos respuestas, y
 * en ésta la consecuencia es la peor: el artículo 32 es el de la consecuencia más dura de las UCP.
 *
 * Es además la quinta vez que **el motor reconocía una redacción y no la otra** —el término de entrega en
 * palabras, «METRIC TONS», el verbo del número del crédito, el «forwarder B/L» sin «freight»— y acá sobre
 * la cláusula cuyo incumplimiento deja el crédito sin disponibilidad para esa cuota y las siguientes.
 */
/**
 * El vocabulario de un calendario de embarques.
 *
 * **«latest until» entró por la Opinión R 690 / TA 633, y lo que faltaba no era cosmético.** El 47A de
 * ese crédito escribe el calendario en cuatro renglones —un encabezado «SHIPMENT SCHEDULE:» y tres
 * tramos que dicen «… to be shipped **latest until** 30.07.2007»— y el patrón solo reconocía el
 * encabezado. Con eso el **mismo calendario** salía avisado por `emision-calendario` en su primera
 * línea y **descartado por `emision-no-documentaria` en las otras tres**: el artículo 32 y el 14 (h)
 * diciendo cosas opuestas sobre la misma cláusula, que es exactamente lo que el laudo DOCDEX 204 vino a
 * cerrar. Sobrevivió porque ese laudo tiene su calendario **en un renglón** y éste en cuatro.
 *
 * Y es la clase de redacción que no se puede no reconocer: el aviso del artículo 32 es el que manda a
 * transcribir el calendario de cuotas, y la consecuencia de no transcribirlo es la más dura que tienen
 * las UCP —una cuota no embarcada en su período deja el crédito sin disponibilidad para esa y para las
 * siguientes—.
 */
export const CALENDARIO_DE_EMBARQUES =
  /\b(shipping|shipment)\s+schedule\b|\bto be shipped (before|by|within|during|not later than|no later than|latest (until|by|on))\b|\b(shipments?|embarques?)\s+(are|is)\s+required\b/i;

export const PARAMETROS_DEL_CREDITO =
  /\b(tolerance|more or less|partial (shipment|drawing)s?|transhipment|transshipment|instal?ments?|expiry|latest shipment|revolving|confirm(ed|ation))\b|\bport\s+of\s+(loading|discharge|destination)\b|\bairport\s+of\s+(departure|destination)\b|\bon\s+deck\b/i;

/*
 * Y **el permiso de carga sobre cubierta** es la séptima cara, y la encontró el control antes de que el
 * defecto pudiera hacer daño.
 *
 * El artículo 26 (a) prohíbe que el documento indique que la carga va sobre cubierta **salvo que el
 * crédito lo permita**, así que un «ON DECK SHIPMENT ALLOWED» en el 47A es un parámetro del crédito
 * —igual que el permiso de embarque parcial o la autorización de transbordo, y por el mismo artículo que
 * ésos: las UCP lo reconocen expresamente—. El motor lo sacaba como condición **no documentaria tenida
 * por no puesta** (14 h).
 *
 * **Y desde la Opinión R 478 esa cláusula es portante:** `ucp-26a` la **lee** para decidir el veredicto,
 * así que aconsejarle al banco que la saque del crédito lo dejaría rechazando un documento conforme.
 * Es la misma contradicción que ya costó dos vueltas con el campo 48 —las dos mitades del motor diciendo
 * cosas distintas de la misma cláusula— y acá la frenó el inventario congelado de emisión **en la misma
 * corrida en que la regla nació**.
 */
/**
 * ¿Esta cláusula del 47A **configura** el crédito en vez de pedir un papel?
 *
 * Se pregunta por acá y no contra el patrón suelto para que el calendario de embarques entre por un solo
 * lugar: antes la lista de parámetros tenía su propia copia del patrón del calendario y la regla del
 * artículo 32 tenía otra, y al aparecer una redacción nueva solo una de las dos la reconoció.
 */
export function esParametroDelCredito(condicion: string): boolean {
  return PARAMETROS_DEL_CREDITO.test(condicion) || CALENDARIO_DE_EMBARQUES.test(condicion);
}

/**
 * ¿La condición menciona un documento que la acredite?
 *
 * **Los plurales cuentan.** Antes no: el grupo cerraba con `\b`, así que `document` no coincidía con
 * «DOCUMENTS» —la «S» no es un límite de palabra— y toda condición escrita en plural se marcaba como
 * no documentaria. Con eso el motor le decía a un banco que el artículo 14(h) tenía por no puestas
 * «ALL DOCUMENTS SHOULD BEAR A DATE ON OR AFTER THE LC DATE» y «ALL DOCUMENTS SHOULD INDICATE THE LC
 * NUMBER», que son del crédito real del expediente y que el propio examen verifica. El consejo era
 * sacar del crédito dos condiciones que funcionan.
 */
export function mencionaDocumento(texto: string): boolean {
  /*
   * Los documentos de transporte y la letra, por su nombre: estaban «bill of lading», «B/L» y «AWB» y
   * nada más. El ejemplo textual de la Opinión R 411 —«Air Waybill must evidence dispatch effected by
   * (or through) ABC»— salía descartado por el 14 (h), que es lo contrario de lo que esa Opinión dice
   * de él.
   *
   * Y el aviso de embarque y el plural entre paréntesis, que encontró en su primera corrida el control
   * que compara esta lista contra la batería del apareo (`apareo-46a.test.ts`): todo lo que el apareo
   * reconoce como un documento del 46A tiene que ser un documento también acá.
   */
  return /\b(certificates?|certificat|invoices?|documents?|declarations?|statements?|bills? of lading|b\/ls?|packing|lists?|notes?|reports?|receipts?|cop(y|ies)|awbs?|polic(y|ies)|(?:air|sea|road|rail|truck)? ?way ?bills?|cmr|drafts?|bills? of exchange|ship(?:ment|ping) advices?|advices? of shipment)\b/i.test(
    /* el plural entre paréntesis de un mensaje SWIFT: «BILL(S) OF LADING» */
    texto.replace(/\(s\)/gi, "s"),
  );
}

/**
 * Revisa un crédito antes de emitirlo, o al recibirlo, para ver si se puede cumplir.
 *
 * `campos` son los del mensaje ya interpretado: de ahí salen los puertos y la mercadería.
 */
/**
 * Lo que dice que el crédito operativo todavía no llegó (UCP 600 art. 11 a).
 *
 * Tiene que ser específico o arruina todo. El 47A del expediente de referencia dice «BENEFICIARY SHOULD
 * ADVISE FULL DETAILS OF SHIPMENT WITHIN 05 DAYS»: un patrón que buscara «full details» marcaría
 * como no operativo el crédito con el que se validó el motor entero. Lo que importa es que los
 * detalles **sigan**, o que el mensaje diga que el operativo es otro.
 */
const OPERATIVO_SIGUE =
  /\bdetails\s+to\s+follow\b|\bmail\s+confirmation\s+(is|will\s+be|shall\s+be)\s+(the\s+)?operative\b|\boperative\s+(credit|instrument)\s+(to\s+follow|will\s+follow|by\s+(air)?mail)\b|\b(this|the)\s+(message|teletransmission|telex)\s+is\s+not\s+(the\s+)?operative\b/i;

export function revisarCredito(p: LcSwift): Observacion[] {
  const out11: Observacion[] = [];
  /*
   * Antes que nada: ¿esto es el crédito?
   *
   * Un pre-aviso (MT705) obliga al emisor a emitir el crédito operativo, pero no es el crédito
   * (art. 11 b). Y un teletransmitido que anuncia que los detalles siguen, o que el operativo es la
   * confirmación por correo, tampoco lo es (art. 11 a). Examinar documentos contra cualquiera de
   * los dos deja el dictamen —y el aviso de rechazo, y la hoja firmada— referidos a un instrumento
   * que las UCP dicen que no es el crédito.
   */
  if (/705/.test(p.extra.tipoMensaje ?? "")) {
    out11.push(
      obs(
        "ucp-11b",
        "IMPIDE",
        "UCP 600 11b",
        "Esto es un pre-aviso, no el crédito operativo",
        `el mensaje es un ${p.extra.tipoMensaje}`,
        "el emisor queda obligado a emitir el crédito operativo sin demora y en términos no inconsistentes con este aviso, pero hasta que llegue no hay contra qué examinar",
      ),
    );
  }
  if (OPERATIVO_SIGUE.test(p.extra.infoAlDestinatario ?? "")) {
    out11.push(
      obs(
        "ucp-11a",
        "IMPIDE",
        "UCP 600 11a",
        "El mensaje dice que el crédito operativo todavía no es este",
        `dice "${(p.extra.infoAlDestinatario ?? "").slice(0, 80)}"`,
        "un teletransmitido es el crédito operativo salvo que anuncie que los detalles siguen o que el operativo será la confirmación por correo: esperar el instrumento que sí lo sea",
      ),
    );
  }

  const { lc, extra, campos } = p;
  const out: Observacion[] = [];

  /* ── lo que el crédito tiene que decir de sí mismo (artículo 6) ── */
  if (!extra.disponibleCon) {
    out.push(
      obs(
        "emision-disponible",
        "IMPIDE",
        "UCP 600 6a",
        "El crédito no dice con qué banco está disponible",
        "campo 41",
        "indicar el banco, o «any bank» si es libremente negociable",
      ),
    );
  }
  /*
   * **El artículo 6 (b) vive en el campo 41, no en el 42C**, y mirar el campo equivocado hacía que el motor
   * declarara inoperable un crédito normal.
   *
   * El 42C es el plazo del **giro** —«Drafts at… SIGHT», «90 DAYS»— y solo existe cuando el crédito pide
   * giro. Cómo está disponible el crédito lo dice el 41: «BY NEGOTIATION», «BY DEFERRED PAYMENT», «BY
   * ACCEPTANCE», «BY PAYMENT». Así que un crédito disponible por pago diferido sin giro —que es corriente—
   * salía con un **IMPIDE** diciendo que no dice si es a la vista, a plazo, por aceptación o por
   * negociación. Lo dice: en el campo de al lado.
   *
   * Y es el peor lugar donde tener un falso positivo, porque ya está escrito en este archivo: «un banco que
   * ve IMPIDE donde el artículo tiene una respuesta deja de confiar en las que sí impiden».
   *
   * **Lo encontró el corpus de los créditos del banco de pruebas**, que se armó justamente porque
   * `revisarCredito` no llega al tablero: disparaba en más de sesenta de los noventa y ocho. El crédito real
   * del expediente tiene las dos cosas —41D «ANY BANK IN URUGUAY BY NEGOTIATION» y 42C «SIGHT»— así que el
   * test de «el crédito real no tiene nada que reescribir» no lo podía ver.
   *
   * La pregunta se le hace a `modoDeHonrar`, que ya existía para el campo 23 del MT752 y lee los dos campos:
   * dos funciones para la misma pregunta es cómo se desincronizan dos respuestas.
   */
  /*
   * Y el **pago mixto** dice cómo está disponible aunque `modoDeHonrar` no lo resuelva a una sola forma:
   * se reparte entre un tramo a la vista y otro a plazo (laudo DOCDEX 366), así que esa función devuelve
   * `null` a propósito —no le toca elegir— y acá eso no es un crédito que no diga nada.
   */
  const diceComoEstaDisponible =
    Boolean(modoDeHonrar(extra.disponibleCon, extra.giros)) ||
    /\bmixed\s+(?:payment|pymt)\b|\bpago\s+mixto\b/i.test(`${extra.disponibleCon ?? ""} ${extra.giros ?? ""}`);
  if (!diceComoEstaDisponible) {
    out.push(
      obs(
        "emision-forma",
        "IMPIDE",
        "UCP 600 6b",
        "El crédito no dice si es a la vista, a plazo, por aceptación o por negociación",
        "campos 41 y 42C",
        "indicarlo: sin eso el beneficiario no sabe cómo cobra",
      ),
    );
  }
  if (!lc.vencimiento || lc.vencimiento === "—") {
    out.push(
      obs(
        "emision-vencimiento",
        "IMPIDE",
        "UCP 600 6d",
        "El crédito no fija fecha de vencimiento",
        "campo 31D",
        "toda carta de crédito tiene que indicar una",
      ),
    );
  }
  /*
   * El giro librado **sobre el banco designado**, que ni las UCP ni la ISBP saben cómo resolver.
   *
   * El laudo **DOCDEX 366** es un crédito de cuatro pagos parciales confirmado por el banco con el que
   * estaba disponible, y los giros librados sobre ese mismo banco. El panel rinde el párrafo B10 de la
   * ISBP 745 —palabras del panel, no texto de la ISBP, que no está comprada— y agrega la línea que importa:
   *
   * > The ISBP 745 paragraph B10 states that **when a credit is available by negotiation with a nominated
   * > bank or any bank, the draft is to be drawn on a bank other than the nominated bank.**
   *
   * **Y lo mismo está en el texto de las UCP**, que es una autoridad más fuerte que un párrafo rendido de
   * una ISBP que no se puede comprar: el artículo 2 define la negociación como *«the purchase by the
   * nominated bank of drafts **(drawn on a bank other than the nominated bank)** and/or documents under a
   * complying presentation»*. El paréntesis es del propio artículo, y lo transcribe el laudo **DOCDEX 364**.
   *
   * > The analysis noted that **neither the UCP 600 nor international standard banking practice provided
   * > any guidance for negotiation of drafts by the drawee bank itself.**
   *
   * Y el final es lo que lo vuelve un CONFLICTO y no un aviso: *«despite the credit being ambiguous for
   * which the Respondent was responsible, the credit was available by negotiation with separate sight and
   * usance drafts required, and not by mixed payment»* — o sea que la ambigüedad era del emisor **y el
   * beneficiario igual perdió el cuarto pago**, porque no presentó el giro a plazo. Conviene leerlo al lado
   * del laudo DOCDEX 362, que usa la misma consideración preliminar para el lado contrario: ahí el emisor
   * tuvo que pagar contra la lista corta. **Que el riesgo de la ambigüedad sea del emisor no le ahorra al
   * beneficiario un documento que el crédito pide.**
   *
   * El disparador es mecánico: el crédito está disponible **por negociación** con un banco nombrado y el
   * librado del 42A/42D es **ese mismo banco**. Con «ANY BANK BY NEGOTIATION» y el giro sobre el emisor
   * —que es el crédito corriente, el del expediente real incluido— no se marca nada.
   */
  const disponible = extra.disponibleCon ?? "";
  if (/\bnegotiation\b|\bnegociaci[oó]n\b/i.test(disponible) && lc.librado && /[a-z]/i.test(lc.librado)) {
    /*
     * El 41 llega como una sola línea —«MERIDIAN BANK PLC BY NEGOTIATION»— así que el modo se recorta en
     * vez de buscarse por renglón: el intérprete une las líneas del campo y preguntarle por renglones es
     * preguntarle a la forma del mensaje y no al dato.
     */
    const nombreDisponible = disponible
      .replace(/\bby\s+(?:negotiation|acceptance|mixed\s+payment|deferred\s+payment|payment|sight\s+payment)\b.*$/i, "")
      .replace(/^[A-Z0-9]{8}([A-Z0-9]{3})?\s+/, "")
      .trim();
    const mismo =
      nombreDisponible.length > 3 && !/\bany\s+bank\b/i.test(nombreDisponible)
        ? comparaISBP(lc.librado, nombreDisponible) !== "DISTINTO"
        : false;
    if (mismo)
      out.push(
        obs(
          "emision-giro-sobre-el-designado",
          "CONFLICTO",
          "UCP 600 2 · Laudo DOCDEX 366 · ISBP 745 B10",
          "El crédito está disponible por negociación con un banco y los giros van librados sobre ese mismo banco",
          "campos 41 y 42",
          "librar el giro sobre otro banco —el emisor, normalmente—: ni las UCP ni la práctica bancaria estándar dicen cómo se negocia un giro librado sobre el propio banco designado, y la ambigüedad la paga el beneficiario que la lea de otra manera",
        ),
      );
  }

  if (/\bapplicant\b/i.test(extra.disponibleCon ?? "") || /\bapplicant\b/i.test(extra.reglas ?? "")) {
    out.push(
      obs(
        "emision-giro-sobre-ordenante",
        "IMPIDE",
        "UCP 600 6c",
        "El crédito parece estar disponible por giro sobre el ordenante",
        "campo 41 o 42",
        "no se puede emitir así: el giro va sobre un banco",
      ),
    );
  }

  /* ── fechas que no cierran entre sí ── */
  const venc = parseFecha(lc.vencimiento);
  const ultimoEmbarque = parseFecha(lc.limiteEmbarque);
  if (venc && ultimoEmbarque && ultimoEmbarque > venc) {
    out.push(
      obs(
        "emision-embarque-tras-vencimiento",
        "IMPIDE",
        "UCP 600 6e",
        "El último día de embarque es posterior al vencimiento del crédito",
        "campos 44C y 31D",
        "quien embarque sobre la fecha no llega a presentar: adelantar el embarque o correr el vencimiento",
      ),
    );
  }

  const dias = diasPresentacion(lc.plazoPresentacion);
  /*
   * Y un 48 que fija el plazo **hasta el vencimiento** no es un 48 vacío.
   *
   * `diasPresentacion` devuelve null cuando el campo no trae un número, así que un crédito que dice
   * «DOCUMENTS TO BE PRESENTED WITHIN LETTER OF CREDIT VALIDITY» caía en el aviso de abajo y la
   * revisión decía **«el crédito no fija plazo de presentación: rigen 21 días desde el embarque»** —
   * que es exactamente la lectura que el Commercial Court inglés declaró inválida en *Deutsche Bank AG
   * v CIMB Bank Berhad* [2017] EWHC 3380 (Comm), con **USD 9.959.452,57** de condena: *«It is
   * irreconcilably inconsistent to say both that the beneficiary must act within 21 days and that he
   * may act at any time until expiry»*.
   *
   * El examen ya lo sabía —`plazoHastaElVencimiento` existe por esa sentencia y pone el límite en el
   * 31D— así que las **dos mitades del motor decían cosas distintas del mismo campo**. Es la misma forma
   * que la cláusula del transitario y la del calendario de embarques, que ya costaron una vuelta cada
   * una: una pregunta, una respuesta.
   *
   * Lo encontró el laudo DOCDEX 262, cuyo expediente no cierra con veintiún días: el conocimiento es
   * del 2 de mayo y el banco designado negoció el 6 de junio sin que nadie levantara el plazo.
   */
  const hastaElVencimiento = plazoHastaElVencimiento(lc.plazoPresentacion);
  if (dias === null && hastaElVencimiento) {
    out.push(
      obs(
        "emision-plazo-hasta-el-vencimiento",
        "AVISO",
        "UCP 600 14c · Deutsche Bank AG v CIMB Bank Berhad [2017] EWHC 3380 (Comm)",
        "El crédito fija el plazo de presentación hasta su vencimiento, así que los 21 días del artículo 14 (c) no corren: el único límite es el 31D",
        "campo 48",
        "está bien dicho y conviene saberlo: un banco que cuente veintiún días desde el embarque sobre este crédito produce una tardía que no existe, y es lo que costó USD 9.959.452,57 en Deutsche Bank v CIMB. Si lo que se quiere es un plazo más corto, hay que escribirlo en días",
      ),
    );
  } else if (dias === null) {
    /*
     * Y con el 48 en blanco hay **dos** respuestas, porque el 14 (c) no se aplica a todo crédito.
     *
     * El inciso habla de «a presentation including one or more original transport documents under
     * articles 19 a 25»: un crédito que no exige documento de transporte no tiene plazo que correr y su
     * único límite es el vencimiento. Eso ya estaba resuelto **en el examen** desde el laudo DOCDEX 319
     * —ver la rama de `sinTransporteExigidoNiPresentado` en `presentacion.ts`— y acá seguía saliendo «rigen
     * 21 días desde el embarque», que es el consejo contrario sobre el mismo campo.
     *
     * **Las dos mitades del motor diciendo cosas distintas, y la segunda vez sobre el campo 48**: la
     * primera fue el laudo DOCDEX 262, donde el examen sabía desde *Deutsche Bank v CIMB* que un 48 «within
     * letter of credit validity» pone el límite en el 31D y la revisión seguía aconsejando los 21 días. Lo
     * encontró el inventario congelado de emisión con el crédito del laudo DOCDEX 215, que se cobra contra
     * un cargo receipt y no pide ningún documento de transporte.
     *
     * No es cosmético: aconsejarle a un banco que fije un plazo que el artículo no le impone lo lleva a
     * escribir en el 48 un límite más corto que el que el crédito tiene, y eso produce tardías que no
     * existen — el mismo daño, por la puerta de la redacción en vez de la del examen.
     */
    const pideTransporte = (lc.documentosExigidos ?? []).some((d) => claveDoc(d) === "BL");
    out.push(
      pideTransporte
        ? obs(
            "emision-sin-plazo",
            "AVISO",
            "UCP 600 14c",
            "El crédito no fija plazo de presentación: rigen 21 días desde el embarque",
            "campo 48",
            "fijarlo si se quiere otro, y verificar que entre antes del vencimiento",
          )
        : obs(
            "emision-sin-plazo-sin-transporte",
            "AVISO",
            "UCP 600 14c · laudo DOCDEX 319",
            "El crédito no exige documento de transporte, así que el artículo 14 (c) no impone plazo: el único límite es el vencimiento",
            "campo 48",
            "está bien así y conviene saberlo: el inciso habla de «a presentation including one or more original transport documents», y escribir un plazo en días acortaría la ventana que el crédito hoy tiene hasta el 31D",
          ),
    );
  } else if (venc && ultimoEmbarque) {
    const lim = limitePresentacion(lc, null, lc.limiteEmbarque);
    if (lim?.recortadoPorVencimiento) {
      out.push(
        obs(
          "emision-plazo-recortado",
          "CONFLICTO",
          "UCP 600 14c",
          `El plazo de ${dias} días no entra antes del vencimiento si se embarca sobre la fecha`,
          "campos 48, 44C y 31D",
          "la ventana real es más corta que el plazo escrito: conviene correr el vencimiento",
        ),
      );
    }
  }

  /* ── el campo 46A: qué documentos se piden ── */
  const docs = lc.documentosExigidos ?? [];
  if (docs.length === 0) {
    out.push(
      obs(
        "emision-sin-documentos",
        "IMPIDE",
        "campo 46A",
        "El crédito no enumera los documentos que hay que presentar",
        "campo 46A",
        "sin documentos exigidos no hay presentación posible",
      ),
    );
  }
  docs.forEach((d, i) => {
    if (DEL_ORDENANTE.test(d)) {
      out.push(
        obs(
          `emision-doc-ordenante-${i}`,
          "CONFLICTO",
          "ISBP 821, consideración preliminar vii",
          "Se exige un documento que emite o firma el propio ordenante",
          `46A+${i + 1}`,
          "deja el cobro del beneficiario a voluntad del comprador: conviene no pedirlo",
        ),
      );
    }
    if (PRESENTA_EL_ORDENANTE.test(d)) {
      out.push(
        obs(
          `emision-presenta-ordenante-${i}`,
          "CONFLICTO",
          "Laudo DOCDEX 209 · UCP 600 2 y 7a",
          "Un documento del 46A lo presenta el propio ordenante, así que el beneficiario no puede completar la presentación",
          `46A+${i + 1}`,
          "sacarlo del crédito o pedirlo como documento que el beneficiario presenta: mientras falte, la obligación del emisor no nace, y el beneficiario no tiene cómo saberlo ni cómo subsanarlo",
        ),
      );
    }
    if (VAGOS.test(d)) {
      const m = VAGOS.exec(d)![0];
      out.push(
        obs(
          `emision-emisor-vago-${i}`,
          "AVISO",
          "UCP 600 3",
          `«${m}» no identifica a nadie: lo puede emitir cualquiera menos el beneficiario`,
          `46A+${i + 1}`,
          "nombrar al emisor si se quiere uno determinado",
        ),
      );
    }
    for (const s of SIN_SIGNIFICADO) {
      if (s.re.test(d)) {
        out.push(
          obs(
            `emision-sin-sentido-46a-${i}`,
            "SE_DESCARTA",
            "ISBP 821 A19 y E4",
            s.que,
            `46A+${i + 1}`,
            "sacarlo o redactarlo como una exigencia concreta",
          ),
        );
      }
    }
  });

  /*
   * El endoso que el beneficiario **no puede hacer**, porque el crédito consignó el documento a otro.
   *
   * El laudo **DOCDEX 288** —unánime, UCP 600, con los dos respondentes en silencio— es un crédito que
   * pedía el conocimiento «to the order of» el **banco emisor** y además «blank endorsed». El
   * beneficiario presentó el juego exactamente como el crédito lo pedía, sin el endoso, y el emisor lo
   * rechazó por eso. El panel:
   *
   * > **A bill of lading issued to the order of a party can only be endorsed by the party stated in the
   * > «consignee» field of the bill of lading. Only when the B/L is made out to order of the shipper is
   * > the shipper able to endorse in blank** before presentation under the credit.
   *
   * > By stating in the credit that the B/L is to be made out to order of the issuing bank and to be
   * > endorsed in blank by the beneficiary, Respondent 2 **violated the principle that the issuing bank
   * > is responsible for the wording and contents of the credit and that all details must be precise so
   * > that the credit may be deemed workable.** It is important to underline that **a documentary credit
   * > is a payment instrument and not an instrument to refuse payment.** This responsibility of the
   * > issuing bank prevails **whether an inaccuracy is made deliberately or by mistake**.
   *
   * > By issuing a credit with an **encapsulated irregularity** that required an endorsement that can
   * > only be made by the issuing bank, the issuing bank has an obligation to **withdraw the refusal and
   * > to pay immediately the credit amount and demurrage**.
   *
   * Y la otra mitad la dice la Opinión **TA 814rev4**, que ya está en el repositorio: *«A bill of lading
   * that is straight consigned to the applicant cannot be endorsed»*. O sea que la irregularidad es la
   * misma por los dos caminos —a la orden de un tercero, o consignado derecho a alguien— y en los dos el
   * beneficiario no tiene cómo cumplir.
   *
   * **El examen no puede arreglar esto, y hace bien**: `bl-consignee` ya decide que manda lo que el
   * crédito nombra, así que el documento que lo obedece no sale discrepante. Lo que faltaba es decirlo
   * **antes de emitirlo**, que es el único momento en que se arregla — al beneficiario de este laudo le
   * costó un DOCDEX, meses y la estadía de la mercadería.
   *
   * Dos frenos: «TO ORDER» a secas y «TO ORDER OF SHIPPER» **no disparan**, porque ahí el embarcador sí
   * puede endosar —es el caso que el propio panel señala como el bueno— y tampoco dispara si el nombre
   * que el crédito pone es el del beneficiario escrito de otra manera.
   */
  (lc.documentosExigidos ?? []).forEach((d, i) => {
    if (claveDoc(d) !== "BL" || !EXIGE_ENDOSO_EN_BLANCO.test(d)) return;
    const aLaOrdenDe = hastaLaDescripcion(A_LA_ORDEN_DE.exec(d)?.[1] ?? null);
    const crudo = hastaLaDescripcion(CONSIGNADO_A.exec(d)?.[1] ?? null);
    const consignadoA = crudo && !/^ORDER\b/i.test(crudo) ? crudo : null;
    const quien = aLaOrdenDe ?? consignadoA;
    if (!quien) return;
    /* El embarcador sí puede endosar en blanco: ése es el crédito bien redactado. */
    if (/\b(?:SHIPPER|SHIPPERS|BENEFICIARY|BENEFICIARYS|OURSELVES|SELLER)\b/i.test(quien)) return;
    if (lc.beneficiario && comparaISBP(quien, lc.beneficiario) !== "DISTINTO") return;
    out.push(
      obs(
        `emision-endoso-imposible-${i}`,
        "CONFLICTO",
        "Laudo DOCDEX 288 · Opinión TA 814rev4",
        `El crédito pide el documento de transporte a nombre de "${quien}" y además endosado en blanco, y así solo lo puede endosar esa parte: el beneficiario no tiene cómo cumplirlo`,
        `46A+${i + 1}`,
        "pedirlo a la orden del embarcador y endosado en blanco, o a la orden de esa parte sin exigir endoso: el panel del laudo DOCDEX 288 llamó a esto una irregularidad encapsulada y obligó al emisor a retirar el rechazo y pagar el crédito más la estadía",
      ),
    );
  });

  /* ── el campo 47A: las condiciones adicionales ── */
  const cond = lc.condicionesAdicionales ?? [];

  /*
   * Una cláusula de pago que nombra **menos documentos** de los que el crédito exige.
   *
   * El laudo **DOCDEX 362** es un crédito de pago mixto en tres tramos donde el último, del 10 %, pedía
   * *«an acceptance certificate and a performance bank guarantee»* y además decía que el banco pagaría
   * **solo** contra factura y garantía. El beneficiario presentó la factura y la garantía, el emisor
   * rechazó, hubo una medida judicial de por medio, y el panel resolvió:
   *
   * > **Usage of the word "only" and the missing requirement for an acceptance certificate gave rise to
   * > ambiguity** as to the requirements for payment. Whilst the beneficiary presented only an invoice and
   * > a performance bank guarantee, **the risk of misinterpretation must be borne by the Respondent.**
   *
   * > Under the provisions of the UCP 600 and the ISBP 745, **the Respondent bore responsibility for
   * > ambiguous instructions.** Hence the Respondent should have honoured presentation of the invoice and
   * > bank guarantee alone. The Respondent was also liable for the delay in payment.
   *
   * Lo que el panel cita es la consideración preliminar (v) de la ISBP, que ya está en el repositorio por
   * la Opinión TA 796rev: *«The applicant bears the risk of any ambiguity in its instructions […] An
   * issuing bank should ensure that any credit or amendment it issues is not ambiguous or conflicting in
   * its terms and conditions»*.
   *
   * **El disparador es la palabra que el panel señala**: una cláusula que condiciona el pago con «only» y
   * nombra documentos, mientras el crédito exige además otros. Sin «only» no se marca —un crédito de pago
   * mixto puede nombrar los documentos de cada tramo sin contradecirse— y sin documentos nombrados en la
   * cláusula tampoco: «only against presentation of the documents specified above» no contradice nada.
   */
  cond.forEach((c, i) => {
    if (!/\bonly\b/i.test(c) || !/\b(?:against|upon|on)\b/i.test(c)) return;
    if (!/\b(?:payment|paid|pay|honour|honor|negotiat|reimburs)/i.test(c)) return;
    const nombrados = new Set(
      c
        .split(/\band\b|\bor\b|,|\//i)
        .map((x) => claveDoc(x))
        .filter((k) => k && !k.startsWith("TXT:")),
    );
    if (nombrados.size === 0) return;
    const faltan = (lc.documentosExigidos ?? [])
      .map((d) => claveDoc(d))
      .filter((k) => k && !k.startsWith("TXT:") && !nombrados.has(k));
    if (faltan.length === 0) return;
    out.push(
      obs(
        `emision-pago-contra-menos-${i}`,
        "CONFLICTO",
        "Laudo DOCDEX 362 · ISBP, consideración preliminar (v)",
        "Una condición dice que el pago se hace SOLO contra algunos documentos, y el crédito exige otros además: no se sabe qué hay que presentar para cobrar",
        `47A+${i + 1}`,
        "decir en un solo lugar contra qué documentos se paga cada tramo: el riesgo de una instrucción ambigua lo lleva el emisor, y el panel hizo pagar contra la lista más corta",
      ),
    );
  });

  cond.forEach((c, i) => {
    /*
     * Un calendario de embarques es el artículo 32, y el artículo 32 es la consecuencia más dura que
     * tienen las UCP: una cuota no embarcada en su período deja el crédito sin disponibilidad **para esa
     * y las siguientes**, y eso no se subsana presentando de nuevo.
     *
     * El motor no lo parsea a propósito —los créditos lo escriben de veinte maneras y equivocarse cuesta
     * demasiado—, así que su respuesta es el calendario de cuotas que una persona transcribe en la ficha
     * del crédito. Lo que faltaba es **decirlo**: antes esta cláusula salía como condición no
     * documentaria tenida por no puesta, que es el consejo contrario al que corresponde.
     *
     * Y el aviso lleva adentro la trampa que el laudo DOCDEX 204 resuelve, porque es la que hace que
     * transcribir mal el calendario invente una discrepancia: *«The shipment schedule does not demand
     * that at least 40 pct of the goods quantity shall be shipped after 97-07-31 but before 97-08-31»*.
     * Una fecha límite acumulada no es un período con inicio y fin — y eso es justo la contradicción
     * abierta entre R313, que trata una serie de fechas límite como sujeta al artículo de cuotas, y la
     * ISBP 745, que lo restringió a períodos. Este laudo apoya la línea de la ISBP.
     */
    if (CALENDARIO_DE_EMBARQUES.test(c)) {
      out.push(
        obs(
          `emision-calendario-${i}`,
          "AVISO",
          "UCP 600 32",
          "El crédito fija un calendario de embarques: transcribirlo al calendario de cuotas del crédito, porque una cuota no embarcada en su período deja el crédito sin disponibilidad para esa y las siguientes",
          `47A+${i + 1}`,
          "al transcribirlo, mirar si cada renglón es un período con inicio y fin o una fecha límite acumulada: «al menos 40 % antes del 31.08» no exige nada entre el 31.07 y el 31.08, y tomarlo por un período inventa una discrepancia (laudo DOCDEX 204)",
        ),
      );
    }
    /*
     * La cláusula que **prohíbe los errores de tipeo**, que es la que apaga el párrafo A23 de la ISBP.
     *
     * El laudo **DOCDEX 249** es el caso, y es incómodo: el crédito se enmendó para decir
     * *«Typographical and/or spelling errors, not be considered as discrepancies except in value, unit
     * price, goods description and quantity. **But for bills of lading, certificate of origin and all
     * certificates issued by S.G.S. or [beneficiary] is prohibited showing any typing error**»*. Los
     * papeles decían «avarage» por «average», «ninty» por «ninety» y «discharing» por «discharging»; el
     * emisor rechazó, después se desdijo y pagó, y **el ordenante** fue al DOCDEX a sostener que las
     * discrepancias valían. El panel, unánime, le dio la razón:
     *
     * > The fact that the amendment actually **overrides the general provision in ISBP paragraph 28**, by
     * > expressly excluding acceptance of typographical/spelling errors as such in some documents, is a
     * > mere consequence which cannot be derogated if the amendment is accepted by the beneficiary.
     *
     * > the issuing bank is **forced to reject documents for reasons not affecting any significant data**
     * > in the credit: **words differently typed are usually not to be considered discrepancies, because
     * > they do not change their meaning** and become «discrepancies» due to the amendment in hand.
     *
     * > The Panel expresses its **strong disapproval** of the effects of the amendment, which was handled
     * > in such a way as to **damage the correct flow of the banking operation and as a specious attempt
     * > to prevent issuing banks from paying**. […] the Panel **does not have the authority to detract
     * > from the terms and conditions of the credit**.
     *
     * Y deja la salida escrita: *«The issuing bank can avoid possible disagreeable consequences on its
     * part by simply refusing its agreement to the amendment request»* — o sea que el lugar donde esto se
     * arregla es **antes de pasar la enmienda**, que es exactamente lo que esta revisión existe para
     * decir.
     *
     * Sale en **CONFLICTO** por lo mismo que la cláusula de deducción del laudo DOCDEX 212: una
     * presentación conforme en lo que importa **puede ser rechazada**. Y el motor no la puede aplicar
     * —los tipeos de ese expediente están en el texto libre de un certificado y de un conocimiento, que
     * ningún campo lleva— así que lo único honesto es decirlo antes.
     *
     * **El freno es la dirección de la frase**, y hace toda la diferencia: la mitad benévola —«los
     * errores de tipeo no se consideran discrepancias»— es corriente e inofensiva, y es la que la ISBP
     * ya dice. Lo que se marca es la **prohibición**.
     */
    if (TIPEO_PROHIBIDO.test(c)) {
      out.push(
        obs(
          `emision-prohibe-tipeo-${i}`,
          "CONFLICTO",
          "Laudo DOCDEX 249 · ISBP 645 ¶28 (hoy A23)",
          "El crédito prohíbe los errores de tipeo en algunos documentos, y eso apaga la tolerancia del párrafo A23 de la ISBP: una palabra mal escrita que no cambia el significado pasa a ser discrepancia",
          `47A+${i + 1}`,
          "sacarla. El panel del laudo DOCDEX 249 la hizo valer —«the Panel does not have the authority to detract from the terms and conditions of the credit»— y al mismo tiempo expresó su «strong disapproval» por «a specious attempt to prevent issuing banks from paying»: el emisor puede evitarlo negándose a cursar la enmienda, que es el único momento en que se arregla",
        ),
      );
    }
    if (deduceDelCobro(c) && esPenalidad(c)) {
      out.push(
        obs(
          `emision-deduccion-${i}`,
          "CONFLICTO",
          "Laudo DOCDEX 385 · Opinión ICC R212",
          "El crédito descuenta del pago una penalidad, así que el beneficiario puede cobrar de menos o no cobrar nada",
          `47A+${i + 1}`,
          "leerla antes de aceptar el crédito y, si no se acepta, pedir la enmienda: el panel del laudo DOCDEX 385 la hizo valer —no es una condición no documentaria cuando se engancha a un dato de un documento exigido, como la fecha de embarque— y resolvió que descontarla no necesita la aprobación del beneficiario. En ese expediente el ordenante dispensó las discrepancias y el emisor igual no pagó nada",
        ),
      );
    } else if (deduceDelCobro(c)) {
      out.push(
        obs(
          `emision-deduccion-${i}`,
          "CONFLICTO",
          "Laudo DOCDEX 212 · UCP 600 4a",
          "El crédito deja deducir del cobro lo que el ordenante reclame, así que una presentación conforme puede no cobrarse entera",
          `47A+${i + 1}`,
          "sacarla: el panel la llama «against the spirit of UCP 500» y aun así la hace valer, porque es un término del crédito. Si el comprador necesita retener algo, va en el contrato y no acá — y si la cláusula se queda, tendría que decir al menos tope, plazo y en qué condiciones un reclamo vale",
        ),
      );
    }
    /*
     * La cláusula que hace **fluctuar el importe del crédito** sin enmienda, que el motor aconsejaba
     * ignorar mientras su propio examen la hacía valer.
     *
     * Es la **séptima cara** del consejo del 14 (h), y la primera que contradice al propio motor:
     * `importeFluctuaPorElCredito` existe desde *Korea Exchange Bank v Standard Chartered Bank* [2005]
     * SGHC 220 —USD 1.961.430,67— y ablanda `fac-monto` y `giro-saldo` porque esa sentencia dice que la
     * cláusula es **esencial**: *«the importance of the price clause and the automatic fluctuation
     * clause to the working of the credit is obvious. Without it, the credit would be unworkable»*. Y
     * la revisión del crédito sacaba la misma cláusula como condición no documentaria **tenida por no
     * puesta**, que es exactamente el argumento que el emisor de ese pleito intentó y perdió.
     *
     * El laudo **DOCDEX 281** lo confirma desde el otro lado, con un crédito de fuel oil de USD 14
     * millones: *«Such wording must be considered **automatic and unlimited** and, in any case, the
     * amount to be drawn **should not be determined by a statement from the applicant** of the
     * credit»*. El emisor había pagado USD 412.488,20 menos y el panel lo obligó a pagar el total.
     *
     * Sale como **AVISO** y no como CONFLICTO: el crédito está bien armado —es el instrumento normal de
     * un granel o un combustible— y lo que hace falta es **saberlo**, porque un banco que lea el 32B
     * como un techo produce un rechazo que no existe. Y lo que el motor **no** hace es subir el techo:
     * eso depende de una cotización que no tiene.
     */
    if (importeFluctuaPorElCredito({ condicionesAdicionales: [c] } as LcInfo)) {
      out.push(
        obs(
          `emision-importe-fluctuante-${i}`,
          "AVISO",
          "Laudo DOCDEX 281 · Korea Exchange Bank v Standard Chartered Bank [2005] SGHC 220",
          "El crédito deja fluctuar su importe con el precio y sin enmienda, así que el 32B y el 39A dejan de ser el techo del giro",
          `47A+${i + 1}`,
          "está bien dicho y conviene saberlo: el panel del laudo DOCDEX 281 la llama «automatic and unlimited» y obligó al emisor a pagar los USD 412.488,20 que había retenido, y en Korea Exchange Bank v SCB el rechazo por «Amount Overdrawn» se declaró inválido. Lo que no se puede es dejar que el importe a girar lo fije una declaración del ordenante: si se quiere un techo, va escrito en el crédito",
        ),
      );
    }
    if (
      !mencionaDocumento(c) &&
      !/fee|charge|sanction|discrepan/i.test(c) &&
      !esParametroDelCredito(c) &&
      /* Y una cláusula de deducción **no** se tiene por no puesta: el laudo DOCDEX 212 la hace valer. */
      !deduceDelCobro(c) &&
      /*
       * Ni la que hace fluctuar el importe: el examen la hace valer desde *Korea Exchange Bank v SCB* y
       * el laudo DOCDEX 281 la llama «automatic and unlimited». Ver la observación de arriba.
       */
      !importeFluctuaPorElCredito({ condicionesAdicionales: [c] } as LcInfo)
    ) {
      out.push(
        obs(
          `emision-no-documentaria-${i}`,
          "SE_DESCARTA",
          "UCP 600 14h",
          "Condición que ningún documento acredita: los bancos la tienen por no puesta",
          `47A+${i + 1}`,
          "decir con qué documento se comprueba, o sacarla",
        ),
      );
    }
    for (const s of SIN_SIGNIFICADO) {
      if (s.re.test(c)) {
        out.push(
          obs(
            `emision-sin-sentido-47a-${i}`,
            "SE_DESCARTA",
            "ISBP 821 A19 y E4",
            s.que,
            `47A+${i + 1}`,
            "sacarlo o redactarlo como una exigencia concreta",
          ),
        );
      }
    }
    if (ADMINISTRATIVAS.test(c)) {
      out.push(
        obs(
          `emision-administrativa-${i}`,
          "SE_DESCARTA",
          "ISBP 821, consideración preliminar ix",
          "Condición administrativa del banco: su incumplimiento no es motivo de rechazo",
          `47A+${i + 1}`,
          "acordarla fuera del crédito",
        ),
      );
    }
    if (DEL_ORDENANTE.test(c)) {
      out.push(
        obs(
          `emision-cond-ordenante-${i}`,
          "CONFLICTO",
          "ISBP 821, consideración preliminar vii",
          "Una condición depende de un acto del ordenante",
          `47A+${i + 1}`,
          "deja el cobro a su voluntad: conviene reemplazarla por un documento de un tercero",
        ),
      );
    }
  });

  /* ── barras y comas que admiten cualquier combinación (ISBP A2) ── */
  for (const [campo, valor] of [
    ["44E", campos.puertoEmbarque.valor],
    ["44F", campos.puertoDestino.valor],
  ] as const) {
    if (valor && /\//.test(valor)) {
      out.push(
        obs(
          `emision-barra-${campo}`,
          "AVISO",
          "ISBP 821 A2",
          `«${valor}» lleva una barra: se admite cualquiera de las opciones o su combinación`,
          `campo ${campo}`,
          "escribir una sola, o decir expresamente que valen todas",
        ),
      );
    }
  }

  /* ── transbordo prohibido con carga en contenedor ── */
  if (extra.transbordo && /not allowed|prohibid/i.test(extra.transbordo)) {
    const enContenedor = /\bcontainer|contenedor|\bfcl\b|\d+\s*x?\s*(20|40)'?\s*(dr|hc|gp|rf)?\b/i.test(
      `${campos.mercaderia.valor} ${docs.join(" ")}`,
    );
    out.push(
      obs(
        "emision-transbordo",
        enContenedor ? "CONFLICTO" : "AVISO",
        "UCP 600 20c-ii",
        enContenedor
          ? "Se prohíbe el transbordo pero la carga va en contenedor: el documento que lo indique se acepta igual"
          : "Se prohíbe el transbordo: el artículo 20(c) admite igual algunos casos",
        "campo 43T",
        "para que la prohibición tenga efecto hay que excluir expresamente el sub-artículo 20(c)",
      ),
    );
  }

  /*
   * ── Los documentos que el crédito pide en más de un envío ──
   *
   * Un crédito puede instruir que los documentos se remitan **en dos lotes**, y entonces el reloj del
   * aviso de rechazo no empieza donde uno cree. Lo decide la Opinión **R 415**, donde el emisor contó
   * desde el **segundo** lote y perdió por un día:
   *
   * > When an issuing bank requests that documents be sent in two mailings, **the first mailing should
   * > consist of at least one original of all of the required documents** … This first mailing should
   * > provide the issuing bank with the ability to review the documents on the basis that the second
   * > mailing will only contain copies (or further original(s)) of documents already received.
   * >
   * > If an issuing bank has chosen this method for the delivery of documents, **it must be prepared to
   * > provide a rejection notice in accordance with Article 14 of the UCP 500 based upon the content of
   * > the first mailing.** To do otherwise could give rise to an inordinate delay in reviewing the
   * > documents should the second mailing be delayed or lost in transit.
   *
   * **Esto vale el aviso porque el reloj del 16 (d) es lo más caro que el motor calcula**: al cierre del
   * quinto día hábil el banco pierde el derecho a rechazar (16 f), y *Fortis Bank v Indian Overseas
   * Bank* costó USD 8,06 millones por un aviso mal cursado. Contar desde el lote equivocado es
   * exactamente el error de ese expediente, y el motor recibe **una** fecha de recepción: que sea la del
   * primer lote es una decisión de quien la carga.
   *
   * Va en **AVISO** —el crédito es operable— y el freno es el crédito que pide **un solo** lote, que es
   * la redacción del expediente real («PLEASE DESPATCH DOCUMENTS BY COURIER IN ONE LOT») y contiene las
   * mismas palabras.
   */
  const EN_VARIOS_ENVIOS =
    /\bIN\s+(?:TWO|2|THREE|3|SEPARATE|CONSECUTIVE|DIFFERENT)\s+(?:CONSECUTIVE\s+)?(?:LOTS?|MAILINGS?|COVERS?|BATCHES|DESPATCHES|DISPATCHES|SETS)\b|\bIN\s+MORE\s+THAN\s+ONE\s+(?:LOT|MAILING|COVER|BATCH|DESPATCH|DISPATCH)\b|\b(?:TWO|2)\s+CONSECUTIVE\s+LOTS?\b/i;

  const instrucciones = `${p.extra.instruccionesAlBanco ?? ""} · ${(p.lc.condicionesAdicionales ?? []).join(" · ")}`;
  if (EN_VARIOS_ENVIOS.test(instrucciones)) {
    out11.push(
      obs(
        "emision-documentos-en-varios-envios",
        "AVISO",
        "78 / 47A · Opinión R 415",
        "El crédito pide que los documentos se remitan en más de un envío",
        `dice "${corto(instrucciones.replace(/\s+/g, " "), 110)}"`,
        "que el **primer** envío lleve al menos un original de cada documento exigido, porque el plazo del artículo 16 (d) para avisar el rechazo se cuenta desde ése y no desde el último: la Opinión R 415 dice que el emisor «must be prepared to provide a rejection notice … based upon the content of the first mailing», y el emisor de ese expediente contó desde el segundo lote y perdió por un día",
      ),
    );
  }

  /*
   * ── El documento cuya firma el presentador no puede cotejar ──
   *
   * Un crédito puede anunciar que las firmas de un documento se van a cotejar contra los especímenes
   * que el **banco emisor** guarda. Si además describe al firmante por su relación con el ordenante
   * —«two persons nominated by the applicant»— y no lo nombra, el que presenta tiene delante un papel
   * que no puede examinar: **presenta un certificado válido y se lo rechazan por un dato que nunca
   * tuvo**.
   *
   * Lo dice la Opinión **R 446**, y lo que la vuelve usable es que declara el rechazo **justificado** y
   * la redacción **desaconsejada** a la vez:
   *
   * > Given the terms of the credit, **the issuing bank would have been justified in rejecting the
   * > documents** if the inspection certificate had not been signed according to the mandate held in
   * > its files … However, **the issuance of credits which do not, at the very least, identify by name
   * > the individual(s) who are to complete the document is not in line with international standard
   * > banking practice and is discouraged by the ICC. Banks who, nonetheless, choose to negotiate such
   * > credits would do so at their risk** unless recourse was held to the beneficiary.
   *
   * Y la línea que le toca al designado antes de negociar: *«the nominated bank must be certain as to
   * the integrity of the beneficiary before negotiating»*.
   *
   * **Va en CONFLICTO y no en aviso** porque es exactamente la gravedad que esa lista reserva: una
   * presentación que el designado encuentra conforme puede rechazarse igual. Es la familia de
   * `emision-presenta-ordenante` (laudo DOCDEX 209, el documento que el ordenante presenta él mismo) y
   * de `emision-primera-presentacion` (el laudo 337): cláusulas que dejan el cobro del beneficiario a
   * merced de algo que no controla.
   *
   * **Los dos frenos:** hace falta **la cláusula del cotejo** —un crédito que pide una firma sin
   * nombrar a nadie es corriente y lo resuelve el artículo 14 (f)— y hace falta que el firmante esté
   * descripto por su **relación** y no por su nombre, que es el mínimo que la Opinión pide. Un crédito
   * que anuncia el cotejo **y nombra** a los firmantes no se marca: ahí el presentador sabe contra qué
   * cotejar.
   */
  const COTEJA_FIRMAS =
    /\bSPECIMEN\s+SIGNATURES?\b|\bSIGNATURES?\b[^.]{0,60}?\b(?:HELD|ON\s+(?:OUR\s+)?(?:FILE|RECORD)S?|IN\s+OUR\s+(?:FILE|RECORD)S?|REGISTERED\s+WITH\s+US)\b|\b(?:VERIFI|CHECK)[A-Z]*\b[^.]{0,40}?\bAGAINST\s+(?:THE\s+)?(?:SPECIMEN|SIGNATURES?\s+(?:HELD|ON\s+FILE))\b/i;

  const FIRMANTE_SIN_NOMBRE =
    /\b(?:PERSONS?|INDIVIDUALS?|SIGNATOR(?:Y|IES)|OFFICIALS?|REPRESENTATIVES?)\b[^.]{0,40}?\b(?:NOMINATED|APPOINTED|DESIGNATED|AUTHORI[SZ]ED|NAMED)\s+BY\b|\bAUTHORI[SZ]ED\s+SIGNATOR(?:Y|IES)\s+OF\b|\b(?:TWO|THREE|2|3)\s+(?:PERSONS?|INDIVIDUALS?|SIGNATOR(?:Y|IES)|OFFICIALS?)\b/i;

  const delCredito46A = (p.lc.documentosExigidos ?? []).join(" · ");
  const delCredito47A = (p.lc.condicionesAdicionales ?? []).join(" · ");
  const todoElCredito = `${delCredito46A} · ${delCredito47A} · ${p.extra.instruccionesAlBanco ?? ""}`;
  if (COTEJA_FIRMAS.test(todoElCredito) && FIRMANTE_SIN_NOMBRE.test(todoElCredito)) {
    out11.push(
      obs(
        "emision-firma-sin-cotejo-posible",
        "CONFLICTO",
        "46A / 47A · Opinión R 446",
        "El crédito anuncia que las firmas se cotejan contra especímenes que guarda el emisor y no nombra a los firmantes",
        `el crédito describe al firmante por su relación y anuncia el cotejo: "${corto(todoElCredito.replace(/\s+/g, " "), 110)}"`,
        "nombrar a los individuos que firman —la Opinión R 446 dice que ése es el mínimo: «the issuance of credits which do not, at the very least, identify by name the individual(s) … is not in line with international standard banking practice and is discouraged by the ICC»—, porque si no, el que presenta puede presentar un certificado válido y recibir un rechazo justificado por un dato que nunca tuvo, y «banks who, nonetheless, choose to negotiate such credits would do so at their risk»",
      ),
    );
  }

  /*
   * ── El término de entrega de puerto con un documento de transporte multimodal ──
   *
   * **Los cuatro términos marítimos están definidos a un puerto, no a un lugar.** CFR es «Cost and
   * Freight» a un **puerto** de destino nombrado y CPT es «Carriage Paid To» a un **lugar** nombrado,
   * así que un crédito que pide un documento multimodal —o sea carriage que sigue tierra adentro— y
   * nombra CFR, CIF, FOB o FAS está pidiendo dos cosas que no encajan.
   *
   * Lo dice la Opinión **R 432** sobre un crédito con lugar de recepción Singapur, destino final Chicago
   * vía cualquier puerto del oeste, documento multimodal y término CFR:
   *
   * > Where the goods are being transported in the manner in which you describe, **use of the Incoterm
   * > CFR is inappropriate, as CFR is defined as Cost and Freight to a named port of destination. The
   * > Incoterm CPT should be used**, which is defined as Carriage Paid to a named place of destination.
   * >
   * > Given that your credit called for CFR and then presumably was further defined as CFR Chicago,
   * > **the complete freight costs should have been paid through to Chicago.**
   *
   * **Lo que esto le ahorra a un banco es concreto, y es la pregunta 3 de esa consulta:** un conocimiento
   * marcado «freight prepaid» con el flete base y la documentación prepagos y el *fuel adjustment* y la
   * entrega en el container yard **por cobrar**. La marca dice «prepaid» y el tramo de tierra no está
   * pago, y el ordenante lo descubre cuando le reclaman.
   *
   * **Va en AVISO y no más arriba:** el crédito es operable, y lo que el banco tiene que saber es que la
   * marca de flete no le va a decir lo que cree. Y va acá y **no en el examen**, que es el límite que
   * separa esto de la Opinión TA 765rev: `ucp-18c-incoterm` compara el término del crédito contra el de
   * la factura y **no opina sobre si el término es el apropiado** para el medio de transporte, porque eso
   * es investigar más allá de la cara del documento. R 432 tampoco declara ninguna discrepancia por este
   * punto: le dice al que emitió el crédito cómo tendría que haberlo redactado. **Las dos cosas conviven
   * y no se mezclan: la redacción se aconseja antes, el documento se examina como vino.**
   *
   * Medido antes de escribirla: de los 178 créditos del banco de pruebas, **47 nombran un término de
   * puerto y ninguno pide un documento multimodal**, así que la regla es aditiva sobre todo lo medido.
   */
  const TERMINO_DE_PUERTO =
    /\b(FOB|FAS|CFR|CIF)\b|\bC\s*(?:AND|&)\s*F\b|\bFREE\s+ON\s+BOARD\b|\bCOST\s+AND\s+FREIGHT\b|\bCOST,?\s+INSURANCE\s+AND\s+FREIGHT\b/i;
  const PIDE_MULTIMODAL = /\bMULTIMODAL\b|\bCOMBINED\s+TRANSPORT\b|\bINTERMODAL\b/i;
  const terminoDePuerto = TERMINO_DE_PUERTO.exec(p.extra.bienes ?? "")?.[0];
  const lineaMultimodal = (p.lc.documentosExigidos ?? []).find((d) => PIDE_MULTIMODAL.test(d));
  if (terminoDePuerto && lineaMultimodal) {
    out11.push(
      obs(
        "emision-termino-de-puerto-multimodal",
        "AVISO",
        "45A / 46A",
        `El término de entrega "${terminoDePuerto.toUpperCase()}" está definido a un puerto y el crédito pide un documento multimodal`,
        `45A dice "${corto(terminoDePuerto, 20)}" y el 46A pide "${corto(lineaMultimodal, 60)}"`,
        'la Opinión R 432 dice que ahí «use of the Incoterm CFR is inappropriate … The Incoterm CPT should be used»: con el término de puerto, la marca "freight prepaid" del documento puede cubrir solo el tramo marítimo y el acarreo de tierra quedar por cobrar',
      ),
    );
  }

  /*
   * ── El conocimiento marítimo pedido hacia un «lugar de destino final» ──
   *
   * La Opinión **R 355** trae un crédito que pedía *«marine B/L […] for transportation to East London
   * (inland)»* y admitía también el multimodal. El panel resuelve la consulta —no hay discrepancia— y
   * antes dice lo que le toca al que lo redactó:
   *
   * > **The credit, as issued, was unworkable if the beneficiary had presented a marine (port-to-port)
   * > bill of lading. The request for shipment to an inland destination could only be achieved by the use
   * > of a multimodal transport document.**
   *
   * **El motor no sabe geografía y no la va a aprender para esto**: «East London» no dice si es un puerto.
   * Lo que sí dice el crédito es **en qué campo puso el destino**. El MT700 tiene dos: el 44F, «Port of
   * Discharge», y el 44B, «Place of Final Destination / Place of Delivery». Un crédito que pide un
   * conocimiento marítimo —port-to-port, artículo 20— y nombra su destino en el 44B **sin** un 44F está
   * en una de dos situaciones, y las dos se arreglan en la redacción:
   *
   * - el lugar es un puerto, y entonces está en el campo equivocado: sobre un marítimo lo que el crédito
   *   nombra tiene que aparecer como **puerto de descarga** (Opinión R 348), y con el 44B el que examina
   *   no sabe en qué casillero buscarlo;
   * - el lugar es tierra adentro, y entonces es el crédito de R 355: un marítimo no puede cumplirlo.
   *
   * **Va en AVISO y no más arriba**, porque el motor no sabe cuál de las dos es. Y **la alternativa del
   * multimodal en la misma línea no lo apaga**: el crédito de la Opinión la tenía y el panel lo llamó
   * inoperable igual para la alternativa marítima — el aviso lo dice.
   *
   * Lo que se busca es que el 46A **nombre** un marítimo («marine», «ocean», «port-to-port»). «Bill of
   * lading» a secas no alcanza: es el término que un crédito abre después a un combinado (Opinión R 461),
   * y marcarlo sería gritar sobre cada crédito que usa los campos viejos.
   *
   * Medido antes de escribirla: de los 237 créditos del banco de pruebas, 18 nombran el destino en el
   * 44B sin 44F, y solo **dos** piden ahí un conocimiento marítimo — el de R 355 y el del laudo
   * DOCDEX 290 («OCEAN BILLS OF LADING» con 44A Busan y 44B Qingdao: el campo equivocado).
   */
  const PIDE_MARITIMO = /\b(?:MARINE|OCEAN|PORT[\s-]TO[\s-]PORT)\s+(?:BILLS?\s+OF\s+LADING|B\/?L)\b/i;
  const lineaMaritima = (p.lc.documentosExigidos ?? []).find((d) => PIDE_MARITIMO.test(d));
  const destinoFinal = p.extra.lugarDestinoFinal;
  if (lineaMaritima && destinoFinal && !p.extra.puertoDescarga) {
    const admiteMultimodal = PIDE_MULTIMODAL.test(lineaMaritima);
    out11.push(
      obs(
        "emision-maritimo-a-destino-final",
        "AVISO",
        "44B / 46A · Opinión R 355",
        "El crédito pide un conocimiento marítimo y nombra el destino como lugar de destino final (44B), no como puerto de descarga (44F)",
        `44B dice "${corto(destinoFinal, 60)}" y el 46A pide "${corto(lineaMaritima, 60)}"`,
        `escribir "${corto(destinoFinal, 60)}" en el 44F si es un puerto, y si es un lugar tierra adentro pedir un documento multimodal: la Opinión R 355 dice de un crédito así que «the credit, as issued, was unworkable if the beneficiary had presented a marine (port-to-port) bill of lading. The request for shipment to an inland destination could only be achieved by the use of a multimodal transport document»${
          admiteMultimodal
            ? " — este 46A admite también el multimodal: si el destino es interior, es la única alternativa que puede cumplir"
            : ""
        }`,
      ),
    );
  }

  /*
   * ── La política interna que el crédito se reserva aplicar «a su sola discreción» ──
   *
   * Hay créditos que escriben una cláusula como ésta en sus condiciones adicionales:
   *
   * > OUR BANK PROCESS TRANSACTIONS IN ACCORDANCE WITH LOCAL AND INTERNATIONAL LAWS AND REGULATIONS,
   * > AND RESERVE THE RIGHT TO COMPLY WITH FOREIGN SANCTIONS AS WELL. CONSEQUENTLY DOCUMENTS […]
   * > MIGHT NOT BE PROCESSED BY OUR BANK AT OUR SOLE DISCRETION AND WITHOUT ANY LIABILITY ON OUR PART.
   *
   * No es una condición documentaria —no pide ningún papel— así que `verificaciones-manuales.ts` la
   * filtra, con razón: no hay nada que verificar contra un documento. Pero entonces **no la miraba
   * nadie**, y es justo lo que un banco necesita ver antes de aceptar una designación. Lo encontró la
   * auditoría de los guardianes del banco de pruebas: el caso TA 884rev afirmaba que el motor la leía
   * y era falso — no aparecía en ninguna regla, en ninguna verificación manual ni en esta revisión.
   *
   * Va como AVISO y no como IMPIDE, y la gravedad es la decisión: el crédito **sigue siendo
   * operable**, y la Banking Commission de la ICC ya resolvió dos veces qué vale esa cláusula. En
   * TA 884rev dijo que el emisor *«is obligated to honour a complying presentation»* y que una
   * objeción fundada en una regulación de sanciones *«should not be construed as a refusal notice
   * under UCP 600 article 16»*. En TA 956rev agregó que invocar el riesgo de compliance interno *«would
   * not constitute a valid reason to refuse the presentation»* y que **nombrar políticas internas en
   * un crédito no es práctica bancaria prudente**. O sea: el que acepta este crédito tiene que saber
   * que la cláusula no le da al emisor el derecho que parece darle.
   *
   * Lo que se busca es la **discrecionalidad**, no la palabra «sanciones»: un crédito puede nombrar
   * las sanciones por obligación regulatoria sin reservarse nada, y marcar eso sería ruido en la
   * mitad de los créditos del mundo. Lo que no corresponde es reservarse no procesar «a sola
   * discreción» y sin responsabilidad.
   */
  {
    const texto = (p.lc.condicionesAdicionales ?? []).join(" \n ");
    const seReserva = /\b(?:SOLE|OWN|ABSOLUTE)\s+DISCRETION\b|\bAT\s+(?:OUR|ITS)\s+DISCRETION\b/i.test(texto);
    const puedeNoProcesar =
      /\bMIGHT\s+NOT\s+BE\s+PROCESSED\b|\bMAY\s+(?:NOT\s+BE\s+PROCESSED|REFUSE|DECLINE)\b|\bRESERVE\s+THE\s+RIGHT\s+(?:TO|NOT)\b/i.test(
        texto,
      );
    if (seReserva && puedeNoProcesar) {
      out.push(
        obs(
          "emision-politica-interna",
          "AVISO",
          "UCP 600 16 · Opiniones ICC TA 884rev y TA 956rev",
          "El crédito se reserva no procesar los documentos a su sola discreción: esa cláusula no releva al emisor de honrar una presentación conforme",
          "campo 47A",
          "la ICC resolvió que el emisor está obligado a honrar y que una objeción por política interna no es un aviso de rechazo del artículo 16; conviene pedir que se saque antes de aceptar la designación",
        ),
      );
    }
  }

  /*
   * ── «third party documents are acceptable», que la ICC desaconseja expresamente ──
   *
   * Es una cláusula corriente y el laudo **DOCDEX 206** la desarma: *«the clause "Third party documents
   * are acceptable" is a very obscure provision which does not clarify: — in respect of which parties a
   * party has to be considered a "third party"; — whether a document (and which document) is acceptable
   * when issued by a party not mentioned in the credit […]; — whether a document (and which document) is
   * acceptable when containing a reference to a party not mentioned in the credit»*.
   *
   * Y lo que importa de verdad, porque es lo que un banco cree que la cláusula le da: **no cubre una
   * contradicción entre documentos.** *«the Panel of Experts agrees that the clause "Third party
   * documents are acceptable" as stipulated in the L/C should not have been used and that this clause
   * does not support documents which appear on their face to be inconsistent with one another»*.
   *
   * El panel además señala que la propia ICC se negó a interpretarla —publicación 565, R 246— *«with the
   * aim not to support in any way this term and to discourage applicants and issuing banks from adopting
   * such terminology without providing some meaning thereto»*. Es de las pocas veces que la ICC dice
   * explícitamente que una redacción no se debería usar, así que avisarlo al revisar un crédito es
   * exactamente lo que `emision.ts` existe para hacer.
   *
   * **AVISO y no IMPIDE**: el crédito sigue siendo operable y la práctica bancaria le da a la cláusula un
   * sentido restringido que el propio laudo recoge —admitir un documento de transporte cuyo shipper no
   * es el beneficiario—. Lo que no hace es lo que un banco espera que haga.
   *
   * **Y solo avisa cuando la cláusula va pelada, que lo decidió el crédito real del expediente.** La
   * primera versión marcaba cualquier «third party documents acceptable» y el test que fija que el
   * crédito de referencia no tiene nada que reescribir se puso rojo — con razón: ese 47A dice «THIRD
   * PARTY DOCUMENTS **EXCEPT DRAFT AND COMMERCIAL INVOICE** ACCEPTABLE», o sea que **sí aclara qué
   * documentos**, que es exactamente la primera de las tres cosas que el panel echa en falta. Un banco
   * que escribe la excepción está escribiendo la cláusula bien, y marcarlo sería ruido en un crédito
   * mejor redactado que el del laudo.
   */
  {
    const texto = (p.lc.condicionesAdicionales ?? []).join(" \n ");
    const laCláusula = /\bTHIRD\s+PARTY\s+DOCUMENTS?\b[^.;\n]{0,60}\bACCEPTABLE\b/i.exec(texto)?.[0] ?? "";
    const aclaraCuales =
      /\bEXCEPT\b|\bOTHER\s+THAN\b|\bEXCLUDING\b|\bSAVE\s+FOR\b|\bSAVE\b|\bI\.?E\.?\b|\bSUCH\s+AS\b/i.test(laCláusula);
    if (laCláusula && !aclaraCuales) {
      out.push(
        obs(
          "emision-tercero-aceptable",
          "AVISO",
          "Laudo DOCDEX 206 · ICC pub. 565 R 246",
          "«Third party documents are acceptable» es una cláusula que la ICC desaconseja: no dice respecto de quién un tercero es tercero, ni qué documento admite",
          "campo 47A",
          "el laudo DOCDEX 206 resolvió que **no cubre una contradicción entre documentos** y que no se debería usar; si lo que se quiere es admitir un documento de transporte cuyo shipper no es el beneficiario, conviene escribirlo así",
        ),
      );
    }
  }

  /* ── «about» en el importe (artículo 30a) ── */
  if (/\b(about|approximately|circa)\b/i.test(`${extra.formaCredito ?? ""} ${campos.montoTotal.valor}`)) {
    out.push(
      obs(
        "emision-about",
        "AVISO",
        "UCP 600 30a",
        "«about» sobre el importe significa ±10 %, no una aproximación a criterio",
        "campo 32B",
        "si se quiere otra tolerancia, indicarla en el campo 39A",
      ),
    );
  }

  /*
   * ── art. 13: el reembolso entre bancos ──
   *
   * Solo cuando el crédito nombra un banco reembolsador (53A): si el designado se cobra del emisor,
   * no hay reembolso entre bancos que regular y el artículo no se aplica. Marcarlo igual sería ruido
   * en todos los créditos normales.
   */
  /*
   * La cláusula que pretende quitarle al beneficiario el derecho a volver a presentar.
   *
   * El laudo **DOCDEX 337** —unánime— es un crédito cuyo campo 78 decía *«All documents accepted on first
   * presentation which comply with L/C terms and conditions, we will remit the proceeds»*, y el emisor la
   * usó para rechazar documentos **corregidos y vueltos a presentar dentro del plazo**: *«our credit field
   * 78 point 2 […] state "on first presentation", means the docs must complying on first presentation.
   * Therefore the docs is still discrepancies although the revised docs presented to us»*.
   *
   * El panel la desarma por dos caminos, y los dos valen guardados. El primero es la Opinión
   * **R715 / TA677rev**, que el laudo transcribe:
   *
   * > **It is not for an issuing bank to dictate what a beneficiary or other presenter may or may not do in
   * > order to achieve a complying presentation.** In the normal course of events, it is within the rights
   * > of a presenter to request the return of discrepant documents and have them corrected, where possible.
   * > It is also their right to replace discrepant documents with corrected ones. **Until the documents are
   * > honoured or negotiated they remain the property of the presenter.** […] The other clauses specified in
   * > the query **represent bad practice and issuing banks should refrain from including such terms and
   * > conditions in their credit.**
   *
   * El segundo es el artículo 1: las UCP obligan *«unless expressly modified or excluded by the credit»*, y
   * una desviación así —*«a very detrimental deviation from the principles of UCP 600 and international
   * standard banking practice towards the beneficiary and/or the nominated bank»*— tendría que estar
   * *«very clearly and expressly stated»* para valer. Metida en el campo 78 y en forma vaga, **no es una
   * modificación expresa**. Y el panel cierra con el 7 (c): el emisor tenía que reembolsar igual al
   * designado que honró una presentación conforme.
   *
   * Sale como **CONFLICTO y no como aviso** por lo que el propio expediente muestra: la cláusula es
   * ineficaz y aun así el emisor rechazó dos juegos con ella, y el cobro se demoró meses. Es el mismo
   * trato que la cláusula de deducción del laudo 212 y el pago «solo contra» del 362 — una presentación
   * puede cumplir y no cobrarse igual.
   *
   * **Y mira el campo 78 además del 47A**, que es donde esta cláusula vive: el laudo es exactamente el
   * caso de una condición escondida en las instrucciones al banco. El guardián del lado del examen es el
   * de *Korea Exchange Bank v SCB*, que ya dejó escrito que una re-presentación es una presentación.
   */
  {
    const donde78 = [p.extra.instruccionesAlBanco ?? "", ...(p.lc.condicionesAdicionales ?? [])].join(" \n ");
    if (/\bon\s+first\s+presentation\b|\bfirst\s+presentation\s+only\b/i.test(donde78)) {
      out11.push(
        obs(
          "emision-primera-presentacion",
          "CONFLICTO",
          "UCP 600 1 · Opinión R715/TA677rev · Laudo DOCDEX 337",
          "El crédito ata el pago a que los documentos cumplan «on first presentation»",
          "campo 78 o 47A",
          "sacarla: el beneficiario tiene derecho a pedir los documentos de vuelta, corregirlos y volver a presentarlos hasta el vencimiento, y la Opinión R715/TA677rev dice que no le toca al emisor dictar qué puede hacer para lograr una presentación conforme. Una desviación tan perjudicial tendría que estar expresa y clarísima para valer como modificación de las UCP (art. 1), y el laudo DOCDEX 337 resolvió que escrita así no lo es — pero el emisor de ese expediente rechazó dos juegos corregidos invocándola, y el cobro se demoró meses",
        ),
      );
    }
  }

  if (p.extra.bancoReembolsador?.trim()) {
    const donde = [
      p.extra.instruccionesAlBanco ?? "",
      ...(p.lc.condicionesAdicionales ?? []),
      p.extra.infoAlDestinatario ?? "",
      // el 40E: «UCPURR LATEST VERSION» es el código estándar para declarar las URR, y no se miraba
      p.extra.reglas ?? "",
    ].join(" \n ");

    /*
     * 13 (a): el crédito tiene que decir si el reembolso se sujeta a las URR.
     *
     * No decirlo no lo deja inoperable —el 13 (b) suple las reglas que faltan— y por eso va como
     * AVISO: un banco que ve «IMPIDE» donde el artículo tiene una respuesta deja de confiar en las
     * que sí impiden. Pero conviene saberlo antes de aceptar la designación, porque lo que suple el
     * artículo no es lo mismo que lo que suplen las URR.
     */
    // «URR725» se escribe sin espacio tan seguido como «URR 725»: un `\bURR\b` no lo encuentra
    if (!/\bURR\s*\d*\b|\bUCPURR\b|uniform rules for bank[\s-]?to[\s-]?bank reimbursement/i.test(donde)) {
      out.push(
        obs(
          "ucp-13a",
          "AVISO",
          "UCP 600 13a",
          "El crédito nombra un banco reembolsador y no dice si el reembolso se sujeta a las URR",
          "campo 53A",
          "indicar en el 78 o en las condiciones si rigen las URR 725; sin eso rige el 13 (b): la autorización no puede llevar vencimiento, no se puede exigir certificado de cumplimiento al reembolsador, y el emisor reembolsa igual si el reembolsador no paga a primer requerimiento",
        ),
      );
    }

    /*
     * 13 (b) (iii): al banco que reclama no se le puede exigir un certificado de cumplimiento para
     * cobrarle **al reembolsador**.
     *
     * La distinción importa: pedirle al designado que certifique al **emisor** es otra cosa, y
     * marcarlo sería inventar una prohibición que el artículo no tiene. Lo que el artículo niega es
     * condicionar el reembolso a un papel que nadie está obligado a darle.
     */
    /*
     * Lo que el artículo niega es exigirle el certificado **al reembolsador**, no que las dos
     * palabras aparezcan cerca.
     *
     * La versión anterior saltaba por proximidad: un 78 que dijera «certify compliance on its
     * covering letter **to us** and claim reimbursement from the reimbursing bank» daba CONFLICTO
     * sobre un crédito bien redactado —el certificado es para el emisor, que es práctica universal—
     * y hasta una frase que solo nombraba las dos cosas de paso. El propio comentario de arriba
     * advertía contra eso.
     *
     * Exigir que el certificado vaya **dirigido** al reembolsador cerró el falso positivo y abrió
     * tres falsos negativos con la redacción corriente: «CLAIMS ON THE REIMBURSING BANK MUST BE
     * ACCOMPANIED BY YOUR CERTIFICATE», «REIMBURSING BANK WILL HONOUR YOUR CLAIM ONLY AGAINST YOUR
     * CERTIFICATE», «WHEN CLAIMING FROM THE REIMBURSING BANK, CERTIFY THAT…». El artículo no habla
     * de a quién se le dirige el papel: habla de **condicionar el reembolso** a él.
     *
     * Así que se mira eso —el certificado y el reclamo al reembolsador en la misma oración— y se
     * descarta el caso que había dado el falso positivo: cuando el certificado va explícitamente
     * para otro. «CERTIFY COMPLIANCE ON ITS COVERING LETTER TO US AND CLAIM REIMBURSEMENT FROM THE
     * REIMBURSING BANK» es práctica universal y no es lo que el artículo prohíbe.
     */
    const oraciones = donde.split(/[.;]/);
    const certificadoAlReembolsador = oraciones.some((o) => {
      if (!/certif/i.test(o) || !/reimburs/i.test(o)) return false;
      // el certificado dirigido a otro: a nosotros, al emisor, a ustedes
      const paraOtro = /certif\w*[^,]{0,60}?\bto\s+(us|you|yourselves|the\s+issuing\s+bank)\b/i.test(o);
      return !paraOtro;
    });
    if (certificadoAlReembolsador) {
      out.push(
        obs(
          "ucp-13b-iii",
          "CONFLICTO",
          "UCP 600 13b-iii",
          "El crédito exige un certificado de cumplimiento para cobrarle al banco reembolsador",
          "campo 78",
          "sacarlo: el artículo dice que al banco que reclama no se le puede exigir ese certificado, así que el banco designado que acepte la designación quedaría esperando un reembolso que depende de un papel que nadie tiene que darle",
        ),
      );
    }
  }

  return [...out11, ...out];
}

/** Cuántas observaciones hay de cada tipo, para mostrar un resumen. */
export function resumenRevision(o: Observacion[]) {
  const cuenta = (g: Gravedad) => o.filter((x) => x.gravedad === g).length;
  return {
    total: o.length,
    impiden: cuenta("IMPIDE"),
    conflictos: cuenta("CONFLICTO"),
    seDescartan: cuenta("SE_DESCARTA"),
    avisos: cuenta("AVISO"),
    /** un crédito con algo que lo impide no debería emitirse así */
    operable: cuenta("IMPIDE") === 0,
  };
}

/** Una observación en una línea, para listarla o exportarla. */
export function describirObservacion(o: Observacion): string {
  const etiqueta: Record<Gravedad, string> = {
    IMPIDE: "IMPIDE CUMPLIRLO",
    CONFLICTO: "conflictivo",
    SE_DESCARTA: "se descarta",
    AVISO: "aviso",
  };
  return `[${etiqueta[o.gravedad]}] ${o.donde} — ${o.que} (${o.fuente}). ${o.sugerencia}`;
}

/** Para revisar un crédito del que solo se tiene la estructura, sin el mensaje entero. */
export function revisarLcInfo(lc: LcInfo): Observacion[] {
  return revisarCredito({
    lc,
    requisitos: {
      documentosExigidos: lc.documentosExigidos ?? [],
      limiteEmbarque: { valor: lc.limiteEmbarque, confianza: 1 },
      vencimiento: { valor: lc.vencimiento, confianza: 1 },
      plazoPresentacion: { valor: lc.plazoPresentacion, confianza: 1 },
      toleranciaCantidad: { valor: "", confianza: 0 },
      parcialesPermitidos: { valor: "", confianza: 0 },
    },
    campos: {
      exportador: { valor: "", confianza: 0 },
      importador: { valor: "", confianza: 0 },
      montoTotal: { valor: String(lc.monto ?? ""), confianza: 1 },
      moneda: { valor: lc.moneda ?? "", confianza: 1 },
      cantidad: { valor: "", confianza: 0 },
      unidad: { valor: "", confianza: 0 },
      mercaderia: { valor: "", confianza: 0 },
      puertoEmbarque: { valor: "", confianza: 0 },
      puertoDestino: { valor: "", confianza: 0 },
      fechaEmbarque: { valor: lc.limiteEmbarque, confianza: 1 },
      incoterm: { valor: "", confianza: 0 },
      numeroDoc: { valor: lc.numero, confianza: 1 },
    },
    extra: {
      tipoMensaje: null,
      // No viene de un mensaje SWIFT, así que no hay 45A crudo ni 72Z ni 79 que mirar.
      bienes: null,
      libradoLineas: [],
      infoAlDestinatario: null,
      fechaEmision: lc.fechaEmision ?? null,
      // El lugar del 31D no está en una `LcInfo`: viene del mensaje, y acá no hay mensaje.
      lugarVencimiento: null,
      formaCredito: null,
      confirmacion: null,
      disponibleCon: lc.librado ?? null,
      /*
       * Sin BIC de ningún banco: esto no viene de un mensaje SWIFT.
       *
       * `revisarLcInfo` revisa un crédito cargado a mano, sin encabezado ni campos 52A/57A, así que
       * no hay con qué decir qué papel juega nadie. En null el examen no dice nada del papel, que es
       * lo correcto: suponerlo sería decidir sobre la obligación de pagar con un dato inventado.
       */
      bicEmisor: null,
      bicAvisador: null,
      bicDisponibleCon: null,
      bicReceptor: null,
      bancoReembolsador: null,
      instruccionesAlBanco: null,
      giros: lc.giros ?? null,
      parciales: null,
      transbordo: null,
      condicionesAdicionales: lc.condicionesAdicionales ?? [],
      cargos: null,
      aplicante: [],
      beneficiario: [],
      reglas: null,
    },
  });
}
