import type { DiferenciaContrato } from "./contrato";
import type { ReglaPresentacion } from "./presentacion";
import type { VerificacionManual } from "./verificaciones-manuales";

/**
 * Los hallazgos del motor, en inglés.
 *
 * El motor produce sus textos en español porque viene de romai, que sirve a un trader uruguayo.
 * Cotejo sirve a bancos fuera de Uruguay, y el aviso de rechazo del artículo 16 se transmite al
 * banco presentador —que puede estar en Colombo— y tiene que decirle cosas concretas. Un aviso
 * que invoca «No está en el paquete · 2 originales» no le dice nada a quien lo recibe, y el 16(c)
 * exige que cada discrepancia esté expresada: si el destinatario no la entiende, no está expresada.
 *
 * La alternativa era traducir el motor, pero `presentacion.ts` se mantiene en paridad con romai a
 * propósito (ver CLAUDE.md) y ahí el español es lo correcto. Así que la traducción es una capa: el
 * mismo motor, dos presentaciones.
 *
 * **Lo que va entre comillas no se traduce nunca.** Es cita literal de lo que dice el documento o
 * el crédito, y un aviso de rechazo que reescribiera lo que el papel dice sería inservible: el
 * banco presentador tiene que poder buscar esa frase exacta en su propio juego.
 */

/**
 * Los reemplazos.
 *
 * Se aplican **de lo más específico a lo más general**, y ese orden no depende de cómo estén
 * escritos acá: lo calcula `PorEspecificidad`. Al principio el orden era el de escritura y bastó
 * agregar una sección abajo para que una palabra suelta —«beneficiario» por «beneficiary»— actuara
 * antes que la frase que la contenía y la dejara mitad traducida. Ordenar por especificidad quita
 * esa trampa de una vez, en vez de pedirle a quien agregue un patrón que adivine dónde ponerlo.
 */
const REEMPLAZOS: [RegExp, string][] = [
  // ── las frases enteras, antes que cualquier palabra suelta ──
  // ── las señales del control de lavado (`aml.ts`), que no son hallazgos del examen ──
  [
    /^Un número de contenedor no cierra con su dígito verificador: está mal transcripto o no existe$/g,
    "A container number fails its own check digit: it is either mistyped or does not exist",
  ],
  [/^Aritmética del propio documento$/g, "Arithmetic of the document itself"],
  // ── el reloj del artículo 16 (d), dentro del examen ──
  [
    /^El plazo para cursar el aviso venció: el banco quedó precluido de alegar discrepancias$/g,
    "The deadline to give notice has passed: the bank is precluded from claiming discrepancies",
  ],
  [
    /^Hoy es el último día hábil para cursar el aviso de rechazo$/g,
    "Today is the last banking day to give the refusal notice",
  ],
  [/^Queda plazo para cursar el aviso de rechazo$/g, "There is still time to give the refusal notice"],
  [
    /^pasaron (\d+) d[ií]as? h[áa]bil(?:es)? del cierre del quinto: por el art[ií]culo 16 \(f\) hay que honrar$/g,
    "$1 banking days have passed since the close of the fifth: under article 16 (f) the bank must honour",
  ],
  [
    /^al cierre de hoy se pierde el derecho a rechazar \(art\. 16 f\)$/g,
    "the right to refuse is lost at today's close (art. 16 f)",
  ],
  [/^quedan (\d+) d[ií]as h[áa]biles contando hoy$/g, "$1 banking days left, counting today"],
  // ── los límites de un standby (`standby.ts`) ──
  /*
   * Estas cuatro frases van **sin la cita adentro**, y el motivo es cómo traduce `textoEnIngles`.
   *
   * El procedimiento saca las citas antes de aplicar el diccionario y las repone al final, así que
   * en el texto que el diccionario ve una cita es un hueco `\u0000N\u0000`. Un patrón que incluye
   * comillas dobles **no puede dispararse nunca**: cuatro entradas estaban escritas así y estaban
   * muertas desde que se escribieron, y lo que traducía al final era un patrón más corto y más
   * genérico —el fragmento sin la cita—, que es por qué nadie lo notó.
   *
   * Lo encontró la Opinión R 638 / TA 629: la regla `ucp-14a-on-board` empezó a correr sobre el
   * expediente de referencia y el control de cobertura mostró «el 46A pide "on board" y the document
   * states …», media frase en cada idioma. El control que lo frena para siempre está en
   * `ingles-cobertura.test.ts`.
   */
  [
    / y este motor mide con las UCP 600, que son otro cuerpo de reglas$/g,
    " and this engine measures with UCP 600, which is a different body of rules",
  ],
  [
    /^esa medida no la fija el reglamento sino quien examina, y este examen desactivó lo que no tiene a qué aplicarse$/g,
    "that extent is set by whoever examines, not by the rules, and this examination switched off what has nothing to apply to",
  ],
  [
    /^quedan afuera la cantidad del artículo 30, el transporte de los artículos 19 a 27, el seguro del 28 y la descripción de la mercadería del 18 \(c\)$/g,
    "left out are the quantity of article 30, the transport of articles 19 to 27, the insurance of 28 and the description of the goods of 18 (c)",
  ],
  [
    /^el 44C fija un último embarque y el 48 cuenta desde la fecha de embarque, y acá no hay embarque del que contar$/g,
    "44C sets a latest shipment and 48 counts from the shipment date, and here there is no shipment to count from",
  ],
  [
    /^El crédito se declara sujeto a la ISP98, que este examen no implementa$/g,
    "The credit declares itself subject to ISP98, which this examination does not implement",
  ],
  [
    /^El crédito se declara sujeto a las URDG, que este examen no implementa$/g,
    "The credit declares itself subject to the URDG, which this examination does not implement",
  ],
  [
    /^Las UCP rigen un standby solo «en la medida en que puedan ser aplicables»$/g,
    'UCP govern a standby only "to the extent to which they may be applicable"',
  ],
  [
    /^Un standby no mueve mercadería, así que las reglas de la carga quedan desactivadas$/g,
    "A standby moves no goods, so the cargo rules are switched off",
  ],
  [
    /^El crédito trae plazos atados a un embarque que un standby no tiene$/g,
    "The credit carries deadlines tied to a shipment a standby does not have",
  ],
  /* Las fuentes de las señales llevan media frase en castellano después del identificador, y esa
     mitad quedaba sin traducir al lado de un texto ya traducido. Se vio mirando la pantalla. */
  [/^Wolfsberg TFP · sobre y sub-facturación$/g, "Wolfsberg TFP · over and under-invoicing"],
  [/^FinCEN FIN-2010-A001 · terceros no explicados$/g, "FinCEN FIN-2010-A001 · unexplained third parties"],
  [/^FinCEN FIN-2010-A001 · enmiendas sin justificación$/g, "FinCEN FIN-2010-A001 · amendments without justification"],
  [
    /^El peso bruto declarado es menor que la carga, y el bruto incluye el envase$/g,
    "The declared gross weight is less than the cargo, and gross weight includes the packing",
  ],
  [/^Los tres números de la factura no cierran entre sí$/g, "The invoice's three figures do not add up"],
  [
    /^FACTURA: ([\d.,]+) por ([\d.,]+) da ([\d.,]+), y la factura declara ([\d.,]+)$/g,
    "INVOICE: $1 by $2 gives $3, and the invoice states $4",
  ],
  [/^Quien embarca no es el beneficiario del crédito$/g, "The shipper is not the beneficiary of the credit"],
  [/^El crédito lleva varias enmiendas$/g, "The credit carries several amendments"],
  [
    /^El conocimiento embarca a nombre de «([^»]*)» y el crédito nombra beneficiario a «([^»]*)»$/g,
    'The bill of lading ships in the name of "$1" and the credit names "$2" as beneficiary',
  ],
  [/^([\d]+) enmiendas$/g, "$1 amendments"],
  [/^([A-Z]+): bruto ([\d.,]+) contra ([\d.,]+) de mercadería$/g, "$1: gross $2 against $3 of goods"],
  // ── valores que el parser escribe en castellano y se muestran tal cual ──
  [/^(\d+) días desde la fecha de embarque \(campo 48\)$/g, "$1 days from the date of shipment (field 48)"],
  [/^(\d+) originales$/g, "$1 originals"],
  [/^(\d+) originales \+ (\d+) copias$/g, "$1 originals + $2 copies"],
  [/^sin cantidad indicada$/g, "no number stated"],
  // ── qué documento es este (ISBP 821 C1) ──
  [/^El documento es una factura comercial$/g, "The document is a commercial invoice"],
  [/^el título de la factura$/g, "the heading of the invoice"],
  [
    /^no se leyó el título de la factura en el documento: verificar a mano$/g,
    "the heading of the invoice was not read on the document: check by hand",
  ],

  [
    /^una factura proforma no satisface la exigencia de factura comercial \(ISBP 821 C1\)$/g,
    "a proforma invoice does not satisfy a requirement for a commercial invoice (ISBP 821 C1)",
  ],
  [
    /^una factura provisional no satisface la exigencia de factura comercial \(ISBP 821 C1\)$/g,
    "a provisional invoice does not satisfy a requirement for a commercial invoice (ISBP 821 C1)",
  ],
  // ── la aplicación de las UCP (art. 1) ──
  [/^El crédito se declara sujeto a las UCP 600$/g, "The credit states that it is subject to UCP 600"],
  [/^El crédito excluye o modifica una regla de las UCP$/g, "The credit excludes or modifies a rule of the UCP"],
  [
    /^el crédito no dice expresamente estar sujeto a las UCP: este examen las aplica igual, verificar si corresponde$/g,
    "the credit does not expressly state that it is subject to the UCP: this examination applies them all the same, check whether that is right",
  ],
  [/^el campo 40E dice /g, "field 40E states "],
  [
    / y no menciona las UCP: verificar con qué reglas corresponde examinar$/g,
    " and does not mention the UCP: check under which rules this should be examined",
  ],
  [
    /: este examen aplica las UCP 600 y el crédito nombra otra revisión$/g,
    ": this examination applies UCP 600 and the credit names another revision",
  ],
  [
    / — el examen aplica esa regla igual: verificar a mano qué cambia$/g,
    " — the examination applies that rule all the same: check by hand what changes",
  ],
  // ── los embarques por cuotas (UCP 600 art. 32) ──
  [
    /^Las cuotas anteriores se embarcaron dentro de su período$/g,
    "The earlier instalments were shipped within their period",
  ],
  [/^El crédito parece estipular embarques por cuotas$/g, "The credit appears to stipulate shipment by instalments"],
  [
    /^el calendario de cuotas no está cargado: verificarlo a mano, porque una cuota no embarcada en su período deja el crédito sin disponibilidad para esa y para las siguientes$/g,
    "the schedule of instalments is not on file: check it by hand, because an instalment not shipped within its period leaves the credit unavailable for that one and for those that follow",
  ],
  [
    /^(\\d+) cuota\\(s\\) vencida\\(s\\), todas embarcadas en su período$/g,
    "$1 instalment(s) past their period, all shipped within it",
  ],
  [
    /^la cuota (.+) no se embarcó dentro de su período: el crédito deja de estar disponible para esa y para toda cuota posterior$/g,
    "instalment $1 was not shipped within its period: the credit ceases to be available for that one and for any subsequent instalment",
  ],
  // ── el documento de seguro armado (UCP 600 art. 28): plantillas, no literales ──
  [/^el documento se presenta como /g, "the document presents itself as "],
  [/^Cobertura de al menos el (\d+) % que exige el crédito$/g, "Cover of at least the $1 % the credit requires"],
  [/^Seguro en la moneda del crédito/g, "Insurance in the currency of the credit"],
  [/^asegurado /g, "insured "],
  [/ · mínimo exigible /g, " · minimum required "],
  /*
   * Tres evidencias que salían a medias —«invoice en USD», «(110 % de 100,000)», «the credit pide 1200
   * KGS»— y que ningún control veía: «en», «de» y «pide» no están en `quedaEspanol` porque sueltas son
   * también inglés o nombres. Las encontró la recorrida de pantalla del registro guardado (2-dic-2026) y
   * una pasada del corpus con un filtro más ancho.
   */
  [/^(?:factura|invoice) en (\S+)$/g, "invoice in $1"],
  [/^(?:seguro|insurance) en (\S+)$/g, "insurance in $1"],
  [/ \((\d+) % de ([\d.,]+)\)$/g, " ($1 % of $2)"],
  [
    /^(?:el crédito|the credit) pide (\S+ \S+) (?=y la factura no declara|and the invoice states no total)/g,
    "the credit calls for $1 ",
  ],
  [/^cubre de /g, "it covers from "],
  [/ · el crédito pide de /g, " · the credit calls for cover from "],
  [/^seguro (.+) · embarque /g, "insurance $1 · shipment "],
  [
    / — el documento menciona una cobertura efectiva: si corre desde una fecha no posterior al embarque, el artículo lo admite; verificarlo a mano$/g,
    " — the document mentions an effective cover: if it runs from a date not later than shipment, the article admits it; check it by hand",
  ],
  // ── la revisión de emisión y los avisos de lectura del examen base ──
  [
    /^«about» sobre el importe significa ±10 %, no una aproximación a criterio$/g,
    "'about' on the amount means ±10 %, not an approximation left to judgement",
  ],
  [
    /^«forwarder's B\/L not acceptable» no dice nada sobre cómo debe emitirse el documento y se descarta: la Opinión TA 727rev decidió que «freight forwarder bills of lading» no tiene significado bajo las UCP 600 —ni para admitirlos ni para excluirlos—, la cláusula no excluye el artículo 14 \(l\) y «a document examiner is not expected to determine the status of the signing company» \(laudo DOCDEX 312, unánime\)$/g,
    '\'forwarder\'s B/L not acceptable\' says nothing about how the document is to be issued and is disregarded: ICC Opinion TA 727rev decided that "freight forwarder bills of lading" has no meaning under UCP 600 — neither to allow them nor to exclude them — the clause does not exclude sub-article 14 (l), and "a document examiner is not expected to determine the status of the signing company" (DOCDEX Decision 312, unanimous)',
  ],
  [
    /^«third party documents not acceptable» no tiene significado y se descarta$/g,
    "'third party documents not acceptable' has no meaning and is disregarded",
  ],
  [
    /^Condición administrativa del banco: su incumplimiento no es motivo de rechazo$/g,
    "An administrative condition of the bank: failing it is not a ground for refusal",
  ],
  [
    /^Condición que ningún documento acredita: los bancos la tienen por no puesta$/g,
    "A condition no document evidences: banks deem it as not stated",
  ],
  [/^Dirección del beneficiario en los documentos propios$/g, "The beneficiary's address on its own documents"],
  [/^El crédito no dice con qué banco está disponible$/g, "The credit does not state with which bank it is available"],
  [
    /^El crédito no dice si es a la vista, a plazo, por aceptación o por negociación$/g,
    "The credit does not state whether it is available by sight payment, deferred payment, acceptance or negotiation",
  ],
  [
    /^El crédito no enumera los documentos que hay que presentar$/g,
    "The credit does not list the documents to be presented",
  ],
  [/^El crédito no fija fecha de vencimiento$/g, "The credit sets no expiry date"],
  [
    /^El crédito no fija plazo de presentación: rigen 21 días desde el embarque$/g,
    "The credit sets no period for presentation: 21 days after shipment apply",
  ],
  [
    /^El crédito no exige documento de transporte, así que el artículo 14 \(c\) no impone plazo: el único límite es el vencimiento$/g,
    "The credit does not require a transport document, so article 14 (c) imposes no period: the only limit is the expiry date",
  ],
  [
    /^está bien así y conviene saberlo: el inciso habla de «a presentation including one or more original transport documents», y escribir un plazo en días acortaría la ventana que el crédito hoy tiene hasta el 31D$/g,
    "this is fine as it stands and worth knowing: the sub-article refers to «a presentation including one or more original transport documents», and writing a period in days would shorten the window the credit currently has until field 31D",
  ],
  [
    /^El crédito parece estar disponible por giro sobre el ordenante$/g,
    "The credit appears to be available by a draft drawn on the applicant",
  ],
  [
    /^El mensaje dice que el crédito operativo todavía no es este$/g,
    "The message states that this is not yet the operative credit",
  ],
  [
    /^El último día de embarque es posterior al vencimiento del crédito$/g,
    "The latest shipment date falls after the expiry of the credit",
  ],
  [/^Esto es un pre-aviso, no el crédito operativo$/g, "This is a pre-advice, not the operative credit"],
  [
    /^Se exige un documento que emite o firma el propio ordenante$/g,
    "A document issued or signed by the applicant itself is required",
  ],
  [
    /^Se prohíbe el transbordo pero la carga va en contenedor: el documento que lo indique se acepta igual$/g,
    "Transhipment is prohibited but the goods travel in a container: a document showing it is acceptable all the same",
  ],
  [
    /^Se prohíbe el transbordo: el artículo 20\(c\) admite igual algunos casos$/g,
    "Transhipment is prohibited: article 20 (c) admits some cases all the same",
  ],
  /* ── los documentos que el crédito pide en más de un envío (Opinión R 415) ── */
  [
    /^El crédito pide que los documentos se remitan en más de un envío$/g,
    "The credit instructs that the documents be sent in more than one mailing",
  ],
  [
    /^que el \*\*primer\*\* envío lleve al menos un original de cada documento exigido, porque el plazo del artículo 16 \(d\) para avisar el rechazo se cuenta desde ése y no desde el último: la Opinión R 415 dice que el emisor «must be prepared to provide a rejection notice … based upon the content of the first mailing», y el emisor de ese expediente contó desde el segundo lote y perdió por un día$/g,
    "that the **first** mailing carry at least one original of every required document, because the article 16 (d) period for giving notice of refusal runs from that one and not from the last: ICC Opinion R 415 says the issuing bank «must be prepared to provide a rejection notice … based upon the content of the first mailing», and the issuing bank in that case counted from the second lot and lost by one day",
  ],
  /* ── el documento cuya firma el presentador no puede cotejar (Opinión R 446) ── */
  [
    /^El crédito anuncia que las firmas se cotejan contra especímenes que guarda el emisor y no nombra a los firmantes$/g,
    "The credit announces that signatures will be checked against specimens held by the issuing bank and does not name the signatories",
  ],
  [
    /^el crédito describe al firmante por su relación y anuncia el cotejo: /g,
    "the credit describes the signatory by their relationship and announces the check: ",
  ],
  [
    /^nombrar a los individuos que firman —la Opinión R 446 dice que ése es el mínimo: «the issuance of credits which do not, at the very least, identify by name the individual\(s\) … is not in line with international standard banking practice and is discouraged by the ICC»—, porque si no, el que presenta puede presentar un certificado válido y recibir un rechazo justificado por un dato que nunca tuvo, y «banks who, nonetheless, choose to negotiate such credits would do so at their risk»$/g,
    "name the individuals who are to sign — ICC Opinion R 446 says that is the minimum: «the issuance of credits which do not, at the very least, identify by name the individual(s) … is not in line with international standard banking practice and is discouraged by the ICC» — because otherwise the presenter may present a valid certificate and receive a justified refusal over data it never had, and «banks who, nonetheless, choose to negotiate such credits would do so at their risk»",
  ],
  /*
   * ── los tres avisos de la revisión del crédito que no tenían entrada, y sus campos ──
   *
   * Los encontró el control de corpus de los avisos de emisión (2-dic-2026): la mesa mostraba la revisión
   * del crédito sin pasarla por acá, así que nadie había visto que faltaban.
   */
  [
    /^«(.+)» lleva una barra: se admite cualquiera de las opciones o su combinación$/g,
    "«$1» carries a slash: any one of the options, or a combination of them, is acceptable",
  ],
  [
    /^«(.+)» no identifica a nadie: lo puede emitir cualquiera menos el beneficiario$/g,
    "«$1» identifies no one: the document may be issued by anyone other than the beneficiary",
  ],
  [
    /^El plazo de (\d+) días no entra antes del vencimiento si se embarca sobre la fecha$/g,
    "The $1-day presentation period does not fit before expiry if shipment is made on the latest shipment date",
  ],
  [/^campo (\d{2}[A-Z]?)$/g, "field $1"],
  /* el lugar del aviso del 11 (b): ningún crédito del banco de pruebas es un pre-aviso, así que el
     control de corpus no lo veía y salía en castellano justo en un IMPIDE */
  [/^el mensaje es un (MT ?\d{3}.*)$/g, "the message is an $1"],
  [/^campos 48, 44C y 31D$/g, "fields 48, 44C and 31D"],
  /* ── el conocimiento marítimo pedido hacia un lugar de destino final (Opinión R 355) ── */
  [
    /^El crédito pide un conocimiento marítimo y nombra el destino como lugar de destino final \(44B\), no como puerto de descarga \(44F\)$/g,
    "The credit calls for a marine bill of lading and names the destination as a place of final destination (44B), not as a port of discharge (44F)",
  ],
  [/^44B dice /g, "field 44B states "],
  [/^escribir (?=\u0000\d+\u0000 en el 44F si es un puerto)/g, "state "],
  [
    / en el 44F si es un puerto, y si es un lugar tierra adentro pedir un documento multimodal: la Opinión R 355 dice de un crédito así que «the credit, as issued, was unworkable if the beneficiary had presented a marine \(port-to-port\) bill of lading\. The request for shipment to an inland destination could only be achieved by the use of a multimodal transport document»/g,
    " in field 44F if it is a port, and if it is an inland place call for a multimodal transport document: ICC Opinion R 355 says of such a credit that «the credit, as issued, was unworkable if the beneficiary had presented a marine (port-to-port) bill of lading. The request for shipment to an inland destination could only be achieved by the use of a multimodal transport document»",
  ],
  [
    / — este 46A admite también el multimodal: si el destino es interior, es la única alternativa que puede cumplir$/g,
    " — this field 46A also allows a multimodal transport document: if the destination is inland, it is the only alternative that can comply",
  ],
  /* ── el término de entrega de puerto con un documento multimodal (Opinión R 432) ── */
  [/^El término de entrega /g, "The trade term "],
  [
    / está definido a un puerto y el crédito pide un documento multimodal$/g,
    " is defined to a port and the credit calls for a multimodal transport document",
  ],
  [/^45A dice /g, "field 45A states "],
  [/ y el 46A pide /g, " and field 46A calls for "],
  [
    /^la Opinión R 432 dice que ahí «use of the Incoterm CFR is inappropriate … The Incoterm CPT should be used»: con el término de puerto, la marca /g,
    "ICC Opinion R 432 says that there «use of the Incoterm CFR is inappropriate … The Incoterm CPT should be used»: with a port-to-port trade term, the ",
  ],
  [
    / del documento puede cubrir solo el tramo marítimo y el acarreo de tierra quedar por cobrar$/g,
    " marking on the document may cover the ocean leg only, leaving the inland carriage collect",
  ],
  /* ── la política interna que el crédito se reserva aplicar «a su sola discreción» ── */
  [
    /^El crédito se reserva no procesar los documentos a su sola discreción: esa cláusula no releva al emisor de honrar una presentación conforme$/g,
    "The credit reserves the right not to process the documents at its sole discretion: that clause does not release the issuing bank from honouring a complying presentation",
  ],
  [
    /^la ICC resolvió que el emisor está obligado a honrar y que una objeción por política interna no es un aviso de rechazo del artículo 16; conviene pedir que se saque antes de aceptar la designación$/g,
    "the ICC held that the issuing bank is obligated to honour and that an objection based on internal policy is not a refusal notice under article 16; it is worth asking for it to be removed before accepting the nomination",
  ],
  [/^Una condición depende de un acto del ordenante$/g, "A condition depends on an act of the applicant"],
  [/^acordarla fuera del crédito$/g, "agree it outside the credit"],
  [/^decir con qué documento se comprueba, o sacarla$/g, "state which document evidences it, or remove it"],
  [
    /^deja el cobro a su voluntad: conviene reemplazarla por un documento de un tercero$/g,
    "it leaves payment at their discretion: better to replace it with a third party document",
  ],
  [
    /^deja el cobro del beneficiario a voluntad del comprador: conviene no pedirlo$/g,
    "it leaves the beneficiary's payment at the buyer's discretion: better not to require it",
  ],
  [
    /^el emisor queda obligado a emitir el crédito operativo sin demora y en términos no inconsistentes con este aviso, pero hasta que llegue no hay contra qué examinar$/g,
    "the issuing bank is bound to issue the operative credit without delay and in terms not inconsistent with this advice, but until it arrives there is nothing to examine against",
  ],
  [/^escribir una sola, o decir expresamente que valen todas$/g, "write only one, or state expressly that all apply"],
  [
    /^fijarlo si se quiere otro, y verificar que entre antes del vencimiento$/g,
    "set one if another is wanted, and check that it falls before expiry",
  ],
  [
    /^indicar el banco, o «any bank» si es libremente negociable$/g,
    "name the bank, or 'any bank' if it is freely negotiable",
  ],
  [
    /^indicarlo: sin eso el beneficiario no sabe cómo cobra$/g,
    "state it: without that the beneficiary does not know how it gets paid",
  ],
  [/^la factura no cita la proforma$/g, "the invoice does not quote the proforma"],
  [
    /^no se leyó en la factura una cita de la proforma que el crédito nombra: verificar a mano$/g,
    "no reference to the pro-forma invoice named in the credit was read on the commercial invoice: verify manually",
  ],
  [
    /^la ventana real es más corta que el plazo escrito: conviene correr el vencimiento$/g,
    "the real window is shorter than the period written: better to move the expiry date",
  ],
  /*
   * Los avisos de `sinLeer`, los dieciséis, y por qué estaban sin cubrir.
   *
   * `sinLeer` arma su evidencia con una plantilla —«no se leyó ${que} en el documento: verificar a mano»—
   * y el control de literales **saltea todo literal con `${`** a propósito. La compensación declarada son
   * los escenarios armados, pero una regla que ningún caso dispara no aparece en ninguno: así que de los
   * dieciséis avisos había **uno** traducido, el del título de la factura, porque fue el único que un caso
   * tocó. Lo destapó el laudo DOCDEX 325, que es el primer caso con una factura sin comprador.
   *
   * Van enteros y anclados en vez de armados por partes, que es lo que ya costó cuatro entradas muertas.
   */
  /*
   * La **sexta** plantilla que el corpus del banco de pruebas destapa: ningún caso había presentado un
   * conocimiento que no dijera cuántos originales se emitieron, así que este aviso nunca se armó. Lo trajo
   * la Opinión R 351, cuyo papel es exactamente ese —«none of the bills of lading gave the number of
   * originals issued»—.
   */
  [
    /^no se leyó cuántos originales se emitieron en el documento: verificar a mano$/g,
    "how many originals were issued was not read on the document: check by hand",
  ],
  [
    /^no se leyó el comprador en el documento: verificar a mano$/g,
    "the buyer was not read on the document: check by hand",
  ],
  [
    /^no se leyó el emisor en el documento: verificar a mano$/g,
    "the issuer was not read on the document: check by hand",
  ],
  [
    /^no se leyó el importe asegurado en el documento: verificar a mano$/g,
    "the insured amount was not read on the document: check by hand",
  ],
  [
    /^no se leyó el tramo cubierto en el documento: verificar a mano$/g,
    "the covered leg was not read on the document: check by hand",
  ],
  [
    /^no se leyó esa indicación en el documento: verificar a mano$/g,
    "that indication was not read on the document: check by hand",
  ],
  [
    /^no se leyó la anotación de a bordo en el documento: verificar a mano$/g,
    "the on board notation was not read on the document: check by hand",
  ],
  [
    /^no se leyó la fecha de emisión en el documento: verificar a mano$/g,
    "the date of issuance was not read on the document: check by hand",
  ],
  [
    /^no se leyó la fecha del recibo en el documento: verificar a mano$/g,
    "the receipt date was not read on the document: check by hand",
  ],
  [
    /^no se leyó la fecha del seguro en el documento: verificar a mano$/g,
    "the insurance date was not read on the document: check by hand",
  ],
  /*
   * Las dos variantes del mismo aviso, que nacieron el día que dejó de culpar al campo equivocado.
   *
   * Van enteras y ancladas por el mismo motivo que las demás: el aviso del 28 (e) se alcanza cuando
   * falta **cualquiera** de las dos fechas, y antes decía siempre «la del seguro».
   */
  [
    /^no se leyó la fecha de embarque en el documento: verificar a mano$/g,
    "the shipment date was not read on the document: check by hand",
  ],
  [
    /^no se leyó ni la fecha del seguro ni la del embarque en el documento: verificar a mano$/g,
    "neither the insurance date nor the shipment date was read on the document: check by hand",
  ],
  [/^no se leyó la fecha en el documento: verificar a mano$/g, "the date was not read on the document: check by hand"],
  [
    /^no se leyó la marca de flete en el documento: verificar a mano$/g,
    "the freight marking was not read on the document: check by hand",
  ],
  [
    /^no se leyó la moneda del seguro en el documento: verificar a mano$/g,
    "the insurance currency was not read on the document: check by hand",
  ],
  [
    /^no se leyó la moneda en el documento: verificar a mano$/g,
    "the currency was not read on the document: check by hand",
  ],
  [
    /^no se leyó quién emite la factura en el documento: verificar a mano$/g,
    "who issued the invoice was not read on the document: check by hand",
  ],
  [
    /^no se leyó si hay cláusula de mercadería defectuosa en el documento: verificar a mano$/g,
    "whether there is a clause stating the goods are defective was not read on the document: check by hand",
  ],
  /* Laudo DOCDEX 337: la cláusula que pretende quitar el derecho a volver a presentar */
  [
    /^El crédito ata el pago a que los documentos cumplan «on first presentation»$/g,
    "The credit ties payment to the documents complying «on first presentation»",
  ],
  [/^campo 78 o 47A$/g, "field 78 or 47A"],
  [
    /^sacarla: el beneficiario tiene derecho a pedir los documentos de vuelta, corregirlos y volver a presentarlos hasta el vencimiento, y la Opinión R715\/TA677rev dice que no le toca al emisor dictar qué puede hacer para lograr una presentación conforme\. Una desviación tan perjudicial tendría que estar expresa y clarísima para valer como modificación de las UCP \(art\. 1\), y el laudo DOCDEX 337 resolvió que escrita así no lo es — pero el emisor de ese expediente rechazó dos juegos corregidos invocándola, y el cobro se demoró meses$/g,
    "remove it: the beneficiary is entitled to ask for the documents back, correct them and present them again until expiry, and ICC Opinion R715/TA677rev holds that it is not for the issuing bank to dictate what it may do to achieve a complying presentation. So detrimental a deviation would have to be expressly and very clearly stated to count as a modification of the UCP (art. 1), and DOCDEX Decision 337 held that drafted this way it is not — yet the issuing bank in that file refused two corrected sets relying on it, and payment was delayed for months",
  ],
  /* Laudo DOCDEX 330: una copia no la gobiernan los artículos del transporte (ISBP 745 A6) */
  [
    /^El crédito pide una copia del documento de transporte, así que los artículos 19 a 25 no lo gobiernan$/g,
    "The credit calls for a copy of the transport document, so articles 19 to 25 do not govern it",
  ],
  [
    /^una copia no es un documento de transporte a los efectos de los artículos 19 a 25, así que sus exigencias no se le piden y los datos se comparan por el artículo 14 \(d\)$/g,
    "a copy is not a transport document for the purpose of articles 19 to 25, so their requirements are not asked of it and the data is compared under sub-article 14 (d)",
  ],
  /* Opinión R 640: un recibo de agente de carga tampoco los gobierna */
  [
    /^El crédito admite el recibo de un agente de carga, que los artículos 19 a 25 no gobiernan$/g,
    "The credit allows a forwarding agent's receipt, which articles 19 to 25 do not govern",
  ],
  [
    /^un recibo de agente de carga acredita que la mercadería se recibió y no que se haya embarcado entre dos lugares, así que las exigencias de los artículos no se le piden —el lugar de entrega incluido— y los datos se comparan por el artículo 14 \(d\)$/g,
    "a forwarding agent's receipt evidences that the goods were received and not that shipment occurred between two places, so the articles' requirements are not asked of it — the place of delivery included — and the data is compared under sub-article 14 (d)",
  ],
  [
    /^El lugar de salida de la copia no contradice al del crédito$/g,
    "The place of departure on the copy does not conflict with the credit's",
  ],
  [
    /^El lugar de destino de la copia no contradice al del crédito$/g,
    "The place of destination on the copy does not conflict with the credit's",
  ],
  [
    /^El lugar de salida de la copia no contradice al del crédito \((.+)\)$/g,
    "The place of departure on the copy does not conflict with the credit's ($1)",
  ],
  [
    /^El lugar de destino de la copia no contradice al del crédito \((.+)\)$/g,
    "The place of destination on the copy does not conflict with the credit's ($1)",
  ],
  [
    /^no se leyó el lugar de salida en el documento: verificar a mano$/g,
    "the place of departure was not read on the document: check by hand",
  ],
  [
    /^no se leyó el lugar de destino en el documento: verificar a mano$/g,
    "the place of destination was not read on the document: check by hand",
  ],
  /* Laudos DOCDEX 319 y 238: el 14 (c) no impone plazo si la presentación no trae documento de transporte */
  [/^Plazo de presentación del artículo 14 \(c\)$/g, "Presentation period under sub-article 14 (c)"],
  [
    /^la presentación no incluye ningún documento de transporte original, así que el inciso no impone plazo —habla de «a presentation including one or more original transport documents»— y el único límite es el vencimiento \(laudo DOCDEX 319: «because no transport document is required for presentation, the transport articles of UCP 600 do not apply»; y el 238, sobre un crédito que sí lo exige y una presentación que trajo una carta de indemnidad en su lugar: «the Article is only relevant when transport documents are presented»\)$/g,
    'the presentation includes no original transport document, so the sub-article imposes no period — it speaks of "a presentation including one or more original transport documents" — and the only limit is the expiry date (DOCDEX Decision 319: "because no transport document is required for presentation, the transport articles of UCP 600 do not apply"; and Decision 238, on a credit that does require one and a presentation that brought a letter of indemnity instead: "the Article is only relevant when transport documents are presented")',
  ],
  [/^no se leyó el consignee$/g, "the consignee was not read"],
  [/^no se leyó el notify$/g, "the notify party was not read"],
  [/^no se leyó la marca de flete$/g, "the freight marking was not read"],
  [/^no se leyó un flete desglosado en la factura$/g, "no itemised freight was read on the invoice"],
  [
    /^no se puede emitir así: el giro va sobre un banco$/g,
    "it cannot be issued this way: the draft is drawn on a bank",
  ],
  [/^nombrar al emisor si se quiere uno determinado$/g, "name the issuer if a particular one is wanted"],
  [
    /^para que la prohibición tenga efecto hay que excluir expresamente el sub-artículo 20\(c\)$/g,
    "for the prohibition to take effect, sub-article 20 (c) has to be expressly excluded",
  ],
  [
    /^quien embarque sobre la fecha no llega a presentar: adelantar el embarque o correr el vencimiento$/g,
    "whoever ships close to the date will not make the presentation: bring shipment forward or move the expiry date",
  ],
  [/^sacarlo o redactarlo como una exigencia concreta$/g, "remove it or word it as a concrete requirement"],
  [
    /^si se quiere otra tolerancia, indicarla en el campo 39A$/g,
    "if another tolerance is wanted, state it in field 39A",
  ],
  [/^sin documentos exigidos no hay presentación posible$/g, "with no documents required there can be no presentation"],
  [/^toda carta de crédito tiene que indicar una$/g, "every documentary credit has to state one"],
  [
    /^un teletransmitido es el crédito operativo salvo que anuncie que los detalles siguen o que el operativo será la confirmación por correo: esperar el instrumento que sí lo sea$/g,
    "a teletransmission is the operative credit unless it announces that details are to follow or that the mail confirmation will be the operative one: wait for the instrument that is",
  ],
  // ── el vencimiento en un día en que el banco está cerrado (UCP 600 art. 29) ──
  [
    /^El último día de embarque no se corre aunque el vencimiento sí$/g,
    "The latest shipment date is not extended even where the expiry date is",
  ],
  [
    /, el primer día hábil después del vencimiento: si el banco estuvo cerrado el /g,
    ", the first banking day after expiry: if the bank was closed on ",
  ],
  [
    /, el artículo 29 \(a\) lo extiende hasta este día — verificar el calendario de la plaza$/g,
    ", article 29 (a) extends it to this day — check the calendar of that place",
  ],
  // ── el documento no exigido (UCP 600 art. 14 g) ──
  [
    /^el crédito no lo pide, así que no se examina ni se compara contra los demás; puede devolverse al presentador$/g,
    "the credit does not call for it, so it is neither examined nor compared against the others; it may be returned to the presenter",
  ],
  [
    /: presentado pero no exigido por el crédito, se desestima$/g,
    ": presented but not required by the credit, it is disregarded",
  ],
  // ── valores que no tienen la forma de su campo: la maqueta del documento se corrió ──
  [/: hay valores que no tienen la forma de su campo$/g, ": some values do not have the shape of their field"],
  [
    /En un documento maquetado en columnas esto es la señal de que los valores quedaron corridos contra la etiqueta de al lado — hay que mirar la hoja\. Es lo que el banco observó de los certificados en AMS2026164\./g,
    "In a document laid out in columns this is the sign that the values ended up shifted against the label next to them — the sheet itself has to be looked at. It is what the bank observed on the certificates in AMS2026164.",
  ],
  [/ dice «/g, " states «"],
  [/» y no tiene una sola cifra: no es una fecha/g, "» and has not a single digit: it is not a date"],
  [/» y no tiene una sola cifra: no es una cantidad/g, "» and has not a single digit: it is not a quantity"],
  [/» y es una fecha/g, "» and is a date"],
  [/» y es un número/g, "» and is a number"],
  /* Y los motivos sueltos: el examen los usa pegados al valor —«… dice «X» y es una fecha»— pero
     la cobertura de inglés los mira uno por uno, como están escritos en el módulo. */
  [/^no tiene una sola cifra: no es una fecha$/g, "has not a single digit: it is not a date"],
  [/^no tiene una sola cifra: no es una cantidad$/g, "has not a single digit: it is not a quantity"],
  [/^es una fecha$/g, "is a date"],
  [/^es un número$/g, "is a number"],
  [/^Fecha del documento$/g, "Date of the document"],
  [/^Fecha del seguro$/g, "Date of the insurance document"],
  [/^Cobertura desde$/g, "Cover from"],
  [/^Cobertura hasta$/g, "Cover to"],
  // ── lo que el crédito no exige y por lo tanto no se dictamina (UCP 600 art. 14 a) ──
  [/^A nombre de quién va el documento de transporte$/g, "Whom the transport document is made out to"],
  /* ── el endoso en blanco implica «a la orden» (TA 814rev4) ── */
  [
    /^El documento de transporte va a la orden, que es lo que exige el endoso en blanco$/g,
    "The transport document is made out to order, which is what blank endorsement requires",
  ],
  [
    /^el crédito pide el conocimiento endosado en blanco y no se leyó el consignatario: verificar a mano$/g,
    "the credit requires the bill of lading blank endorsed and the consignee was not read: check by hand",
  ],
  [
    /, consignado derecho a una parte nominada: así no se puede endosar, y el crédito pide el endoso en blanco$/g,
    ", straight consigned to a named party: such a document cannot be endorsed, and the credit requires blank endorsement",
  ],
  [/^Marca de flete del documento de transporte$/g, "Freight marking on the transport document"],
  [
    /^el crédito no dice a nombre de quién y el documento dice /g,
    "the credit does not say whom it is to be made out to and the document states ",
  ],
  [
    /^el crédito no dice a nombre de quién y no se leyó el consignatario: verificar a mano$/g,
    "the credit does not say whom it is to be made out to and the consignee was not read: check by hand",
  ],
  [
    /^el crédito no pide una marca de flete y el documento dice /g,
    "the credit does not call for a freight marking and the document states ",
  ],
  /*
   * La cola del aviso de la Opinión R 467, escrita a mano porque `ingles-cobertura` saltea las
   * plantillas y **ningún caso del banco dispara esta rama**: todas las marcas de flete del banco
   * están en inglés. Es el límite declarado de ese control, y la compensación es ésta.
   */
  [
    /, que no está entre las formas que el motor reconoce: ninguna disposición de las UCP 600 exige que la marca de flete esté en inglés, y la Opinión R 467 acepta /g,
    ", which is not among the forms the engine recognises: no provision of UCP 600 requires the freight marking to be in English, and ICC Opinion R 467 accepts ",
  ],
  [
    / como flete pagado, así que esto se verifica a mano en vez de rechazarse$/g,
    " as freight prepaid, so this is to be checked by hand rather than refused",
  ],
  [/: verificar contra el incoterm de la venta$/g, ": check it against the term of delivery of the sale"],
  // ── quién emite y quién embarca (UCP 600 arts. 18 a i y 14 k) ──
  [/^La factura la emite el beneficiario$/g, "The commercial invoice is issued by the beneficiary"],
  [/^quién emite la factura$/g, "who issues the invoice"],
  [
    /^El embarcador del documento de transporte no tiene que ser el beneficiario$/g,
    "The shipper on the transport document need not be the beneficiary",
  ],
  /* Opinión R 531: el 14 (k) es por omisión y el crédito lo puede desplazar */
  [
    /^El crédito exige que el embarcador sea el beneficiario$/g,
    "The credit requires the shipper to be the beneficiary",
  ],
  [/ y el crédito exige al beneficiario, /g, " and the credit requires the beneficiary, "],
  [
    /: el artículo 14 \(k\) admite que no coincidan salvo que el crédito lo pida, y lo pide$/g,
    ": sub-article 14 (k) allows them not to match unless the credit calls for it, and it does",
  ],
  [/^la factura dice /g, "the invoice states "],
  [
    / y no se leyó el beneficiario del crédito: verificar a mano$/g,
    " and the beneficiary of the credit was not read: check by hand",
  ],
  [/ y el crédito nombra beneficiario a /g, " and the credit names as beneficiary "],
  [/^el documento de transporte dice /g, "the transport document states "],
  [/ y el beneficiario es /g, " and the beneficiary is "],
  [/: el artículo 14 \(k\) admite que no coincidan$/g, ": article 14 (k) admits that they do not match"],
  // ── la vigencia de una enmienda (UCP 600 art. 10) ──
  [
    /^La enmienda trae una cláusula de aceptación por silencio, y esa cláusula se desestima$/g,
    "The amendment contains a clause deeming it accepted by silence, and that clause is disregarded",
  ],
  [
    /^el artículo la deja sin efecto: la enmienda no entra en vigor por el paso del tiempo, solo si el beneficiario la acepta\. Quien la escribió puede estar contando un plazo que no existe$/g,
    "the article leaves it without effect: the amendment does not come into force by the passing of time, only if the beneficiary accepts it. Whoever wrote it may be counting on a period that does not exist",
  ],
  [
    /^Una aceptación parcial de la enmienda vale como rechazo$/g,
    "Partial acceptance of the amendment counts as rejection",
  ],
  [
    /^no existe un crédito a medio enmendar: o se acepta entera o rigen los términos anteriores$/g,
    "there is no half-amended credit: either it is accepted in full or the previous terms govern",
  ],
  [
    /^Los documentos se examinan contra el crédito original, no contra el enmendado$/g,
    "The documents are examined against the original credit, not against the amended one",
  ],
  [
    /^los términos originales siguen rigiendo para el beneficiario hasta que comunique que acepta la enmienda; el emisor sí quedó obligado desde que la emitió \(10 b\)$/g,
    "the original terms remain in force for the beneficiary until it communicates its acceptance of the amendment; the issuing bank, by contrast, has been bound since it issued it (10 b)",
  ],
  [/^el beneficiario ya había comunicado que la aceptaba$/g, "the beneficiary had already communicated its acceptance"],
  [
    /^la enmienda fue rechazada; una presentación conforme no la vuelve a poner en juego$/g,
    "the amendment was rejected; a complying presentation does not bring it back into play",
  ],
  [
    /^sin notificación previa, una presentación que cumple con el crédito y con la enmienda vale como aceptación \(UCP 600 10 c\): desde ese momento el crédito queda enmendado$/g,
    "with no prior notification, a presentation that complies with the credit and with the amendment counts as acceptance (UCP 600 10 c): from that moment the credit stands amended",
  ],
  [
    /^los documentos no cumplen con el crédito original, que es el que rige para el beneficiario mientras no acepte la enmienda$/g,
    "the documents do not comply with the original credit, which is the one in force for the beneficiary until it accepts the amendment",
  ],
  [
    /^los documentos cumplen con el crédito original pero no con la enmienda, así que no la aceptan$/g,
    "the documents comply with the original credit but not with the amendment, so they do not accept it",
  ],
  // ── el back-to-back (`back-to-back.ts`): práctica bancaria, no un artículo ──
  [/^No se pudo leer el importe del crédito que se emite$/g, "The amount of the credit to be issued could not be read"],
  [
    /^No se pudo leer el vencimiento del crédito que se emite$/g,
    "The expiry date of the credit to be issued could not be read",
  ],
  [
    /^No se pudo leer el último embarque del crédito que se emite$/g,
    "The latest shipment date of the credit to be issued could not be read",
  ],
  [
    /^No se pudo leer el plazo de presentación del crédito que se emite$/g,
    "The period for presentation of the credit to be issued could not be read",
  ],
  [
    /^el crédito recibido lo fija y sin leerlo no se puede afirmar que el banco queda cubierto: hay que escribirlo de forma que se entienda$/g,
    "the credit received fixes it, and without reading it the bank cannot be said to be covered: it has to be written in a form that can be read",
  ],
  [/^Los dos créditos vencen el mismo día$/g, "Both credits expire on the same day"],
  [
    /^El crédito que se emite vence después del crédito recibido$/g,
    "The credit to be issued expires after the credit received",
  ],
  [
    /^no queda margen para sustituir la factura y presentar contra el crédito recibido: el banco paga el segundo y llega tarde al primero$/g,
    "there is no margin left to substitute the invoice and present under the credit received: the bank pays the second and arrives late on the first",
  ],
  [
    /^el banco paga el segundo crédito cuando el primero ya venció, y se queda sin de dónde cobrar$/g,
    "the bank pays the second credit once the first has expired, and is left with nothing to collect against",
  ],
  [
    /^El último embarque del crédito que se emite es posterior al del recibido$/g,
    "The latest shipment date of the credit to be issued is later than that of the credit received",
  ],
  [
    /^el proveedor puede embarcar a tiempo contra el segundo crédito y tarde contra el primero: los documentos cumplen para pagar y no para cobrar$/g,
    "the supplier may ship in time under the second credit and late under the first: the documents comply for paying and not for collecting",
  ],
  [
    /^El plazo de presentación del crédito que se emite es mayor que el del recibido$/g,
    "The period for presentation of the credit to be issued is longer than that of the credit received",
  ],
  [
    /^los documentos del proveedor pueden llegar dentro de plazo para el segundo crédito y fuera de plazo para el primero$/g,
    "the supplier's documents may arrive within the period for the second credit and outside it for the first",
  ],
  [
    /^El crédito que se emite es por más que el recibido$/g,
    "The credit to be issued is for more than the one received",
  ],
  [/^Los dos créditos están en monedas distintas$/g, "The two credits are in different currencies"],
  [
    /^el banco paga en una moneda y cobra en otra: el riesgo de cambio entre una fecha y la otra queda de su lado$/g,
    "the bank pays in one currency and collects in another: the exchange risk between the two dates is on its side",
  ],
  [
    /^no descubre a nadie: es trabajo y costo que el proveedor va a cobrar, para un papel que después no hay que presentar$/g,
    "it leaves nobody exposed: it is work and cost the supplier will charge for, on a document that does not have to be presented afterwards",
  ],
  [
    /^El crédito recibido no permite embarques parciales y el que se emite sí$/g,
    "The credit received does not allow partial shipments and the one to be issued does",
  ],
  [
    /^el proveedor puede embarcar por partes y cobrar cada una, y esos embarques no se pueden presentar contra el primero$/g,
    "the supplier may ship in parts and collect on each, and those shipments cannot be presented under the first credit",
  ],
  [/^Práctica bancaria$/g, "Banking practice"],
  /*
   * Las fuentes de las verificaciones manuales, que en la mesa en inglés salían a medias: «UCP 600 3 y
   * 17b», «ISBP, principios generales», «47A · laudo DOCDEX 249». Se vio recorriendo la pantalla.
   */
  [/^UCP 600 3 y 17b$/g, "UCP 600 3 and 17b"],
  [/^UCP 600 17b y 17c$/g, "UCP 600 17b and 17c"],
  [/^ISBP, principios generales$/g, "ISBP, general principles"],
  [/^47A · laudo DOCDEX 249$/g, "47A · DOCDEX Decision 249"],
  // ── art. 13: el reembolso entre bancos ──
  [
    /^El crédito nombra un banco reembolsador y no dice si el reembolso se sujeta a las URR$/g,
    "The credit names a reimbursing bank and does not state whether reimbursement is subject to the URR",
  ],
  [
    /^indicar en el 78 o en las condiciones si rigen las URR 725; sin eso rige el 13 \(b\): la autorización no puede llevar vencimiento, no se puede exigir certificado de cumplimiento al reembolsador, y el emisor reembolsa igual si el reembolsador no paga a primer requerimiento$/g,
    "state in field 78 or in the conditions whether URR 725 applies; without that, 13 (b) governs: the authorisation may not carry an expiry date, no certificate of compliance may be required of the reimbursing bank, and the issuing bank reimburses anyway if the reimbursing bank does not pay on first demand",
  ],
  [
    /^El crédito exige un certificado de cumplimiento para cobrarle al banco reembolsador$/g,
    "The credit requires a certificate of compliance in order to claim on the reimbursing bank",
  ],
  [
    /^sacarlo: el artículo dice que al banco que reclama no se le puede exigir ese certificado, así que el banco designado que acepte la designación quedaría esperando un reembolso que depende de un papel que nadie tiene que darle$/g,
    "take it out: the article says the claiming bank may not be required to supply that certificate, so a nominated bank that accepts the nomination would be waiting on a reimbursement that depends on a document nobody has to give it",
  ],
  /*
   * ── qué papel juega el banco que examina (arts. 7, 8, 9, 12, 35) ──
   *
   * Estos son los hallazgos que más importa que estén en inglés: le dicen a un banco si tiene que
   * pagar, si puede pagar sin estar obligado, o si lo suyo es solo avisar.
   */
  /*
   * La frase **armada** del 7 (b), que ningún caso alcanzaba y por eso no tenía entrada.
   *
   * El prefijo lleva `$` y la cola lleva `^`, así que la concatenación de los dos no matchea ninguno de
   * los dos: es, por tercera vez, que **un patrón anclado solo cubre al llamador que lo inspiró**. Lo
   * destapó el ablandado del número del crédito del laudo DOCDEX 329: con el certificado de Voest-Alpine
   * bajando de DISCREPANCIA a ATENCION, esa presentación quedó **sin ninguna discrepancia** —que es lo que
   * el tribunal resolvió— y `papel.ts` pasó por primera vez a la rama del banco que **tiene que honrar**.
   * Va antes que la entrada suelta, que si no se la come por el prefijo.
   */
  [
    /^52A: el crédito lo emite este banco — y quedó irrevocablemente obligado desde que lo emitió \(7 b\)$/g,
    "52A: this bank issued the credit — and it became irrevocably bound as of the time it issued it (7 b)",
  ],
  [
    / — por sí solo no justifica rechazo \(edición 2023, y el laudo DOCDEX 329 por unanimidad: tampoco cuando el crédito pide citarlo\); sí hay que mirarlo si el país importador exige el dato$/g,
    " — on its own it does not justify refusal (2023 edition, and DOCDEX Decision 329 unanimously: not even where the credit requires it to be quoted); it does need looking at if the importing country requires the data",
  ],
  [/^52A: el crédito lo emite este banco$/g, "52A: this bank issued the credit"],
  [/^41A: el crédito está disponible con este banco$/g, "41A: the credit is available with this bank"],
  [/^57A: el crédito se avisa a través de este banco$/g, "57A: the credit is advised through this bank"],
  /*
   * El designado que el crédito nombra por el 41D. Van en pedazos alrededor del nombre porque lo que va
   * entre comillas no pasa por el diccionario: es texto del crédito.
   */
  [
    /^41D: el crédito está disponible con este banco, que nombra como /g,
    "41D: the credit is available with this bank, which it names as ",
  ],
  [/^41A: el crédito está disponible con este banco(?= — )/g, "41A: the credit is available with this bank"],
  [
    / — una autorización para honrar o negociar no le impone obligación de hacerlo; si honra, el emisor tiene que reembolsarle \(7 c\)/g,
    " — an authorisation to honour or negotiate imposes no obligation on it to do so; if it honours, the issuing bank must reimburse it (7 (c))",
  ],
  [
    /\. Además, la presentación tiene discrepancias o documentos faltantes, así que no hay obligación de honrar: lo que sigue es el aviso del artículo 16$/g,
    ". In addition, the presentation has discrepancies or missing documents, so there is no obligation to honour: what follows is the notice under article 16",
  ],
  [
    /^El crédito nombra al banco designado sin su BIC: verificar si es este banco$/g,
    "The credit names the nominated bank without its BIC: check whether it is this bank",
  ],
  [/^el crédito está disponible con (?=\u0000)/g, "the credit is available with "],
  [
    / y el mensaje no dice qué BIC tiene; si es este banco, está designado y entonces lo rige el artículo 12 \(a\)$/g,
    " and the message does not say what its BIC is; if it is this bank, it is nominated and article 12 (a) then governs",
  ],
  [
    /^el crédito no nombra a este banco en ninguno de sus campos de banco$/g,
    "the credit does not name this bank in any of its bank fields",
  ],
  [
    /^Este banco emitió el crédito, así que tiene que honrar una presentación conforme$/g,
    "This bank issued the credit, so it must honour a complying presentation",
  ],
  [/^Este banco emitió el crédito$/g, "This bank issued the credit"],
  [
    /^Este banco confirmó el crédito, así que tiene que honrar o negociar y remitir los documentos$/g,
    "This bank confirmed the credit, so it must honour or negotiate and forward the documents",
  ],
  [/^Este banco confirmó el crédito$/g, "This bank confirmed the credit"],
  [
    /^Este banco está designado y no confirmó: puede honrar, pero no está obligado$/g,
    "This bank is nominated and did not confirm: it may honour, but it is not obliged to",
  ],
  [
    /^Este banco avisa el crédito y no asume compromiso de honrar$/g,
    "This bank advises the credit and undertakes no obligation to honour",
  ],
  [/^El crédito no nombra a este banco$/g, "The credit does not name this bank"],
  [
    /^El crédito designa sin nombrar un banco: verificar si este banco está incluido$/g,
    "The credit nominates without naming a bank: check whether this bank is included",
  ],
  [
    /^El crédito pide agregar la confirmación: si este banco la agregó, tiene que honrar$/g,
    "The credit asks for confirmation to be added: if this bank added it, it must honour",
  ],
  [
    /^Si los documentos se pierden en el camino, este examen es lo que cubre al banco$/g,
    "If the documents are lost in transit, this examination is what covers the bank",
  ],
  [
    /^— y quedó irrevocablemente obligado desde que lo emitió \(7 b\)$/g,
    " — and it became irrevocably bound as of the time it issued it (7 b)",
  ],
  [
    /^la presentación tiene discrepancias o documentos faltantes, así que no hay obligación de honrar: lo que sigue es el aviso del artículo 16$/g,
    "the presentation has discrepancies or missing documents, so there is no obligation to honour: what follows is the article 16 notice",
  ],
  [
    /^determinada la conformidad y remitidos los documentos, el emisor o el confirmador tiene que honrar o reembolsar aunque el juego se pierda en el tránsito: conviene que quede asentado qué se examinó y cuándo$/g,
    "once compliance is determined and the documents forwarded, the issuing or confirming bank must honour or reimburse even if the set is lost in transit: it is worth having on record what was examined and when",
  ],
  [
    /^el campo 49 pide confirmación, y agregarla es una decisión de este banco que no consta en el expediente: con la confirmación agregada rige el artículo 8 \(a\) y no el 12 \(a\)$/g,
    "field 49 asks for confirmation, and adding it is a decision of this bank that the file does not record: with the confirmation added, article 8 (a) governs and not 12 (a)",
  ],
  // ── el pre-aviso contra el crédito operativo (art. 11 b) ──
  [/^Monto del crédito$/g, "Credit amount"],
  [/^Moneda del crédito$/g, "Credit currency"],
  [
    /^el crédito operativo es por menos de lo anunciado: el beneficiario pudo haber producido contra el monto del pre-aviso$/g,
    "the operative credit is for less than was pre-advised: the beneficiary may have produced against the pre-advised amount",
  ],
  [
    /^el crédito operativo es por más de lo anunciado: es inconsistente con el pre-aviso, aunque no lo perjudica$/g,
    "the operative credit is for more than was pre-advised: inconsistent with the pre-advice, though not to the beneficiary's detriment",
  ],
  [
    /^el crédito operativo está en otra moneda que la anunciada, y el riesgo de cambio no era el que el beneficiario tomó$/g,
    "the operative credit is in a different currency from the one pre-advised, and the exchange risk is not the one the beneficiary took on",
  ],
  [
    /^el crédito operativo vence antes de lo anunciado: el beneficiario tiene menos tiempo para presentar que el que planificó$/g,
    "the operative credit expires earlier than pre-advised: the beneficiary has less time to present than it planned for",
  ],
  [
    /^el crédito operativo exige embarcar antes de lo anunciado: el beneficiario pudo haber programado la producción contra la fecha del pre-aviso$/g,
    "the operative credit requires shipment earlier than pre-advised: the beneficiary may have scheduled production against the pre-advised date",
  ],
  [
    /^el crédito operativo da una fecha distinta de la anunciada: es inconsistente con el pre-aviso, aunque no lo perjudica$/g,
    "the operative credit gives a different date from the one pre-advised: inconsistent with the pre-advice, though not to the beneficiary's detriment",
  ],
  [
    /^el crédito operativo da menos días para presentar que los anunciados$/g,
    "the operative credit gives fewer days to present than were pre-advised",
  ],
  [
    /^el crédito operativo da más días para presentar que los anunciados: es inconsistente, aunque no lo perjudica$/g,
    "the operative credit gives more days to present than were pre-advised: inconsistent, though not to the beneficiary's detriment",
  ],
  [
    /^el crédito operativo está a favor de otro beneficiario que el anunciado: quien produjo contra el pre-aviso no es quien va a poder cobrar$/g,
    "the operative credit is in favour of a different beneficiary from the one pre-advised: whoever produced against the pre-advice is not who will be able to be paid",
  ],
  // ── art. 33: lo recibido fuera del horario cuenta como del día hábil siguiente ──
  [
    /^Lo recibido fuera del horario cuenta como presentado el día hábil siguiente$/g,
    "Anything received outside banking hours counts as presented on the next banking day",
  ],
  [
    /^entregada a las (.+) y el banco atiende hasta las (.+): cuenta como presentada el (.+)$/g,
    "delivered at $1 and the bank is open until $2: it counts as presented on $3",
  ],
  [
    /^no se cargó el horario de atención del banco: verificar que el juego haya llegado dentro de él, porque fuera del horario cuenta como presentado el día siguiente$/g,
    "the bank's banking hours have not been loaded: check that the set arrived within them, because outside banking hours it counts as presented the next day",
  ],
  [
    /^el banco atiende hasta las (.+) y no se cargó la hora del sello de recepción: ese dato decide si este juego llegó en plazo$/g,
    "the bank is open until $1 and the time on the receipt stamp was not entered: that is what decides whether this set arrived in time",
  ],
  [
    /^recibida a las (.+) y el banco atiende hasta las (.+): cuenta como presentada el (.+)$/g,
    "received at $1 and the bank is open until $2: it counts as presented on $3",
  ],
  [
    /^recibida el (.+) a las (.+), fuera del horario, así que cuenta como presentada el (.+): (\d+) días? después del vencimiento$/g,
    "received on $1 at $2, outside banking hours, so it counts as presented on $3: $4 day(s) after expiry",
  ],
  [
    /^entregada el (.+) fuera del horario, así que cuenta como presentada el (.+): (\d+) días? después del vencimiento$/g,
    "delivered on $1 outside banking hours, so it counts as presented on $2: $3 day(s) after expiry",
  ],
  // ── las condiciones del 47A que el examen no verifica ──
  [/^Que se cumpla la condición del crédito: «(.+)»$/g, "That the credit's condition is met: «$1»"],
  /*
   * Y la variante de la cláusula que no significa nada (laudo DOCDEX 312).
   *
   * Va a mano porque el control de literales **saltea las plantillas** —el literal lleva `${`— y acá no hay
   * corpus que lo compense: `hallazgos-en-ingles.test.ts` recorre las **reglas** de los casos, no las
   * verificaciones manuales. Es el mismo hueco que dejó quince avisos de `sinLeer` sin traducir, dos rondas
   * seguidas, así que conviene la regla práctica: **un texto nuevo armado con plantilla necesita su entrada
   * escrita a mano el mismo día.**
   */
  [
    /^Que se sepa que esta condición del crédito no agrega nada que examinar: «(.+)»$/g,
    "That it be known that this condition of the credit adds nothing to examine: «$1»",
  ],
  [
    /^es una condición documentaria que el motor no sabe verificar, así que no está examinada: leerla contra los papeles presentados$/g,
    "it is a documentary condition the engine cannot check, so it has not been examined: read it against the documents presented",
  ],
  // el aviso a la aseguradora del 47A
  [
    /^Que se haya avisado el embarque a la aseguradora dentro de (\d+) días y que el certificado que lo acredita esté presentado$/g,
    "That shipment was advised to the insurers within $1 days and that the certificate evidencing it is presented",
  ],
  [
    /^el aviso se manda fuera del juego de documentos, así que el motor no puede saber si salió ni cuándo; la condición nombra la póliza (.+)$/g,
    "the advice is sent outside the set of documents, so the engine cannot know whether it went out or when; the condition names policy $1",
  ],
  [
    /^el aviso se manda fuera del juego de documentos, así que el motor no puede saber si salió ni cuándo$/g,
    "the advice is sent outside the set of documents, so the engine cannot know whether it went out or when",
  ],
  [
    /^El crédito recibido exige (\\d+) documentos? que el que se emite no pide$/g,
    "The credit received requires $1 document(s) that the one to be issued does not ask for",
  ],
  [/^hay que conseguirlos aparte del proveedor —/g, "they have to be obtained apart from the supplier — "],
  [
    /— o el juego no sirve para cobrar contra el primero$/g,
    " — or the set is no good for collecting under the first credit",
  ],
  [
    /^El crédito que se emite pide (\\d+) documentos? de más$/g,
    "The credit to be issued asks for $1 document(s) more than needed",
  ],
  [/^el banco pagaría /g, "the bank would pay "],
  [
    / más de lo que puede cobrar contra el primero, y esa diferencia es suya$/g,
    " more than it can collect under the first credit, and that difference is its own",
  ],
  // ── el screening de sanciones: de dónde salió la parte y qué jurisdicción nombra ──
  // El origen queda guardado en la corrida tal como el motor lo escribió, así que se traduce al
  // mostrarlo. Salía «read from campo 52A del crédito» en el registro de un banco de afuera.
  [/^campo (\w+) del crédito$/g, "field $1 of the credit"],
  [/^Corea del Norte$/g, "North Korea"],
  [/^Irán$/g, "Iran"],
  [/^Siria$/g, "Syria"],
  [/^Crimea y los territorios ocupados de Ucrania$/g, "Crimea and the occupied territories of Ukraine"],
  [/^Rusia$/g, "Russia"],
  [/^Bielorrusia$/g, "Belarus"],
  [/^OFAC DPRK \/ ONU 1718$/g, "OFAC DPRK / UN 1718"],
  [
    /^OFAC Russia \/ topes de precio y prohibiciones sectoriales$/g,
    "OFAC Russia / price caps and sectoral prohibitions",
  ],
  // ── el crédito transferido (UCP 600 art. 38) ──
  [
    /^el crédito se declara transferible \(UCP 600 art\. 38 b\)$/g,
    "the credit states that it is transferable (UCP 600 art. 38 b)",
  ],
  [
    /^el crédito no se declara transferible: solo lo es el que lo dice expresamente \(UCP 600 art\. 38 b\)$/g,
    "the credit does not state that it is transferable: only a credit that says so expressly is (UCP 600 art. 38 b)",
  ],
  [/^No se pudo leer el importe del crédito transferido$/g, "The amount of the transferred credit could not be read"],
  [
    /^No se pudo leer el vencimiento del crédito transferido$/g,
    "The expiry date of the transferred credit could not be read",
  ],
  [
    /^No se pudo leer el último embarque del crédito transferido$/g,
    "The latest shipment date of the transferred credit could not be read",
  ],
  [
    /^No se pudo leer el plazo de presentación del crédito transferido$/g,
    "The period for presentation of the transferred credit could not be read",
  ],
  [
    /^el original lo fija y sin leerlo no se puede afirmar que el transferido solo lo reduce: hay que escribirlo de forma que se entienda$/g,
    "the original fixes it, and without reading it the transferred credit cannot be said to only reduce it: it has to be written in a form that can be read",
  ],
  [
    /^El importe del crédito transferido es mayor que el del original$/g,
    "The amount of the transferred credit is greater than that of the original",
  ],
  [
    /^el importe puede reducirse, nunca aumentarse: por la diferencia el emisor no responde y el banco transferente queda descubierto$/g,
    "the amount may be reduced, never increased: the issuing bank does not answer for the difference and the transferring bank is left exposed",
  ],
  [
    /^El vencimiento del crédito transferido es posterior al del original$/g,
    "The expiry date of the transferred credit is later than that of the original",
  ],
  [
    /^el vencimiento puede acortarse, no estirarse: el segundo beneficiario podría presentar cuando el crédito original ya venció$/g,
    "the expiry date may be curtailed, not extended: the second beneficiary could present after the original credit has expired",
  ],
  [
    /^El último embarque del crédito transferido es posterior al del original$/g,
    "The latest shipment date of the transferred credit is later than that of the original",
  ],
  [
    /^puede acortarse, no estirarse: un embarque a tiempo contra el transferido llegaría tarde contra el original$/g,
    "it may be curtailed, not extended: a shipment in time under the transferred credit would be late under the original",
  ],
  [
    /^El plazo de presentación del crédito transferido es mayor que el del original$/g,
    "The period for presentation of the transferred credit is longer than that of the original",
  ],
  [
    /^puede acortarse, no estirarse: los documentos llegarían al emisor fuera del plazo que él fijó$/g,
    "it may be curtailed, not extended: the documents would reach the issuing bank outside the period it set",
  ],
  [
    /^La cobertura de seguro del crédito transferido es menor que la del original$/g,
    "The insurance cover of the transferred credit is lower than that of the original",
  ],
  [
    /^el porcentaje puede aumentarse, no reducirse: sobre un importe menor hace falta más porcentaje para llegar a la cobertura que el crédito exige$/g,
    "the percentage may be increased, not reduced: on a lower amount a higher percentage is needed to reach the cover the credit requires",
  ],
  [
    /^El banco emisor difiere entre el crédito original y el transferido$/g,
    "The issuing bank differs between the original and the transferred credit",
  ],
  [
    /^el transferido es el mismo crédito puesto a disposición de otro beneficiario, no uno nuevo$/g,
    "the transferred credit is the same credit made available to another beneficiary, not a new one",
  ],
  [
    /^La moneda difiere entre el crédito original y el transferido$/g,
    "The currency differs between the original and the transferred credit",
  ],
  [
    /^la moneda no está entre lo que el artículo deja cambiar$/g,
    "the currency is not among what the article allows to change",
  ],
  [
    /^Los documentos exigidos difieren entre el crédito original y el transferido$/g,
    "The documents required differ between the original and the transferred credit",
  ],
  [
    /^el segundo beneficiario presentaría un juego que el crédito original no cubre, o le faltaría uno que el emisor va a pedir$/g,
    "the second beneficiary would present a set the original credit does not cover, or would be missing one the issuing bank will ask for",
  ],
  [
    /^La tolerancia difiere entre el crédito original y el transferido$/g,
    "The tolerance differs between the original and the transferred credit",
  ],
  [
    /^la lista del artículo es cerrada y la tolerancia no está en ella: tiene que reflejarse tal cual$/g,
    "the list in the article is closed and the tolerance is not in it: it has to be reflected as it stands",
  ],
  [
    /^El crédito exige el nombre del ordenante en un documento que no es la factura, y el transferido no lo refleja$/g,
    "The credit requires the applicant's name on a document other than the invoice, and the transferred credit does not reflect it",
  ],
  [
    /^sustituir el nombre del ordenante está permitido, pero esa exigencia no: el segundo beneficiario emitiría el documento con el nombre equivocado$/g,
    "substituting the applicant's name is allowed, but that requirement is not: the second beneficiary would issue the document with the wrong name",
  ],
  [
    /^Se transfiere a más de un segundo beneficiario y el crédito no permite embarques parciales$/g,
    "The credit is transferred to more than one second beneficiary and it does not allow partial shipments",
  ],
  [
    /^cada segundo beneficiario embarcaría su parte, que es un embarque parcial: el artículo lo admite solo si el crédito los permite$/g,
    "each second beneficiary would ship its part, which is a partial shipment: the article admits this only where the credit allows them",
  ],
  [
    /^El crédito que se quiere transferir ya es un crédito transferido$/g,
    "The credit to be transferred is itself a transferred credit",
  ],
  [
    /^un transferido no puede transferirse otra vez a pedido del segundo beneficiario; el primer beneficiario no cuenta como beneficiario posterior$/g,
    "a transferred credit cannot be transferred again at the request of the second beneficiary; the first beneficiary does not count as a subsequent beneficiary",
  ],
  // ── etiquetas y avisos heredados de romai que también se muestran acá ──
  [/^Emisor \/ shipper$/g, "Issuer / shipper"],
  /*
   * Los nombres de campo que el cotejo del pre-aviso usa, anclados.
   *
   * «Vencimiento» y «Beneficiario» sueltos no estaban, y la pantalla del pre-aviso salía con la
   * interfaz en inglés y el nombre del campo en castellano. Se vio abriéndola en el navegador: el
   * control de cobertura no los mira porque descarta los literales de menos de doce caracteres sin
   * espacios, y esos dos entran justo ahí.
   */
  [/^Vencimiento$/g, "Expiry"],
  // el nombre del campo de la mercadería, que también se muestra solo
  [/^Mercader[íi]a$/g, "Goods"],
  [/^Beneficiario$/g, "Beneficiary"],
  [/^Beneficiario \/ exportador$/g, "Beneficiary / exporter"],
  [/^Fecha límite de embarque$/g, "Latest date of shipment"],
  [/^Fecha a bordo \(vs\. último embarque LC\)$/g, "On board date (vs. latest shipment in the credit)"],
  [/^Fecha de embarque \(vs\. último embarque LC\)$/g, "Date of shipment (vs. latest shipment in the credit)"],
  [/^Fecha de embarque$/g, "Date of shipment"],
  [/^Número de la LC$/g, "Credit number"],
  [/^±5 % \(por defecto\)$/g, "±5 % (by default)"],
  [/^Certificado del beneficiario$/g, "Beneficiary's certificate"],
  [/^Documentos exigidos por la LC$/g, "Documents required by the credit"],
  [
    /^La LC cargada no tiene el 46A: pegá el SWIFT o cargalos\.$/g,
    "The credit on file has no field 46A: paste the SWIFT message or enter the documents.",
  ],
  [/^sin fecha legible$/g, "no legible date"],
  [/^conocimiento de embarque$/g, "bill of lading"],
  [/^carta de crédito$/g, "letter of credit"],
  [/^el conocimiento$/g, "the bill of lading"],
  [
    / Si se embarca tarde, el banco puede rechazar los documentos y el cobro queda a voluntad del comprador\.$/g,
    " If shipment is late, the bank may refuse the documents and payment is left to the buyer's discretion.",
  ],
  [
    / Corregí el dato que esté mal antes de que el documento salga del sistema\.$/g,
    " Correct whichever figure is wrong before the document leaves the system.",
  ],
  [
    /^Se abre la edición de la operación para ajustar el dato$/g,
    "The transaction opens for editing to adjust the figure",
  ],
  [
    /^Discrepancia marcada como falso positivo \(queda registrado quién y cuándo\)$/g,
    "Discrepancy marked as a false positive (who and when is recorded)",
  ],
  [
    /^El total de bultos tiene que ser el mismo en BL, packing list y factura\.$/g,
    "The total number of packages must be the same on the bill of lading, the packing list and the invoice.",
  ],
  [
    /^El peso bruto del BL tiene que coincidir con el del packing list \/ weight note\.$/g,
    "The gross weight on the bill of lading must agree with that of the packing list or weight note.",
  ],
  [/^Peso neto$/g, "Net weight"],
  [
    /^El peso neto tiene que ser el mismo en la factura y en el packing list \/ weight note\.$/g,
    "The net weight must be the same on the invoice and on the packing list or weight note.",
  ],
  /* El cruce de la ruta entre documentos (DOCDEX 290) */
  [/^Ruta de embarque$/g, "Shipment route"],
  [/^Ruta de embarque invertida: /g, "Shipment route reversed: "],
  /* Sin comillas en el patrón: `textoEnIngles` las reemplaza por huecos antes de aplicar esto. */
  [/\bdice carga /g, "states loading "],
  [/ y destino /g, " and destination "],
  [/ dice lo contrario$/g, " states the opposite"],
  [/^carga /g, "loading "],
  [/ \/ destino /g, " / destination "],
  [
    /^Los dos casilleros de la ruta están cambiados de lugar entre un documento y otro \(UCP 600 art\. 14 d\)\. El laudo DOCDEX 290 lo resolvió por unanimidad: una ruta invertida no es un error de tipeo —(.*)— y el banco tiene derecho a rechazar\. Corregir el documento antes de presentar\.$/g,
    "The two route boxes are swapped between one document and another (UCP 600 article 14 (d)). DOCDEX Decision 290 settled this unanimously: a reversed route is not a typing error —$1— and the bank is entitled to refuse. Correct the document before presenting.",
  ],
  [
    /^El puerto de carga difiere entre documentos \(UCP 600 art\. 14 d\)\. No siempre es discrepancia: el casillero de una factura puede traer el lugar de toma a cargo tierra adentro y el del conocimiento el puerto del tramo oceánico\. Verificar contra el crédito\.$/g,
    "The port of loading differs between documents (UCP 600 article 14 (d)). This is not always a discrepancy: an invoice box may show the inland place of taking in charge while the bill of lading shows the port of the ocean leg. Check against the credit.",
  ],
  [
    /^El puerto de destino difiere entre documentos \(UCP 600 art\. 14 d\)\. No siempre es discrepancia: el casillero de una factura puede traer el lugar de entrega final y el del conocimiento el puerto de descarga\. Verificar contra el crédito\.$/g,
    "The port of destination differs between documents (UCP 600 article 14 (d)). This is not always a discrepancy: an invoice box may show the place of final delivery while the bill of lading shows the port of discharge. Check against the credit.",
  ],
  [
    /^Cantidades distintas entre documentos \(comparadas en kilos\): la LC puede fijar la contratada y el BL\/packing lo embarcado — dentro de la tolerancia es normal; fuera, discrepancia\.$/g,
    "Quantities differ between documents (compared in kilos): the credit may state the contracted quantity and the bill of lading or packing list what was shipped — within the tolerance this is usual; outside it, a discrepancy.",
  ],
  [
    /^La partida arancelaria tiene que ser la misma en LC, factura, packing, BL y certificado de origen\.$/g,
    "The tariff heading must be the same on the credit, the invoice, the packing list, the bill of lading and the certificate of origin.",
  ],
  /*
   * ── certificados del 46A (ISBP 821 L, Q) ──
   *
   * Estaban enteros sin traducir, y por el mismo motivo que las especificaciones: el producto no
   * ejecutaba el módulo, así que ningún escenario producía estos textos y el test de piezas los
   * saltea por ser plantillas. El nombre de la regla empieza con la exigencia tal como la escribe
   * el crédito —cita del papel— y por eso va en $1 sin tocarse.
   */
  [/^(.+): lo emite (.+)$/g, "$1: issued by $2"],
  [/^(.+): no lo emite el beneficiario$/g, "$1: not issued by the beneficiary"],
  [/^(.+): acredita un hecho anterior al embarque$/g, "$1: evidences a fact predating shipment"],
  [/^(.+): fechado después del embarque$/g, "$1: dated after shipment"],
  [/^(.+): el peso coincide con el packing$/g, "$1: the weight matches the packing list"],
  [/^(.+): el peso coincide con el conocimiento$/g, "$1: the weight matches the bill of lading"],
  [/^(.+): el peso coincide con los demás documentos$/g, "$1: the weight matches the other documents"],
  [/^(.+): la especificación que el crédito exige$/g, "$1: the specification the credit requires"],
  // con el parámetro nombrado en el certificado: «protein que el crédito exige»
  [/^(.+): (.+) que el crédito exige$/g, "$1: the $2 the credit requires"],
  [
    /^(.+): declara lo que el crédito pide \(plazo de (\d+) días\)$/g,
    "$1: states what the credit requires ($2-day period)",
  ],
  [/^(.+): declara lo que el crédito pide$/g, "$1: states what the credit requires"],
  /* La factura, que es la otra mitad del mismo cotejo (laudo DOCDEX 363) */
  [/^La factura declara lo que el crédito le pide$/g, "The invoice states what the credit requires of it"],
  [/^el crédito le pide a la factura declarar /g, "the credit requires the invoice to state "],
  /* sin ancla: es **cola** de una frase que empieza con el texto que el crédito pide (ver la nota de los patrones partidos) */
  [/: leer el texto de la factura y cotejarlo/g, ": read the invoice text and compare it"],
  [/^la factura dice /g, "the invoice says "],
  [/ y no repite /g, " and does not repeat "],
  [
    / del texto que el crédito le pide: cotejar el texto completo$/g,
    " of the text the credit requires: compare the whole text",
  ],
  [
    / y repite las palabras del texto que el crédito le pide: cotejar el texto completo$/g,
    " and repeats the words of the text the credit requires: compare the whole text",
  ],
  [/^(.+): el archivo parece traer más de un documento$/g, "$1: the file seems to hold more than one document"],
  [/^(.+): indica origen (.+)$/g, "$1: states origin $2"],
  // las citas ya salieron del texto —son huecos— así que el patrón no lleva las comillas
  /* R 403: el firmante descripto por su relación. Van antes que la del organismo, y a mano. */
  [
    /^el documento lo emite (.+), que se presenta como quien el crédito describe: el banco no tiene que averiguar si ese nombramiento es cierto \(Opinión R 403 de la ICC\)\. Verificar en el papel$/g,
    "the document is issued by $1, who is shown as the party the credit describes: the bank is not required to ascertain whether that appointment is true (ICC Opinion R 403). Check on the document itself",
  ],
  [
    /^el documento lo emite (.+) y lo leído no muestra que sea quien el crédito describe: el crédito no da un nombre contra el cual cotejar, así que el papel tiene que mostrarlo en su faz\. Si no lo muestra es discrepante, y el banco no tiene que averiguar quién es el firmante \(Opinión R 403 de la ICC\)\. Verificar en el papel$/g,
    "the document is issued by $1 and what was read does not show that this is the party the credit describes: the credit gives no name to check against, so the document must show it on its face. If it does not, it is discrepant, and the bank is not required to ascertain who the signatory is (ICC Opinion R 403). Check on the document itself",
  ],
  [
    /^el documento lo emite (.+): verificar que sea el organismo que el crédito nombra$/g,
    "the document is issued by $1: check that this is the body the credit names",
  ],
  [
    /^lo emite el beneficiario (.+) y el crédito nombra a un tercero$/g,
    "it is issued by the beneficiary $1 and the credit names a third party",
  ],
  [/^el documento lo emite (.+)$/g, "the document is issued by $1"],
  [/^el documento dice (.+)$/g, "the document states $1"],
  [
    /^dice (.+) — cotejar el texto con el que exige el crédito$/g,
    "states $1 — compare the wording with the one the credit requires",
  ],
  [
    /^documento (.+) · embarque (.+) — admitido: el crédito no lo pide previo$/g,
    "document $1 · shipment $2 — admitted: the credit does not require it to predate shipment",
  ],
  [
    /^el hecho que acredita es del (.+) · embarque (.+) \(documento (.+)\)$/g,
    "the fact it evidences is dated $1 · shipment $2 (document $3)",
  ],
  [
    /^documento (.+) · embarque (.+) — y no dice cuándo ocurrió lo que acredita$/g,
    "document $1 · shipment $2 — and it does not say when what it evidences took place",
  ],
  [
    /^documento (.+) · embarque (.+) — el mismo día no es «anterior»: el laudo DOCDEX 231 pide al menos un día antes$/g,
    "document $1 · shipment $2 — the same day is not «prior»: DOCDEX decision 231 requires at least one day before",
  ],
  [
    / — el límite caía en un día en que el banco está cerrado y se corre al primer día hábil siguiente \(art\. 29 a\)/g,
    " — the deadline fell on a day when the bank is closed and is extended to the first following banking day (art. 29 a)",
  ],
  [/^documento (.+) · embarque (.+)$/g, "document $1 · shipment $2"],
  /* R 445: la diferencia chica. Antes que las dos de abajo, que están ancladas al final. */
  [
    /^nota de peso (.+) kg · el packing (.+) kg — difieren en (.+) kg: es poco, pero no es redondeo, y la Opinión R 445 de la ICC admite el rechazo cuando los pesos de dos documentos difieren, salvo que el crédito diga que se aceptan\. Verificar en el crédito$/g,
    "weight note $1 kg · packing list $2 kg — they differ by $3 kg: it is small, but it is not rounding, and ICC Opinion R 445 allows refusal where the weights on two documents differ, unless the credit states that such differences are acceptable. Check the credit",
  ],
  [
    /^nota de peso (.+) kg · el conocimiento (.+) kg — difieren en (.+) kg: es poco, pero no es redondeo, y la Opinión R 445 de la ICC admite el rechazo cuando los pesos de dos documentos difieren, salvo que el crédito diga que se aceptan\. Verificar en el crédito$/g,
    "weight note $1 kg · bill of lading $2 kg — they differ by $3 kg: it is small, but it is not rounding, and ICC Opinion R 445 allows refusal where the weights on two documents differ, unless the credit states that such differences are acceptable. Check the credit",
  ],
  [/^nota de peso (.+) kg · el packing (.+) kg$/g, "weight note $1 kg · packing list $2 kg"],
  [/^nota de peso (.+) kg · el conocimiento (.+) kg$/g, "weight note $1 kg · bill of lading $2 kg"],
  [
    /^falta la fecha del certificado o la del embarque para compararlas$/g,
    "the certificate date or the shipment date is missing, so they cannot be compared",
  ],
  // ── certificados: las ramas «no se leyó» ──
  [/^no se leyó el emisor: verificar a mano$/g, "the issuer was not read: check by hand"],
  /*
   * ── especificaciones: la calidad del 45A contra la que el análisis certifica ──
   *
   * Ninguna de estas estaba traducida, y el test de cobertura no las veía: son plantillas con
   * `${}` adentro, que ese test saltea a propósito. Así que el aviso salía mezclado —«the credit
   * pide al menos 54 % y el certificado declara 61,1 %»— justo en el hallazgo que un banco
   * corresponsal tiene que poder leer. Ahora las cubre un escenario de `ingles.test.ts`.
   */
  [
    /^el crédito pide al menos (.+) y el certificado declara (.+)$/g,
    "the credit calls for at least $1 and the certificate states $2",
  ],
  [
    /^el crédito pide como mucho (.+) y el certificado declara (.+)$/g,
    "the credit calls for at most $1 and the certificate states $2",
  ],
  [
    /^el crédito nombra (.+) y el certificado declara lo mismo$/g,
    "the credit names $1 and the certificate states the same",
  ],
  [
    /^el crédito nombra (.+) y el certificado declara (.+); el crédito no dice si es mínimo, máximo o nominal, así que hay que verificarlo contra el contrato$/g,
    "the credit names $1 and the certificate states $2; the credit does not say whether that is a minimum, a maximum or a nominal figure, so it has to be checked against the contract",
  ],
  [
    /^el crédito pide «(.+)» y no se leyó un resultado equivalente en el certificado$/g,
    "the credit calls for «$1» and no equivalent result was read in the certificate",
  ],
  // ── art. 30: la cantidad de la factura contra la del crédito ──
  [
    /^Cantidad de la factura dentro de lo que pide el crédito \((.+)\)$/g,
    "Invoice quantity within what the credit calls for ($1)",
  ],
  [/^Cantidad de la factura dentro de lo que pide el crédito$/g, "Invoice quantity within what the credit calls for"],
  [/^factura (.+) · el crédito pide (.+)$/g, "invoice $1 · the credit calls for $2"],
  [
    /^la factura dice (.+) y el crédito (.+): magnitudes que no se pueden comparar, verificar a mano$/g,
    "the invoice states $1 and the credit $2: these magnitudes cannot be compared, check by hand",
  ],
  [
    /^el crédito pide «(.+)» sin decir de qué parámetro y el certificado declara más de un resultado en (.+): verificar a mano contra cuál se compara$/g,
    "the credit calls for «$1» without saying which parameter and the certificate states more than one result in $2: check by hand which one it is compared against",
  ],
  // el certificado imprimió el renglón del crédito y no el resultado medido
  [
    /^el certificado repite la exigencia «(.+)» pero no se leyó el resultado medido: verificar a mano cuánto declara$/g,
    "the certificate repeats the requirement «$1» but the measured result was not read: check by hand what it states",
  ],
  [/^no se leyó un peso comparable: verificar a mano$/g, "no comparable weight was read: check by hand"],
  [/^no se leyó el origen: verificar a mano$/g, "the origin was not read: check by hand"],
  [
    /^no se leyó el origen; el documento dice (.+): verificar a mano$/g,
    "the origin was not read; the document states $1: check by hand",
  ],
  /* TA 864rev: el origen que el crédito nombra y el papel no indica */
  [
    /^quien examinó indicó que el documento no indica el origen, y el crédito pide que indique origen ([A-Z]+): la discrepancia vale \(Opinión TA 864rev\)$/g,
    "the examiner stated that the document does not indicate the origin, and the credit requires it to indicate $1 origin: the discrepancy is valid (ICC Opinion TA 864rev)",
  ],
  [
    /^el documento declara como origen (.+) y el crédito pide origen ([A-Z]+): si no es el mismo país escrito de otra manera, es discrepancia\. Verificar a mano$/g,
    "the document states $1 as the origin and the credit requires $2 origin: unless it is the same country written differently, it is a discrepancy. Check by hand",
  ],
  [
    /^no se leyó el origen ([A-Z]+); el documento dice (.+): verificar a mano, y si el papel de verdad no lo indica la discrepancia vale \(Opinión TA 864rev\)$/g,
    "the $1 origin was not read; the document states $2: check by hand, and if the paper really does not indicate it the discrepancy is valid (ICC Opinion TA 864rev)",
  ],
  /*
   * R 320: el país nombrado sin referencia expresa al origen. Va escrita a mano **el mismo día** porque el
   * control de literales saltea las plantillas y ningún caso del banco dispara esta rama — es la séptima
   * vez que ese límite declarado cuesta una frase a medias.
   */
  [
    /^el documento nombra ([A-Z]+) pero sin referencia expresa al origen: dice (.+)\. La Opinión R 320 dice que eso no alcanza —«could, indeed, be a brand or trade name for a particular product\. Banks are not expected to have any prior or present knowledge to that effect»—: verificar a mano$/g,
    "the document names $1 but without specific reference to the origin: it states $2. ICC Opinion R 320 holds that this is not enough — «could, indeed, be a brand or trade name for a particular product. Banks are not expected to have any prior or present knowledge to that effect» — : check by hand",
  ],
  [
    /^el documento no nombra el origen y trae el criterio del formulario: dice (.+)\. La Opinión TA 864rev lo admite pero no dice que ese acrónimo signifique este país: verificar a mano$/g,
    "the document does not name the origin and carries the form's own origin criterion: it states $1. ICC Opinion TA 864rev admits it but does not say that acronym means this country: check by hand",
  ],
  [
    /^falta la fecha del certificado o la del embarque para compararlas$/g,
    "the date of the certificate or that of shipment is missing, so they cannot be compared",
  ],
  [
    /^leer el texto del certificado y cotejarlo con el que exige el crédito$/g,
    "read the text of the certificate and check it against the one the credit requires",
  ],
  // ── transporte y contrato: los textos que quedaban sueltos ──
  [/^conocimiento de embarque marítimo$/g, "marine bill of lading"],
  [
    /^documento de transporte por carretera, ferrocarril o vía navegable$/g,
    "road, rail or inland waterway transport document",
  ],
  [
    /^no se pudo determinar de qué clase es: no se leyó cómo se titula, ni un buque, ni los lugares$/g,
    "the class of document could not be determined: neither its heading, nor a vessel, nor the places were read",
  ],
  [
    /^puede reclamar por esto, hay que pedirle al ordenante que gestione una enmienda\.$/g,
    "can be claimed from it for this; the applicant has to be asked to arrange an amendment.",
  ],
  [
    / puede reclamar por esto, hay que pedirle al ordenante que gestione una enmienda\.$/g,
    " can be claimed from it for this; the applicant has to be asked to arrange an amendment.",
  ],
  /*
   * ── las variantes «no se leyó» ──
   *
   * Cada regla tiene dos textos: el del veredicto y el de cuando el dato no se leyó. El expediente
   * del caso tiene todos los datos cargados, así que la segunda rama no se generaba nunca en los
   * escenarios y quedaba en castellano. En la vida real es la rama más frecuente, porque la lectura
   * de un escaneo no siempre trae todo.
   */
  [/^Anotación de a bordo con fecha$/g, "On board notation with a date"],
  [/^la anotación de a bordo$/g, "the on board notation"],
  [
    /^Con «intended vessel» hace falta anotación de a bordo con fecha y buque real$/g,
    "Where the vessel is qualified as intended, an on board notation with the date and the actual vessel is required",
  ],
  [
    /^el documento califica el buque como previsto y no se leyó la anotación de a bordo$/g,
    "the document qualifies the vessel as intended and the on board notation was not read",
  ],
  [/^Se presenta el juego completo de originales$/g, "The full set of originals is presented"],
  [/^cuántos originales se emitieron$/g, "how many originals were issued"],
  [/^si hay cláusula de mercadería defectuosa$/g, "whether there is a clause declaring the goods defective"],
  [/^Embarques parciales prohibidos por el crédito$/g, "Partial shipments prohibited by the credit"],
  [
    /^verificar el medio de transporte, el viaje y el destino, no la cantidad de juegos: varios juegos que evidencian el mismo medio y el mismo viaje al mismo destino NO son un embarque parcial, aunque indiquen fechas o puertos de carga distintos \(UCP 600 31b, Opiniones R 370 y R 369\)\. Un camión con acoplado es UN medio de transporte y tampoco es un embarque parcial \(Opinión R 478\)\. Y si el crédito nombra más de un destino, eso desplaza la condición del mismo destino \(Opinión R 368\)$/g,
    "check the means of conveyance, the journey and the destination, not the number of sets: several sets evidencing the same means and the same journey to the same destination are NOT a partial shipment, even if they indicate different dates or different ports of loading (UCP 600 31b, ICC Opinions R 370 and R 369). A truck with a trailer is ONE means of conveyance and is not a partial shipment either (ICC Opinion R 478). And where the credit names more than one destination, that overrules the same-destination condition (ICC Opinion R 368)",
  ],
  [
    /^El seguro lo emite una compañía de seguros o un asegurador$/g,
    "The insurance document is issued by an insurance company or underwriter",
  ],
  [/^El seguro lo emite una compañía de seguros$/g, "The insurance document is issued by an insurance company"],
  [/^No es una nota de cobertura \(cover note\)$/g, "It is not a cover note"],
  [/^El seguro no está fechado después del embarque$/g, "The insurance document is not dated after shipment"],
  [/^la fecha del seguro$/g, "the date of the insurance document"],
  /* Las dos variantes que `sinLeer` recibe desde el 28 (e), que se nombran como fragmento. */
  [/^la fecha de embarque$/g, "the shipment date"],
  [/^ni la fecha del seguro ni la del embarque$/g, "neither the insurance date nor the shipment date"],
  [/^la moneda del seguro$/g, "the currency of the insurance document"],
  [
    /^Cobertura de al menos el 110 % del valor de la mercadería$/g,
    "Cover for at least 110 % of the value of the goods",
  ],
  [/^Cobertura de al menos el 110 %$/g, "Cover for at least 110 %"],
  [/^el importe asegurado$/g, "the amount insured"],
  [
    /^La cobertura va del lugar de embarque al de destino$/g,
    "Cover runs from the place of shipment to the place of destination",
  ],
  [/^La cobertura va del embarque al destino$/g, "Cover runs from shipment to destination"],
  /* ── el seguro que arranca en el puerto cuando el multimodal recibe la carga antes (Opinión R 679) ── */
  [
    /^La cobertura arranca donde el documento de transporte recibe la carga$/g,
    "Cover starts where the transport document shows receipt of the goods",
  ],
  [
    /^el seguro cubre desde (.+), que es el puerto de carga, y el documento de transporte recibe la carga antes, en (.+); el crédito nombra (.+) como lugar de embarque: si ese es el lugar de toma a cargo que el crédito indica, la cobertura cumple, y si el crédito admite la toma a cargo en otro lugar, el tramo de (.+) a (.+) queda sin cubrir \(Opinión R 679 de la ICC\)\. Verificar$/g,
    "the insurance covers from $1, which is the port of loading, and the transport document shows earlier receipt of the goods at $2; the credit names $3 as the place of shipment: if that is the place of taking in charge the credit states, the cover complies, and if the credit allows taking in charge elsewhere, the leg from $4 to $5 is left uncovered (ICC Opinion R 679). To be checked",
  ],
  [
    /^el seguro cubre desde (.+), que es el puerto de carga, y el documento de transporte recibe la carga antes, en (.+): el tramo de (.+) a (.+) queda sin cubrir, y el seguro tiene que cubrir desde el lugar de toma a cargo que evidencia el documento multimodal \(Opinión R 679 de la ICC\)$/g,
    "the insurance covers from $1, which is the port of loading, and the transport document shows earlier receipt of the goods at $2: the leg from $3 to $4 is left uncovered, and the insurance must cover from the place of taking in charge evidenced by the multimodal transport document (ICC Opinion R 679)",
  ],
  [
    /^el seguro cubre desde (.+) y el documento de transporte recibe la carga en (.+)$/g,
    "the insurance covers from $1 and the transport document shows receipt of the goods at $2",
  ],
  [/^el tramo cubierto$/g, "the stretch covered"],
  [
    /^El crédito expresa la cantidad en bultos: no corre la tolerancia del 5 %$/g,
    "The credit states the quantity in packing units: the 5 % tolerance does not apply",
  ],
  [
    /^Sin tolerancia en el crédito, la cantidad admite ±5 %$/g,
    "With no tolerance in the credit, the quantity admits ±5 %",
  ],
  [/^la cantidad se compara exacta$/g, "the quantity is compared exactly"],
  [/^Lugar de embarque$/g, "Place of shipment"],
  [/^la fecha de emisión$/g, "the date of issuance"],
  [/^verificar a mano$/g, "check by hand"],
  [/^el comprador$/g, "the buyer"],
  [/^Conocimiento de embarque$/g, "Bill of lading"],
  // la etiqueta del quinto tipo: los otros siete papeles que el 46A pide
  [/^Certificado del 46A$/g, "Field 46A certificate"],
  [/^Documento de seguro$/g, "Insurance document"],
  [/^documento de seguro$/g, "insurance document"],
  [/^Certificado$/g, "Certificate"],
  [/^certificado$/g, "certificate"],
  [/^Carta de crédito$/g, "Letter of credit"],
  // ── multimodal, terrestre y courier (UCP 600 arts. 19, 24 y 25) ──
  [
    /^La mercadería consta despachada, tomada a cargo o embarcada en el lugar del crédito$/g,
    "The goods are shown as dispatched, taken in charge or shipped on board at the place stated in the credit",
  ],
  [
    /^La mercadería consta despachada, tomada a cargo o embarcada$/g,
    "The goods are shown as dispatched, taken in charge or shipped on board",
  ],
  [/^esa constancia$/g, "that indication"],
  [
    /^Lugar de despacho o toma a cargo el que indica el crédito/g,
    "Place of dispatch or taking in charge as stated in the credit",
  ],
  [/^Lugar de destino final el que indica el crédito/g, "Place of final destination as stated in the credit"],
  [/^lugar de despacho o toma a cargo$/g, "place of dispatch or taking in charge"],
  [/^lugar de destino final$/g, "place of final destination"],
  [
    /^El transbordo no hace discrepante a un documento multimodal$/g,
    "Transhipment does not make a multimodal transport document discrepant",
  ],
  [
    /, pero el artículo 19 \(c\) \(ii\) lo admite mientras todo el trayecto vaya en el mismo documento$/g,
    ", but article 19 (c) (ii) admits it as long as the entire carriage is covered by one and the same document",
  ],
  [
    /^La fecha de embarque es la del sello de recepción o, si no lo hay, la de emisión$/g,
    "The date of shipment is that of the reception stamp or, failing that, the date of issuance",
  ],
  [/^Fecha de recepción o de emisión$/g, "Date of receipt or of issuance"],
  [/^rige el sello de recepción, /g, "the reception stamp governs, "],
  [
    /^no se leyó sello de recepción: rige la fecha de emisión, /g,
    "no reception stamp was read: the date of issuance governs, ",
  ],
  [/^Lugar de embarque el que indica el crédito/g, "Place of shipment as stated in the credit"],
  [/^Lugar de destino el que indica el crédito/g, "Place of destination as stated in the credit"],
  [/^lugar de embarque$/g, "place of shipment"],
  [/^lugar de destino$/g, "place of destination"],
  [
    /^Un documento ferroviario marcado «duplicate» se acepta como original$/g,
    "A rail transport document marked 'duplicate' is accepted as an original",
  ],
  [
    /^El documento es el original para el expedidor o no lleva marca de destinatario$/g,
    "The document is the original for consignor or shipper, or bears no marking of whom it was prepared for",
  ],
  [/, y el artículo 24 \(b\) \(ii\) lo acepta como original$/g, ", and article 24 (b) (ii) accepts it as an original"],
  [
    /^El recibo nombra al courier y está sellado o firmado por él$/g,
    "The receipt names the courier service and is stamped or signed by it",
  ],
  [/: verificar el sello o la firma a mano$/g, ": check the stamp or the signature by hand"],
  [/^el documento se titula /g, "the document is headed "],
  [
    /^El contrato de fletamento se presenta pero no se examina$/g,
    "The charter party contract is presented but not examined",
  ],
  [
    /^el crédito exige presentarlo; el artículo 22 \(b\) dice que el banco no examina contratos de fletamento$/g,
    "the credit requires it to be presented; article 22 (b) provides that a bank will not examine charter party contracts",
  ],
  [
    / — el crédito indica una zona o un rango de puertos, así que hay que verificar a mano que el lugar del documento esté dentro$/g,
    " — the credit states a geographical area or a range of ports, so it has to be checked by hand that the place on the document falls within it",
  ],
  [
    /^El conocimiento no indica estar sujeto a contrato de fletamento$/g,
    "The bill of lading contains no indication that it is subject to a charter party",
  ],
  [
    /^La fecha de recogida o de recibo es la fecha de embarque$/g,
    "The date of pick-up or of receipt is the date of shipment",
  ],
  [/^Fecha de recogida o de recibo$/g, "Date of pick-up or of receipt"],
  [/^la fecha del recibo$/g, "the date of the receipt"],
  [/^rige la fecha del recibo, /g, "the date of the receipt governs, "],
  [
    /^El crédito pide un conocimiento sujeto a fletamento y el presentado lo es$/g,
    "The credit calls for a charter party bill of lading and the one presented is such",
  ],
  // ── transporte aéreo (UCP 600 art. 23) ──
  [
    /^El documento indica que la mercadería fue aceptada para transporte$/g,
    "The document indicates that the goods have been accepted for carriage",
  ],
  [/^La mercadería consta aceptada para transporte$/g, "The goods are shown as accepted for carriage"],
  [
    /^La fecha de embarque es la de emisión, salvo notación del embarque real$/g,
    "The date of shipment is the date of issuance, unless a notation of the actual shipment says otherwise",
  ],
  [/^Fecha de emisión del documento aéreo$/g, "Date of issuance of the air transport document"],
  [/^rige la fecha de emisión, /g, "the date of issuance governs, "],
  [
    /: el número de vuelo y su fecha no cuentan para determinar la fecha de embarque$/g,
    ": the flight number and its date are not taken into account in determining the date of shipment",
  ],
  [/^el crédito /g, "the credit "],
  [/^Aeropuerto de salida el que indica el crédito \(([^)]*)\)$/g, "Airport of departure as stated in the credit ($1)"],
  [
    /^Aeropuerto de destino el que indica el crédito \(([^)]*)\)$/g,
    "Airport of destination as stated in the credit ($1)",
  ],
  [/^Aeropuerto de salida el que indica el crédito$/g, "Airport of departure as stated in the credit"],
  [/^Aeropuerto de destino el que indica el crédito$/g, "Airport of destination as stated in the credit"],
  [/^el aeropuerto de salida$/g, "the airport of departure"],
  [/^el aeropuerto de destino$/g, "the airport of destination"],
  [
    /^Basta el original para el expedidor, aunque el crédito pida el juego completo$/g,
    "The original for consignor or shipper suffices, even if the credit calls for a full set",
  ],
  [
    /; el artículo 23 \(a\) \(v\) admite el original del expedidor aunque el crédito exija el juego completo$/g,
    "; article 23 (a) (v) admits the original for consignor or shipper even where the credit stipulates a full set",
  ],
  [
    /^el artículo 23 \(a\) \(v\) admite el original del expedidor aunque el crédito exija el juego completo$/g,
    "article 23 (a) (v) admits the original for consignor or shipper even where the credit stipulates a full set",
  ],
  [
    /^El transbordo no hace discrepante a un documento aéreo$/g,
    "Transhipment does not make an air transport document discrepant",
  ],
  [
    /, pero el artículo 23 \(c\) \(ii\) lo admite aunque el crédito lo prohíba$/g,
    ", but article 23 (c) (ii) admits it even where the credit prohibits transhipment",
  ],
  [/^esa indicación$/g, "that indication"],
  // ── la clase del documento de transporte (`transporte.ts`) ──
  [/^Clase del documento de transporte$/g, "Class of transport document"],
  /* ── el inciso (a) (i): con qué capacidad se firmó, que depende de la clase ── */
  [/^Con qué capacidad se firmó el documento de transporte$/g, "In what capacity the transport document was signed"],
  [/^el bloque de firma$/g, "the signature block"],
  [/^el término de entrega de la factura$/g, "the trade term in the invoice"],
  /* 46A — el nombre del notify contra el del ordenante, con la línea que los tribunales no trazan igual */
  [/\by el ordenante es\b/g, "and the applicant is"],
  [
    /\bdifieren en lo que parece un error de tipeo, y si eso es discrepancia lo deciden los tribunales caso por caso — en Beyene v Irving Trust «Soran» por «Sofan» sí lo fue, en Hing Yip v Daiwa «Industrial» por «Industries» no: verificar a mano\b/g,
    "they differ by what looks like a typographical error, and whether that is a discrepancy is decided case by case by the courts — in Beyene v Irving Trust «Soran» for «Sofan» was, in Hing Yip v Daiwa «Industrial» for «Industries» was not: check by hand",
  ],
  /* ISBP 821 A6 (c) y TA 767rev — una copia del documento de transporte no está sujeta al plazo */
  [
    /^Plazo de presentación con una copia del documento de transporte$/g,
    "Presentation period where only a copy of the transport document is required",
  ],
  [
    /^el crédito pide una copia del documento de transporte, y una copia no está sujeta al plazo del artículo 14 \(c\) ni al del campo 48 salvo que el crédito fije la base \(ISBP 821 A6 c y Opinión TA 767rev\): verificar a mano si el crédito la fija$/g,
    "the credit requires a copy of the transport document, and a copy is not subject to the period in sub-article 14 (c) nor to the one in field 48 unless the credit states the basis for it (ISBP 821 A6 (c) and ICC Opinion TA 767rev): check by hand whether the credit states it",
  ],
  [
    /^Último embarque (.+), con una copia del documento de transporte$/g,
    "Latest shipment $1, with a copy of the transport document",
  ],
  [
    /\bla copia dice (.+?), y la fecha de una copia no determina si el embarque fue tardío \(Opinión TA 767rev\): verificar a mano\b/g,
    "the copy reads $1, and the date on a copy does not determine whether shipment was late (ICC Opinion TA 767rev): check by hand",
  ],
  /* UCP 600 20a-ii — qué buque nombra la anotación de a bordo (R 350 contra TA 743rev) */
  [
    /^La anotación de a bordo nombra el buque que salió del puerto de carga$/g,
    "The on board notation names the vessel that left the port of loading",
  ],
  [/\bla anotación dice\b/g, "the on board notation reads"],
  /* R 366: el anuncio de la tolerancia cuando el crédito dice «about» */
  [
    /^El crédito dice «about» junto a la cantidad: rige el 10 % del artículo 30 \(a\)$/g,
    "The credit says «about» next to the quantity: the 10 % of article 30 (a) applies",
  ],
  [
    /^se aplica ±10 % a la cantidad que esa palabra acompaña, y no el 5 % del 30 \(b\)$/g,
    "±10 % is applied to the quantity that word qualifies, and not the 5 % of article 30 (b)",
  ],
  /* R 458 / R 460 / R 462: el puerto de carga que da la anotación. A mano: sale de una plantilla. */
  [
    /^el casillero dice (.+), pero la anotación de a bordo da el puerto de carga del crédito: (.+) — con eso el conocimiento es aceptable aunque el casillero diga otro puerto \(Opiniones R 458 y R 460 de la ICC\), y no hace falta que la anotación diga las palabras «port of loading» \(R 462\)$/g,
    "the box reads $1, but the on board notation gives the port of loading stated in the credit: $2 — with that the bill of lading is acceptable even though the box shows another port (ICC Opinions R 458 and R 460), and the notation does not need to carry the words «port of loading» (R 462)",
  ],
  /* R 453: la barra en el casillero del puerto de carga */
  [
    / — el casillero trae una barra y el motor no sabe si separa dos puertos o un puerto y su país: si son dos puertos, el documento tiene que nombrar el puerto real de carga \(laudo DOCDEX 361\); si es puerto y país, cumple\. Verificar en el papel$/g,
    " — the box carries a slash and the engine cannot tell whether it separates two ports or a port and its country: if two ports, the document must name the actual port of loading (DOCDEX Decision 361); if port and country, it complies. Check on the document itself",
  ],
  /* Lo que el crédito admite en el 47A: cuatro reglas. A mano, porque salen de plantillas. */
  [
    / — el 47A admite un documento con cláusulas: (.+)\. Verificar que la del documento esté dentro de lo que esa condición admite$/g,
    " — field 47A allows a claused document: $1. Check that the clause on the document falls within what that condition allows",
  ],
  [
    /^el documento se presenta como (.+), y el 47A la admite: (.+)$/g,
    "the document is presented as $1, and field 47A allows it: $2",
  ],
  [/ — el 47A admite el seguro fechado después: /g, " — field 47A allows the insurance document to be dated later: "],
  [
    /^BL (.+) → el plazo del embarque venció el (.+), pero el 47A admite presentar después: (.+) — lo que queda como límite es el vencimiento del crédito \((.+)\), y la presentación está dentro$/g,
    "B/L $1 → the period counted from shipment ended on $2, but field 47A allows later presentation: $3 — what remains as the limit is the expiry of the credit ($4), and the presentation is within it",
  ],
  /* R 660: la alternativa con «or». A mano: sale de una plantilla. */
  [
    / — y el crédito pide una de dos clases de documento, no esta: (.+)\. Una alternativa con «or» no admite combinar las dos \(Opinión R 660 de la ICC\): verificar si el crédito admite esa clase$/g,
    " — and the credit calls for one of two classes of document, not this one: $1. An alternative with «or» does not allow combining the two (ICC Opinion R 660): check whether the credit allows that class",
  ],
  /* La clase presentada contra la pedida. A mano: sale de una plantilla. */
  [
    / — y el crédito pide otra clase de documento: (.+)\. Se examinó con el artículo que le corresponde al documento presentado, que no es el que el crédito nombra: verificar si el crédito admite esa clase$/g,
    " — and the credit calls for another class of document: $1. It was examined under the article that applies to the document presented, which is not the one the credit names: check whether the credit allows that class",
  ],
  /* R 594: la zona franca */
  [
    / — el crédito nombra la zona franca y el casillero no: una zona franca es una parte determinada del puerto, y que el documento la mencione en otro lado no dice que el embarque haya ido ahí \(Opinión R 594 de la ICC\)$/g,
    " — the credit names the free zone and the box does not: a free zone is a specific part of the port, and a mention of it elsewhere on the document does not show that the shipment was effected to it (ICC Opinion R 594)",
  ],
  /* R 675: «intended vessel». Tres variantes de la misma plantilla. */
  [
    /^el documento califica el buque como previsto y la anotación dice (.+), que (no nombra ningún buque|no tiene fecha|no tiene fecha ni nombra ningún buque): con «intended vessel» la anotación de a bordo tiene que traer las dos cosas, aunque el documento tenga además la leyenda de a bordo preimpresa \(Opinión R 675 de la ICC\)$/g,
    "the document qualifies the vessel as intended and the on board notation reads $1, which lacks the date and/or the name of the vessel: with «intended vessel» the on board notation must carry both, even where the document also bears pre-printed on board wording (ICC Opinion R 675)",
  ],
  /* R 878: lo que el capitán observa del contenedor */
  [
    /^cláusula leída: (.+) — lo que observa es el estado de los contenedores, y un contenedor no es el embalaje del artículo 27 \(Opinión R 878 de la ICC\): no declara defectuosos la mercadería ni su embalaje, y conviene leerla$/g,
    "clause read: $1 — what it notes is the condition of the containers, and a container is not packaging within the meaning of article 27 (ICC Opinion R 878): it does not declare the goods or their packaging defective, and it should be read",
  ],
  /* R 676: el puerto de descarga que da la anotación */
  [
    /^el casillero dice (.+), pero la anotación dice que el puerto de descarga es el del crédito: (.+) — con eso el conocimiento es aceptable aunque el casillero diga el puerto de transbordo \(Opinión R 676 de la ICC\)$/g,
    "the box reads $1, but the notation states that the port of discharge is that of the credit: $2 — with that the bill of lading is acceptable even though the box shows the port of transhipment (ICC Opinion R 676)",
  ],
  /* R 838: las tres casillas del CMR */
  [
    /^la casilla del transportista trae (\d+) nombres y la de la firma lleva el sello de uno de ellos, (.+): eso lo identifica como el transportista \(Opinión R 838 de la ICC\)$/g,
    "the carrier box shows $1 names and the signature box bears the stamp of one of them, $2: that identifies it as the carrier (ICC Opinion R 838)",
  ],
  [
    /^la casilla del transportista trae (\d+) nombres y la de la firma dice (.+), que no identifica a ninguno de ellos: el documento no indica quién es el transportista \(Opinión R 838 de la ICC\)$/g,
    "the carrier box shows $1 names and the signature box reads $2, which identifies neither of them: the document does not indicate who the carrier is (ICC Opinion R 838)",
  ],
  [
    /^firma (.+) en la casilla de la firma del transportista, y es el que la casilla del transportista nombra \(Opinión R 838 de la ICC\)$/g,
    "signed by $1 in the carrier's signature box, and it is the party named in the carrier box (ICC Opinion R 838)",
  ],
  [
    /^firma (.+) en la casilla de la firma del transportista, y figura como transportista sucesivo \(Opiniones R 466 y R 838 de la ICC\)$/g,
    "signed by $1 in the carrier's signature box, and it is shown as successive carrier (ICC Opinions R 466 and R 838)",
  ],
  /* R 851: «duplicate» sobre un documento de carretera */
  [
    /^dice (.+): el artículo 24 \(b\) \(ii\) admite la marca «duplicate» solo en un documento ferroviario, y sobre uno de carretera indica que no es el original \(Opinión R 851 de la ICC\)$/g,
    "reads $1: article 24 (b) (ii) accepts the marking «duplicate» on a rail transport document only, and on a road transport document it indicates that it is not the original (ICC Opinion R 851)",
  ],
  /* R 632: dos transportistas en el mismo CMR */
  [
    /^el documento nombra como transportista a (.+) y en la casilla de la firma del transportista firma (.+), que no figura como transportista sucesivo: con dos nombres no queda claro quién actúa como transportista \(Opinión R 632 de la ICC; la R 466, que admite al sucesivo, no se aplica\)$/g,
    "the document names $1 as carrier and $2 signs in the carrier's signature box, without being shown as a successive carrier: with two names there is no clear indication of the party acting as carrier (ICC Opinion R 632; R 466, which allows the successive carrier, does not apply)",
  ],
  [
    /^el documento lo emite (.+), que es el beneficiario, como pide el crédito$/g,
    "the document is issued by $1, which is the beneficiary, as the credit requires",
  ],
  /* R 366: el «or» del 45A */
  [
    /^la factura dice (.+) y pesa (.+) · el crédito da dos formas de medir la cantidad y una es (.+): el peso entra en la tolerancia, y alcanza con cumplir una de las dos \(Opinión R 366 de la ICC\)$/g,
    "the invoice states $1 and weighs $2 · the credit gives two ways of measuring the quantity and one is $3: the weight is within the tolerance, and meeting one of the two is enough (ICC Opinion R 366)",
  ],
  /* UCP 600 14a — el «on board» que pide el crédito sobre un documento multimodal */
  [
    /^El crédito pide el documento «on board» y el documento lo evidencia con fecha$/g,
    "The credit requires the document to be «on board» and the document evidences it with a date",
  ],
  [
    /^El crédito pide el documento «on board» y el documento lo evidencia$/g,
    "The credit requires the document to be «on board» and the document evidences it",
  ],
  [/^el 46A pide /g, "field 46A requires "],
  /*
   * ── Los once hallazgos que el banco de pruebas encontró a medio traducir ──
   *
   * El control de literales del motor deja afuera las plantillas y la compensación eran los escenarios
   * del expediente de referencia; una regla que ese expediente no dispara no la revisaba nadie. El
   * control nuevo —`apps/web/src/casos/hallazgos-en-ingles.test.ts`— corre los cincuenta y ocho casos
   * del banco de pruebas y mira el texto **armado** de cada hallazgo. Encontró once.
   *
   * Y el frente de `sinLeer` va con una **plantilla general** y no una entrada por variante: las
   * anteriores se escribieron una por una, que es exactamente por qué las tres nuevas no estaban.
   */
  [/^no se leyó (.+) en el documento: verificar a mano$/g, "$1 was not read on the document: check by hand"],
  [/\bel tramo cubierto\b/g, "the leg covered"],
  [/\besa indicación\b/g, "that indication"],
  [/\bla fecha del seguro\b/g, "the insurance date"],
  [/\bla fecha de emisión\b/g, "the date of issuance"],
  /* TA 862: la fecha de emisión que quien examina afirma que falta */
  [
    /^quien examinó indicó que el documento no trae fecha de emisión, y dice /g,
    "the examiner stated that the document bears no date of issuance, and it states ",
  ],
  [
    /: un documento de transporte aéreo tiene que indicar siempre su fecha de emisión, y la del vuelo no la reemplaza \(Opinión TA 862\)$/g,
    ": an air transport document must always indicate its date of issuance, and the flight date does not replace it (ICC Opinion TA 862)",
  ],
  [
    /: un documento de transporte aéreo tiene que indicar siempre su fecha de emisión \(Opinión TA 862\)$/g,
    ": an air transport document must always indicate its date of issuance (ICC Opinion TA 862)",
  ],
  [
    /^quien examinó indicó que el documento no trae fecha de emisión: un documento de transporte aéreo tiene que indicar siempre su fecha de emisión \(Opinión TA 862\)$/g,
    "the examiner stated that the document bears no date of issuance: an air transport document must always indicate its date of issuance (ICC Opinion TA 862)",
  ],
  /* TA 862: sin fecha de emisión y con notación de vuelo */
  [
    /^no se leyó la fecha de emisión y el documento trae una notación de vuelo, /g,
    "the date of issuance was not read and the document carries a flight notation, ",
  ],
  [
    /: si el papel no trae fecha de emisión es discrepancia, porque la del vuelo no la reemplaza \(Opinión TA 862\)\. Verificar en el papel$/g,
    ": if the document itself bears no date of issuance that is a discrepancy, because the flight date does not replace it (ICC Opinion TA 862). Check on the document",
  ],
  [/: verificar a mano$/g, ": check by hand"],
  [/^se aplica ±(\d+) % a la cantidad$/g, "a ±$1 % tolerance applies to the quantity"],
  [
    /^52A: el crédito lo emite este banco — la presentación tiene discrepancias o documentos faltantes, así que no hay obligación de honrar: lo que sigue es el aviso del artículo 16$/g,
    "52A: this bank is the issuer of the credit — the presentation has discrepancies or missing documents, so there is no obligation to honour: what follows is the article 16 notice",
  ],
  [
    / — es el (\d+) % del crédito, y el 43P admite embarques parciales: no se mide contra el total\. Queda por verificar que la SUMA de los giros no lo exceda\.$/g,
    " — that is $1 % of the credit, and field 43P allows partial shipments, so it is not measured against the total. It remains to be checked that the SUM of the drawings does not exceed it.",
  ],
  [
    /^el crédito vence el (.+) \(día no hábil\) y rige el (.+); el último embarque sigue siendo el (.+)$/g,
    "the credit expires on $1 (not a banking day) and $2 governs; the latest shipment date remains $3",
  ],
  [
    /^cláusula leída: (.+) — no declara expresamente una mercadería o un embalaje defectuosos, así que no se dictamina: hay que leerla$/g,
    "clause read: $1 — it does not expressly state that the goods or the packaging are defective, so no verdict is given: it has to be read",
  ],
  [/ supera el tope /g, " exceeds the cap of "],
  [
    /^la copia dice (.+), y la fecha de una copia no determina si el embarque fue tardío \(Opinión TA 767rev\): verificar a mano$/g,
    "the copy is dated $1, and the date of a copy does not determine whether shipment was late (ICC Opinion TA 767rev): check by hand",
  ],
  [
    /^57A: el crédito se avisa a través de este banco — al avisarlo afirmó que el crédito le parece auténtico y que el aviso refleja fielmente sus términos; examinar para honrar le corresponde al emisor o a un banco designado$/g,
    "57A: the credit is advised through this bank — in advising it, the bank stated that it is satisfied as to the apparent authenticity of the credit and that the advice accurately reflects its terms; examining in order to honour is for the issuing bank or a nominated bank",
  ],
  [
    /^41A: el crédito está disponible con este banco — una autorización para honrar o negociar no le impone obligación de hacerlo; si honra, el emisor tiene que reembolsarle \(7 c\)$/g,
    "41A: the credit is available with this bank — an authorisation to honour or negotiate imposes no obligation on it to do so; if it honours, the issuing bank must reimburse it (7 (c))",
  ],
  /* Laudo DOCDEX 249: el crédito que prohíbe los errores de tipeo. En pedazos alrededor de la frase citada. */
  [/ — y este crédito prohíbe los errores de tipeo: (?=\u0000)/g, " — and this credit prohibits typing errors: "],
  [
    /; si la cláusula alcanza a este documento, es discrepancia \(laudo DOCDEX 249\)$/g,
    "; if the clause extends to this document, it is a discrepancy (DOCDEX Decision 249)",
  ],
  [
    /\bdifieren en lo que parece un error de tipeo, y si eso es discrepancia lo deciden los tribunales caso por caso — en Beyene v Irving Trust «Soran» por «Sofan» sí lo fue, en Hing Yip v Daiwa «Industrial» por «Industries» no: verificar a mano(?= — y este crédito| — and this credit)/g,
    "they differ in what looks like a typing error, and whether that is a discrepancy is decided by the courts case by case — in Beyene v Irving Trust «Soran» for «Sofan» it was, in Hing Yip v Daiwa «Industrial» for «Industries» it was not: check by hand",
  ],
  [
    /^Revisar la ortografía de los documentos que la cláusula nombra: este crédito prohíbe los errores de tipeo$/g,
    "Check the spelling of the documents the clause names: this credit prohibits typing errors",
  ],
  [/^el crédito dice (?=\u0000\d+\u0000, y eso apaga)/g, "the credit states "],
  [
    /, y eso apaga la tolerancia de la práctica a una palabra mal escrita: el panel declaró válido un rechazo por tres\. El motor compara los datos que extrae y no lee el texto libre de los documentos$/g,
    ", and that switches off the tolerance of standard practice for a misspelt word: the panel upheld a refusal over three of them. The engine compares the data it extracts and does not read the free text of the documents",
  ],
  /* La nota del nombre que difiere en un tipeo, con las dos sentencias (ver `NOTA_TIPEO_DE_NOMBRE`) */
  [
    /\bdifieren en lo que parece un error de tipeo, y si eso es discrepancia lo deciden los tribunales caso por caso — en Beyene v Irving Trust «Soran» por «Sofan» sí lo fue, en Hing Yip v Daiwa «Industrial» por «Industries» no: verificar a mano$/g,
    "they differ in what looks like a typing error, and whether that is a discrepancy is decided by the courts case by case — in Beyene v Irving Trust «Soran» for «Sofan» it was, in Hing Yip v Daiwa «Industrial» for «Industries» it was not: check by hand",
  ],
  [/\by el ordenante es\b/g, "and the applicant is"],
  [
    / y eso no se puede resolver desde el papel; si está incluido, este banco también está designado y entonces lo rige el artículo 12 \(a\)$/g,
    " and that cannot be settled from the documents; if it is included, this bank is also nominated and article 12 (a) then governs",
  ],
  /* Deutsche Bank v CIMB: el campo 48 que fija el plazo hasta el vencimiento */
  [
    /^Presentada antes del vencimiento, que es el plazo que fija el campo 48$/g,
    "Presented before the expiry date, which is the period field 48 stipulates",
  ],
  [
    /^Presentar antes del vencimiento, que es el plazo que fija el campo 48$/g,
    "Present before the expiry date, which is the period field 48 stipulates",
  ],
  [
    / → el campo 48 fija el plazo hasta el vencimiento, /g,
    " → field 48 stipulates the period as running until the expiry date, ",
  ],
  [
    / — un campo 48 así desplaza los 21 días del artículo 14 \(c\) \(Deutsche Bank v CIMB, Commercial Court de Inglaterra\); la ICC nunca contestó este punto$/g,
    " — a field 48 worded this way displaces the 21 days of article 14 (c) (Deutsche Bank v CIMB, English Commercial Court); the ICC has never ruled on this point",
  ],
  [
    /^el campo 48 dice (.+) y no se le pudo leer un plazo: el examen usó los 21 días del artículo 14 \(c\) para la cuenta, pero si esa redacción fija otro plazo manda el crédito\. Verificar a mano$/g,
    "field 48 reads $1 and no period could be read from it: the examination used the 21 days of article 14 (c) for the count, but if that wording stipulates a different period the credit governs. Check by hand",
  ],
  /* R 767: la contrafirma como fecha de vigencia del seguro */
  [
    /^el documento no trae fecha de emisión y está contrafirmado el (.+) · embarque (.+) — a falta de otra fecha, la de la contrafirma es la de vigencia del seguro, y no es posterior al embarque \(Opinión R 767 de la ICC\)$/g,
    "the document bears no date of issuance and is countersigned on $1 · shipment $2 — absent any other date, the countersignature date is the effective date of the insurance, and it is not later than the date of shipment (ICC Opinion R 767)",
  ],
  [
    /^el documento no trae fecha de emisión y está contrafirmado el (.+) · embarque (.+) — a falta de otra fecha, la de la contrafirma es la de vigencia del seguro \(Opinión R 767 de la ICC\), y es posterior al embarque: verificar a mano que el papel no traiga una fecha de emisión o de inicio de cobertura anterior$/g,
    "the document bears no date of issuance and is countersigned on $1 · shipment $2 — absent any other date, the countersignature date is the effective date of the insurance (ICC Opinion R 767), and it is later than the date of shipment: check by hand that the document does not bear an earlier date of issuance or of commencement of cover",
  ],
  /* TA 908rev: el seguro que declara desde cuándo cubre */
  [
    / — el documento declara la cobertura desde (.+), que no es posterior al embarque, y el artículo lo admite \(Opinión TA 908rev\)$/g,
    " — the document states that cover runs from $1, which is not later than the date of shipment, and the sub-article allows it (ICC Opinion TA 908rev)",
  ],
  [
    / — el documento declara la cobertura desde (.+), que es posterior al embarque, así que la excepción del inciso no aplica \(Opinión TA 908rev\)$/g,
    " — the document states that cover runs from $1, which is later than the date of shipment, so the exception in the sub-article does not apply (ICC Opinion TA 908rev)",
  ],
  /* Korea Exchange Bank v SCB: el importe que el 47A deja fluctuar solo */
  [
    /, y el 47A deja que el importe del crédito fluctúe solo con el precio: ese tope no es el techo y hay que verificarlo contra la cotización \(Korea Exchange Bank v SCB\)/g,
    ", and field 47A lets the amount of the credit fluctuate on its own with the price: that ceiling is not the ceiling and it is to be checked against the quotation (Korea Exchange Bank v SCB)",
  ],
  /* R 218: el punto que puede ser de miles o decimal */
  [
    / — el punto de (.+) puede ser de miles o decimal: leído como miles el desvío es del (-?\d+) % y leído como decimal entra en la tolerancia\. El motor no puede elegir, hay que mirar el papel$/g,
    " — the dot in $1 may be a thousands separator or a decimal point: read as thousands the deviation is $2 % and read as a decimal it falls within tolerance. The engine cannot choose; the paper is to be looked at",
  ],
  /* DOCDEX 206: la cláusula del tercero que la ICC desaconseja */
  [
    /^«Third party documents are acceptable» es una cláusula que la ICC desaconseja: no dice respecto de quién un tercero es tercero, ni qué documento admite$/g,
    "«Third party documents are acceptable» is a clause the ICC discourages: it does not say in respect of whom a third party is a third party, nor which document it admits",
  ],
  [
    /^el laudo DOCDEX 206 resolvió que \*\*no cubre una contradicción entre documentos\*\* y que no se debería usar; si lo que se quiere es admitir un documento de transporte cuyo shipper no es el beneficiario, conviene escribirlo así$/g,
    "DOCDEX Decision 206 held that it **does not cover an inconsistency between documents** and that it should not have been used; if the intention is to allow a transport document whose shipper is not the beneficiary, it is better said that way",
  ],
  /* DOCDEX 213: el nombre de la regla del vínculo */
  [
    /: sin fecha de emisión, qué lo ata a este embarque$/g,
    ": with no date of issuance, what links it to this shipment",
  ],
  /* DOCDEX 213: el certificado sin fecha de emisión y lo que lo ata al embarque */
  [
    /^no trae fecha de emisión y nombra (.+), que lo ata al embarque: el laudo DOCDEX 213 lo admite — «it has to show either a date of issuance or otherwise to show the event to which it relates»$/g,
    "it bears no date of issuance and states $1, which links it to the shipment: DOCDEX Decision 213 allows this — «it has to show either a date of issuance or otherwise to show the event to which it relates»",
  ],
  [
    /^no trae fecha de emisión ni nada que lo ate a este embarque —ni el buque, ni el número del conocimiento, ni su fecha—: el laudo DOCDEX 213 pide una de las dos cosas\. Verificar a mano lo que el documento dice: (.+)$/g,
    "it bears no date of issuance and nothing that links it to this shipment — neither the vessel, nor the bill of lading number, nor its date: DOCDEX Decision 213 requires one of the two. Check by hand what the document states: $1",
  ],
  [
    /^no trae fecha de emisión ni nada que lo ate a este embarque —ni el buque, ni el número del conocimiento, ni su fecha—: el laudo DOCDEX 213 pide una de las dos cosas\. Verificar a mano$/g,
    "it bears no date of issuance and nothing that links it to this shipment — neither the vessel, nor the bill of lading number, nor its date: DOCDEX Decision 213 requires one of the two. Check by hand",
  ],
  /* DOCDEX 211: la línea repetida sin papel que quede */
  [
    /^la línea (46A\+\d+) ya exige este documento y no quedó otro papel de ese tipo: el motor no puede saber si el crédito pide dos documentos o si alcanza uno que contenga los dos, así que hay que contarlos a mano \(laudo DOCDEX 211\)$/g,
    "line $1 already requires this document and no further paper of that type was presented: the engine cannot tell whether the credit calls for two documents or whether one containing both suffices, so they are to be counted by hand (DOCDEX Decision 211)",
  ],
  /* DOCDEX 211: una línea del 46A que nombra dos documentos */
  [
    /^esta línea del 46A nombra dos documentos y el examen aparea el primero: el segundo \((.+)\) no se está verificando por separado, hay que contarlo a mano \(laudo DOCDEX 211\)$/g,
    "this line of field 46A names two documents and the examination matches the first: the second one ($1) is not being checked separately and is to be counted by hand (DOCDEX Decision 211)",
  ],
  /* TA 893rev: dos líneas del 46A que aparean al mismo papel */
  [
    /^la línea (46A\+\d+) ya exige este documento y el motor aparea esta línea con el mismo papel: o el crédito pide dos, o esta línea es una condición sobre el que ya exige y hay que leerla a mano \(Opinión TA 893rev\)$/g,
    "line $1 already requires this document and the engine matches this line to the same paper: either the credit calls for two, or this line is a condition about the one already required and is to be read by hand (ICC Opinion TA 893rev)",
  ],
  /* TA 886rev: el nombre del emisor que el motor no puede leer */
  /*
   * Las dos notas van partidas en cola y prefijo, porque las dicen **dos** reglas.
   *
   * `ucp-18a-i` arma la frase larga y `fac-emisor` solo la cola, así que un patrón anclado al prefijo
   * dejaba la mitad de la segunda sin traducir — y eso lo encontró el corpus del banco de pruebas.
   */
  [
    /: el crédito exige los documentos en inglés, y eso cambia la práctica del párrafo A21 \(e\) de la ISBP — sin una indicación legible del emisor la discrepancia vale \(Opinión TA 886rev\)$/g,
    ": the credit requires the documents to be in English, and that modifies the practice of ISBP paragraph A21 (e) — with no legible indication of the issuer the discrepancy is valid (ICC Opinion TA 886rev)",
  ],
  [
    / y no trae ninguna indicación en caracteres latinos de quién la emite:/g,
    " and bears no indication in Latin characters of who issued it:",
  ],
  [/ y el motor no puede cotejarlo contra /g, " and the engine cannot compare it against "],
  [
    /: el nombre de una entidad y los sellos pueden ir en otro idioma \(párrafo A21 \(e\) de la ISBP, transcripto en la Opinión TA 886rev\), así que esto no es discrepancia por sí solo — verificar a mano quién emite$/g,
    ": the name of an entity and any stamps may be in a language other than the one the credit states (ISBP paragraph A21 (e), quoted in ICC Opinion TA 886rev), so this alone is not a discrepancy — check by hand who issued it",
  ],
  /* TA 759: con dos aseguradores, la firma dice por cuenta de quién */
  [
    /^Con dos aseguradores, la firma dice por cuenta de quién$/g,
    "With two insurers, the signature states on whose behalf it is given",
  ],
  [
    /: firma por cuenta del otro asegurador, que es lo que el artículo pide$/g,
    ": it is signed on behalf of the other insurer, which is what the article calls for",
  ],
  [
    /: el papel nombra más de un asegurador y la firma no indica por cuenta de quién\. Tienen que firmar todos, o uno por cuenta de los demás — y decir solo «leading insurer» no alcanza \(Opinión TA 759\)$/g,
    ": the document names more than one insurer and the signature does not state on whose behalf it is given. All of them must sign, or one on behalf of the others — and stating only «leading insurer» is not enough (ICC Opinion TA 759)",
  ],
  /* el tercer estado en la factura: el comprador (DOCDEX 325) y el término de entrega (TA 873rev) */
  [
    /^quien examinó indicó que la factura no nombra a ningún comprador, y el crédito nombra a /g,
    "the examiner stated that the invoice names no buyer, and the credit names ",
  ],
  [
    /: la factura tiene que estar emitida a nombre del ordenante \(laudo DOCDEX 325\)$/g,
    ": the invoice must be made out in the name of the applicant (DOCDEX Decision 325)",
  ],
  [
    /^quien examinó indicó que la factura no trae ningún término de entrega, y el crédito pone ([A-Z]{3}) en la descripción de la mercadería: la factura tiene que repetirlo, así que la omisión es discrepancia \(párrafo C8 de la ISBP, transcripto en la Opinión TA 873rev\)$/g,
    "the examiner stated that the invoice shows no trade term, and the credit states $1 in the goods description: the invoice must repeat it, so the omission is a discrepancy (ISBP paragraph C8, quoted in Opinion TA 873rev)",
  ],
  /* TA 873rev: la factura sin ningún término de entrega */
  [
    /^el crédito pone el término de entrega en la descripción de la mercadería \(/g,
    "the credit states the trade term as part of the description of the goods (",
  ],
  [
    / sin ningún término: si el papel de verdad no lo indica es discrepancia, porque la factura tiene que repetirlo \(párrafo C8 de la ISBP, transcripto en la Opinión TA 873rev\)\. Verificar en el papel$/g,
    " with no trade term at all: if the document itself does not state it that is a discrepancy, because the invoice has to repeat it (ISBP paragraph C8, quoted in ICC Opinion TA 873rev). Check on the document",
  ],
  /* TA 765rev: «a la orden del banco emisor» es un rol, no un nombre */
  [/^BL consignado a la orden del banco emisor$/g, "B/L consigned to the order of the issuing bank"],
  [/^BL consignado a la orden del banco emisor \(/g, "B/L consigned to the order of the issuing bank ("],
  [
    / y el crédito lo pide a la orden del banco emisor, que no se leyó: verificar a mano$/g,
    " and the credit calls for it to the order of the issuing bank, which was not read: check by hand",
  ],
  /* TA 765rev: el término de entrega de la factura contra el del crédito */
  [
    /^El término de entrega de la factura es el del crédito$/g,
    "The trade term on the invoice is the one in the credit",
  ],
  [/^los dos dicen (.+)$/g, "both state $1"],
  [
    /^el crédito dice (.+) y la factura (.+): el término de entrega es parte de la descripción de la mercadería, así que uno distinto es discrepancia del 18 \(c\) — Opinión TA 765rev$/g,
    "the credit states $1 and the invoice $2: the trade term is part of the description of the goods, so a different one is a discrepancy under article 18 (c) — ICC Opinion TA 765rev",
  ],
  /* TA 858rev: la anotación que nombra el buque de pre-acarreo */
  [/ y nombra como buque a /g, " and names as the vessel "],
  [
    /, que no es el que el documento declara como oceánico \(/g,
    ", which is not the one the document states as the ocean vessel (",
  ],
  [
    /\): el artículo pide la anotación sobre el buque que sale del puerto de carga, y la Opinión TA 858rev lo da por discrepancia —y confirma que R 350 y R 352 siguen aplicando bajo las UCP 600$/g,
    "): the article calls for the notation to be on the vessel leaving the port of loading, and ICC Opinion TA 858rev holds this to be a discrepancy — confirming that R 350 and R 352 still apply under UCP 600",
  ],
  /* La casilla «Pre-carriage by»: R 350 / TA 858rev, R 453 / R 570 y R 644 / R 755 */
  [
    /^la anotación dice (.+) y nombra al buque de pre-acarreo, (.+), en vez del oceánico (.+): el artículo pide la anotación sobre el buque que sale del puerto de carga \(Opiniones R 350 y TA 858rev de la ICC\)$/g,
    "the notation reads $1 and names the pre-carriage vessel, $2, instead of the ocean vessel $3: the article calls for the notation to be on the vessel leaving the port of loading (ICC Opinions R 350 and TA 858rev)",
  ],
  [
    /^el documento declara dos buques —pre-acarreo por (.+) y oceánico (.+)— y la anotación dice (.+), sin nombrar ninguno: con dos buques la anotación de a bordo tiene que decir a cuál se refiere \(Opiniones R 453 y R 570 de la ICC\)$/g,
    "the document states two vessels — pre-carriage by $1 and ocean vessel $2 — and the notation reads $3, naming neither: with two vessels the on board notation must say which one it refers to (ICC Opinions R 453 and R 570)",
  ],
  [
    /^el documento declara pre-acarreo por (.+) y la anotación dice (.+), sin nombrar al buque (.+): tiene que poder determinarse que la constancia de a bordo es sobre ese buque en el puerto de carga del crédito y no sobre el pre-acarreo; si no es evidente, hace falta una anotación con el buque y el puerto \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document states pre-carriage by $1 and the notation reads $2, without naming the vessel $3: it must be possible to determine that the shipped on board statement relates to that vessel at the port of loading stated in the credit and not to the pre-carriage; if that is not evident, a notation showing the vessel and the port is required (ICC Opinions R 644 and R 755)",
  ],
  /* La casilla «Place of receipt»: R 644 / R 755 en el marítimo y R 638 en el multimodal */
  [/^el puerto de carga$/g, "the port of loading"],
  [
    /^la anotación dice (.+) y nombra al buque (.+) con el puerto de carga del crédito \((.+)\): es el buque que sale del puerto que el crédito fija, aunque el casillero de puerto de carga diga (.+) \(Opinión R 458 de la ICC\)$/g,
    "the notation reads $1 and names the vessel $2 together with the port of loading stated in the credit ($3): that is the vessel leaving the port stated in the credit, even though the port of loading box reads $4 (ICC Opinion R 458)",
  ],
  [
    /^La anotación de a bordo da el buque y el puerto de carga cuando la carga se recibió en otro lugar$/g,
    "The on board notation shows the vessel and the port of loading when the goods were received at another place",
  ],
  [
    /^el lugar de recepción (.+) y el puerto de carga (.+) son el mismo lugar y el documento no declara pre-acarreo: la anotación de a bordo solo necesita la fecha \(Opinión R 644 de la ICC\)$/g,
    "the place of receipt $1 and the port of loading $2 are one and the same place and the document shows no pre-carriage: the on board notation need only be dated (ICC Opinion R 644)",
  ],
  [
    /^el documento recibe la carga en (.+) y la embarca en (.+), y la anotación dice (.+), que no nombra ni el buque (.+) ni el puerto de carga: con un lugar de recepción distinto del puerto de carga hace falta una anotación de a bordo fechada con el buque y el puerto de carga, aunque el documento traiga la leyenda de a bordo preimpresa \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document shows receipt of the goods at $1 and loading at $2, and the notation reads $3, naming neither the vessel $4 nor the port of loading: where the place of receipt differs from the port of loading, a dated on board notation showing the vessel and the port of loading is required, even if the document bears pre-printed shipped on board wording (ICC Opinions R 644 and R 755)",
  ],
  [
    /^el documento recibe la carga en (.+) y la embarca en (.+), y la anotación dice (.+), que no nombra el buque (.+): con un lugar de recepción distinto del puerto de carga hace falta una anotación de a bordo fechada con el buque y el puerto de carga, aunque el documento traiga la leyenda de a bordo preimpresa \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document shows receipt of the goods at $1 and loading at $2, and the notation reads $3, which does not name the vessel $4: where the place of receipt differs from the port of loading, a dated on board notation showing the vessel and the port of loading is required, even if the document bears pre-printed shipped on board wording (ICC Opinions R 644 and R 755)",
  ],
  [
    /^el documento recibe la carga en (.+) y la embarca en (.+), y la anotación dice (.+), que no nombra el puerto de carga: con un lugar de recepción distinto del puerto de carga hace falta una anotación de a bordo fechada con el buque y el puerto de carga, aunque el documento traiga la leyenda de a bordo preimpresa \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document shows receipt of the goods at $1 and loading at $2, and the notation reads $3, which does not name the port of loading: where the place of receipt differs from the port of loading, a dated on board notation showing the vessel and the port of loading is required, even if the document bears pre-printed shipped on board wording (ICC Opinions R 644 and R 755)",
  ],
  [
    /^el documento recibe la carga en (.+) y la embarca en (.+), y la anotación dice (.+), que nombra el puerto de carga; no se leyó el buque del documento: verificar que la anotación lo nombre \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document shows receipt of the goods at $1 and loading at $2, and the notation reads $3, which names the port of loading; the vessel was not read on the document: check that the notation names it (ICC Opinions R 644 and R 755)",
  ],
  [
    /^el documento recibe la carga en (.+) y la embarca en (.+), y la anotación dice (.+), que nombra el buque (.+) y el puerto de carga \(Opiniones R 644 y R 755 de la ICC\)$/g,
    "the document shows receipt of the goods at $1 and loading at $2, and the notation reads $3, which names the vessel $4 and the port of loading (ICC Opinions R 644 and R 755)",
  ],
  [
    /^el casillero de puerto de carga dice (.+) y el de lugar de recepción dice (.+), que es el lugar del crédito: en un documento multimodal el puerto de carga es el del tramo oceánico \(Opinión R 638 \/ TA 629 de la ICC\)$/g,
    "the port of loading box reads $1 and the place of receipt box reads $2, which is the place stated in the credit: on a multimodal transport document the port of loading is that of the ocean leg (ICC Opinion R 638 / TA 629)",
  ],
  [
    /^el casillero de puerto de carga dice (.+) y el de lugar de recepción dice (.+): ninguno de los dos es el lugar que indica el crédito$/g,
    "the port of loading box reads $1 and the place of receipt box reads $2: neither is the place stated in the credit",
  ],
  [
    /^el casillero de puerto de carga dice (.+) y el de lugar de recepción dice (.+?) — /g,
    "the port of loading box reads $1 and the place of receipt box reads $2 — ",
  ],
  /* TA 756: el calificativo que cambia la categoría de la mercadería */
  [/^la factura llama a la mercadería /g, "the invoice calls the goods "],
  [
    / y el crédito no lo dice en ninguna parte: eso indica otra categoría de mercadería y la Opinión TA 756 lo da por discrepancia · factura: /g,
    " and the credit does not say so anywhere: that indicates a different category of goods and ICC Opinion TA 756 holds it to be a discrepancy · invoice: ",
  ],
  /* Laudo DOCDEX 351: la descripción que niega el nombre de la propia mercadería */
  [/^la factura dice /g, "the invoice states "],
  [
    / sobre la mercadería que el crédito nombra, y el crédito no lo dice en ninguna parte: eso niega la naturaleza de la mercadería y el laudo DOCDEX 351 lo da por discrepancia, sin que importe si fue un error de tipeo · factura: /g,
    " about the goods the credit names, and the credit does not say so anywhere: that negates the nature of the goods and DOCDEX Decision 351 holds it to be a discrepancy, regardless of whether it was a typing error · invoice: ",
  ],
  /* Fortis Bank v IOB: el certificado del beneficiario que no repite el pro forma */
  [
    / y no repite (.+) del texto que el crédito le pide: cotejar el texto completo$/g,
    " and does not repeat $1 of the text the credit calls for: compare the full text",
  ],
  [
    / y repite las palabras del texto que el crédito le pide: cotejar el texto completo$/g,
    " and it repeats the words of the text the credit calls for: compare the full text",
  ],
  /* Fortis Bank v IOB: el 48 que cuenta desde la fecha del conocimiento */
  [
    /^el campo 48 cuenta desde la fecha del conocimiento, (.+), y no desde el a bordo → límite /g,
    "field 48 counts from the date of the bill of lading, $1, and not from the on board date → deadline ",
  ],
  [
    / — así lo resolvió Fortis Bank v Indian Overseas Bank \(Court of Appeal de Inglaterra\)$/g,
    " — so held Fortis Bank v Indian Overseas Bank (English Court of Appeal)",
  ],
  /* DOCDEX 318: el certificado de algo que ocurre en destino */
  [/: acredita algo que ocurre en destino$/g, ": certifies something that happens at destination"],
  [
    /\bacredita algo que ocurre donde llega la mercadería y está fechado el día del embarque o antes: el laudo DOCDEX 318 lo tomó por discrepancia del 14 \(d\) porque /g,
    "it certifies something that happens where the goods arrive and is dated on or before the date of shipment: DOCDEX Decision 318 took this to be a discrepancy under article 14 (d) because ",
  ],
  [
    /\. Verificar a mano, y mirar si hubo embarques anteriores que lo expliquen$/g,
    ". Check by hand, and look for earlier shipments that would explain it",
  ],
  /* R 638 / TA 629: el lugar de carga de un multimodal */
  [
    /\bes un documento multimodal, así que ese casillero es el puerto del tramo oceánico y el lugar que nombra el crédito puede estar en el casillero de lugar de recepción, que no se leyó en este papel: la Opinión R 638 \/ TA 629 declara inválido el rechazo por esto\. Verificar en el papel el lugar de recepción\b/g,
    "this is a multimodal transport document, so that box shows the port of loading of the ocean leg and the place named in the credit may appear in the place of receipt box, which was not read on this document: ICC Opinion R 638 / TA 629 holds a refusal on this ground to be invalid. Check the place of receipt on the document itself",
  ],
  /* y el espejo del destino, que trajo la Opinión R 355 */
  [
    /\bes un documento multimodal, así que ese casillero es el puerto de descarga del tramo oceánico y el lugar que nombra el crédito puede estar en el casillero de lugar de entrega o destino final, que el motor no lee: el inciso dice que el destino final del crédito \*\*puede ser distinto\*\* del puerto de descarga, y la Opinión R 355 declara que no hay discrepancia\. Verificar en el papel el lugar de entrega\b/g,
    "this is a multimodal transport document, so that box shows the port of discharge of the ocean leg and the place named in the credit may appear in the place of delivery or final destination box, which the engine does not read: the sub-article states that the final destination stipulated in the credit **may be different** from the port of discharge, and ICC Opinion R 355 holds that there is no discrepancy. Check the place of delivery on the document itself",
  ],
  /*
   * La anotación de a bordo a la que no se le pudo leer la fecha, que no es lo mismo que no tenerla.
   *
   * Lo encontró el corpus de inglés del banco de pruebas con el laudo DOCDEX 259, cuyo conocimiento
   * está fechado «7 LUG. 2005» —julio en italiano, que el motor no lee—. Es la **cuarta** vez que una
   * plantilla queda sin traducir porque ningún caso la disparaba: el control de literales saltea todo
   * lo que lleva `${`, a propósito, y la compensación son los escenarios armados.
   *
   * Va **antes** de la entrada de R 641 / TA 650rev porque esa es más larga y empieza igual.
   */
  [/\bno se le leyó una fecha\b/g, "no date could be read from it"],
  /* R 641 / TA 650rev: la anotación sin fecha */
  [
    /\bno se le leyó una fecha: la Opinión R 641 \/ TA 650rev pide la anotación fechada cuando el crédito la pide, salvo que la leyenda venga preimpresa, y entonces rige la fecha de emisión\. Verificar en el papel si está preimpresa o agregada\b/g,
    "no date could be read from it: ICC Opinion R 641 / TA 650rev requires a dated on board notation when the credit so requests, unless the wording is pre-printed, in which case the date of issuance governs. Check on the document itself whether it is pre-printed or added",
  ],
  /* R 461: el permiso del multimodal no quita el «on board». Va antes que la frase que la precede, y a
     mano: sale de una plantilla y el control de cobertura las saltea. */
  [
    /Que el crédito admita el documento multimodal no quita esa exigencia: la línea del 46A no nombra un documento marítimo al que el «on board» pueda pertenecer\. Opinión R 461 de la ICC —cambió el tipo de documento, no lo que el documento tiene que decir—, a diferencia de R 638 \/ TA 629, donde la línea pedía un conocimiento marítimo/g,
    "That the credit allows a multimodal transport document does not remove that requirement: the 46A line does not name a marine document to which the «on board» wording could belong. ICC Opinion R 461 —the type of document was changed, not what the document must state—, unlike R 638 / TA 629, where the line called for a marine bill of lading",
  ],
  [
    /\bel artículo 19 admite que conste tomada a cargo, pero este crédito pidió a bordo\b/g,
    "article 19 allows the goods to be shown as taken in charge, but this credit required them on board",
  ],
  [/\by nombra al buque\b/g, "and names the vessel"],
  /* el orden importa: «al buque» de arriba es más específico que estos dos */
  [/\ben vez del buque\b/g, "instead of the vessel"],
  [/\by nombra\b/g, "and names"],
  [
    /\bverificar si es el buque que salió del puerto de carga o uno de pre-acarreo — la Opinión R 350 dice que nombrar el de pre-acarreo es discrepancia y la TA 743rev que no lo es cuando la anotación da cuenta del oceánico\b/g,
    "check whether this is the vessel that left the port of loading or a pre-carriage one — ICC Opinion R 350 holds that naming the pre-carriage vessel is a discrepancy, and TA 743rev that it is not where the notation accounts for the ocean vessel",
  ],
  /* UCP 600 30b — el crédito pide una cantidad y la factura no declara ninguna */
  [/\bel crédito pide\b/g, "the credit requires"],
  /*
   * UCP 600 30a — el crédito enumera cantidades y la tolerancia va por ítem.
   *
   * Va a mano y no por un escenario de `ingles.test.ts` porque ningún crédito de los escenarios
   * enumera ítems, y `ingles-cobertura` saltea los literales con `${`. O sea que esta rama queda sin
   * red por los dos lados a la vez, que es el caso que CLAUDE.md anota como el más fácil de perder.
   */
  [/\by el crédito enumera\b/g, "and the credit lists"],
  [/\bcantidades \(/g, "quantities ("],
  [
    /\bla tolerancia se aplica a cada una y no a la suma \(Opinión R 688 \/ TA 619\), así que hay que verificar ítem por ítem\b/g,
    "the tolerance applies to each one and not to their sum (ICC Opinion R 688 / TA 619), so each item has to be checked separately",
  ],
  [
    /\by la factura no declara una cantidad total: verificar a mano\. La ausencia de un total no es discrepancia por sí misma \(Opinión TA 962rev\), pero sin él no hay con qué comparar\b/g,
    "and the invoice states no total quantity: check by hand. The absence of a total is not in itself a discrepancy (ICC Opinion TA 962rev), but without it there is nothing to compare against",
  ],
  [
    /^no se leyó el bloque de firma en el documento: verificar a mano$/g,
    "the signature block was not read on the document: check by hand",
  ],
  [/^el transportista$/g, "the carrier"],
  [/^el capitán$/g, "the master"],
  [/^el armador$/g, "the owner"],
  [/^el fletador$/g, "the charterer"],
  [/^el servicio de courier$/g, "the courier service"],
  [/\bel transportista\b/g, "the carrier"],
  [/\bel capitán\b/g, "the master"],
  [/\bel armador\b/g, "the owner"],
  [/\bel fletador\b/g, "the charterer"],
  [/\bel servicio de courier\b/g, "the courier service"],
  [/^firma /g, "signed by "],
  [
    / y no se reconoció una capacidad: verificar a mano que firme /g,
    " and no capacity was recognised: check by hand that it is signed by ",
  ],
  [/, o un agente nombrado por cuenta de alguno de ellos$/g, ", or a named agent on behalf of any of them"],
  /* Opinión TA 890: firma uno por cuenta de otro y no dice en calidad de qué. Va en pedazos entre las citas. */
  [/ firma por cuenta de (?=\u0000)/g, " signs on behalf of "],
  [/, a quien nombra como /g, ", which it names as "],
  [/, y no dice con qué capacidad firma — /g, ", and does not state the capacity in which it signs — "],
  [
    / no quita la exigencia de indicar que actúa como agente \(Opinión TA 890 de la ICC, que da por correcta la forma /g,
    " does not remove the requirement to indicate that it is acting as an agent (ICC Opinion TA 890, which gives as correct the form ",
  ],
  /* Opinión R 354: el bloque que declara dos capacidades a la vez */
  [
    / y declara más de una capacidad a la vez: la Opinión R 354 dice que el agente tendría que haber tachado una y que así no se sabe en cuál firma — verificar en el papel si una está tachada$/g,
    " and states more than one capacity at once: Opinion R 354 says the agent should have deleted one of them, and that as it stands the capacity in which it signs is unclear — check the paper for a deletion",
  ],
  /*
   * **Y la séptima plantilla descubierta, que ningún caso disparaba.** `ucp-19a-ii` avisa cuando no se
   * leyó la constancia de despacho, toma a cargo o embarque de un multimodal, y hasta el caso de la
   * Opinión R 354 ningún expediente del banco llegaba a esa rama.
   */
  [
    /^no se leyó esa constancia en el documento: verificar a mano$/g,
    "that notation was not read on the document: check by hand",
  ],
  [/ por medio de un agente nombrado, que el artículo admite: /g, " through a named agent, which the article allows: "],
  [/ y este documento solo lo puede firmar /g, " and this document may only be signed by "],
  [
    /, o sea (.+) — pero no se pudo determinar la clase del documento, y qué capacidad se admite depende del artículo que corresponda$/g,
    ", that is $1 — but the class of the document could not be determined, and which capacity is allowed depends on the applicable article",
  ],
  [/ por medio de un agente$/g, " through an agent"],
  [/^conocimiento de embarque marítimo: /g, "marine bill of lading: "],
  [/^documento de transporte multimodal: /g, "multimodal transport document: "],
  [/^sea waybill no negociable: /g, "non-negotiable sea waybill: "],
  [/^conocimiento sujeto a contrato de fletamento: /g, "bill of lading subject to a charter party: "],
  [/^documento de transporte aéreo: /g, "air transport document: "],
  [
    /^documento de transporte por carretera, ferrocarril o vía navegable: /g,
    "road, rail or inland waterway transport document: ",
  ],
  [/^recibo de courier o de correo: /g, "courier or post receipt: "],
  [/nombra un buque, /g, "it names a vessel, "],
  [/se titula /g, "it is headed "],
  [/el documento dice /g, "the document states "],
  [/el número (.*) tiene la forma de un air waybill/g, "the number $1 has the shape of an air waybill"],
  [/los lugares son aeropuertos: /g, "the places are airports: "],
  [/los lugares son puertos: /g, "the places are ports: "],
  [
    /^no se pudo determinar de qué clase es: no se leyó cómo se titula, ni un buque, ni los lugares\. Se examinó con el artículo 20, el del conocimiento marítimo: si el documento es aéreo, terrestre o multimodal, este examen no corresponde\.$/g,
    "the class of document could not be determined: neither its heading, nor a vessel, nor the places were read. It was examined under article 20, that of the marine bill of lading: if the document is an air, road or multimodal one, this examination does not apply.",
  ],
  [
    /^El crédito pide un conocimiento sujeto a fletamento y el presentado lo es$/g,
    "The credit calls for a charter party bill of lading and the one presented is such",
  ],
  [/^el 46A lo exige y el documento dice /g, "field 46A calls for it and the document states "],
  /* R 420: el fletamento que el crédito admite en el 47A */
  [
    /^El crédito admite un conocimiento sujeto a fletamento y el presentado lo es$/g,
    "The credit allows a charter party bill of lading and the one presented is one",
  ],
  [/^el 47A lo admite y el documento dice /g, "field 47A allows it and the document states "],
  // ── el crédito contra el contrato de venta (`contrato.ts`) ──
  [/^Documento no pactado$/g, "Document not agreed"],
  [/^no está en el contrato$/g, "not in the contract"],
  [
    /^Hay que conseguirlo igual: sin ese documento la presentación queda incompleta\.$/g,
    "It has to be obtained anyway: without it the presentation is incomplete.",
  ],
  [/^Plazo de presentación$/g, "Period for presentation"],
  [/^(\d+) días$/g, "$1 days"],
  [
    /^(\d+) días menos para juntar los documentos y presentarlos\.$/g,
    "$1 days less to gather the documents and present them.",
  ],
  [/^(\d+) días más que lo pactado\.$/g, "$1 days more than agreed."],
  [/^Último embarque$/g, "Latest shipment"],
  [
    /^El crédito cierra el embarque antes de lo pactado: hay que adelantar la carga\.$/g,
    "The credit closes shipment earlier than agreed: loading has to be brought forward.",
  ],
  [
    /^El crédito da más tiempo para embarcar que el contrato\.$/g,
    "The credit allows more time to ship than the contract.",
  ],
  [/^Monto$/g, "Amount"],
  [
    /^El crédito abre por ([\d.,]+) menos de lo pactado: eso no se cobra contra este crédito\.$/g,
    "The credit is opened for $1 less than agreed: that amount is not collected under this credit.",
  ],
  [/^El crédito abre por ([\d.,]+) más de lo pactado\.$/g, "The credit is opened for $1 more than agreed."],
  [/^Moneda$/g, "Currency"],
  [
    /^Se cobra en una moneda distinta de la pactada: el riesgo de cambio cambia de manos\.$/g,
    "Payment comes in a currency other than the one agreed: the exchange risk changes hands.",
  ],
  [/^Tolerancia$/g, "Tolerance"],
  [
    /^Menos margen que el pactado: un embarque que el contrato admitía puede quedar fuera del crédito\.$/g,
    "Less margin than agreed: a shipment the contract allowed may fall outside the credit.",
  ],
  [/^Más margen que el pactado\.$/g, "More margin than agreed."],
  [/^Embarques parciales$/g, "Partial shipments"],
  [/^permitidos$/g, "allowed"],
  [/^no permitidos$/g, "not allowed"],
  [
    /^Todo tiene que salir en un solo embarque, contra lo pactado\.$/g,
    "Everything has to go in a single shipment, against what was agreed.",
  ],
  [
    /^El crédito admite partir el embarque aunque el contrato no lo previera\.$/g,
    "The credit allows splitting the shipment even though the contract did not provide for it.",
  ],
  [/^Puerto de embarque$/g, "Port of loading"],
  [/^Puerto de destino$/g, "Port of discharge"],
  [
    /^No coincide con lo pactado: confirmarlo antes de reservar la bodega\.$/g,
    "It does not match what was agreed: confirm it before booking the space.",
  ],
  [
    /^Los documentos de un mismo embarque no pueden contradecirse \(UCP 600 art\. 14d\): el banco lo marca como discrepancia\. Unificar la descripción de los bultos antes de presentar\.$/g,
    "Documents covering the same shipment must not conflict with one another (UCP 600 art. 14(d)): the bank raises this as a discrepancy. Align the description of the packages before presenting.",
  ],
  [
    /^La factura la emite el beneficiario y el BL\/packing el productor que embarca\. Que el embarcador no sea el beneficiario no es discrepancia: el artículo 14 \(k\) lo admite\. Lo que sí tiene que emitir el beneficiario es la factura \(18 a i\)\.$/g,
    "The invoice is issued by the beneficiary while the bill of lading and packing list are issued by the producer who ships. That the shipper is not the beneficiary is not a discrepancy: article 14 (k) admits it. What the beneficiary does have to issue is the invoice (18 a i).",
  ],
  [
    /^no se leyó un número de LC en el documento: verificar a mano$/g,
    "no credit number was read in the document: check by hand",
  ],
  [
    /^no se leyó si hay cláusula de mercadería defectuosa en el documento: verificar a mano$/g,
    "it could not be read whether the document bears a clause about defective goods: check by hand",
  ],
  [
    /^sin fecha real de BL en el seguimiento: la cuenta no arranca$/g,
    "no actual bill of lading date on file: the count cannot start",
  ],
  [
    /^La descripción de la mercadería en la factura se corresponde con la del crédito$/g,
    "The goods description in the invoice corresponds to the one in the credit",
  ],
  /* ISBP 821 C8 — la versión del término de entrega */
  [
    /^La factura indica la misma versión del término de entrega que el crédito$/g,
    "The invoice indicates the same version of the trade term as the credit",
  ],
  [
    /\bel crédito no fija versión y la factura agrega Incoterms\b/g,
    "the credit sets no version and the invoice adds Incoterms",
  ],
  [/\bel crédito no fija versión del término de entrega\b/g, "the credit sets no version for the trade term"],
  [/\bel crédito dice Incoterms\b/g, "the credit says Incoterms"],
  /* va antes del «dice» genérico de más abajo, que dejaría «y la factura says» */
  [/\by la factura dice\b/g, "and the invoice says"],
  [/\by la factura, /g, "and the invoice, "],
  [/\by la factura no indica la versión\b/g, "and the invoice does not indicate the version"],
  [
    /\bsin indicar la versión: verificar si el crédito la exige repetida\b/g,
    "without indicating the version: check whether the credit requires it repeated",
  ],
  [/\bambos indican Incoterms\b/g, "both indicate Incoterms"],
  [
    /^Se presenta el juego completo de originales, no una copia$/g,
    "The full set of originals is presented, not a copy",
  ],
  [
    /^cláusula de opción del transportista, admitida por el artículo:/g,
    "carrier's option clause, permitted by the article:",
  ],
  /*
   * **La otra rama de la misma regla, que ningún caso disparaba (Opinión R 358).**
   *
   * El conocimiento del expediente de referencia trae el **permiso general** —«the Carrier may carry the
   * goods on deck»— que es la rama de arriba y estaba traducida; la que **declara** la carga en cubierta
   * no aparecía en ningún escenario armado. Es la sexta vez que una plantilla queda descubierta por el
   * límite del control de literales, y la compensación sigue siendo la misma: se cubre el día que alguien
   * le escribe el caso.
   */
  /*
   * Las dos ramas del 26 (a) van **de la más específica a la más general**, porque la segunda es prefijo
   * de las otras dos: con la corta primero, «…cubierta y el crédito lo admite» quedaría traducido a
   * medias. La entrada va partida alrededor de la cita del papel, que `textoEnIngles` protege.
   */
  [
    /^el documento declara la carga sobre cubierta y el crédito lo admite, así que el artículo no la prohíbe: /g,
    "the document states that the goods are loaded on deck and the credit allows it, so the article does not prohibit it: ",
  ],
  [
    / \(Opinión R 478: «Where a credit allows the goods to be shipped on deck, banks will accept any notation to that effect»\)$/g,
    " (ICC Opinion R 478: «Where a credit allows the goods to be shipped on deck, banks will accept any notation to that effect»)",
  ],
  [
    /^el documento declara la carga sobre cubierta y el crédito no lo admite: /g,
    "the document states that the goods are loaded on deck and the credit does not allow it: ",
  ],
  [/^el documento declara la carga sobre cubierta:/g, "the document states that the goods are loaded on deck:"],
  [/^cláusula leída:/g, "clause read:"],

  // ── los nombres de los documentos, que el motor escribe en mayúsculas como clave ──
  [/\bFACTURA\b(?=:)/g, "INVOICE"],
  [/\bPACKING\b(?=:)/g, "PACKING LIST"],
  [/\(FACTURA\)/g, "(INVOICE)"],
  [/\(PACKING\)/g, "(PACKING LIST)"],
  [/\(BL\)/g, "(B/L)"],

  // ── plantillas de regla ──
  [
    /^El documento de transporte va consignado a quien el crédito nombra \(/g,
    "The transport document is consigned to the party the credit names (",
  ],
  [/^el crédito lo consigna a /g, "the credit consigns it to "],
  [
    / y no se leyó ese nombre en el crédito: verificar a mano$/g,
    " and that name was not read in the credit: check by hand",
  ],
  [/^el documento dice /g, "the document states "],
  [/ · el crédito pide /g, " · the credit requires "],
  [/\bcita el número de la LC\b/g, "quotes the credit number"],
  [/\bel número de LC que cita es el del crédito\b/g, "the credit number it quotes is this credit's"],
  /*
   * La cola del aviso del número del crédito va **aparte del prefijo**, por lo que ya costó una vez.
   *
   * Un patrón anclado solo cubre al llamador que lo inspiró: la misma frase la dicen dos reglas —la de los
   * documentos de la matriz y la de los certificados— con prefijos distintos, así que la parte del laudo
   * DOCDEX 329 se traduce por su cuenta.
   */
  [
    /\. Si el papel de verdad no lo trae, su ausencia \*\*no es motivo de rechazo aunque el crédito lo pida\*\* \(laudo DOCDEX 329, unánime, sobre las Opiniones R289, R578, R635 y TA\.774: el número está para rastrear documentos que se extravíen\), salvo que lo exija una regulación nacional o aduanera; y acá el crédito no lo pide/g,
    ". If the document genuinely does not bear it, its absence **is not grounds for refusal even where the credit requires it** (DOCDEX Decision 329, unanimous, on ICC Opinions R289, R578, R635 and TA.774: the number is there to trace documents should they go astray), unless a national or customs regulation requires it; and here the credit does not require it",
  ],
  [
    /\. Si el papel de verdad no lo trae, su ausencia \*\*no es motivo de rechazo aunque el crédito lo pida\*\* \(laudo DOCDEX 329, unánime, sobre las Opiniones R289, R578, R635 y TA\.774: el número está para rastrear documentos que se extravíen\), salvo que lo exija una regulación nacional o aduanera/g,
    ". If the document genuinely does not bear it, its absence **is not grounds for refusal even where the credit requires it** (DOCDEX Decision 329, unanimous, on ICC Opinions R289, R578, R635 and TA.774: the number is there to trace documents should they go astray), unless a national or customs regulation requires it",
  ],
  [
    /\. Si el papel de verdad no lo trae, su ausencia \*\*no es motivo de rechazo aunque el crédito lo pida\*\* \(laudo DOCDEX 329, unánime\), salvo que lo exija una regulación nacional o aduanera/g,
    ". If the document genuinely does not bear it, its absence **is not grounds for refusal even where the credit requires it** (DOCDEX Decision 329, unanimous), unless a national or customs regulation requires it",
  ],
  [
    /^el crédito lo pide en el campo (47A|46A) y no se leyó en el documento: verificar a mano/g,
    "the credit requires it in field $1 and none was read on the document: check by hand",
  ],
  [
    /^no se leyó un número de LC en el documento: verificar a mano/g,
    "no credit number was read on the document: check by hand",
  ],
  [
    / — eso es la zona que nombra el crédito y no un puerto: el documento tiene que indicar el puerto real de carga, que es lo que exige el inciso \(a\) \(iii\) y lo que el laudo DOCDEX 361 declara discrepancia válida \(ISBP 745 G5 \(g\)\)$/g,
    " — that is the area the credit names, not a port: the document must indicate the actual port of loading, which is what sub-article (a) (iii) requires and what DOCDEX Decision 361 holds to be a valid discrepancy (ISBP 745 G5 (g))",
  ],
  [
    /^Una condición dice que el pago se hace SOLO contra algunos documentos, y el crédito exige otros además: no se sabe qué hay que presentar para cobrar$/g,
    "A condition says payment is made ONLY against certain documents while the credit requires others as well: what must be presented to be paid is unclear",
  ],
  [
    /^decir en un solo lugar contra qué documentos se paga cada tramo: el riesgo de una instrucción ambigua lo lleva el emisor, y el panel hizo pagar contra la lista más corta$/g,
    "state in one place which documents each tranche is paid against: the risk of an ambiguous instruction falls on the issuing bank, and the panel made it pay against the shorter list",
  ],
  /*
   * El endoso imposible del laudo DOCDEX 288, en dos entradas.
   *
   * El texto lleva el nombre que el crédito puso, así que va partido en prefijo y cola: un patrón
   * anclado a una sola de las dos mitades dejaría la otra sin traducir, que es el defecto que ya costó
   * tres veces acá.
   */
  [
    /\bEl crédito pide el documento de transporte a nombre de\b/g,
    "the credit requires the transport document to be made out to",
  ],
  [
    /\by además endosado en blanco, y así solo lo puede endosar esa parte: el beneficiario no tiene cómo cumplirlo\b/g,
    "and blank endorsed as well, and made out that way only that party can endorse it: the beneficiary has no way to comply",
  ],
  /*
   * El conocimiento «TO ORDER» bajo un crédito que pide el **endoso** a la orden de alguien.
   *
   * Partido en cola y prefijo porque el texto lleva el nombre de la parte en el medio: un patrón
   * anclado a una sola mitad deja la otra sin traducir, que es el defecto que ya costó cuatro veces.
   */
  [
    /, que es lo que permite endosarlo: el endoso se examina aparte$/g,
    ", which is what makes it endorsable: the endorsement is examined separately",
  ],
  /* `46A+n-ejemplares`: cuántos originales y copias llegaron (laudo DOCDEX 250). */
  [
    /^Se presentó la cantidad de originales y copias que el crédito pide$/g,
    "The number of originals and copies the credit requires was presented",
  ],
  [/^presentados — originales: /g, "presented — originals: "],
  [/ · pedidos — originales: todo el juego, copias: /g, " · required — originals: the full set, copies: "],
  [/ · pedidos — originales: /g, " · required — originals: "],
  [/, copias: /g, ", copies: "],
  [/\bsin cargar\b/g, "not entered"],
  [/\bilegible\b/g, "not a number"],
  [/ \((\d+) por el 47A\)/g, " ($1 under field 47A)"],
  [
    /: una de las cifras cargadas no es un número, verificar a mano$/g,
    ": one of the figures entered is not a number, check by hand",
  ],
  [
    /: el crédito pide el juego completo del documento de seguro, que no tiene que declarar cuántos originales se emitieron — si no lo dice, los presentados son el juego completo \(Opinión R 841 de la ICC\); verificar a mano que el papel no declare más$/g,
    ": the credit requires the full set of the insurance document, which need not state how many originals were issued — if it does not, those presented are the full set (ICC Opinion R 841); check by hand that the document does not state more",
  ],
  [
    /: el crédito pide el juego completo y no se leyó cuántos originales se emitieron, verificar a mano$/g,
    ": the credit requires the full set and the number of originals issued was not read, check by hand",
  ],
  [
    /: la cantidad exigida de originales y copias tiene que presentarse, y completarla después no lo subsana \(ISBP 645 párrafo 71, laudo DOCDEX 250\)$/g,
    ": the required number of originals and copies must be presented, and supplying the rest later does not cure it (ISBP 645 paragraph 71, DOCDEX Decision 250)",
  ],
  [
    /: falta cargar una de las dos cifras y con la otra sola no alcanza, verificar a mano$/g,
    ": one of the two figures has not been entered and the other alone is not enough, check by hand",
  ],
  /* `ucp-14j-*`: la dirección del ordenante en el consignatario o el notify (Opinión R 733). */
  [
    /^La dirección del ordenante en el consignatario es la del crédito$/g,
    "The applicant's address in the consignee details is the one stated in the credit",
  ],
  [
    /^La dirección del ordenante en el notify es la del crédito$/g,
    "The applicant's address in the notify party details is the one stated in the credit",
  ],
  [/^el documento da /g, "the document gives "],
  [/ · el crédito da /g, " · the credit gives "],
  [
    /: la dirección se leyó con poca confianza, verificar a mano$/g,
    ": the address was read with low confidence, check by hand",
  ],
  [
    /: es otra ubicación, y cuando la dirección del ordenante aparece en este casillero tiene que ser la del crédito \(Opinión R 733\)$/g,
    ": it is a different location, and when the applicant's address appears in these details it must be as stated in the credit (Opinion R 733)",
  ],
  [
    /: no coinciden y el motor no puede decir si es otra ubicación o la misma escrita de otra forma\. No tiene que ser idéntica, solo no dar otra ubicación \(Opinión R 733\): verificar a mano$/g,
    ": they do not match and the engine cannot tell whether it is a different location or the same one written differently. It need not be exactly the same, merely not give a different location (Opinion R 733): check by hand",
  ],
  /*
   * `bl-endoso`: el endoso que el crédito pide, leído del campo `endoso` (25-nov-2026).
   *
   * Cada evidencia lleva una o dos citas en el medio —el texto del endoso y el nombre de quien
   * endosa—, así que va partida en prefijo, medio y cola: `textoEnIngles` saca las citas y deja
   * huecos, y un patrón que cruce un hueco no coincide nunca.
   */
  [
    /^El documento de transporte lleva el endoso en blanco que el crédito pide$/g,
    "The transport document bears the blank endorsement the credit requires",
  ],
  [
    /^El documento de transporte va endosado a la orden de quien el crédito nombra \(/g,
    "The transport document is endorsed to the order of the party the credit names (",
  ],
  [
    /^El documento de transporte va endosado a la orden del banco emisor/g,
    "The transport document is endorsed to the order of the issuing bank",
  ],
  [
    /^no se leyó ningún endoso: suele ir al dorso del documento, así que hay que cargar esa hoja o verificarlo en el papel\. Un campo vacío no dice que el endoso falte$/g,
    "no endorsement was read: it is usually on the reverse of the document, so that page must be loaded or the endorsement checked on the document itself. An empty field does not mean the endorsement is missing",
  ],
  [/^el endoso dice /g, "the endorsement reads "],
  [
    /^El documento de transporte va endosado como el crédito pide$/g,
    "The transport document is endorsed as the credit requires",
  ],
  [
    /^quien examinó indicó que el documento no lleva endoso, y el crédito lo pide endosado: la falta del endoso es discrepancia \(Opinión TA 814rev4\)$/g,
    "the examiner stated that the document bears no endorsement, and the credit requires it endorsed: a missing endorsement is a discrepancy (Opinion TA 814rev4)",
  ],
  [
    /^quien examinó indicó que el documento no lleva endoso, y va a la orden de /g,
    "the examiner stated that the document bears no endorsement, and it is made out to the order of ",
  ],
  [
    /, que es la única parte que puede endosarlo: el beneficiario no tiene cómo cumplirlo, así que se verifica en vez de rechazarse \(laudo DOCDEX 288\)$/g,
    ", the only party that can endorse it: the beneficiary has no way to comply, so it is checked instead of refused (DOCDEX Decision 288)",
  ],
  [
    / y el crédito lo pide a la orden del banco emisor, que no se leyó: verificar a mano$/g,
    " and the credit requires it to the order of the issuing bank, which was not read: check by hand",
  ],
  [/ y el crédito lo pide a la orden de /g, " and the credit requires it to the order of "],
  [
    /\buna palabra de menos en un endoso no es discrepancia \(laudo DOCDEX 363\), así que se verifica en el papel en vez de rechazarse$/g,
    "a word missing from an endorsement is not a discrepancy (DOCDEX Decision 363), so it is checked on the document itself instead of refused",
  ],
  [
    /, que nombra a favor de quién se endosa, y el crédito lo pide en blanco: verificar en el papel$/g,
    ", which names the party it is endorsed to, and the credit requires it in blank: check on the document itself",
  ],
  [
    / y no se leyó quién embarca, que es quien tiene que endosarlo: verificar a mano$/g,
    " and the shipper, who is the party that has to endorse it, was not read: check by hand",
  ],
  [/, sin nombrar a favor de quién, y lo endosa /g, ", naming no endorsee, and it is endorsed by "],
  [/ y no se reconoce en él a /g, " and it does not show "],
  [
    /, que es quien tiene que endosarlo \(Opinión TA 814rev4\)(?=:)/g,
    ", the party that has to endorse it (Opinion TA 814rev4)",
  ],
  /* El importe que el 47A deja fluctuar sin enmienda (KEB v SCB y laudo DOCDEX 281). */
  [
    /^El crédito deja fluctuar su importe con el precio y sin enmienda, así que el 32B y el 39A dejan de ser el techo del giro$/g,
    "the credit lets its amount fluctuate with the price and without an amendment, so fields 32B and 39A are no longer the ceiling of a drawing",
  ],
  [
    /^está bien dicho y conviene saberlo: el panel del laudo DOCDEX 281 la llama «automatic and unlimited» y obligó al emisor a pagar los USD 412\.488,20 que había retenido, y en Korea Exchange Bank v SCB el rechazo por «Amount Overdrawn» se declaró inválido\. Lo que no se puede es dejar que el importe a girar lo fije una declaración del ordenante: si se quiere un techo, va escrito en el crédito$/g,
    "it is correctly worded and worth knowing: the DOCDEX 281 panel called it «automatic and unlimited» and ordered the issuing bank to pay the USD 412,488.20 it had withheld, and in Korea Exchange Bank v SCB a refusal for «Amount Overdrawn» was held invalid. What cannot be done is to let a statement from the applicant set the amount to be drawn: if a ceiling is wanted, it must be written into the credit",
  ],
  /*
   * El papel firmado «por» la persona que el crédito nombró (laudo DOCDEX 216).
   *
   * Partido en tres porque el texto lleva dos datos del papel en el medio: un patrón anclado a una
   * sola de las partes deja las otras sin traducir, que es el defecto que ya costó cuatro veces acá.
   */
  [
    /\blo firma otro «por» la persona que el crédito nombra: dice\b/g,
    "it is signed by someone else «for» the person the credit names: it says",
  ],
  [/\by el crédito lo pide firmado por\b/g, "and the credit requires it signed by"],
  [
    /\bquien firma «por» alguien no es ese alguien \(laudo DOCDEX 216 y Opinión 470\/TA\.122\)/g,
    "a person signing «for» someone is not that someone (DOCDEX Decision 216 and ICC Opinion 470/TA.122)",
  ],
  /* El 48 que fija el plazo hasta el vencimiento (Deutsche Bank v CIMB), que no es un 48 vacío. */
  [
    /^El crédito fija el plazo de presentación hasta su vencimiento, así que los 21 días del artículo 14 \(c\) no corren: el único límite es el 31D$/g,
    "the credit sets the presentation period as running until its expiry, so the 21 days of article 14 (c) do not apply: the only limit is field 31D",
  ],
  [
    /^está bien dicho y conviene saberlo: un banco que cuente veintiún días desde el embarque sobre este crédito produce una tardía que no existe, y es lo que costó USD 9\.959\.452,57 en Deutsche Bank v CIMB\. Si lo que se quiere es un plazo más corto, hay que escribirlo en días$/g,
    "it is correctly worded and worth knowing: a bank counting twenty-one days from shipment under this credit produces a late presentation that does not exist, which is what cost USD 9,959,452.57 in Deutsche Bank v CIMB. If a shorter period is wanted, it must be stated in days",
  ],
  /* El laudo DOCDEX 249: la cláusula que apaga la tolerancia al tipeo de la ISBP. */
  [
    /^El crédito prohíbe los errores de tipeo en algunos documentos, y eso apaga la tolerancia del párrafo A23 de la ISBP: una palabra mal escrita que no cambia el significado pasa a ser discrepancia$/g,
    "the credit prohibits typing errors in some documents, which switches off the tolerance of ISBP paragraph A23: a misspelled word that does not change the meaning becomes a discrepancy",
  ],
  [
    /^sacarla\. El panel del laudo DOCDEX 249 la hizo valer —«the Panel does not have the authority to detract from the terms and conditions of the credit»— y al mismo tiempo expresó su «strong disapproval» por «a specious attempt to prevent issuing banks from paying»: el emisor puede evitarlo negándose a cursar la enmienda, que es el único momento en que se arregla$/g,
    "remove it. The DOCDEX 249 panel enforced it — «the Panel does not have the authority to detract from the terms and conditions of the credit» — while expressing its «strong disapproval» of «a specious attempt to prevent issuing banks from paying»: the issuing bank can avoid this by refusing to pass the amendment on, which is the only moment at which it can be fixed",
  ],
  [
    /^pedirlo a la orden del embarcador y endosado en blanco, o a la orden de esa parte sin exigir endoso: el panel del laudo DOCDEX 288 llamó a esto una irregularidad encapsulada y obligó al emisor a retirar el rechazo y pagar el crédito más la estadía$/g,
    "ask for it to the order of the shipper and blank endorsed, or to the order of that party without requiring an endorsement: the DOCDEX 288 panel called this an encapsulated irregularity and ordered the issuing bank to withdraw its refusal and pay the credit amount plus demurrage",
  ],
  [
    /^no está en el paquete, y el crédito admite presentar otros documentos en lugar de éste: verificar que la alternativa esté presentada \(laudo DOCDEX 372\)/g,
    "not in the package, and the credit allows other documents to be presented in lieu of this one: check that the alternative was presented (DOCDEX Decision 372)",
  ],
  [
    /^El crédito está disponible por negociación con un banco y los giros van librados sobre ese mismo banco$/g,
    "The credit is available by negotiation with a bank and the drafts are drawn on that same bank",
  ],
  [
    /^librar el giro sobre otro banco —el emisor, normalmente—: ni las UCP ni la práctica bancaria estándar dicen cómo se negocia un giro librado sobre el propio banco designado, y la ambigüedad la paga el beneficiario que la lea de otra manera$/g,
    "draw the draft on another bank — the issuing bank, normally: neither the UCP nor international standard banking practice says how a draft drawn on the nominated bank itself is negotiated, and the ambiguity is paid for by the beneficiary who reads it differently",
  ],
  [
    /^Examinar y remitir los documentos no obliga a este banco ni cuenta como honrar$/g,
    "Examining and forwarding the documents does not oblige this bank, nor does it count as honouring",
  ],
  [
    /^recibir, examinar y remitir no lo hace responsable de honrar ni negociar, y tampoco es honrar ni negociar; y revisar los papeles antes de la presentación formal —un pre-check— es un servicio fuera de las UCP, así que no crea obligación ni para el banco ni para el beneficiario$/g,
    "receipt, examination and forwarding do not make it liable to honour or negotiate, nor do they constitute honour or negotiation; and checking the documents before the formal presentation — a pre-check — is a service outside the UCP, so it creates no obligation for the bank or for the beneficiary",
  ],
  [
    /^Este banco puede elegir no avisar esta enmienda, y si la elige tiene que decírselo al banco del que la recibió$/g,
    "This bank may elect not to advise this amendment, and if it so elects it must tell the bank it received it from",
  ],
  [
    /^avisar una enmienda es una opción y no un deber: lo que el artículo obliga, si se elige no avisarla, es informarlo sin demora al banco del que vino —y a nadie más, tampoco al beneficiario—\. El artículo no fija un plazo para avisarla, así que la demora no es por sí sola un incumplimiento; lo que sí es un incumplimiento es quedarse callado con el banco que la mandó\. Y al avisarla, lo que este banco afirma es la autenticidad aparente: que la enmienda parece venir de quien dice venir y que el proceso de autenticación se completó$/g,
    "advising an amendment is an option, not a duty: what the article requires, if the bank elects not to advise it, is to inform the bank it came from without delay — and no one else, not even the beneficiary. The article sets no time limit for advising it, so delay alone is not a breach; what is a breach is staying silent with the bank that sent it. And in advising it, what this bank represents is apparent authenticity: that the amendment appears to originate from the sender and that any authentication process has been completed",
  ],
  [
    /^Lo que llegó pide cancelar el crédito, y un crédito no se cancela sin el acuerdo del beneficiario$/g,
    "What arrived asks to cancel the credit, and a credit cannot be cancelled without the beneficiary's agreement",
  ],
  [
    /^mientras el beneficiario no acepte, el crédito sigue vivo y una presentación conforme hay que honrarla: que el emisor diga que el beneficiario quiere cancelar no es que el beneficiario lo haya aceptado, y presentar documentos es rechazar la cancelación\. Cerrar el expediente ahora deja sin examinar una presentación que puede llegar en plazo — y devolverla con un mensaje que no es un aviso del artículo 16 \(c\) precluye al emisor$/g,
    "until the beneficiary agrees the credit is alive and a complying presentation must be honoured: the issuing bank saying that the beneficiary wishes to cancel is not the beneficiary having accepted it, and presenting documents is a rejection of the cancellation. Closing the file now leaves unexamined a presentation that may still arrive in time — and returning it with a message that is not an article 16 (c) notice precludes the issuing bank",
  ],
  [
    /^El documento de transporte no indica costos adicionales al flete, que el crédito no admite$/g,
    "The transport document does not indicate costs additional to the freight, which the credit does not accept",
  ],
  [
    /^El documento de transporte no indica costos adicionales al flete$/g,
    "The transport document does not indicate costs additional to the freight",
  ],
  [
    /, que es una de las palabras que el párrafo E27 \(b\) cuenta como indicación de costos adicionales al flete — pero si viene preimpresa es una condición de transporte y no se examina, que es lo que resolvió la Opinión TA 957rev: verificar en el papel si la marca es de este embarque$/g,
    ", which is one of the words paragraph E27 (b) counts as an indication of costs additional to the freight — but where it is pre-printed it is a condition of carriage and is not examined, which is what ICC Opinion TA 957rev held: check on the document whether the marking relates to this shipment",
  ],
  [
    /, que no es ninguna de las indicaciones del párrafo E27 \(b\)$/g,
    ", which is none of the indications in paragraph E27 (b)",
  ],
  [
    /^El crédito descuenta del pago una penalidad, así que el beneficiario puede cobrar de menos o no cobrar nada$/g,
    "The credit deducts a penalty from the payment, so the beneficiary may be paid less or nothing at all",
  ],
  [
    /^leerla antes de aceptar el crédito y, si no se acepta, pedir la enmienda: el panel del laudo DOCDEX 385 la hizo valer —no es una condición no documentaria cuando se engancha a un dato de un documento exigido, como la fecha de embarque— y resolvió que descontarla no necesita la aprobación del beneficiario\. En ese expediente el ordenante dispensó las discrepancias y el emisor igual no pagó nada$/g,
    "read it before accepting the credit and, if it is not acceptable, ask for an amendment: the panel in DOCDEX decision 385 gave it effect — it is not a non-documentary condition where it can be linked to data in a stipulated document, such as the date of shipment — and held that deducting it does not require the beneficiary's approval. In that case the applicant waived the discrepancies and the issuing bank still paid nothing",
  ],
  [
    /^El crédito deja deducir del cobro lo que el ordenante reclame, así que una presentación conforme puede no cobrarse entera$/g,
    "The credit allows whatever the applicant claims to be deducted from the proceeds, so a complying presentation may not be paid in full",
  ],
  [
    /^sacarla: el panel la llama «against the spirit of UCP 500» y aun así la hace valer, porque es un término del crédito\. Si el comprador necesita retener algo, va en el contrato y no acá — y si la cláusula se queda, tendría que decir al menos tope, plazo y en qué condiciones un reclamo vale$/g,
    "remove it: the panel calls it \u00abagainst the spirit of UCP 500\u00bb and still gives it effect, because it is a term of the credit. If the buyer needs to hold something back it belongs in the contract, not here — and if the clause stays, it should at least state a cap, a deadline and on what conditions a claim is valid",
  ],
  [
    /^Un documento del 46A lo presenta el propio ordenante, así que el beneficiario no puede completar la presentación$/g,
    "A document required in field 46A is presented by the applicant itself, so the beneficiary cannot complete the presentation",
  ],
  [
    /^sacarlo del crédito o pedirlo como documento que el beneficiario presenta: mientras falte, la obligación del emisor no nace, y el beneficiario no tiene cómo saberlo ni cómo subsanarlo$/g,
    "remove it from the credit or require it as a document the beneficiary presents: while it is missing the issuing bank's undertaking does not arise, and the beneficiary has no way of knowing it nor of curing it",
  ],
  [
    /^El crédito fija un calendario de embarques: transcribirlo al calendario de cuotas del crédito, porque una cuota no embarcada en su período deja el crédito sin disponibilidad para esa y las siguientes$/g,
    "The credit sets a shipment schedule: transcribe it into the credit's instalment calendar, because an instalment not shipped within its period leaves the credit unavailable for that and any subsequent instalment",
  ],
  [
    /^al transcribirlo, mirar si cada renglón es un período con inicio y fin o una fecha límite acumulada: «al menos 40 % antes del 31\.08» no exige nada entre el 31\.07 y el 31\.08, y tomarlo por un período inventa una discrepancia \(laudo DOCDEX 204\)$/g,
    "when transcribing it, check whether each line is a period with a start and an end or a cumulative deadline: \u00ab40 pct at least before 31.08\u00bb demands nothing between 31.07 and 31.08, and taking it for a period invents a discrepancy (DOCDEX Decision 204)",
  ],
  [
    /^el crédito no le pide a este documento que cite el número: su falta no es discrepancia$/g,
    "the credit does not require this document to state the number: its absence is not a discrepancy",
  ],
  [/ y el crédito es /g, " while the credit is "],
  /*
   * **El número que está pero es de otro expediente, que ningún caso disparaba.**
   *
   * Lo agarró el corpus de inglés del banco de pruebas con la Opinión R 426 —un standby cuya factura
   * impaga cita el número de otra operación, porque se emitió para el embarque meses antes—. Es la
   * quinta vez que una plantilla queda descubierta por el límite declarado del control de literales: una
   * regla que ningún caso dispara no aparece en ningún escenario armado.
   */
  [
    /: el documento pertenece a otro expediente o está mal tipeado/g,
    ": the document belongs to another file or is mistyped",
  ],
  [/\bfechado el día de la LC o después\b/g, "dated on or after the credit date"],
  [/^BL consignado\b/g, "B/L consigned"],
  [/^BL marcado\b/g, "B/L marked"],
  [/^BL notify: el ordenante \(applicant\)$/g, "B/L notify party: the applicant"],
  [/^BL: /g, "B/L: "],
  [/\bvalor FOB y flete por separado\b/g, "FOB value and freight shown separately"],
  [/\bdentro del monto de la LC\b/g, "within the credit amount"],
  [/\bemitida por el beneficiario\b/g, "issued by the beneficiary"],
  [/\bemitida a nombre del ordenante\b/g, "made out in the name of the applicant"],
  [/\ben la moneda del crédito\b/g, "in the currency of the credit"],
  /* 14 (e) sobre el seguro (Opinión R 363). A mano: las dos salen de una plantilla. */
  [
    /, con palabras que el crédito no trae y la factura sí: es la salvedad de la Opinión R 363 de la ICC/g,
    ", with words that the credit does not carry and the invoice does: this is the proviso in ICC Opinion R 363",
  ],
  [
    /, que no es la descripción del crédito ni una forma general de ella, y la factura no la describe así: la Opinión R 363 de la ICC lo da por motivo de rechazo, porque un banco no tiene que saber de mercaderías para decidir si las dos descripciones son compatibles\. Verificar en el papel/g,
    ", which is neither the description in the credit nor a general form of it, and the invoice does not describe the goods that way: ICC Opinion R 363 treats this as grounds for refusal, because a bank is not required to be an expert in goods to decide whether the two descriptions are compatible. Check on the document itself",
  ],
  [
    /\bla descripción de la mercadería no contradice al crédito\b/g,
    "the goods description does not conflict with the credit",
  ],
  [/^Tipo de bulto: /g, "Package type: "],
  [/^Exportador \/ shipper: /g, "Shipper: "],
  [/^Plazo de presentación$/g, "Presentation period"],
  [/^A bordo a más tardar el /g, "On board no later than "],
  [/^Puerto de carga el que indica el crédito\b/g, "Port of loading as stated in the credit"],
  [/^Puerto de descarga el que indica el crédito\b/g, "Port of discharge as stated in the credit"],
  [/^Anotación de a bordo con fecha de embarque$/g, "On board notation bearing the date of shipment"],
  [/^La mercadería no viaja declarada sobre cubierta$/g, "The goods are not declared as shipped on deck"],
  [/^Documento de transporte limpio$/g, "Clean transport document"],
  [/\bno está fechado después de la presentación\b/g, "not dated after the presentation"],
  [/^Factura comercial: /g, "Commercial invoice: "],
  [/^Packing list: /g, "Packing list: "],
  [/^Conocimiento de embarque: /g, "Bill of lading: "],
  [/^Documento de seguro: /g, "Insurance document: "],
  [/^Factura: /g, "Invoice: "],
  [/^Factura /g, "Invoice "],

  // ── plantillas de evidencia ──
  [/^Analizado\b/g, "Examined"],
  /* «Presentado (FUMIGATION CERTIFICATE.) · …»: el documento del 46A que está en el paquete y no tiene extracción propia. */
  [/^Presentado \(/g, "Presented ("],
  [/^No está en el paquete\b/g, "Not in the set"],
  [/\bsin cantidad indicada\b/g, "no number of copies stated"],
  /*
   * Los ejemplares del artículo 17 (e). La frase cambió con el caso R 338 —de «3 originales» a
   * «3 ejemplares: alcanza 1 original + 2 copias»— y acá quedó la entrada vieja, así que en inglés
   * salía mitad y mitad: «3 ejemplares: alcanza 1 original + 2 copies». Va antes que la de las
   * copias sueltas, que es la que se comía la última palabra.
   */
  [
    /\b(\d+) ejemplares: alcanza 1 original \+ 1 copia \(art\. 17 e\)/g,
    "$1 required: 1 original + 1 copy is enough (art. 17 e)",
  ],
  [
    /\b(\d+) ejemplares: alcanza 1 original \+ (\d+) copias \(art\. 17 e\)/g,
    "$1 required: 1 original + $2 copies are enough (art. 17 e)",
  ],
  [/\b(\d+) originales\b/g, "$1 originals"],
  [/\b(\d+) copias\b/g, "$1 copies"],
  /* El singular, que `ejemplaresDe` escribe cuando el crédito pide una sola: «1 original + 1 copia». */
  [/\b1 copia\b/g, "1 copy"],
  [/^documento /g, "document "],
  [/\bLC emitida\b/g, "credit issued"],
  [/^dice\b/g, "says"],
  [/\bdice\b/g, "says"],
  [/\bordenante\b/g, "applicant"],
  [/^flete desglosado:/g, "freight shown separately:"],
  [/^factura /g, "invoice "],
  [/\bfactura:/g, "invoice:"],
  [/\bfactura comercial\b/g, "commercial invoice"],
  [/^emisor\b/g, "issuer"],
  [/\bbeneficiario\b/g, "beneficiary"],
  // Sobre el texto original, no sobre el ya traducido: ningún patrón puede dar por hecho
  // que otro corrió antes, porque el orden lo decide la especificidad y no la escritura.
  [/^el documento dice\b/g, "the document says"],
  /* R 459: dos anotaciones de a bordo. Antes que «BL a bordo», y a mano: sale de una plantilla. */
  [
    /, fuera de plazo, pero la anotación de a bordo trae otra fecha que está dentro: si esa primera anotación es del puerto de carga que el crédito admite, es la fecha del embarque y la segunda es información adicional \(Opinión R 459 de la ICC\); si es un pre-acarreo desde otro lugar, manda la del buque oceánico \(Opinión R 350\)\. Verificar en el papel$/g,
    ", out of time, but the on board notation carries another date that is within it: if that first notation is from the port of loading the credit allows, it is the date of shipment and the second one is additional information (ICC Opinion R 459); if it is pre-carriage from elsewhere, the ocean vessel's date governs (Opinion R 350). Check on the document itself",
  ],
  /* R 765: el corredor de seguros. A mano: salen de una plantilla. */
  [
    /: un corredor que indica que actúa como agente o apoderado de una aseguradora, que es lo que el artículo admite \(Opinión R 765 de la ICC\)$/g,
    ": a broker indicating that it acts as agent or proxy for an insurance company, which is what the article allows (ICC Opinion R 765)",
  ],
  [
    /: es un corredor, y no se le leyó que actúe como agente o apoderado de una aseguradora nombrada\. Un seguro emitido o firmado por un corredor vale solo con esa indicación \(Opinión R 765 de la ICC\): verificarla en la firma del documento$/g,
    ": it is a broker, and no indication was read that it acts as agent or proxy for a named insurance company. An insurance document issued or signed by a broker is acceptable only with that indication (ICC Opinion R 765): check it in the signature on the document",
  ],
  /* R 572: preimpreso más anotación con fecha posterior al límite. También antes que «BL a bordo». */
  [
    /, dentro del plazo, pero la anotación de a bordo trae una fecha posterior al límite \(([\d/]+)\): si esa anotación es la del embarque en el puerto de carga, su fecha es la de embarque aunque el documento tenga otra —la de emisión de un «shipped on board» preimpreso— y el embarque es tardío \(UCP 600 20 a ii; Opinión R 572\)\. Que el documento muestre dos fechas no es motivo de rechazo\. Verificar cuál es$/g,
    ", within time, but the on board notation carries a date later than the latest shipment date ($1): if that notation is the one for shipment at the port of loading, its date is the date of shipment even though the document bears another one —the date of issuance of a pre-printed «shipped on board»— and shipment is late (UCP 600 20 a ii; Opinion R 572). That the document shows two dates is not a reason for refusal. Check which one it is",
  ],
  [/^BL a bordo\b/g, "B/L on board"],
  [/^originales emitidos:/g, "originals issued:"],
  [/\bel crédito nombra a\b/g, "the credit names"],
  [/\bcrédito 45A:/g, "credit field 45A:"],
  [/\bpresentación (\d)/g, "presentation $1"],

  // ── los giros parciales del artículo 31, que solo aparecen del segundo giro en adelante ──
  [
    /^El crédito prohíbe los giros parciales y ya hay una presentación anterior$/g,
    "The credit prohibits partial drawings and there is already an earlier presentation",
  ],
  /* R 650: la cantidad de embarques que el crédito fija */
  [/^El crédito fija la cantidad de embarques: (.+)$/g, "The credit fixes the number of shipments: $1"],
  [
    /^esta es la presentación número (\d+) y el crédito dice (.+): la cantidad de embarques puede estar fijada en cualquier parte del crédito, y un embarque de más es motivo de rechazo \(Opinión R 650 de la ICC\)\. Verificar que no sean juegos del mismo viaje, que el artículo 31 \(b\) no cuenta como embarques distintos$/g,
    "this is presentation number $1 and the credit says $2: the number of shipments may be fixed anywhere in the credit, and one shipment too many is a ground for refusal (ICC Opinion R 650). Check that these are not sets covering the same journey, which article 31 (b) does not count as separate shipments",
  ],
  [
    /^presentación número (\d+) de las (\d+) que el crédito admite$/g,
    "presentation number $1 of the $2 the credit allows",
  ],
  [/^Giro número (\d+) contra el mismo crédito$/g, "Drawing number $1 against the same credit"],
  [/^los parciales están permitidos por defecto$/g, "partial drawings are allowed by default"],
  [/^los parciales están permitidos /g, "partial drawings are allowed "],
  [/^ya se giró (.+) en (\d+) presentaciones$/g, "$1 has already been drawn in $2 presentations"],
  [/^ya se giró (.+) en (\d+) presentación$/g, "$1 has already been drawn in $2 presentation"],
  [
    /^Documentos propios con la dirección del beneficiario que dice la LC$/g,
    "The beneficiary's own documents show the address stated in the credit",
  ],

  // ── el saldo del crédito (presentaciones.ts) ──
  [/^El total girado no supera el crédito\b/g, "The total drawn does not exceed the credit"],
  [/\bgirados \+ /g, "drawn + "],
  [/\bde esta presentación = /g, "of this presentation = "],
  [/ · tope /g, " · cap "],

  // ── los plazos: estas reglas solo aparecen cuando una fecha pasó, así que se cubren con un
  //    escenario vencido y no con el del expediente al día ──
  [
    /^Presentar dentro de (\d+) días del BL y antes del vencimiento$/g,
    "Present within $1 days of the bill of lading date and before expiry",
  ],
  /* La misma regla sobre un juego que ya está en el escritorio: se mide contra el día que llegó. */
  [
    /^Presentada dentro de (\d+) días del BL y antes del vencimiento$/g,
    "Presented within $1 days of the bill of lading date and before expiry",
  ],
  [
    /^Presentada antes del vencimiento, corrido al primer día hábil /g,
    "Presented before expiry, rolled to the first banking day ",
  ],
  [/^Presentada antes del vencimiento /g, "Presented before expiry "],
  [/^presentada el /g, "presented on "],
  [/\bquedan (\d+) días\b/g, "$1 days left"],
  [/\bvenció hace (\d+) días\b/g, "expired $1 days ago"],
  [/\b(\d+) días después del vencimiento\b/g, "$1 days after expiry"],
  /* R 832 / R 572: la fecha de embarque cargada contra la de la anotación de a bordo */
  [
    /^Plazo de presentación: la fecha de embarque cargada no es la de la anotación de a bordo$/g,
    "Period for presentation: the date of shipment entered is not the one in the on board notation",
  ],
  [
    /^se cargó (\S+) como fecha de embarque → límite (\S+), y la anotación de a bordo del conocimiento dice (\S+) → límite (\S+): contada desde la anotación, la presentación está en plazo, y contada desde la fecha cargada no\. La fecha de la anotación de a bordo es la de embarque aunque el documento tenga otra de emisión \(UCP 600 20 a ii; Opiniones R 572 y R 832 de la ICC\)\. Verificar cuál corresponde$/g,
    "$1 was entered as the date of shipment → limit $2, and the on board notation on the bill of lading reads $3 → limit $4: counted from the notation the presentation is in time, and counted from the date entered it is not. The date of the on board notation is the date of shipment even where the document bears a different date of issuance (UCP 600 20 (a) (ii); ICC Opinions R 572 and R 832). Check which one applies",
  ],
  [
    /^se cargó (\S+) como fecha de embarque → límite (\S+), y la anotación de a bordo del conocimiento dice (\S+) → límite (\S+): contada desde la anotación, la presentación queda fuera de plazo, y contada desde la fecha cargada sí\. La fecha de la anotación de a bordo es la de embarque aunque el documento tenga otra de emisión \(UCP 600 20 a ii; Opiniones R 572 y R 832 de la ICC\)\. Verificar cuál corresponde$/g,
    "$1 was entered as the date of shipment → limit $2, and the on board notation on the bill of lading reads $3 → limit $4: counted from the notation the presentation is out of time, and counted from the date entered it is in time. The date of the on board notation is the date of shipment even where the document bears a different date of issuance (UCP 600 20 (a) (ii); ICC Opinions R 572 and R 832). Check which one applies",
  ],
  [/^BL (\S+) → límite /g, "B/L $1 → limit "],
  /*
   * **«· presentada 2/12/2026», que quedaba en castellano en la evidencia del plazo.** Las cuatro variantes con
   * fecha de recibida —la corriente, la del 48 hasta el vencimiento, la de Fortis y la del límite corrido—
   * terminan igual, y es la regla que más se ve: sale en todo examen de una presentación ya recibida. No lo
   * agarraba ningún control porque `quedaEspanol` no tenía la palabra. Lo encontró la recorrida de pantalla
   * del examen con documentos (2-dic-2026).
   */
  [/ · presentada (?=\d)/g, " · presented "],
  [/^BL (\S+) → (el campo 48 fija|field 48 stipulates) /g, "B/L $1 → $2 "],

  // ── los avisos de cómo se leyó una cifra (numeros.ts) ──
  // Sin ancla, porque el aviso llega con el documento adelante («INVOICE: Cantidad …»), y por
  // palabras y no por frase, porque para cuando esto corre la cita ya es un marcador y un patrón
  // que la incluyera no coincidiría.
  [/\bCantidad\b/g, "Quantity"],
  [/\bleída como\b/g, "read as"],
  [/^el número se lee de una sola forma$/g, "the figure can only be read one way"],
  [/\bdividido\b/g, "divided by"],
  [/\bda ([\d.,]+): la cantidad es\b/g, "gives $1: the quantity is"],
  [
    /\bse puede leer como ([\d.,]+) o como ([\d.,]+): verificar contra el documento\b/g,
    "can be read as $1 or as $2: check against the document",
  ],

  // ── las fechas que el motor embute en el texto: «30-abr-25» dentro de un aviso en inglés ──
  [/\b(\d{2})-ene-(\d{2})\b/g, "$1-Jan-20$2"],
  [/\b(\d{2})-feb-(\d{2})\b/g, "$1-Feb-20$2"],
  [/\b(\d{2})-mar-(\d{2})\b/g, "$1-Mar-20$2"],
  [/\b(\d{2})-abr-(\d{2})\b/g, "$1-Apr-20$2"],
  [/\b(\d{2})-may-(\d{2})\b/g, "$1-May-20$2"],
  [/\b(\d{2})-jun-(\d{2})\b/g, "$1-Jun-20$2"],
  [/\b(\d{2})-jul-(\d{2})\b/g, "$1-Jul-20$2"],
  [/\b(\d{2})-ago-(\d{2})\b/g, "$1-Aug-20$2"],
  [/\b(\d{2})-sep-(\d{2})\b/g, "$1-Sep-20$2"],
  [/\b(\d{2})-oct-(\d{2})\b/g, "$1-Oct-20$2"],
  [/\b(\d{2})-nov-(\d{2})\b/g, "$1-Nov-20$2"],
  [/\b(\d{2})-dic-(\d{2})\b/g, "$1-Dec-20$2"],

  // ── lo que queda a la persona ──
  [
    /^Que cada documento esté firmado, sellado o autenticado por quien corresponde$/g,
    "That each document is signed, stamped or authenticated by whoever must do so",
  ],
  [
    /^el motor lee el texto de la firma y el rol que declara, pero no puede juzgar si la firma es auténtica$/g,
    "the engine reads the text of the signature and the capacity it states, but cannot judge whether the signature is genuine",
  ],
  [
    /^Que los ejemplares presentados sean originales: firma, sello o papel membretado del emisor$/g,
    "That the copies presented are originals: signature, stamp or the issuer's letterhead",
  ],
  [
    /^un archivo escaneado no permite distinguir un original de una fotocopia$/g,
    "a scanned file does not allow an original to be told apart from a photocopy",
  ],
  [
    /^Contar los originales que el documento de seguro declara, y que estén presentados todos$/g,
    "Count the originals the insurance document states it was issued in, and that all of them were presented",
  ],
  [
    /^si el papel dice que se emitió en más de un original hay que presentarlos todos, aunque el crédito haya pedido menos; si no dice en cuántos se emitió no hay nada que exigirle, y los originales presentados se toman por todos los emitidos \(Opiniones R 359 y R 841 de la ICC\)$/g,
    "if the document states it was issued in more than one original, all of them must be presented, even where the credit asked for fewer; if it does not state how many were issued there is nothing to require of it, and the originals presented are taken to be all those issued (ICC Opinions R 359 and R 841)",
  ],
  [
    /^Que toda corrección del original muestre quién la hizo y esté autenticada: en un documento de transporte, por el transportista o su agente; en el de un tercero, por su emisor o por quien declare en qué calidad actúa por él\. Las de un documento del propio beneficiario no se autentican, salvo en la letra; y en una copia no negociable no hace falta ni firma ni autenticación$/g,
    "That every correction on an original shows who made it and is authenticated: on a transport document, by the carrier or its agent; on a third party's document, by its issuer or by whoever states the capacity in which it acts for the issuer. Corrections on a document issued by the beneficiary itself need not be authenticated, except on the draft; and on a non-negotiable copy neither signature nor authentication is required",
  ],
  [
    /^la marca de autenticación es física, y un sello o un chop de empresa vale como firma \(art\. 3\)\. El sello de flete pagado y la anotación de a bordo no son correcciones, y el banco no comprueba si quien corrigió por el emisor estaba autorizado \(Opinión R 533 de la ICC\)$/g,
    "the mark of authentication is physical, and a company stamp or chop counts as a signature (art. 3). A freight-paid stamp and an on board notation are not corrections, and the bank does not check whether whoever corrected on the issuer's behalf was authorised (ICC Opinion R 533)",
  ],
  [
    /^Que sellos, estampillas y anotaciones manuscritas se lean con claridad$/g,
    "That stamps, seals and handwritten notations can be read clearly",
  ],
  [
    /^lo ilegible para una persona también lo es para el modelo, y no se puede dar por bueno$/g,
    "what a person cannot read the model cannot read either, and it cannot be taken as good",
  ],
  [
    /^Contar los originales del documento de transporte que efectivamente se presentan$/g,
    "Count the originals of the transport document actually presented",
  ],
  [
    /^el documento declara cuántos se emitieron, pero cuántos llegaron se cuenta a mano$/g,
    "the document states how many were issued, but how many arrived is counted by hand",
  ],
  [
    /^Que cada certificado lo emita el organismo que el crédito nombra$/g,
    "That each certificate is issued by the body the credit names",
  ],
  [
    /^el nombre del emisor se lee, pero que esté habilitado para emitirlo no surge del papel$/g,
    "the issuer's name can be read, but whether it is entitled to issue it does not appear on the paper",
  ],
];

/**
 * Cuán específico es un patrón: primero las frases ancladas en los dos extremos, después las
 * ancladas en uno, al final las libres. A igual anclaje, gana el patrón más largo, que es el que
 * describe más texto.
 */
function especificidad([re]: [RegExp, string]): number {
  const f = re.source;
  const anclas = (f.startsWith("^") ? 2 : 0) + (f.endsWith("$") ? 2 : 0);
  return anclas * 10_000 + f.length;
}

/** Los mismos reemplazos, ordenados una sola vez al cargar el módulo. */
const POR_ESPECIFICIDAD = [...REEMPLAZOS].sort((a, b) => especificidad(b) - especificidad(a));

/** Las partes entre comillas, que son cita y quedan intactas. */
const CITA = /"[^"]*"/g;

const MESES_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_IN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Las cifras y las fechas, escritas como las escribe quien lee en inglés.
 *
 * El diccionario traducía las palabras y dejaba el formato de es-UY, así que un hallazgo decía
 * «the operative credit is for less: 100.000 → 90.000» y «31-dic-25». Un punto de miles donde el
 * lector espera un punto decimal no es una molestia de estilo: «54.150» se lee cincuenta y cuatro
 * con ciento cincuenta milésimas, y el número está en un papel que se cursa a otro banco.
 *
 * Se tocan tres cosas y nada más, porque cada una es inequívoca:
 *
 * - un número con **punto de miles** —«54.150,00»—, que en inglés no se escribe así nunca;
 * - una **coma decimal pegada a su unidad** —«61,1 %», «26,5 kg»—, donde la coma no puede ser una
 *   enumeración;
 * - el **mes abreviado en castellano** de una fecha, que no se confunde con otra cosa.
 *
 * Lo que queda afuera: un número suelto con coma, que podría ser una lista, y cualquier cosa dentro
 * de comillas, que es lo que el documento dice y reformatearlo sería cambiar la cita.
 */
export function cifrasEnIngles(texto: string): string {
  return (
    texto
      .replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b/g, (n) =>
        n
          .replace(/\./g, "\u0001")
          .replace(/,/g, ".")
          .replace(/\u0001/g, ","),
      )
      .replace(/\b(\d+),(\d+)(?=\s*(?:%|(?:pct|kg|kgs|mt|mts|tn|usd|eur|gbp)\b))/gi, "$1.$2")
      /* «USD 0,00 girados»: un importe sin miles lleva la moneda delante y la regla de arriba, que la busca
       detrás, no lo veía. Salía «USD 0,00 drawn + USD 8,800.00 of this presentation». */
      .replace(/\b([A-Z]{3}) (\d{1,3}),(\d{2})(?![\d.,])/g, "$1 $2.$3")
      .replace(/\b(\d{1,2})-([a-záéíóú]{3})-(\d{2,4})\b/gi, (todo, d: string, mes: string, a: string) => {
        const i = MESES_ES.indexOf(mes.toLowerCase());
        return i === -1 ? todo : `${d}-${MESES_IN[i]}-${a}`;
      })
  );
}

/**
 * Traduce un texto del motor dejando las citas como están.
 *
 * El procedimiento: se sacan las citas, se traduce el resto, se reponen. Así una cita que
 * contenga una palabra que el diccionario traduciría —«dice», por ejemplo, si el documento
 * estuviera en español— no se toca.
 */
export function textoEnIngles(texto: string): string {
  if (!texto) return texto;
  const citas: string[] = [];
  const conHuecos = texto.replace(CITA, (m) => {
    citas.push(m);
    return `\u0000${citas.length - 1}\u0000`;
  });

  let out = conHuecos;
  for (const [re, con] of POR_ESPECIFICIDAD) out = out.replace(re, con);
  out = cifrasEnIngles(out);

  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => citas[Number(i)] ?? "");
}

/**
 * Un hallazgo entero en inglés. El estado no se traduce: es una clave.
 *
 * La fuente sí, desde el 2-dic-2026: casi siempre es una cita —«UCP 600 14d», «46A+3»— y sale intacta,
 * pero las que nombran una Opinión, un laudo o dos artículos con « y » quedaban en castellano en el
 * registro guardado y en el checking list, que muestran lo que esta función devuelve. El prefijo por el
 * que el checking list agrupa —«46A», «UCP 600», «ISBP»— no cambia.
 */
export function reglaEnIngles(r: ReglaPresentacion): ReglaPresentacion {
  return {
    ...r,
    fuente: fuenteEnIngles(r.fuente),
    regla: textoEnIngles(r.regla),
    evidencia: textoEnIngles(r.evidencia ?? ""),
  };
}

/** Un desvío contra el contrato, en inglés: el campo, los valores y la consecuencia. */
export function desvioEnIngles(d: DiferenciaContrato): DiferenciaContrato {
  return {
    ...d,
    campo: textoEnIngles(d.campo),
    contrato: textoEnIngles(d.contrato),
    consecuencia: textoEnIngles(d.consecuencia),
  };
}

export function manualEnIngles(m: VerificacionManual): VerificacionManual {
  return { ...m, fuente: fuenteEnIngles(m.fuente), que: textoEnIngles(m.que), porQue: textoEnIngles(m.porQue) };
}

/**
 * La fuente de un aviso de la revisión del crédito, en inglés.
 *
 * Una fuente es una lista de referencias —«Laudo DOCDEX 209 · UCP 600 2 y 7a»—, no una oración, y por eso
 * no va al diccionario: ahí un «Opinión» o un « y » sueltos tocarían frases que tienen su propia entrada.
 * Acá se traducen las cinco formas que la revisión usa y nada más.
 */
/**
 * La fuente de un hallazgo, en inglés.
 *
 * Las fuentes no pasaban por ningún lado: la mesa les aplicaba `textoEnIngles`, que traduce frases
 * enteras y no tiene «Opinión», «Laudo DOCDEX» ni «consideración preliminar» sueltas —sueltas tocarían
 * frases que tienen su entrada—, así que «ISBP 821, consideración preliminar viii · Laudo DOCDEX 329» y
 * «46A · Opinión R 531» salían tal cual en la mesa en inglés. Lo encontró la recorrida de pantalla de un
 * examen con documentos (2-dic-2026). Es la misma función que ya usaban los avisos de emisión, ahora
 * pública y con el diccionario general por delante.
 */
export function fuenteEnIngles(fuente: string): string {
  return textoEnIngles(fuente)
    .replace(/\blaudos DOCDEX\b/gi, "DOCDEX Decisions")
    .replace(/\blaudo DOCDEX (\d+)/gi, "DOCDEX Decision $1")
    .replace(/\bOpiniones ICC\b/g, "ICC Opinions")
    .replace(/\bOpinión ICC\b/g, "ICC Opinion")
    .replace(/\bOpiniones\b/g, "ICC Opinions")
    .replace(/\bOpinión\b/g, "ICC Opinion")
    .replace(/\bconsideración preliminar\b/g, "preliminary consideration")
    .replace(/\(hoy ([A-Z]\d+)\)/g, "(now $1)")
    .replace(/ y (?=[A-Z0-9])/g, " and ");
}

/**
 * Un aviso de la revisión del crédito entero en inglés. El id y la gravedad no se traducen: son claves.
 *
 * El título arranca en mayúscula aunque el diccionario lo deje en minúscula: varias entradas de «el
 * crédito …» se escribieron para la mitad de una frase.
 */
export function observacionEnIngles<O extends { que: string; donde: string; fuente: string; sugerencia: string }>(
  o: O,
): O {
  const que = textoEnIngles(o.que);
  return {
    ...o,
    que: que.charAt(0).toUpperCase() + que.slice(1),
    donde: textoEnIngles(o.donde),
    fuente: fuenteEnIngles(o.fuente),
    sugerencia: textoEnIngles(o.sugerencia),
  };
}

/**
 * Las palabras que solo existen en español, para detectar lo que el diccionario no cubre.
 *
 * Se usa en el test: si un hallazgo del expediente de referencia queda con una de estas afuera de las
 * comillas, es que hay una plantilla nueva sin traducir. Preferimos que el test falle antes que
 * mandarle a un banco un aviso a medias.
 */
const SOLO_ESPANOL =
  // «no» queda afuera a propósito: en inglés significa lo mismo y aparece en «no number stated».
  // Lo mismo «la», que es una nota musical, y «sin», que es una palabra inglesa.
  /\b(el|los|las|una|del|al|que|se|con|por|para|desde|hasta|está|estan|están|dice|debe|hay|más|pero|como|cuando|donde|según|entre|cada|todo|toda|todos|todas|esto|esta|este|esa|ese|sus|día|días|fecha|número|cantidad|paquete|originales|copias|copia|ejemplares|alcanza|factura|crédito|banco|documento|documentos|mercadería|embarque|presentación|presentada|presentadas|presentado|presentados|beneficiario|ordenante|emisor|emitida|emitido|verificar|leyó|firmado|sellado|contar|nombra|girados|tope)\b/i;

/**
 * Los meses en español, pero solo dentro de una fecha.
 *
 * Sueltos dan falsos positivos: «ago» es parte de «16 days ago» y «mar» y «may» son palabras
 * inglesas. Solo cuentan pegados a un día y un año, que es como el motor los escribe.
 */
const FECHA_ESPANOL = /\b\d{1,2}-(ene|abr|ago|dic)-\d{2,4}\b/i;

/** ¿Este texto todavía tiene español fuera de las comillas? */
export function quedaEspanol(texto: string): string | null {
  const sinCitas = texto.replace(CITA, " ");
  const m = SOLO_ESPANOL.exec(sinCitas) ?? FECHA_ESPANOL.exec(sinCitas);
  return m ? m[0] : null;
}
