import type { TipoDocExterno } from "./consistencia";
import { esParametroDelCredito, fraseSinSignificado, mencionaDocumento } from "./emision";
import { fraseQueProhibeElTipeo } from "./isbp";
import { avisoAseguradora } from "./lc";
import type { DocAnalizado } from "./presentacion";
import type { LcInfo } from "./types";

/**
 * Lo que este motor NO puede verificar, dicho en voz alta.
 *
 * Hay discrepancias que no se resuelven leyendo campos: si una firma es auténtica, si una
 * corrección está autenticada por quien emitió el documento, si el ejemplar que tenés en la
 * mano es un original o una fotocopia. Un escaneo no alcanza para ninguna de las tres.
 *
 * El producto las lista explícitamente en cada examen en vez de callarlas. Dos razones: el
 * examinador tiene que saber qué le queda por mirar, y el día que algo se escape la
 * herramienta tiene que poder mostrar que nunca dijo haberlo revisado.
 */

export interface VerificacionManual {
  id: string;
  /** el artículo o la práctica que la exige */
  fuente: string;
  /** qué hay que mirar */
  que: string;
  /** por qué no puede hacerlo el motor */
  porQue: string;
  /** sobre qué documentos aplica en esta presentación */
  documentos: string[];
}

const NOMBRE: Record<TipoDocExterno, string> = {
  FACTURA: "factura comercial",
  PACKING: "packing list",
  BL: "conocimiento de embarque",
  LC: "carta de crédito",
  CERTIFICADO: "certificado",
  SEGURO: "documento de seguro",
};

/**
 * Las verificaciones que quedan del lado humano, acotadas a los documentos que se presentaron.
 * La lista es siempre la misma: no depende de lo que el motor haya encontrado, porque son
 * cosas que no mira nunca.
 */
export function verificacionesManuales(input: {
  lc: LcInfo;
  docs: DocAnalizado[];
  /** true si además se presentó un documento de seguro */
  haySeguro?: boolean;
}): VerificacionManual[] {
  const nombres = input.docs.map((d) => d.nombreArchivo ?? NOMBRE[d.tipo]);
  const todos = input.haySeguro ? [...nombres, "documento de seguro"] : nombres;
  if (todos.length === 0) return [];

  const transporte = input.docs.filter((d) => d.tipo === "BL").map((d) => d.nombreArchivo ?? NOMBRE[d.tipo]);
  const exigidos = input.lc.documentosExigidos ?? [];

  const lista: VerificacionManual[] = [
    {
      id: "firma-autenticidad",
      fuente: "UCP 600 3 y 17b",
      que: "Que cada documento esté firmado, sellado o autenticado por quien corresponde",
      porQue: "el motor lee el texto de la firma y el rol que declara, pero no puede juzgar si la firma es auténtica",
      documentos: todos,
    },
    {
      id: "original-vs-copia",
      fuente: "UCP 600 17b y 17c",
      que: "Que los ejemplares presentados sean originales: firma, sello o papel membretado del emisor",
      porQue: "un archivo escaneado no permite distinguir un original de una fotocopia",
      documentos: todos,
    },
    {
      id: "correcciones",
      fuente: "ISBP, principios generales",
      /*
       * **El renglón le pedía a la persona más de lo que las dos autoridades piden**, y en la dirección
       * que produce la discrepancia que la ICC declara inválida.
       *
       * Decía «que **toda** corrección o enmienda esté autenticada por quien emitió el documento», sobre
       * **todos** los papeles. La Opinión **R 337** es exactamente ese rechazo —un banco negociador
       * marcó una corrección sin autenticar en un conocimiento **no negociable**, y la naviera contestó
       * que a una copia no le puede poner firma, solo su sello— y la Banking Commission lo desarma:
       *
       * > A non-negotiable bill of lading should "mirror" an original bill of lading to the extent of
       * > content - including any alterations thereon. **Only the original bill of lading is required to
       * > be signed and/or initialled by the carrier or his agent. Any alterations made to the
       * > non-negotiable copy(ies) need not be signed or initialled.**
       *
       * Es la **Opinión que el párrafo ¶167 de la ISBP 681 codifica** —«Copies of UCP article 24
       * transport documents do not need to include any signature on, or authentication of, any
       * alterations or corrections»—, que el laudo DOCDEX 304 transcribe. O sea el mismo patrón que
       * R 468 con el párrafo K15: parte de lo que el libro dice está en el material abierto, y no solo
       * en lo que lo cita después — también en lo que lo originó.
       *
       * **Y el `porQue` empujaba para el otro lado.** Decía que la marca «suele ser manuscrita», y la
       * misma Opinión cierra que *«Under UCP 500 sub-Article 20(b), **a chop constitutes a
       * signature**»* — el **artículo 3** de hoy, que admite «stamp, symbol (for example, a chop)» y que
       * *Deutsche Bank v CIMB* ya había puesto en el banco de pruebas. Un examinador que leyera «suele
       * ser manuscrita» y tuviera delante un sello de empresa haría el rechazo de esta Opinión.
       *
       * Lo que **no** cambia es a qué papeles se aplica: la persona mira las correcciones en todos, y lo
       * que cambió es el criterio con que las mira. Y lo que el párrafo ¶9 de la ISBP sí pide sobre un
       * original está en el laudo DOCDEX 227: la autenticación tiene que mostrar **por quién** se hizo.
       */
      /*
       * **Y el renglón seguía diciendo una sola cosa para todos los papeles, cuando la práctica dice
       * tres (Opinión R 533 / TA 103).** Es la Opinión que contesta la pregunta entera —«what is
       * international standard banking practice with regard to corrections on documents?»— y la parte
       * según **quién emitió** el papel:
       *
       * > **Transport documents** — … «this stamp should clearly indicate either the name of the shipping
       * > company or their agents and be duly visaed or signed by them» … «it should be clear who has
       * > corrected the document and on what authority» … **The adding of a freight paid stamp or an
       * > annotation of an on board date are not considered to be additions.**
       * >
       * > **Documents issued by the beneficiary** — **Corrections do not need to be authenticated by the
       * > beneficiary.**
       * >
       * > **Documents issued by a party other than the beneficiary** — These documents must be corrected
       * > by the issuer and clearly show who has made the correction. If the correction is made by someone
       * > other than the issuer (i.e., agent), then this must be annotated with a declaration of the
       * > capacity of the person(s) making the correction in relation to the issuer. **It will not be the
       * > responsibility of the banks to ascertain whether or not the person(s) was authorized** to make
       * > the correction on behalf of the issuer.
       *
       * El texto anterior —«toda corrección del original autenticada por quien emitió el documento»—
       * empujaba a dos rechazos que esta Opinión no admite: pedirle al **beneficiario** que autentique
       * las correcciones de su propia factura (lo mismo que dice R 455, que ya está en el banco de
       * pruebas), y tratar un **sello de flete pagado** o una **anotación de a bordo** como un agregado
       * sin autenticar.
       *
       * **Dos cosas que se dejaron afuera, a propósito:**
       *
       * - **la letra es la excepción del beneficiario**, y va dicha: el laudo DOCDEX 293 transcribe el
       *   párrafo 55 de la ISBP 681 —«Corrections and alterations on a draft, if any, must appear to have
       *   been authenticated by the drawer»—;
       * - **lo que R 533 dice de los documentos legalizados no se copia.** La Opinión es de las UCP 500 y
       *   dice que el banco no averigua si la corrección fue antes o después de la legalización; la
       *   práctica posterior pide más sobre esos papeles y no hay texto abierto para citarla, así que el
       *   renglón no afirma nada sobre ellos.
       */
      que: "Que toda corrección del original muestre quién la hizo y esté autenticada: en un documento de transporte, por el transportista o su agente; en el de un tercero, por su emisor o por quien declare en qué calidad actúa por él. Las de un documento del propio beneficiario no se autentican, salvo en la letra; y en una copia no negociable no hace falta ni firma ni autenticación",
      porQue:
        "la marca de autenticación es física, y un sello o un chop de empresa vale como firma (art. 3). El sello de flete pagado y la anotación de a bordo no son correcciones, y el banco no comprueba si quien corrigió por el emisor estaba autorizado (Opinión R 533 de la ICC)",
      documentos: todos,
    },
    {
      id: "legibilidad",
      fuente: "Práctica bancaria",
      que: "Que sellos, estampillas y anotaciones manuscritas se lean con claridad",
      porQue: "lo ilegible para una persona también lo es para el modelo, y no se puede dar por bueno",
      documentos: todos,
    },
  ];

  /*
   * **El crédito que prohíbe los errores de tipeo: la ortografía de los papeles se revisa a mano.**
   *
   * El laudo **DOCDEX 249** declaró válido el rechazo por «avarage» por «average», «ninty» por «ninety» y
   * «discharing» por «discharging», porque el crédito decía *«is prohibited showing any typing error»*. Las
   * cinco palabras estaban en el **texto libre** de un certificado y de un conocimiento, que ningún campo
   * lleva: el motor no las puede ver, y hasta acá tampoco decía que hubiera algo que mirar. Es la clase
   * de cosa para la que existe esta lista — que el día que algo se escape la herramienta pueda mostrar
   * que nunca dijo haberlo revisado.
   *
   * Sale solo con la cláusula que **prohíbe**. La mitad benévola —«typographical errors are not to be
   * considered as discrepancies»— es lo que la práctica ya dice y no pide nada.
   */
  const prohibeTipeo = fraseQueProhibeElTipeo(input.lc.condicionesAdicionales);
  if (prohibeTipeo) {
    lista.push({
      id: "tipeo-prohibido",
      fuente: "47A · laudo DOCDEX 249",
      que: "Revisar la ortografía de los documentos que la cláusula nombra: este crédito prohíbe los errores de tipeo",
      porQue: `el crédito dice "${prohibeTipeo}", y eso apaga la tolerancia de la práctica a una palabra mal escrita: el panel declaró válido un rechazo por tres. El motor compara los datos que extrae y no lee el texto libre de los documentos`,
      documentos: todos,
    });
  }

  if (transporte.length > 0) {
    lista.push({
      id: "juego-fisico",
      fuente: "UCP 600 20a-iv",
      que: "Contar los originales del documento de transporte que efectivamente se presentan",
      porQue: "el documento declara cuántos se emitieron, pero cuántos llegaron se cuenta a mano",
      documentos: transporte,
    });
  }

  /*
   * **El mismo conteo para el documento de seguro, y por un inciso distinto.**
   *
   * El del transporte sale del 20 (a) (iv): el crédito pide el juego completo y hay que contar cuántos
   * llegaron. El del seguro sale del **28 (b)** y su disparador es otro — **lo que el documento dice de
   * sí mismo**:
   *
   * > When the insurance document indicates that it has been issued in more than one original, **all
   * > originals must be presented**.
   *
   * La Opinión **R 359** es el expediente, y lo que lo hace valer es que **contradice lo que el crédito
   * pidió**: el 46A decía «Insurance certificate for 110% of invoice value **in one original and one
   * copy**» y el certificado venía preimpreso «**in two originals to the same effect**». El panel: *«If
   * the insurance document is issued in more than one original, then all the originals must be presented
   * to comply with the provisions of sub-Article 34(b)»* —el 28 (b) de hoy—, y el consejo práctico:
   * *«when the credit requires the presentation of one original insurance document then only one original
   * should be produced»*.
   *
   * O sea que presentar **uno**, que es lo que el crédito pedía, es discrepante. Un examinador que cuente
   * contra el 46A y no contra lo que el papel declara se lo pierde, y no había nada que se lo dijera.
   *
   * **Va como verificación manual y no como regla** porque `CAMPOS_SEGURO` no tiene campo para cuántos
   * originales declara el documento ni para cuántos llegaron — el mismo hueco que el laudo DOCDEX 250
   * dejó declarado para los ejemplares del 46A, acá en el capítulo del seguro.
   */
  if (input.haySeguro) {
    lista.push({
      id: "juego-seguro",
      fuente: "UCP 600 28b",
      que: "Contar los originales que el documento de seguro declara, y que estén presentados todos",
      /*
       * **La otra mitad, que trajo la Opinión R 841 / TA 784rev.** R 359 dice qué pasa cuando el papel
       * declara más de un original; ésta dice qué pasa cuando **no declara nada**, que es lo corriente:
       *
       * > There is **no requirement** in UCP 600 article 28 for an insurance document to indicate the
       * > number of originals of that document that has been issued. … If an insurance policy does not
       * > indicate that it is issued in more than one original, then **only one original is to be
       * > presented**. … When an insurance policy is presented in more than one original, and does not
       * > indicate the number of originals that have been issued, **the number presented will be
       * > considered to be the number of originals issued**.
       *
       * Sin esta mitad el renglón empuja a pedirle al papel un dato que no tiene por qué traer.
       */
      porQue:
        "si el papel dice que se emitió en más de un original hay que presentarlos todos, aunque el crédito haya pedido menos; si no dice en cuántos se emitió no hay nada que exigirle, y los originales presentados se toman por todos los emitidos (Opiniones R 359 y R 841 de la ICC)",
      documentos: ["documento de seguro"],
    });
  }

  const conEmisor = exigidos.filter((d) =>
    /issued by|emitido por|chamber|c[aá]mara|authority|autoridad|veterinar|survey/i.test(d),
  );
  if (conEmisor.length > 0) {
    lista.push({
      id: "emisor-autorizado",
      /*
       * La exigencia sale del propio ítem del 46A, no de un artículo.
       *
       * Acá se citaba el 14 (f), que dice lo contrario: regula el caso en que el crédito NO dice
       * quién emite el documento, y su efecto es permisivo —el banco lo acepta como se presenta si
       * cumple la función—. Cuando el crédito sí nombra al emisor, lo que obliga es el crédito.
       * Una cita que no se puede ir a buscar al texto vale menos que ninguna.
       */
      fuente: "46A",
      que: "Que cada certificado lo emita el organismo que el crédito nombra",
      porQue: "el nombre del emisor se lee, pero que esté habilitado para emitirlo no surge del papel",
      documentos: conEmisor.map((d) => (d.length > 60 ? `${d.slice(0, 57)}…` : d)),
    });
  }

  /*
   * ── Las condiciones del 47A que el examen no verifica ──
   *
   * El motor lee cuatro cosas del 47A —la fecha de los documentos, el número del crédito, el fee de
   * discrepancia y la tolerancia— y el resto **desaparecía**. Un crédito que pide «SHIPMENT ADVICE
   * TO BE SENT TO THE INSURERS WITHIN 5 DAYS AND A CERTIFICATE TO THIS EFFECT MUST ACCOMPANY THE
   * DOCUMENTS» no generaba ni una regla ni una nota: ni verificada ni dicha. Y una condición del
   * crédito que nadie mira es exactamente lo que después se discute.
   *
   * No todo lo que está en el 47A es una condición a cumplir: una tolerancia, un permiso de embarque
   * parcial o una autorización de transbordo **configuran** el crédito y no hay documento que las
   * acredite (arts. 30, 31, 20c). Esas se reconocen con el mismo criterio que usa `emision.ts`, para
   * no decir dos cosas distintas sobre la misma cláusula en dos pantallas.
   */
  /*
   * El aviso a la aseguradora, que se puede decir con más precisión que «hay una condición».
   *
   * `avisoAseguradora` ya parseaba el plazo, la póliza y el correo de esa cláusula del 47A —está
   * escrita para el crédito real del expediente— y **nadie la llamaba**. Con el plazo a la vista la
   * nota sirve: dice en cuántos días hay que haber avisado y qué certificado tiene que acompañar los
   * documentos, en vez de pedirle al examinador que lo lea del párrafo.
   */
  const aviso = avisoAseguradora(input.lc.condicionesAdicionales);
  if (aviso) {
    lista.push({
      id: "47a-aviso-aseguradora",
      fuente: "47A",
      que: `Que se haya avisado el embarque a la aseguradora dentro de ${aviso.dias} días y que el certificado que lo acredita esté presentado`,
      porQue:
        "el aviso se manda fuera del juego de documentos, así que el motor no puede saber si salió ni cuándo" +
        (aviso.poliza ? `; la condición nombra la póliza ${aviso.poliza}` : ""),
      documentos: todos,
    });
  }

  const sinVerificar = (input.lc.condicionesAdicionales ?? []).filter((c) => {
    // la del aviso a la aseguradora ya salió arriba, con el plazo adentro
    if (aviso && c === aviso.texto) return false;
    if (esParametroDelCredito(c)) return false;
    if (!mencionaDocumento(c)) return false;
    return !LAS_QUE_EL_EXAMEN_MIRA.some((re) => re.test(c));
  });
  for (const [i, c] of sinVerificar.entries()) {
    const corto = c.length > 110 ? `${c.slice(0, 107)}…` : c;
    /*
     * Y una cláusula que **no significa nada** no se manda a leer contra los papeles.
     *
     * Sigue apareciendo en la lista, porque está escrita en el crédito y el examinador la va a ver igual;
     * lo que cambia es qué dice el renglón. Mandarla a verificar es pedirle que determine algo que la
     * práctica dice que no le toca determinar, y además contradecía lo que `revisarCredito` dice de la
     * misma cláusula en la otra pantalla.
     */
    const vacia = fraseSinSignificado(c);
    lista.push({
      id: `47a-sin-verificar-${i}`,
      fuente: "47A",
      que: vacia
        ? `Que se sepa que esta condición del crédito no agrega nada que examinar: «${corto}»`
        : `Que se cumpla la condición del crédito: «${corto}»`,
      porQue:
        vacia ??
        "es una condición documentaria que el motor no sabe verificar, así que no está examinada: leerla contra los papeles presentados",
      documentos: todos,
    });
  }

  return lista;
}

/**
 * Las condiciones del 47A que el examen **sí** verifica, y con qué regla.
 *
 * Están escritas acá y no importadas de `presentacion.ts` a propósito: ese módulo se sincroniza con
 * romai y no conviene darle dependencias nuevas. Lo que ata las dos listas es un test sobre el
 * crédito real, que afirma condición por condición qué le pasa a cada una: si alguien cambia un
 * patrón allá y acá no, esa condición empieza a aparecer como «sin verificar» y el test lo dice.
 */
const LAS_QUE_EL_EXAMEN_MIRA = [
  // 47A+1 del crédito real: la fecha de los documentos (regla `fecha-*`)
  /ON OR AFTER THE (LETTER OF CREDIT|L\/?C) DATE|DATED (PRIOR|BEFORE).{0,30}(LETTER OF CREDIT|L\/?C)/i,
  // 47A+2: que citen el número del crédito (regla `lc-num-*`)
  /INDICATE.{0,40}(LETTER OF CREDIT|L\/?C)\s*(NUMBER|NO)|LC NUMBER/i,
  // 47A+3: el fee de discrepancia, que sale como importe y no como regla
  /DISCREPANC(Y|IES)\s+FEE|FEE\s+OF\s+(USD|EUR|GBP)/i,
  // una autorización, no una exigencia: no hay nada que verificar
  /THIRD\s+PARTY\s+DOCUMENTS?.{0,40}ACCEPTABLE/i,
];
