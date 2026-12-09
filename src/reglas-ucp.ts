import type { CamposDoc, TipoDocExterno } from "./consistencia";
import {
  aKg,
  cantidadDelCredito,
  cantidadesDelCredito,
  claveDoc,
  coincideLugar,
  GENERICAS_DE_LUGAR,
  listaEntreComillas,
  palabrasQueFaltanDelProForma,
  parseNumero,
  textoDeLaExigencia,
  unidadNormal,
} from "./consistencia";
import { fmtFecha, parseFecha } from "./fechas";
import {
  comparaISBP,
  cotejarIncotermISBP,
  creditoExigeIngles,
  esFacturaComercial,
  NOTA_NOMBRE_ILEGIBLE,
  NOTA_NOMBRE_ILEGIBLE_CON_INGLES,
  NOTA_TIPEO_DE_NOMBRE,
  normISBP,
  terminoDeEntrega,
  veredictoDeNombre,
  versionIncoterm,
} from "./isbp";
import { toleranciaDeCantidad } from "./lc";
import { mismaMoneda } from "./numeros";
import {
  admiteCopiaDelTransporte,
  admiteReciboDeAgente,
  type DocAnalizado,
  ES_RECIBO_DE_AGENTE,
  type EstadoRegla,
  fraseQueAdmite,
  pideSoloCopiaDelTransporte,
  type ReglaPresentacion,
} from "./presentacion";
import { esStandby, noAplicaAStandby, standbyConMercaderia } from "./standby";
import {
  articuloDelModo,
  buqueDeLaAnotacion,
  capacidadesAdmitidas,
  fuenteDelInciso,
  leerFirma,
  type ModoTransporte,
  modoDelDocumento,
  modoQueNombra,
  modosQueNombra,
  NOMBRE_CAPACIDAD,
  NOMBRE_MODO,
} from "./transporte";
import type { LcInfo } from "./types";

/**
 * Las reglas de las UCP 600 que el examen base (`presentacion.ts`) no cubre.
 *
 * Están acá y no allá a propósito: `presentacion.ts` viene de romai y conviene poder
 * sincronizarlo sin conflictos. Este módulo es aditivo — se compone con aquel en
 * `examen.ts` y nunca lo modifica.
 *
 * Cada regla cita el artículo que la funda, tal como está redactado en la publicación
 * 600 de la ICC. Cuando un dato no se pudo leer del documento, la regla sale en
 * ATENCION y dice qué verificar a mano: el silencio nunca se interpreta como conforme.
 */

/** Lo que el propio crédito dice de sí mismo, más allá de `LcInfo`. */
export interface ContextoCredito {
  /** 44E y 44F: los puertos que fija el crédito */
  puertoEmbarque?: string | null;
  puertoDestino?: string | null;
  /** 45A: la descripción de la mercadería en el crédito */
  mercaderia?: string | null;
  /**
   * 45A ENTERO, sin recortar.
   *
   * `mercaderia` viene cortada en el primer incoterm porque sirve para comparar descripciones
   * contra los documentos, y ahí el «CFR XINGANG INCOTERMS 2020» sobra. Pero un crédito puede
   * poner el incoterm en el punto 3 y la CANTIDAD en el 4 —«3.UNIT PRICE: USD780/MT CFR
   * XINGANG,CHINA 4.QUANTITY: 500MTS (+/-5%)»—, y con el recorte la cantidad se perdía: la regla
   * del art. 30 no corría y un embarque corto o excedido pasaba en silencio. Las reglas que
   * necesitan datos del 45A que no son la descripción leen de acá.
   */
  mercaderiaCompleta?: string | null;
  /**
   * 53A: el banco reembolsador, cuando el crédito manda el reembolso por un tercero.
   *
   * Entra acá y no en `LcInfo` porque es lo que el crédito **dice**, no lo que el examen concluye.
   * Y hace falta para screenearlo: Wolfsberg enumera entre las partes a revisar a todos los bancos
   * de la cadena, y este es uno que el producto ya parseaba —lo usa el armador del MT740— y no
   * screeneaba.
   */
  bancoReembolsador?: string | null;
  /** 50: el ordenante, a cuyo nombre se emite la factura (art. 18a-ii) */
  aplicante?: string | null;
  /**
   * 50, de la segunda línea en adelante: la dirección del ordenante **como el crédito la da**.
   *
   * La necesita la segunda oración del artículo 14 (j): cuando esa dirección aparece en el
   * consignatario o el notify de un documento de transporte, tiene que ser ésta (Opinión R 733).
   */
  aplicanteDireccion?: string | null;
  /** 59: el beneficiario, que es quien tiene que emitir la factura (art. 18a-i) */
  beneficiario?: string | null;
  /** 43P: "ALLOWED" / "NOT ALLOWED" */
  parciales?: string | null;
  /** 43T: transbordo */
  transbordo?: string | null;
  /** 40E: a qué reglas se declara sujeto el crédito (art. 1) */
  reglasAplicables?: string | null;
  /** 40A: la forma del crédito. De acá sale que es un standby, que no se examina igual. */
  formaCredito?: string | null;
  /*
   * Los bancos que el crédito nombra, por BIC.
   *
   * De acá sale qué papel juega el banco que examina, y eso decide qué le exigen las UCP sobre el
   * mismo juego de papeles: honrar, poder honrar sin estar obligado, o no examinar para honrar.
   */
  /** 52A */
  bicEmisor?: string | null;
  /** 57A */
  bicAvisador?: string | null;
  /** 41A, cuando el crédito nombra al banco designado por su BIC */
  bicDisponibleCon?: string | null;
  /** el destinatario del mensaje, del encabezado */
  bicReceptor?: string | null;
  /** 41D/41A como texto: de acá sale la designación abierta que no se puede resolver */
  disponibleCon?: string | null;
  /** 49: si el crédito pide agregar la confirmación */
  confirmacion?: string | null;
}

const norm = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** El valor de un campo, solo si se leyó con confianza suficiente para compararlo. */
function val(d: { campos: CamposDoc } | undefined, k: keyof CamposDoc): string | null {
  const c = d?.campos[k];
  return c && c.valor.trim() && c.confianza >= 0.4 ? c.valor.trim() : null;
}

/** La fecha que haya dentro de una frase: "SHIPPED ON BOARD 08-APR-2025" → 08-APR-2025. */
function fechaEnTexto(t: string): Date | null {
  const directa = parseFecha(t);
  if (directa) return directa;
  const m = /(\d{1,2}[-/. ][A-Za-z]{3,9}[-/. ]\d{2,4})|(\d{4}-\d{2}-\d{2})|(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/.exec(t);
  return m ? parseFecha(m[0]) : null;
}

/** ¿Comparten alguna palabra significativa? Los puertos se escriben de mil formas. */
/**
 * Si lo que el crédito escribe como lugar es una zona o un rango de puertos, no un puerto.
 *
 * El artículo 22 (a) (iii) lo admite expresamente para el conocimiento sujeto a fletamento —el
 * puerto de descarga puede mostrarse como un rango de puertos o una zona geográfica— y en los
 * graneles aparece en cualquier crédito: «EUROPEAN MAIN PORTS», «ARAG RANGE» (Amsterdam-Rotterdam-
 * Amberes-Gante), «US GULF PORTS», «ANY PORT IN SRI LANKA».
 *
 * **`ANY` con palabras en el medio, y el aeropuerto, faltaban.** `\bANY\s+PORT\b` exige que las dos
 * palabras estén pegadas, así que «ANY NORTH EUROPEAN PORT» y «ANY EUROPE AIRPORT» no se
 * reconocían como zona y el documento salía DISCREPANCIA: el motor afirmaba que Amberes no está en
 * el norte de Europa y que Amsterdam no es un aeropuerto europeo, cuando lo que pasa es que no
 * tiene geografía. Las dos redacciones son las de sendas Opiniones de la ICC, y en las dos la
 * discrepancia **no era válida**:
 *
 * - TA 796rev, con «Any North European Port» y un embarque en Amberes, donde el banco emisor
 *   defendió su rechazo citando un sitio web que clasifica a Bélgica como Europa occidental:
 *   *«it is not for them to define or determine geographical areas or ranges […] the LC
 *   requirement clearly is vague and clearly is ambiguous – and such do in fact fall back on the
 *   applicant. For that reason the document is not discrepant»*.
 * - TA 937, con «Any Europe Airport» / «Any Panama Airport» y un air waybill que nombraba las
 *   ciudades: *«as long as a credit did not require a specific port/airport to be named, then the
 *   port/airport fields […] reflecting a city in a stated geographical area are sufficient for
 *   examination purposes»*.
 *
 * El veredicto queda en ATENCION y no en OK a propósito. La ICC concluye que el documento no es
 * discrepante; el motor no puede concluir eso, porque para distinguir «Amsterdam está en Europa»
 * de «Amsterdam está en Panamá» hace falta una geografía que este motor no tiene y que no conviene
 * que tenga —es la misma razón por la que «ANY BANK IN URUGUAY» sale a verificar en vez de
 * resolverse—. Lo que sí puede hacer es no afirmar una discrepancia que no sostiene.
 *
 * `ANY` es lo que marca la zona, no el aeropuerto: «MONTEVIDEO AIRPORT» es un aeropuerto concreto y
 * tiene que seguir comparándose como tal.
 *
 * **Y dos formas más, que salieron del laudo DOCDEX 202**, cuyo crédito dice «From Black Sea port or
 * Azov Port» contra un conocimiento que muestra el puerto real. Sin ellas el motor rechazaba, y el panel
 * dice que no corresponde —con un ejemplo que vale guardado: *«This is similar to a case where a credit
 * says, for example, "Mediterranean port" and the B/L shows "Marseille" as the port of loading»*.
 *
 * - **Un mar, un golfo o una costa calificando al puerto**: «BLACK SEA PORT», «ARABIAN GULF PORT». Un
 *   puerto concreto no se llama así.
 * - **Dos puertos unidos por «or»**: nombrar alternativas **es** nombrar un rango, por definición. La
 *   ventana no cruza comas ni punto y coma, para que no se trague media línea del 46A.
 *
 * **Lo que no se hizo, y conviene que esté dicho:** reconocer «MEDITERRANEAN PORT» a secas —el ejemplo
 * hipotético del panel— necesitaría una lista de mares y regiones, que es exactamente lo que este
 * repositorio decidió no mantener cuando apareció el mismo problema con los países. Queda como hueco
 * declarado, y es un hueco del lado seguro: ahí el motor **rechaza** cuando no debería, que es el error
 * caro. Si aparece un caso con esa redacción, el lugar de arreglarlo es acá y con el caso al lado.
 */
function esZonaDeLugares(texto: string): boolean {
  const t = texto.toUpperCase();
  return (
    /\bRANGE\b|\bMAIN\s+(?:AIR)?PORTS?\b|\b(?:AIR)?PORTS\b|\bAREA\b|\bCOAST\b|\bSEABOARD\b|CUALQUIER PUERTO|PUERTOS\b/.test(
      t,
    ) ||
    /\bANY\s+(?:[A-Z]+\s+){0,3}(?:SEA)?(?:AIR)?PORTS?\b/.test(t) ||
    /\b(?:SEA|GULF|OCEAN|COAST|BAY|STRAIT)\s+(?:AIR)?PORTS?\b/.test(t) ||
    /\b(?:AIR)?PORTS?\b[^,;]{0,40}\bOR\b[^,;]{0,40}\b(?:AIR)?PORTS?\b/.test(t) ||
    /[A-Z]{3,}\s*\/\s*[A-Z]{3,}/.test(t)
  );
}

/**
 * ¿El crédito **exige** que el embarcador del documento de transporte sea el beneficiario?
 *
 * El artículo 14 (k) dice que no tiene que serlo, y la Opinión **R 531 / TA 526** agrega la mitad que
 * falta: *«There is no discrepancy **unless the credit specifies that the consignor (shipper) must be
 * the named beneficiary**»*. Las dos direcciones de la frase entran, porque un 46A la escribe de las
 * dos maneras —«showing expeditor as beneficiary» y «beneficiary as shipper»—.
 *
 * **Angosto a propósito y por el lado caro:** esto *agrega* discrepancias, así que se pide que la
 * palabra «beneficiary» y el rol estén en la misma frase y cerca. Un 46A que nombre al beneficiario
 * por otra cosa —«invoice issued to the beneficiary»— no entra, porque no nombra el rol del
 * embarcador.
 */
const EXIGE_EMBARCADOR_BENEFICIARIO =
  /\b(shipper|expeditor|exp[ée]diteur|consignor)\b[^.;]{0,20}\bas\b[^.;]{0,12}\bbeneficiar(y|ies)\b|\bbeneficiar(y|ies)\b[^.;]{0,12}\bas\b[^.;]{0,20}\b(shipper|expeditor|exp[ée]diteur|consignor)\b/i;

/**
 * Los calificativos que cambian **de qué mercadería** se habla (Opinión TA 756).
 *
 * No son adjetivos cualesquiera: son las palabras con que el comercio clasifica una mercadería en otra
 * categoría. Un crédito que no las dice no pidió eso.
 */
const CAMBIAN_LA_CATEGORIA: [RegExp, string][] = [
  [/\bsecond\s*hand\b/i, "second hand"],
  /*
   * **«Imitation» es el otro ejemplo del párrafo C5, y faltaba.** La lista nació de la Opinión TA 756
   * —«SECOND HAND HYDRAULIC DRILLING RIG»— que es el **segundo** de los dos ejemplos que el párrafo da;
   * el primero es *«a credit requires shipment of "Suede Shoes", but the invoice describes the goods as
   * "Imitation Suede Shoes"»*, y está transcripto en el laudo DOCDEX 351, que ya era un caso del banco
   * de pruebas. O sea que el texto de la autoridad estaba en el repositorio y la lista no lo
   * implementaba.
   *
   * La Opinión **R 584 / TA 564rev** es el expediente: crédito «Men's suede jackets, plain suede fabric»
   * y factura «Men's suede jackets **(imitation suede with 100 per cent polyester knitted backing)**
   * plain suede fabric», con el emisor rechazando y el beneficiario alegando que el paréntesis lo exigía
   * su cámara de comercio. *«The word "imitation" indicates a different category or classification of the
   * goods, which is not apparent in the goods description within the credit. The addition of the word
   * "imitation" is grounds for refusal.»*
   *
   * **Y no se agregan parientes sin autoridad.** «Synthetic», «artificial», «faux» y «replica» suenan a
   * lo mismo y ninguna está en el párrafo ni en una Opinión: esta lista es corta y cerrada justamente
   * porque lo que la sostiene no es una interpretación sino las palabras con que el comercio clasifica,
   * escritas por la ICC. El día que aparezca el expediente, entra con él.
   */
  [/\bimitation\b/i, "imitation"],
  [/\bimitaci[oó]n\b/i, "imitación"],
  [/\bused\b/i, "used"],
  [/\bre(?:conditioned|furbished|manufactured|built)\b/i, "reconditioned"],
  [/\bdamaged\b/i, "damaged"],
  [/\bdefective\b/i, "defective"],
  [/\boff[\s-]?grade\b/i, "off-grade"],
  [/\brejects?\b/i, "reject"],
  [/\bsub[\s-]?standard\b/i, "substandard"],
  [/\busad[oa]s?\b/i, "usado"],
  [/\bsegunda\s+mano\b/i, "segunda mano"],
  [/\breacondicionad[oa]s?\b/i, "reacondicionado"],
];

/**
 * El calificativo que el documento declara y el crédito **no menciona en absoluto**, si hay alguno.
 *
 * Mira el 45A entero y también las condiciones adicionales: un crédito que admite mercadería usada lo
 * dice en alguno de los dos.
 *
 * **Y basta con que el crédito nombre cualquiera de los calificativos para que no se marque nada**, no
 * el mismo. Lo encontró el test: un crédito que pide «USED HYDRAULIC DRILLING RIG» y una factura que
 * dice «SECOND HAND HYDRAULIC DRILLING RIG» hablan de la misma categoría, y marcarlo sería el falso
 * positivo que este freno existe para evitar. Es también lo que dice el análisis de la Opinión: lo que
 * la hace discrepante es que la categoría «is not apparent in the goods description in the credit». Si
 * el crédito habla de la condición de la mercadería, el pareo de las dos palabras lo lee una persona.
 */
function categoriaQueElCreditoNoPidio(
  enDocumento: string,
  ctx: ContextoCredito,
  lc: LcInfo | null | undefined,
): string | null {
  const delCredito = [ctx.mercaderiaCompleta ?? ctx.mercaderia ?? "", ...(lc?.condicionesAdicionales ?? [])].join(" ");
  if (CAMBIAN_LA_CATEGORIA.some(([re]) => re.test(delCredito))) return null;
  return CAMBIAN_LA_CATEGORIA.find(([re]) => re.test(enDocumento))?.[1] ?? null;
}

/** Descripciones de mercadería: o una contiene a la otra, o comparten dos palabras propias. */
/** Si dos descripciones se parecen lo bastante: una dentro de otra, o dos palabras propias en común. */
function seParecen(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;
  const pa = na.split(" ").filter((w) => w.length > 3);
  const pb = new Set(nb.split(" ").filter((w) => w.length > 3));
  return pa.filter((w) => pb.has(w)).length >= 2;
}

/** Las palabras que identifican una mercadería: ni números, ni unidades, ni palabras de especificación. */
const RELLENO_DESCRIPCION = new Set([
  "about",
  "approx",
  "approximately",
  "circa",
  "each",
  "from",
  "maximum",
  "minimum",
  "with",
  "without",
]);

function propias(t: string): string[] {
  return norm(t)
    .split(" ")
    .filter((w) => w.length > 3 && !/^\d/.test(w) && !RELLENO_DESCRIPCION.has(w));
}

/**
 * Una palabra del nombre del producto **cambiada por otra**: eso es conflicto y no una adición.
 *
 * Sale de *Bulgrains & Co Ltd v Shinhan Bank* [2013] EWHC 2498 (QB). El 45A pedía «Wheat bran pellets
 * in bulk» con nueve especificaciones y la factura decía «Bulgarian wheat grain pellets»: el tribunal
 * lo dio por discrepante sin discusión —*«the commercial invoice is in markedly different terms»*, «no
 * dispute about this discrepancy»— y el motor lo pasaba en OK porque compartían dos palabras, «wheat»
 * y «pellets». *Bran* se había vuelto *grain*: es otro producto.
 *
 * **Lo que esto distingue es agregar de sustituir**, que es la línea que la práctica traza:
 *
 * - la factura **agrega** datos que el crédito no trae —el origen, el embalaje, un número de
 *   contrato— y eso no contradice nada: «BULGARIAN WHEAT BRAN PELLETS IN BULK» sigue cumpliendo;
 * - la factura **omite** parte de la descripción del crédito y tampoco: «WHEAT BRAN PELLETS» contra un
 *   45A con nueve especificaciones es la factura corriente, y exigir el espejo sería rechazar de más;
 * - pero si falta una palabra del nombre del producto **y** aparece otra que el crédito no tiene en
 *   ninguna parte, lo que hubo es un reemplazo. Eso no se puede dar por bueno.
 *
 * El nombre del producto es lo que está antes de la primera coma o del primer guion: ahí es donde un
 * 45A escribe qué es la mercadería, y lo que sigue son las especificaciones.
 *
 * **Y nunca rechaza:** `ucp-18c` solo tiene OK y ATENCION, porque si la descripción «se corresponde»
 * es un juicio que la ISBP deja al examinador. Lo que esto cambia es de qué lado cae la duda.
 */
/**
 * El nombre del producto dentro del 45A: lo que está antes de la primera coma o guion, **sin la cantidad**.
 *
 * Un 45A escribe «20000 PCS OF MEN'S PANT» o «57 MTS OF FISH MEAL»: la cantidad va adelante, y el motor la
 * contaba como dos palabras del nombre. Con eso, un papel que no repite la cantidad —que es lo normal— y
 * que **agrega** un dato —el origen, el embalaje, un número de contrato— daba las dos condiciones del
 * reemplazo a la vez: falta una palabra «del nombre» y sobra una que el crédito no tiene. O sea que se
 * leía como un reemplazo de producto, que es lo contrario de lo que pasó.
 *
 * Lo encontró el laudo DOCDEX 203, que es exactamente ese caso y lo resuelve: *«the same description of
 * the goods, "MEN'S PANT", is referenced in all of the above three documents […] Obviously, they are not
 * [in contradiction]»*. El motor tiene `cantidadDelCredito` para leer la cantidad y `ucp-30b-cantidad`
 * para compararla: en la descripción no tiene nada que hacer.
 *
 * Es el borde que Bulgrains dejó medido —agregar no es contradecir— entrando por la puerta de la cantidad.
 */
function nombreDelProducto(enCredito: string): string {
  return (enCredito.split(/[,;]|\s-\s/)[0] ?? "").replace(/^\s*\d[\d.,]*\s*[a-z]*\.?\s*(?:of\s+)?/i, "");
}

/**
 * La descripción que **niega** el nombre de la propia mercadería (laudo DOCDEX 351).
 *
 * El 45A pedía «NSW BRINECURED F AND T OX HIDES» con los calificativos «NO TICKS, NO GRUBS, NO HUMPS», y
 * la factura escribió **«NSW BRINECURED F AND T OX HIDES NO HIDES NO TICKS, NO GRUBS, NO HUMPS»**. El
 * presentador sostuvo que era un error de edición y el panel le contestó que eso no cambia nada:
 *
 * > The words «NO HIDES» evidently **negate the nature of the goods** as described […] it appeared that «no
 * > ox hides» were shipped or that the goods shipped were not the «ox hides» requested by the credit.
 *
 * > it did not actually matter whether the data in question was inserted intentionally or by an error,
 * > being it a human error, typing error, typographical error, misspelling or the like.
 *
 * Es la **segunda señal mecánica** de un cambio de categoría, junto con los calificativos de la Opinión
 * TA 756, y por eso vive al lado: la negación del nombre del producto no es un adjetivo más.
 *
 * ## Y el corte es angosto por un motivo concreto
 *
 * La negación tiene que aplicarse **al nombre del producto solo**, no a una frase más larga que empiece con
 * una de sus palabras. Si no, un «NO FISH OIL ADDED» en un crédito de «FISH MEAL» saldría discrepante
 * —«NO» + «FISH»— cuando lo que niega es el aceite y no el pescado. Así que detrás de la palabra negada
 * tiene que venir un **borde**: el final, un signo de puntuación, u otra negación — que es exactamente la
 * forma del laudo, «NO HIDES NO TICKS».
 *
 * Y los calificativos negados que el crédito sí pide —«NO TICKS, NO GRUBS, NO HUMPS»— no disparan nada,
 * porque ninguna de esas palabras está en el nombre del producto. Es el mismo freno de la familia TA 756
 * por otro camino: lo que el crédito nombra no se marca.
 */
function niegaElNombreDelProducto(enDocumento: string, enCredito: string): string | null {
  const delNombre = propias(nombreDelProducto(enCredito));
  if (delNombre.length === 0) return null;
  /* La negación, su palabra, y el borde que impide que se coma la frase siguiente. */
  const re = /\b(?:no|not|sin)\s+([a-z]+)(?=\s*$|\s*[,;.·]|\s+(?:no|not|sin)\b)/gi;
  for (const m of enDocumento.matchAll(re)) {
    const palabra = norm(m[1] ?? "");
    if (palabra && delNombre.includes(palabra)) return m[0].trim();
  }
  return null;
}

function reemplazaUnaPalabraDelProducto(enDocumento: string, enCredito: string): boolean {
  /*
   * La cantidad del 45A **no es parte del nombre del producto**: ver `nombreDelProducto`.
   */
  const delNombre = propias(nombreDelProducto(enCredito));
  if (delNombre.length === 0) return false;
  const enDoc = new Set(propias(enDocumento));
  const falta = delNombre.some((w) => !enDoc.has(w));
  if (!falta) return false;
  const todoElCredito = new Set(propias(enCredito));
  return [...enDoc].some((w) => !todoElCredito.has(w));
}

/**
 * La descripción del documento contra la del crédito (art. 18 c para la factura).
 *
 * Cuando el crédito **enumera** mercaderías se compara contra cada ítem, no contra la lista entera.
 * La diferencia la mostró un cruce de 57 pares reales del ERP de un trader de carne: el motor dejaba
 * pasar ocho facturas que describían un corte que el crédito no pedía, porque compartían «BEEF» y
 * «WAGYU» con alguna otra línea de la lista. Dos palabras del rubro alcanzaban para dar por buena
 * una descripción ajena, y en carne el 45A enumera siempre — son decenas de cortes.
 *
 * Contra una lista, el parecido con el todo no dice nada: lo que importa es si la factura cae en
 * alguno de los renglones.
 */
function coincideDescripcion(enDocumento: string, enCredito: string): boolean {
  const items = enCredito
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter((x) => x.length > 3);
  /*
   * Y que el documento traiga **el nombre del producto entero** alcanza, aunque no comparta dos palabras.
   *
   * `seParecen` pide dos palabras de más de tres letras en común, y «MEN'S PANT» deja **una**: `norm`
   * separa el apóstrofo y «men» tiene tres letras. Así que la descripción que el laudo DOCDEX 203 declara
   * idéntica en los tres documentos salía a verificar en dos de ellos — una alerta sobre una presentación
   * conforme, que es lo que enseña a ignorar las alertas.
   *
   * Comparar contra el nombre del producto y no contra el 45A entero es lo correcto: el 45A lleva adelante
   * la cantidad y detrás las especificaciones, y ningún documento que no sea la factura tiene que
   * repetirlas (art. 14 e).
   */
  const traeElNombreDelProducto = (): boolean => {
    const producto = norm(nombreDelProducto(enCredito));
    return producto.length > 3 && norm(enDocumento).includes(producto);
  };
  const unaSolaDescripcion = (): boolean =>
    (seParecen(enDocumento, enCredito) || traeElNombreDelProducto()) &&
    !reemplazaUnaPalabraDelProducto(enDocumento, enCredito);
  if (items.length <= 1) return unaSolaDescripcion();

  /*
   * Lo que se repite en todos los renglones no distingue ninguno.
   *
   * En una lista de cortes de carne, «BEEF» y «WAGYU» están en todas las líneas: compartirlas no
   * dice que la factura traiga ese corte, dice que las dos hablan de carne. Las palabras que
   * identifican son las que **varían** entre renglones, y no hace falta una lista por rubro para
   * saber cuáles son: se calculan del propio crédito.
   */
  const palabras = (t: string) =>
    new Set(
      norm(t)
        .split(" ")
        .filter((w) => w.length > 3),
    );
  const porItem = items.map(palabras);
  /*
   * Por mayoría y no por unanimidad: una lista de sesenta cortes no es homogénea —«WAGYU TAIL» no
   * lleva el código BMS que llevan los demás— y exigir que la palabra esté en todos los renglones
   * no descuenta nada. Dos tercios alcanzan para reconocer el encabezado del rubro.
   */
  const umbral = Math.ceil(porItem.length * (2 / 3));
  const cuenta = new Map<string, number>();
  for (const p of porItem) for (const w of p) cuenta.set(w, (cuenta.get(w) ?? 0) + 1);
  const comunes = [...cuenta].filter(([, n]) => n >= umbral).map(([w]) => w);
  /*
   * Y si **ninguna** palabra se repite en dos tercios de los renglones, esto no es una enumeración:
   * es una descripción sola con sus especificaciones separadas por comas.
   *
   * La diferencia la mostró *Bulgrains v Shinhan Bank*: el 45A decía «Wheat bran pellets in bulk –
   * moisture max 13.5%, protein min 12.0%, hash max 7.0%, …» y el motor lo partía en siete
   * mercaderías distintas. Con renglones que no comparten nada, `comunes` queda vacío, `sinLoComun`
   * no descuenta nada y el criterio degenera en «parecerse a cualquiera de los fragmentos» — que es
   * más flojo que compararse contra la descripción entera, justo al revés de para lo que se escribió.
   *
   * El síntoma es el que ya calcula la función, así que no hace falta adivinar si una coma separa
   * cortes de carne o porcentajes de proteína: una lista de mercaderías del mismo rubro comparte el
   * encabezado del rubro, y una lista de especificaciones no comparte nada.
   */
  if (comunes.length === 0) return unaSolaDescripcion();
  const sinLoComun = (t: string) =>
    norm(t)
      .split(" ")
      .filter((w) => !comunes.includes(w))
      .join(" ");

  return items.some((it) => seParecen(sinLoComun(enDocumento), sinLoComun(it)));
}

function regla(id: string, fuente: string, texto: string, estado: EstadoRegla, evidencia: string): ReglaPresentacion {
  return { id, fuente, regla: texto, estado, evidencia };
}

/** Un dato que no se leyó no es un problema del documento: es una verificación pendiente. */
function sinLeer(id: string, fuente: string, texto: string, que: string): ReglaPresentacion {
  return regla(id, fuente, texto, "ATENCION", `no se leyó ${que} en el documento: verificar a mano`);
}

const NOMBRE: Record<TipoDocExterno, string> = {
  FACTURA: "Factura comercial",
  PACKING: "Packing list",
  BL: "Conocimiento de embarque",
  LC: "Carta de crédito",
  CERTIFICADO: "Certificado",
  SEGURO: "Documento de seguro",
};

/** El documento de seguro no entra en la matriz de la operación: viaja aparte. */
export interface DocSeguro {
  campos: CamposDoc;
  nombreArchivo?: string;
}

/* ───────────────────────────── factura (art. 18) ───────────────────────────── */

function reglasFactura(lc: LcInfo, ctx: ContextoCredito, fac: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  /*
   * 18a-ii: la factura se emite a nombre del ordenante.
   *
   * **Comparaba con el matcher de lugares, y es la cuarta regla de nombres de parte del motor.**
   * *Bulgrains & Co Ltd v Shinhan Bank* obligó a que las tres que se conocían —`ucp-18a-i`,
   * `fac-emisor` y `bl-notify`— pasaran por `veredictoDeNombre`, el único comparador de nombres; ésta
   * quedó afuera, un párrafo más abajo, y el comentario de `NOTA_TIPEO_DE_NOMBRE` todavía dice «las dos
   * reglas del 18 (a) (i)» porque nadie contó esta.
   *
   * Lo que costaba es del lado caro: `coincideLugar` da por coincidentes **«BULGRAINS & CO LTD» y
   * «BULGRAINS CO LTD»**, que es palabra por palabra la diferencia que el High Court declaró *«a
   * discrepancy as to name that was not clearly and demonstrably simply a typographical error and was
   * material»*. O sea que la regla que verifica que la factura esté emitida a nombre del ordenante
   * aceptaba justo el nombre que esa sentencia rechazó — y pagar contra una factura emitida a nombre de
   * otra empresa es de las cosas más caras que puede dejar pasar un examen.
   *
   * Lo encontró el laudo DOCDEX 325, que es sobre esta regla: *«A notify party is not the debtor of an
   * invoice […] Accordingly, the commercial invoice is not correctly made out in the name of the
   * applicant»* — rechazo válido, por unanimidad.
   *
   * **Y lo que no cambia conviene tenerlo escrito**: dos direcciones distintas en el mismo nombre
   * —«ORIENT FEED (PVT) LTD, NEGOMBO» contra «… GAMPAHA»— siguen dando DISCREPANCIA, igual que antes,
   * porque las dos funciones las separan. Eso choca con el artículo 14 (j), vale para las cuatro reglas
   * de nombres y está declarado como decisión abierta: no es de esta regla ni se arregla acá.
   */
  const importador = val(fac, "importador");
  /*
   * **Hasta que quien examina lo afirma.** Con el comprador marcado «no figura en el papel» ya no es
   * un campo sin cargar: es la persona diciendo que leyó la factura y no está emitida a nombre de
   * nadie, que es el hecho del laudo DOCDEX 325 —el ordenante iba solo como notify party—. Sin la
   * marca, el campo vacío sigue siendo una verificación pendiente. Lo leído manda sobre la marca.
   */
  const faltaElComprador = !importador && fac.campos.importador?.ausente === true;
  if (ctx.aplicante) {
    out.push(
      faltaElComprador
        ? regla(
            "ucp-18a-ii",
            "UCP 600 18a-ii",
            "Factura emitida a nombre del ordenante",
            "DISCREPANCIA",
            `quien examinó indicó que la factura no nombra a ningún comprador, y el crédito nombra a "${ctx.aplicante}": la factura tiene que estar emitida a nombre del ordenante (laudo DOCDEX 325)`,
          )
        : importador
          ? regla(
              "ucp-18a-ii",
              "UCP 600 18a-ii",
              "Factura emitida a nombre del ordenante",
              veredictoDeNombre(importador, ctx.aplicante, creditoExigeIngles(lc)),
              `factura dice "${importador}" · el crédito nombra a "${ctx.aplicante}"`,
            )
          : sinLeer("ucp-18a-ii", "UCP 600 18a-ii", "Factura emitida a nombre del ordenante", "el comprador"),
    );
  }

  // 18a-iii: la factura se emite en la misma moneda que el crédito
  const moneda = val(fac, "moneda");
  if (lc.moneda) {
    out.push(
      moneda
        ? regla(
            "ucp-18a-iii",
            "UCP 600 18a-iii",
            `Factura en la moneda del crédito (${lc.moneda})`,
            mismaMoneda(moneda, lc.moneda) ? "OK" : "DISCREPANCIA",
            `factura en ${moneda}`,
          )
        : sinLeer("ucp-18a-iii", "UCP 600 18a-iii", "Factura en la moneda del crédito", "la moneda"),
    );
  }

  /*
   * ISBP 821 C8: la versión del término de entrega, que estaba escrita y no se ejecutaba.
   *
   * `cotejarIncotermISBP` vivía en `isbp.ts` exportada desde `index.ts`, con sus cuatro tests en
   * verde, y **ninguna regla la llamaba**: el párrafo C8 no se examinaba nunca. Es el defecto que
   * este repositorio persigue —lo escrito y no ejecutado— y se encontró buscando contra qué regla
   * apareaba la Opinión TA 936rev, igual que la firma del documento de transporte.
   *
   * Dos decisiones para no convertir un hueco en ruido:
   *
   * - **Corre solo si el crédito nombra la versión.** Cuando el 45A dice «CFR XINGANG,CHINA» a secas
   *   —como el crédito del expediente real— no hay nada que cotejar: la factura puede agregar la
   *   versión y eso está admitido. Emitir un OK en todos esos créditos sería una regla más en el
   *   tablero que no dictamina nada, y es el mismo criterio por el que las reglas del artículo 13
   *   corren solo si hay 53A.
   * - **Se mira el 45A entero** (`mercaderiaCompleta`) y no `mercaderia`, que viene recortada justo
   *   en el primer incoterm: con el recorte, el crédito nunca nombraría una versión y la regla sería
   *   inalcanzable por construcción. Es la misma trampa que la excepción del artículo 28 (e)
   *   buscándose dentro de `coberturaDesde`.
   *
   * Y lo que **no** hace, que es lo que la Opinión TA 936rev vino a fijar: no compara el término en
   * sí. «C&F» contra «CFR» no es discrepancia, y acá no se mira el término sino el año de la versión.
   */
  const inco45a = ctx.mercaderiaCompleta ?? ctx.mercaderia ?? "";
  const versionDelCredito = versionIncoterm(inco45a);
  const enFactura = [val(fac, "incoterm"), val(fac, "mercaderia")].filter(Boolean).join(" ");
  /* Y si la factura trae **el término**, que es lo que la TA 873rev decide y no es lo mismo. */
  const terminoDeLaFactura = terminoDeEntrega(enFactura);
  /*
   * **El término marcado «no figura en el papel».** Quien examina afirma que la factura no trae
   * ningún término de entrega: eso lo concluye `ucp-18c-incoterm`, más abajo, y acá no queda nada que
   * decir —sin término no hay versión que cotejar, y dos líneas sobre el mismo hecho serían dos
   * motivos de rechazo por una sola falta—. Lo leído manda: si la descripción trae un término, la
   * marca no cuenta.
   */
  const faltaElTermino = !terminoDeLaFactura && !val(fac, "incoterm") && fac.campos.incoterm?.ausente === true;
  if (versionDelCredito && !faltaElTermino) {
    const versionDeLaFactura = versionIncoterm(enFactura);
    const { evidencia } = cotejarIncotermISBP(inco45a, enFactura);
    out.push(
      !enFactura
        ? sinLeer(
            "isbp-c8",
            "ISBP 821 C8",
            "La factura indica la misma versión del término de entrega que el crédito",
            "el término de entrega de la factura",
          )
        : regla(
            "isbp-c8",
            "ISBP 821 C8",
            "La factura indica la misma versión del término de entrega que el crédito",
            /*
             * Dos versiones distintas es una contradicción entre papeles y no necesita ningún párrafo
             * de la ISBP para sostenerse: la decide el artículo 14 (d). **La omisión también es
             * discrepancia, y eso dejó de ser una duda.**
             *
             * Salía a verificar porque el veredicto dependía de cómo estuviera redactado C8 exactamente
             * y la publicación no está comprada. La Opinión **TA 873rev** lo transcribe adentro, que es
             * la única forma de citarlo sin comprar nada:
             *
             *   «ISBP 745 paragraph C8 states that when a trade term is stated as part of the goods
             *   description in the credit, an invoice is to indicate that trade term, and when the
             *   source of the trade term is stated, the same source is to be indicated.»
             *
             * Y resuelve el caso con eso: el 45A decía «DAP [Place B] Incoterms 2010», la factura no
             * traía el término, y *«Accordingly, this constitutes a discrepancy»* — «Yes, both
             * discrepancies were valid».
             *
             * Es el segundo veredicto que este motor pudo cerrar porque una Opinión transcribió el
             * párrafo que le faltaba, y vale anotar el patrón: lo que no se puede comprar a veces se
             * puede citar de donde la ICC lo copió.
             *
             * **Y sigue sin rechazar, por el mismo límite que declaró la Opinión TA 862:** un término
             * que no aparece puede ser un papel que no lo dice —la discrepancia que la TA 873rev declara
             * válida— o un campo que nadie cargó. El propio expediente real lo demuestra: su factura
             * **sí** trae «CFR COLOMBO, SRI LANKA» en el papel, y el paquete de prueba que reproduce ese
             * examen no carga el campo. Las dos situaciones llegan acá idénticas.
             *
             * Lo que cambió es la **frase**: ahora dice que la omisión del término es discrepancia y de
             * dónde sale, así que el examinador no tiene que saberse el párrafo. Es el tercer caso que
             * apunta al mismo hueco del esquema —hace falta un estado «ausente en el papel»— y los tres
             * están anotados.
             *
             * Y la Opinión decide la omisión **del término**, no la de la fuente: en el expediente real
             * el término está y la fuente no, y el banco lo tomó sin levantar nada. Los hechos de la
             * TA 873rev son otros —*«The presented invoice did not include this trade term»*— así que las
             * dos omisiones se nombran distinto aunque las dos avisen.
             */
            versionDeLaFactura ? (versionDeLaFactura === versionDelCredito ? "OK" : "DISCREPANCIA") : "ATENCION",
            !terminoDeLaFactura
              ? `el crédito pone el término de entrega en la descripción de la mercadería ("Incoterms ${versionDelCredito}") y la factura dice "${enFactura.slice(0, 60)}" sin ningún término: si el papel de verdad no lo indica es discrepancia, porque la factura tiene que repetirlo (párrafo C8 de la ISBP, transcripto en la Opinión TA 873rev). Verificar en el papel`
              : versionDeLaFactura
                ? evidencia
                : `el crédito dice Incoterms ${versionDelCredito} y la factura dice "${enFactura.slice(0, 60)}" sin indicar la versión: verificar si el crédito la exige repetida`,
          ),
    );
  }

  /*
   * El término de entrega del crédito contra el de la factura (Opinión TA 765rev).
   *
   * `isbp-c8` mira la **versión** —«Incoterms 2020»— que es el párrafo C8 de la ISBP. Esto mira **el
   * término**, que es el artículo 18 (c): la ICC lo dice así en la TA 765rev, donde el 45A decía «FOB
   * Singapore» y la factura «FCA Singapore Changi Airport» y el crédito no nombraba ninguna versión, de
   * modo que la otra regla ni corría.
   *
   *   «the trade term "FOB Singapore" was part of the description appearing in the credit» — CONCLUSION:
   *   The second discrepancy is valid.
   *
   * **Solo compara cuando los dos lo nombran.** Si la factura no trae término, lo que falta es un dato y
   * eso lo mira `isbp-c8` o una persona; y la regla no opina sobre si el término es el **apropiado** para
   * el medio de transporte —el beneficiario de esa Opinión argumentaba que FOB no sirve para un embarque
   * aéreo— porque eso es investigar más allá de la cara del documento, que es lo que el artículo 14 (a)
   * prohíbe.
   */
  const delCreditoIncoterm = terminoDeEntrega(ctx.mercaderiaCompleta ?? ctx.mercaderia);
  const deLaFactura = terminoDeLaFactura;
  /*
   * **Y la omisión, cuando quien examina la afirma (Opinión TA 873rev).** El 45A decía «DAP [Place B]
   * Incoterms 2010» y *«The presented invoice did not include this trade term»*: *«Accordingly, this
   * constitutes a discrepancy»*. El párrafo C8 (a) que la Opinión transcribe —«When a trade term is
   * stated as part of the goods description in the credit, an invoice is to indicate that trade
   * term»— no depende de que el crédito nombre la versión, así que la falta se concluye acá y no en
   * `isbp-c8`, que corre solo con versión. Sin la marca la regla sigue sin emitirse: un campo vacío no
   * es una factura sin término.
   */
  if (delCreditoIncoterm && faltaElTermino) {
    out.push(
      regla(
        "ucp-18c-incoterm",
        "UCP 600 18c",
        "El término de entrega de la factura es el del crédito",
        "DISCREPANCIA",
        `quien examinó indicó que la factura no trae ningún término de entrega, y el crédito pone ${delCreditoIncoterm} en la descripción de la mercadería: la factura tiene que repetirlo, así que la omisión es discrepancia (párrafo C8 de la ISBP, transcripto en la Opinión TA 873rev)`,
      ),
    );
  } else if (delCreditoIncoterm && deLaFactura) {
    out.push(
      regla(
        "ucp-18c-incoterm",
        "UCP 600 18c",
        "El término de entrega de la factura es el del crédito",
        delCreditoIncoterm === deLaFactura ? "OK" : "DISCREPANCIA",
        delCreditoIncoterm === deLaFactura
          ? `los dos dicen ${delCreditoIncoterm}`
          : `el crédito dice ${delCreditoIncoterm} y la factura ${deLaFactura}: el término de entrega es parte de la descripción de la mercadería, así que uno distinto es discrepancia del 18 (c) — Opinión TA 765rev`,
      ),
    );
  }

  // 18c: la descripción de la mercadería debe CORRESPONDER con la del crédito (exigencia fuerte)
  const merc = val(fac, "mercaderia");
  if (ctx.mercaderia && merc) {
    /*
     * Y el límite que la Opinión TA 756 le pone a «agregar no es contradecir».
     *
     * El caso *Bulgrains v Shinhan Bank* dejó escrito que la factura puede traer datos que el crédito
     * no menciona —el origen, el embalaje, un número de contrato— y que exigir el espejo sería rechazar
     * de más. Sigue siendo cierto. La **TA 756** le pone el borde: el 45A pedía «HYDRAULIC DRILLING RIG
     * ABI 12/14300» y la factura decía «SECOND HAND HYDRAULIC DRILLING RIG ABI 12/14300».
     *
     *   «The words "second hand" indicate a different category or classification of the goods, which is
     *   not apparent in the goods description in the credit. The addition of the words "second hand" is
     *   grounds for refusal on the basis that the goods description in the invoice does not correspond
     *   with that in the credit.» — CONCLUSION: The discrepancy is valid.
     *
     * La lista es corta y cerrada porque lo que la sostiene no es una interpretación: son los
     * calificativos con que el comercio **clasifica** una mercadería. El origen no entra y no va a
     * entrar — «BULGARIAN WHEAT BRAN PELLETS» no cambia de qué mercadería se habla.
     *
     * **Y rechaza solo si la palabra no está en ninguna parte del crédito**, ni en el 45A ni en las
     * condiciones adicionales. Un crédito que pide maquinaria usada y una factura que la llama usada se
     * corresponden; lo que la Opinión castiga es que el papel declare una categoría que el crédito no
     * nombró. Sin ese freno el motor rechazaría justamente el caso bueno.
     */
    const cambiaLaCategoria = categoriaQueElCreditoNoPidio(merc, ctx, lc);
    /*
     * Y la otra señal mecánica del mismo borde: la descripción que **niega** el nombre del producto.
     *
     * El laudo DOCDEX 351 —por mayoría— da por válida la discrepancia de una factura que decía «OX HIDES
     * NO HIDES»: *«The words "NO HIDES" evidently negate the nature of the goods as described»*. El freno
     * es el mismo que el de los calificativos: si el crédito escribe esa misma negación en alguna parte,
     * no hay nada que marcar.
     */
    const negada = niegaElNombreDelProducto(merc, ctx.mercaderiaCompleta ?? ctx.mercaderia);
    const textoDelCredito = norm(
      [ctx.mercaderiaCompleta ?? ctx.mercaderia, ...(lc?.condicionesAdicionales ?? [])].join(" "),
    );
    const niega = negada && !textoDelCredito.includes(norm(negada)) ? negada : null;
    out.push(
      regla(
        "ucp-18c",
        "UCP 600 18c",
        "La descripción de la mercadería en la factura se corresponde con la del crédito",
        cambiaLaCategoria || niega ? "DISCREPANCIA" : coincideConElCredito(merc, ctx) ? "OK" : "ATENCION",
        cambiaLaCategoria
          ? `la factura llama a la mercadería "${cambiaLaCategoria}" y el crédito no lo dice en ninguna parte: eso indica otra categoría de mercadería y la Opinión TA 756 lo da por discrepancia · factura: "${merc.slice(0, 60)}" · crédito 45A: "${ctx.mercaderia.slice(0, 60)}"`
          : niega
            ? `la factura dice "${niega}" sobre la mercadería que el crédito nombra, y el crédito no lo dice en ninguna parte: eso niega la naturaleza de la mercadería y el laudo DOCDEX 351 lo da por discrepancia, sin que importe si fue un error de tipeo · factura: "${merc.slice(0, 60)}" · crédito 45A: "${ctx.mercaderia.slice(0, 60)}"`
            : /* cuando lo que coincidió fue el 45A entero, se muestra el entero: la parte recortada no lo explica */
              `factura: "${merc.slice(0, 70)}" · crédito 45A: "${(!coincideDescripcion(merc, ctx.mercaderia) && coincideConElCredito(merc, ctx) ? (ctx.mercaderiaCompleta ?? ctx.mercaderia) : ctx.mercaderia).slice(0, 90)}"`,
      ),
    );
  }
  /*
   * Y lo que el 46A le pide **declarar** a la factura, que es otra cosa que la descripción.
   *
   * El laudo **DOCDEX 363** declara **relevante** esa discrepancia: el 46A le pedía a la factura una
   * declaración y el papel no la traía. Era una discrepancia válida que el motor no podía ver, porque
   * no había campo donde entrara el texto libre de una factura — y el mismo laudo declara **inválida**
   * la otra mitad, la del endoso del dorso del conocimiento, así que **el mismo campo que falta cuesta
   * la discrepancia que valía y protege de la que no**.
   *
   * El cotejo es el mismo que el del certificado del beneficiario y usa el mismo comparador: señala
   * **qué palabra falta** y **no concluye nunca**. El límite es el de *Fortis Bank v Indian Overseas
   * Bank* escrito en `cert-benef`: el texto que el crédito pide viene mezclado con la parte
   * administrativa de la línea del 46A, así que rechazar por una diferencia de palabras sería
   * temerario. Lo que sí puede hacer es decirle al examinador dónde mirar — y en ese pleito lo que
   * decidió fue **una palabra**, «OUR» por «ISSUING BANK'S».
   *
   * **El disparador es angosto a propósito, y el motivo está medido.** `textoDeLaExigencia` devuelve
   * todo lo que sigue al nombre del documento, y en un 46A corriente eso es el destinatario —«SIGNED
   * COMMERCIAL INVOICE ISSUED TO [el ordenante]»—, que no es una declaración: con el patrón abierto la
   * regla le pediría a la factura «declarar» el nombre del ordenante en casi todos los créditos. Así
   * que se pide un verbo de declaración **seguido de «that»**, que es la forma del pro forma y la del
   * expediente de ese laudo. Un hueco es mejor que un falso positivo en la mitad de los créditos.
   */
  if (fac) {
    /* `claveDoc` devuelve la **clave** del apareo y no el tipo: la de la factura comercial es `INVOICE`. */
    const linea = (lc?.documentosExigidos ?? []).find((d) => claveDoc(d) === "INVOICE");
    const pide = linea && PIDE_DECLARAR.test(linea) ? textoDeLaExigencia(linea) : "";
    if (pide) {
      const declara = val(fac, "declaracion");
      const faltan = palabrasQueFaltanDelProForma(pide, declara ?? "");
      out.push(
        regla(
          "ucp-14a-fac-declara",
          "UCP 600 14a",
          "La factura declara lo que el crédito le pide",
          "ATENCION",
          !declara
            ? `el crédito le pide a la factura declarar "${pide.slice(0, 70)}": leer el texto de la factura y cotejarlo`
            : faltan.length > 0
              ? `la factura dice "${declara.slice(0, 70)}" y no repite ${listaEntreComillas(faltan)} del texto que el crédito le pide: cotejar el texto completo`
              : `la factura dice "${declara.slice(0, 70)}" y repite las palabras del texto que el crédito le pide: cotejar el texto completo`,
        ),
      );
    }
  }
  return out;
}

/**
 * Cuándo una línea del 46A le pide a la factura **declarar** algo.
 *
 * Angosto a propósito: un verbo de declaración seguido de «that». Ver el comentario de la regla.
 */
const PIDE_DECLARAR = /\b(?:stating|certifying|declaring|evidencing|confirming)\s+that\b/i;

/**
 * Un documento de transporte que se declara **copia**.
 *
 * El patrón estaba escrito dentro de `ucp-20a-iv` y ahora lo necesitan dos lugares: esa regla y la
 * rama de la Opinión R 455, que apaga el capítulo del transporte cuando el crédito admite original o
 * copia **y lo presentado es la copia**. Dos copias de la misma pregunta es cómo se desincronizan dos
 * respuestas.
 */
const ES_COPIA = /\bcopy\b|no negociable|non.?negotiable|\bzero\b|\b0\b/i;

/** Si el documento de transporte presentado se declara copia, por su título o por sus originales. */
function esCopiaElDocumento(bl: DocAnalizado | undefined): boolean {
  if (!bl) return false;
  const juego = val(bl, "juegoOriginales");
  const titulo = val(bl, "tipoTransporte");
  return Boolean((juego && ES_COPIA.test(juego)) || (titulo && ES_COPIA.test(titulo)));
}

/* ─────────── qué documento es este (ISBP 821 C1) ─────────── */

/**
 * Una factura titulada «proforma» o «provisional» no satisface la exigencia de factura comercial.
 *
 * La regla estaba escrita en `isbp.ts`, exportada y probada, y nadie la llamaba: el examen no la
 * ejecutaba nunca. Apareció en un backtest contra los tipos de documentos del expediente del ERP, donde
 * «Proforma invoice» se clasificaba igual que una factura comercial.
 *
 * Importa más desde que lo no exigido se desestima (art. 14 g): si la proforma cuenta como la
 * factura del crédito, el crédito queda dado por cumplido con un documento que no lo cumple.
 */
/* ─────────── costos adicionales al flete (ISBP 821 E27, art. 26 c) ─────────── */

/**
 * El crédito que **prohíbe** costos adicionales al flete, y qué los indica.
 *
 * El artículo 26 (c) dice que un documento de transporte **puede** llevar una referencia, por sello o de
 * otro modo, a costos adicionales al flete. Así que la prohibición la pone el crédito, y entonces hay algo
 * que mirar: el laudo DOCDEX 384 rinde el párrafo E27 de la ISBP 745 en dos mitades —y lo que sigue son las
 * palabras del panel, no el texto de la ISBP, que no está comprada—:
 *
 * > The ISBP 745 paragraph E27 (a) states that **when a credit states that costs additional to freight are
 * > not acceptable, a bill of lading is not to indicate that costs additional to the freight have been or
 * > will be incurred.**
 *
 * > The ISBP 745 paragraph E27 (b) states that an indication of costs additional to freight may be made by
 * > express reference to additional costs **or by the use of trade terms which refer to costs associated
 * > with the loading or unloading of goods, such as, but not limited to, Free In (FI), Free Out (FO), Free
 * > In and Out (FIO) and Free In and Out Stowed (FIOS).**
 *
 * **Y el límite es la mitad que el laudo decide**, porque es lo que el banco emisor rechazó: el panel
 * declaró **unánimemente** que «LINER IN – LINER OUT» no es una de esas indicaciones —*«Neither the UCP 600
 * nor the Incoterms® 2020 contain a definition of the terms "liner terms", "Liner In" or "Liner Out" […]
 * the requirement that the bills of lading be marked "liner terms" has no defined interpretation under the
 * UCP 600 and would be satisfied by any notation on the bills of lading that appeared to meet this
 * requirement»*—. La lista de E27 (b) dice «such as, but not limited to», y aun así **esto no se extiende
 * más allá de los cuatro términos que nombra**: el panel tenía esa misma lista delante y resolvió que LI/LO
 * no entra.
 *
 * ## Y NUNCA RECHAZA, porque hay una Opinión más nueva que decide exactamente eso
 *
 * La primera versión de esta regla daba DISCREPANCIA sobre un «FREE OUT» y **el banco de pruebas la frenó
 * en la primera corrida**, con un caso que ya estaba: la Opinión **TA 957rev** —aprobada en octubre de
 * 2025, o sea posterior a este laudo— es un conocimiento con «Free out» **preimpreso** bajo un crédito que
 * prohibía cargos adicionales al flete, y un banco que lo marcó invocando los párrafos E27 (a) y (b). La
 * Banking Commission dijo que **no es discrepancia**: esas palabras son parte de las condiciones de
 * transporte, y las condiciones de transporte **no se examinan**.
 *
 * Lo que separa los dos casos no es el término sino **dónde está**: una condición preimpresa del
 * transportista no dice nada de este embarque, y una marca puesta para este embarque sí. El motor no puede
 * distinguir una de otra —es el mismo límite que la cláusula de cubierta de CMA CGM y el «shipper's load
 * and count» de TA 941rev, las dos veces que una condición general se leyó como una declaración— así que
 * **dice las dos cosas y no decide**: ATENCION con las dos autoridades a la vista.
 *
 * Lo que sí queda afirmado es que el crédito prohibió los costos adicionales y que el papel trae una de las
 * palabras de E27 (b), que es lo que un examinador tiene que mirar en el documento. Sin la prohibición en
 * el crédito no se emite nada: el artículo 26 (c) la admite.
 */
const PROHIBE_COSTOS_EXTRA =
  /\b(?:costs?|charges?|expenses?)\s+(?:additional|in\s+addition)\s+to\s+(?:the\s+)?freight\b[^.;]{0,60}\b(?:not\s+(?:acceptable|allowed|permitted)|prohibited|unacceptable)|\bno\s+(?:costs?|charges?)\s+(?:additional|in\s+addition)\s+to\s+(?:the\s+)?freight\b/i;

/** Lo que el párrafo E27 (b) nombra como indicación de costos adicionales, y nada más. */
const INDICA_COSTOS_EXTRA =
  /\b(?:FIOS|FIO|FI|FO)\b|\bfree\s+in\s+and\s+out(?:\s+stowed)?\b|\bfree\s+(?:in|out)\b|\b(?:costs?|charges?|expenses?)\s+(?:additional|in\s+addition)\s+to\s+(?:the\s+)?freight\b/i;

function reglasCostosAdicionales(lc: LcInfo, bl: DocAnalizado | undefined): ReglaPresentacion[] {
  if (!bl) return [];
  const texto = [...(lc.documentosExigidos ?? []), ...(lc.condicionesAdicionales ?? [])].join(" ");
  if (!PROHIBE_COSTOS_EXTRA.test(texto)) return [];
  const fl = val(bl, "flete");
  if (!fl)
    return [
      sinLeer(
        "isbp-e27",
        "ISBP 821 E27",
        "El documento de transporte no indica costos adicionales al flete",
        "la marca de flete",
      ),
    ];
  const indica = INDICA_COSTOS_EXTRA.test(fl);
  return [
    regla(
      "isbp-e27",
      indica ? "ISBP 821 E27 · Opinión TA 957rev" : "ISBP 821 E27",
      "El documento de transporte no indica costos adicionales al flete, que el crédito no admite",
      indica ? "ATENCION" : "OK",
      indica
        ? `dice "${fl}", que es una de las palabras que el párrafo E27 (b) cuenta como indicación de costos adicionales al flete — pero si viene preimpresa es una condición de transporte y no se examina, que es lo que resolvió la Opinión TA 957rev: verificar en el papel si la marca es de este embarque`
        : `dice "${fl}", que no es ninguna de las indicaciones del párrafo E27 (b)`,
    ),
  ];
}

function reglasQueDocumentoEs(docs: DocAnalizado[]): ReglaPresentacion[] {
  const fac = docs.find((d) => d.tipo === "FACTURA");
  if (!fac) return [];
  const titulo = val(fac, "tipoDocumento");
  if (!titulo) {
    return [sinLeer("isbp-c1", "ISBP 821 C1", "El documento es una factura comercial", "el título de la factura")];
  }
  const v = esFacturaComercial(titulo);
  return [
    regla(
      "isbp-c1",
      "ISBP 821 C1",
      "El documento es una factura comercial",
      v.vale ? "OK" : "DISCREPANCIA",
      v.vale ? `se titula "${titulo}"` : `se titula "${titulo}": ${v.motivo}`,
    ),
  ];
}

/* ─────────── si las UCP se aplican a este crédito (art. 1) ─────────── */

/**
 * El artículo que habilita a todos los demás.
 *
 * «Las UCP son reglas que se aplican a cualquier crédito documentario cuando el texto del crédito
 * indica expresamente que está sujeto a ellas. Son vinculantes para todas las partes salvo que el
 * crédito las modifique o excluya expresamente.»
 *
 * Las dos mitades importan. Un crédito que no se declara sujeto a las UCP —o que se declara sujeto
 * a una versión anterior— no se examina con estas reglas, y el motor lo hacía sin decir una
 * palabra. Y un crédito que excluye un sub-artículo cambia el examen: el propio motor menciona esa
 * posibilidad en la regla del transbordo sin contemplarla.
 *
 * Ninguna de las dos se dictamina como discrepancia: no son defectos de los documentos, son avisos
 * sobre con qué regla se está midiendo.
 */
function reglasAplicacion(lc: LcInfo, ctx: ContextoCredito): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  const reglas = (ctx.reglasAplicables ?? "").trim();

  if (!/\bUCP\b/i.test(reglas)) {
    out.push(
      regla(
        "ucp-1",
        "UCP 600 1",
        "El crédito se declara sujeto a las UCP 600",
        "ATENCION",
        reglas
          ? `el campo 40E dice "${reglas}" y no menciona las UCP: verificar con qué reglas corresponde examinar`
          : "el crédito no dice expresamente estar sujeto a las UCP: este examen las aplica igual, verificar si corresponde",
      ),
    );
  } else {
    // «UCP 500», «UCP 400»: el motor examina con las 600 y la diferencia entre revisiones no es menor.
    const version = /\bUCP\s*(\d{3})\b/i.exec(reglas)?.[1];
    if (version && version !== "600") {
      out.push(
        regla(
          "ucp-1",
          "UCP 600 1",
          "El crédito se declara sujeto a las UCP 600",
          "ATENCION",
          `el campo 40E dice "${reglas}": este examen aplica las UCP 600 y el crédito nombra otra revisión`,
        ),
      );
    }
  }

  /*
   * Las exclusiones expresas.
   *
   * No se desactiva ninguna regla —adivinar qué quiso excluir el crédito es peor que no hacer
   * nada— pero quien examina tiene que saber que el crédito modificó las reglas con las que el
   * motor está midiendo.
   */
  const texto = [...(lc.condicionesAdicionales ?? []), ...(lc.documentosExigidos ?? [])].join(" · ");
  const exclusion =
    /(sub-?article|art[ií]culo)\s*([0-9]{1,2}\s*\(?[a-z]?\)?)[^.·]{0,40}(excluded|does not apply|no se aplica|excluido)/i.exec(
      texto,
    ) ?? /(excluded|excluido)[^.·]{0,30}(sub-?article|art[ií]culo)\s*([0-9]{1,2})/i.exec(texto);
  if (exclusion) {
    out.push(
      regla(
        "ucp-1-exclusion",
        "UCP 600 1",
        "El crédito excluye o modifica una regla de las UCP",
        "ATENCION",
        `dice "${exclusion[0].slice(0, 90)}" — el examen aplica esa regla igual: verificar a mano qué cambia`,
      ),
    );
  }

  return out;
}

/* ─────────── quién emite y quién embarca (arts. 18 a i y 14 k) ─────────── */

/**
 * La factura la emite el beneficiario; el que embarca puede ser cualquiera.
 *
 * Son dos preguntas distintas y el motor las trataba como una sola, en un aviso que terminaba
 * diciendo «si la LC no admite documentos de terceros, es discrepancia». Para el embarcador eso es
 * falso: el artículo 14 (k) dice que el shipper o consignador indicado en **cualquier** documento no
 * necesita ser el beneficiario del crédito, y no lo condiciona a nada. Lo que sí tiene que emitir el
 * beneficiario es la factura comercial (18 a i), salvo en un crédito transferido, donde la emite el
 * segundo beneficiario.
 *
 * En el expediente del caso se ven las dos cosas a la vez: factura de Cerealsur, que es el
 * beneficiario, y conocimiento a nombre de Molsur, que es el productor que embarca. Lo primero
 * cumple el 18 (a) (i) y lo segundo lo permite el 14 (k).
 */
function reglasQuienEmite(lc: LcInfo, ctx: ContextoCredito, docs: DocAnalizado[]): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  const fac = docs.find((d) => d.tipo === "FACTURA");

  if (fac) {
    const emisor = val(fac, "exportador");
    if (!emisor) {
      out.push(sinLeer("ucp-18a-i", "UCP 600 18a-i", "La factura la emite el beneficiario", "quién emite la factura"));
    } else if (!ctx.beneficiario) {
      out.push(
        regla(
          "ucp-18a-i",
          "UCP 600 18a-i",
          "La factura la emite el beneficiario",
          "ATENCION",
          `la factura dice "${emisor}" y no se leyó el beneficiario del crédito: verificar a mano`,
        ),
      );
    } else {
      /*
       * Y se compara como un **nombre**, no como un lugar.
       *
       * Esta regla usaba `coincideLugar`, que da por coincidentes dos textos que comparten **una** sola
       * palabra distintiva. Para un puerto está bien —«MONTEVIDEO, URUGUAY» contra «MONTEVIDEO»— y para
       * la razón social de una empresa es demasiado: «SMITH TRADING SA» y «SMITH LOGISTICS LTD» salían
       * iguales. Lo encontró *Bulgrains v Shinhan Bank*, donde el crédito decía «Bulgrains Co Ltd», la
       * factura «Bulgrains & Co Ltd» y el High Court declaró la discrepancia material: compartían
       * «bulgrains» y el motor la daba por buena.
       */
      /*
       * Y un nombre que el motor **no puede leer** no es un nombre distinto (Opinión TA 886rev).
       *
       * `normISBP` se queda con letras y números, así que un sello en chino, árabe o cirílico se
       * normaliza a la cadena vacía y `comparaISBP` devuelve DISTINTO: el motor rechazaba por no poder
       * leer, que no es lo mismo que por no coincidir. Y el párrafo A21 (e) de la ISBP —transcripto en
       * esa Opinión— dice que **el nombre de una entidad y los sellos pueden ir en otro idioma** que el
       * del crédito, así que esa factura cumple.
       *
       * Salvo que el crédito lo haya cambiado, que es lo que decidió el caso:
       *
       *   «it had been made clear within the terms and conditions of the credit that any non-English
       *   text within a document must also be written in English language […] **The wording in the
       *   credit modified the practice as described in ISBP 745 paragraph A21 (e).**»
       *
       *   «In the absence of a letterhead or any other indication, in English, of the name of the issuer
       *   of the invoice, the discrepancy raised by the issuing bank is valid.»
       *
       * Así que las dos cosas se separan: con la cláusula del idioma en el crédito, el nombre ilegible
       * es **discrepancia**; sin ella, es un **aviso** —el motor no puede verificarlo y lo mira una
       * persona, que es lo que hizo el banco designado de esa Opinión—.
       */
      const sinLetrasLatinas = normISBP(emisor).trim() === "";
      const pideIngles = creditoExigeIngles(lc);
      const v = veredictoDeNombre(emisor, ctx.beneficiario, pideIngles);
      out.push(
        regla(
          "ucp-18a-i",
          "UCP 600 18a-i",
          "La factura la emite el beneficiario",
          v,
          sinLetrasLatinas
            ? pideIngles
              ? `la factura dice "${emisor}" y no trae ninguna indicación en caracteres latinos de quién la emite: ${NOTA_NOMBRE_ILEGIBLE_CON_INGLES}`
              : `la factura dice "${emisor}" y el motor no puede cotejarlo contra "${ctx.beneficiario}": ${NOTA_NOMBRE_ILEGIBLE}`
            : v === "ATENCION"
              ? `la factura dice "${emisor}" y el crédito nombra beneficiario a "${ctx.beneficiario}": ${NOTA_TIPEO_DE_NOMBRE}`
              : `la factura dice "${emisor}" y el crédito nombra beneficiario a "${ctx.beneficiario}"`,
        ),
      );
    }
  }

  /*
   * El embarcador, que es donde estaba el falso positivo.
   *
   * Se informa igual —que el nombre difiera puede ser señal de otra cosa y el examinador quiere
   * verlo— pero como lo que es: algo que el artículo permite. Antes el mismo hecho salía sugiriendo
   * que podía ser discrepancia.
   *
   * **Y le faltaba la otra mitad, que la Opinión R 531 / TA 526 dice en una línea**: *«sub-Article
   * 31(iii) allows for the consignor (shipper) to be a party other than the beneficiary of the credit.
   * There is no discrepancy **unless the credit specifies that the consignor (shipper) must be the
   * named beneficiary**»*. O sea que el artículo 14 (k) es una **regla por omisión** y el crédito la
   * puede desplazar — y mientras la regla salía siempre en OK, un crédito que lo exigiera quedaba sin
   * examinar: un falso **negativo**, del lado que paga de más.
   *
   * **Y no es una redacción hipotética: el crédito de la Opinión R 775 la tiene.** Su 46A pide el CMR
   * «…NOTIFY [el ordenante], **SHOWING EXPEDITOR AS BENEFICIARY**», y ese caso ya estaba en el banco de
   * pruebas con el papel cumpliendo. O sea que la exigencia estaba delante y nadie la miraba.
   */
  const transporte = docs.find((d) => d.tipo === "BL");
  const shipper = transporte ? val(transporte, "exportador") : null;
  const lineaDelTransporte = (lc.documentosExigidos ?? []).find((d) => claveDoc(d) === "BL");
  const loExigeElCredito = lineaDelTransporte ? EXIGE_EMBARCADOR_BENEFICIARIO.test(lineaDelTransporte) : false;
  if (shipper && ctx.beneficiario && !coincideLugar(shipper, ctx.beneficiario)) {
    /*
     * El veredicto sale de `veredictoDeNombre` y no de `coincideLugar`, que es el comparador de
     * puertos: es la quinta regla de nombres de parte y entra por la puerta que *Bulgrains* abrió. Con
     * eso un nombre a distancia de tipeo va a verificar en vez de rechazar.
     */
    const v = loExigeElCredito ? veredictoDeNombre(shipper, ctx.beneficiario, creditoExigeIngles(lc)) : "OK";
    out.push(
      regla(
        "ucp-14k",
        loExigeElCredito ? "46A · Opinión R 531" : "UCP 600 14k",
        loExigeElCredito
          ? "El crédito exige que el embarcador sea el beneficiario"
          : "El embarcador del documento de transporte no tiene que ser el beneficiario",
        v,
        loExigeElCredito
          ? `el documento de transporte dice "${shipper}" y el crédito exige al beneficiario, "${ctx.beneficiario}": el artículo 14 (k) admite que no coincidan salvo que el crédito lo pida, y lo pide`
          : `el documento de transporte dice "${shipper}" y el beneficiario es "${ctx.beneficiario}": el artículo 14 (k) admite que no coincidan`,
      ),
    );
  }

  return out;
}

/* ─────────── multimodal, terrestre y courier (arts. 19, 24 y 25) ─────────── */

/**
 * Los lugares que fija el crédito, con la aclaración que traen los artículos 19 y 24.
 *
 * El 19 (a) (iii) dice que el documento cumple aunque además indique otro lugar, y aunque califique
 * el buque o el puerto como «intended». Esa palabra en un documento marítimo obliga a una anotación
 * de a bordo (art. 20); en uno multimodal, no. Compartir esta función entre los dos artículos
 * mantiene el criterio igual donde el texto es igual.
 */
/**
 * El veredicto de comparar un lugar del documento contra lo que dice el crédito.
 *
 * Cuando el crédito indica una zona y el documento un puerto concreto, el motor **no puede** saber
 * si ese puerto está dentro: no tiene geografía, y adivinarla sería inventar. Lo manda a verificar.
 * Marcar discrepancia sobre un embarque correcto —Rotterdam contra «EUROPEAN MAIN PORTS»— es peor
 * que pedir que alguien lo mire: la discrepancia falsa cuesta el fee, la demora y la confianza.
 */
/** Una barra entre dos palabras, que en un 44E suele separar alternativas y en un papel, puerto y país. */
const SOLO_UNA_BARRA = /[A-Z]{3,}\s*\/\s*[A-Z]{3,}/i;

function veredictoLugar(enDoc: string, delCredito: string, esLaCarga = false): { estado: EstadoRegla; nota: string } {
  /*
   * **Repetir la zona no es nombrar un puerto**, y eso el motor sí lo puede decidir.
   *
   * La licencia de la zona corre en una sola dirección: el crédito puede nombrar un área y el documento
   * tiene que nombrar **el puerto real que está dentro**. Si el papel copia el área —«ANY NORTH EUROPEAN
   * PORT» en el casillero del puerto de carga— no dice dónde cargó, y el motor le daba **OK** porque los
   * dos textos coinciden: el acierto más vacío que tenía esta familia.
   *
   * Lo decide el laudo DOCDEX 361, donde el panel rinde el párrafo G5 (g) de la ISBP 745 así: *«when a
   * credit indicates a geographical area or range of ports of loading, a charter party bill of lading is
   * to indicate **the actual port or ports of loading**, which are to be within that geographical area or
   * range of ports»*, y agrega que *«the charter party bill of lading need not indicate the geographical
   * area»*. O sea: el área es del crédito y el puerto es del papel.
   *
   * Y acá no corre el límite de la TA 862 —«no se leyó» contra «el papel no lo trae»— porque el campo está
   * cargado: lo que dice no es un puerto. La evidencia muestra el texto para que una persona lo vea de
   * entrada, que es lo que hace discutible un artefacto de carga.
   *
   * **Solo sobre el puerto de CARGA, y la asimetría es del negocio y no una prudencia:** la mercadería se
   * cargó en un lugar definido y el papel lo sabe, mientras el puerto de **descarga** puede estar sin
   * decidir cuando el conocimiento se emite —un fletamento con rango de descarga es redacción normal— y
   * eso ya está medido en el caso del CPBL con rango de puertos de descarga. El laudo habla de *«ports of
   * loading»* y el cambio no se extiende más allá de lo que decide.
   */
  /*
   * **Una barra en el casillero del documento no es, por sí sola, una zona (Opinión R 453).**
   *
   * `esZonaDeLugares` toma cualquier barra entre dos palabras por una lista de alternativas. En el 44E
   * de un crédito es lo razonable —«HAMBURG/ROTTERDAM»—; en el casillero de un conocimiento es casi
   * siempre «IZMIR/TURKEY», y con el crédito y el papel de R 453 diciendo los dos eso mismo la rama de
   * abajo daba DISCREPANCIA con «eso es la zona que nombra el crédito y no un puerto». Sin geografía no
   * se puede saber cuál de las dos cosas es, así que no se afirma ninguna.
   */
  const sinBarra = enDoc.replace(/\s*\/\s*/g, ", ");
  if (esLaCarga && SOLO_UNA_BARRA.test(enDoc) && !esZonaDeLugares(sinBarra)) {
    if (!esZonaDeLugares(delCredito)) {
      return coincideLugar(sinBarra, delCredito) ? { estado: "OK", nota: "" } : { estado: "DISCREPANCIA", nota: "" };
    }
    return {
      estado: "ATENCION",
      nota: " — el casillero trae una barra y el motor no sabe si separa dos puertos o un puerto y su país: si son dos puertos, el documento tiene que nombrar el puerto real de carga (laudo DOCDEX 361); si es puerto y país, cumple. Verificar en el papel",
    };
  }
  if (esLaCarga && esZonaDeLugares(enDoc)) {
    return {
      estado: "DISCREPANCIA",
      nota: " — eso es la zona que nombra el crédito y no un puerto: el documento tiene que indicar el puerto real de carga, que es lo que exige el inciso (a) (iii) y lo que el laudo DOCDEX 361 declara discrepancia válida (ISBP 745 G5 (g))",
    };
  }
  /*
   * **La zona franca es parte del nombre del lugar (Opinión R 594).** Crédito a «Alexandria Port (free
   * zone)», casillero «Alexandria», y la zona franca solo junto a la descripción de la mercadería:
   * *«A free zone is a specific part of the port … The fact that the bill of lading, in describing the
   * goods that had been shipped, quoted the term "CFR Alexandria Free Zone" does not infer that the
   * shipment was effected to the Free Zone area. The bill of lading is discrepant.»* El comparador daba
   * OK porque un nombre está contenido en el otro. Va en una sola dirección: si el crédito no la nombra,
   * que el papel la agregue no cambia nada.
   */
  const ZONA_FRANCA = /\bfree\s*(?:trade\s*)?zone\b|\bzona\s+franca\b|\bftz\b/i;
  if (
    ZONA_FRANCA.test(delCredito) &&
    !ZONA_FRANCA.test(enDoc) &&
    coincideLugar(enDoc, delCredito.replace(ZONA_FRANCA, " "))
  ) {
    return {
      estado: "DISCREPANCIA",
      nota: " — el crédito nombra la zona franca y el casillero no: una zona franca es una parte determinada del puerto, y que el documento la mencione en otro lado no dice que el embarque haya ido ahí (Opinión R 594 de la ICC)",
    };
  }
  if (coincideLugar(enDoc, delCredito)) return { estado: "OK", nota: "" };
  if (esZonaDeLugares(delCredito)) {
    return {
      estado: "ATENCION",
      nota: " — el crédito indica una zona o un rango de puertos, así que hay que verificar a mano que el lugar del documento esté dentro",
    };
  }
  return { estado: "DISCREPANCIA", nota: "" };
}

/**
 * Y sobre un documento **multimodal** el lugar de carga no se puede rechazar.
 *
 * La Opinión R 638 / TA 629 decide exactamente este rechazo —*«B/L doesn\'t show port of loading as
 * required under L/C field 44E»*, con el 44E diciendo Umea y el documento Hamburgo— y lo declara
 * inválido:
 *
 *   «The fact that Umea is not shown as the port of loading but as place of receipt reflects the
 *   nature of the multimodal transport that occurred. Hamburg, being shown as the port of loading,
 *   correctly reflects the transport from that port to Jebel Ali.»
 *
 * El motivo es la naturaleza del papel y no una tolerancia: *«Where a multimodal transport document is
 * required or allowed, a shipment from a port to a port is not envisaged»*. El lugar que el crédito
 * nombra aparece en el casillero de **lugar de recepción**, y ése es un casillero que el esquema no
 * tiene: el motor lee `puertoEmbarque` y en un multimodal eso es el puerto del tramo oceánico.
 *
 * Así que sale **ATENCION y no DISCREPANCIA**, con la Opinión a la vista y diciendo qué hay que mirar
 * en el papel. No OK: el documento podría de verdad estar cargando en un puerto que el crédito no
 * nombró, y afirmar que cumple sin ver el lugar de recepción sería inventar la mitad que falta.
 *
 * **El alcance es el que la Opinión decide y nada más:** solo el artículo 19. Sobre un marítimo del
 * artículo 20 un puerto de carga distinto sigue siendo discrepancia —el crédito nombró el puerto y el
 * papel es de puerto a puerto—.
 *
 * **Y el espejo del destino llegó con la Opinión R 355, que es el caso real que este comentario
 * esperaba.** El crédito pedía transporte «to East London (inland)» y admitía un multimodal; el papel
 * decía puerto de descarga **Port Elizabeth** y lugar de entrega **East London**. El panel empieza por
 * donde hay que empezar —*«The credit, as issued, was unworkable if the beneficiary had presented a
 * marine (port-to-port) bill of lading. The request for shipment to an inland destination could only be
 * achieved by the use of a multimodal transport document»*— y después transcribe el inciso, que lo dice
 * con todas las letras:
 *
 * > " ... indicates the place of taking in charge stipulated in the Credit which may be different from
 * > the port, airport or place of loading, and **the place of final destination stipulated in the Credit
 * > which may be different from the port, airport or place of discharge**".
 *
 * > In the credit under discussion, East London is the final destination stipulated in the credit,
 * > **which may be different from the port of discharge which is Port Elizabeth. There is no
 * > discrepancy.**
 *
 * **Y hace par con la Opinión R 348, que es la que decide el otro lado:** ahí el papel traía «Port of
 * discharge: Hong Kong» y «Place of destination: Shenzhen» contra un crédito que pedía «to Shenzhen», y
 * el panel dijo que *«Shenzhen should have been stated to be the port of discharge and not the place of
 * destination»* — **sobre un marítimo**. O sea que con un campo solo lo que manda depende del artículo:
 * en el 20 el puerto de descarga, en el 19 el destino final.
 *
 * **Y qué separa cada cosa, medido con el mutante y no supuesto:** el marítimo no pasa por acá. Los
 * artículos 20, 21 y 22 tienen su propio bucle en `reglasTransporte`, con ids `ucp-20a-iii-<campo>`, así
 * que **R 348 sigue en DISCREPANCIA por construcción** y lo que hay en el test es un guardián contra
 * unificar los dos caminos. Lo que `esMultimodal` separa es el **19 del 24**: quitando esa puerta se
 * rompe el ferroviario y el terrestre, y con razón — el «may be different» del texto es del inciso del
 * artículo 19 y el 24 (a) (iii) pide el lugar de embarque y el de destino que el crédito fija, sin esa
 * licencia.
 */
const NOTA_R355 =
  " — es un documento multimodal, así que ese casillero es el puerto de descarga del tramo oceánico y el lugar que nombra el crédito puede estar en el casillero de lugar de entrega o destino final, que el motor no lee: el inciso dice que el destino final del crédito **puede ser distinto** del puerto de descarga, y la Opinión R 355 declara que no hay discrepancia. Verificar en el papel el lugar de entrega";

const NOTA_R638 =
  " — es un documento multimodal, así que ese casillero es el puerto del tramo oceánico y el lugar que nombra el crédito puede estar en el casillero de lugar de recepción, que no se leyó en este papel: la Opinión R 638 / TA 629 declara inválido el rechazo por esto. Verificar en el papel el lugar de recepción";

/** Una casilla que el formulario trae y nadie llenó: «N/A», una raya, «NIL». No dice nada. */
const CASILLA_EN_BLANCO = /^\s*(?:n\s*\/\s*a|nil|none|no|not\s+applicable|[-\u2013\u2014.*x]+)\s*$/i;

/**
 * El nombre de un puerto como lo escribe un 44E de verdad —«MONTEVIDEO PORT IN URUGUAY», «PORT OF
 * BANGKOK», «BANGKOK, THAILAND»—: se corta en la coma o en el «in» que introduce el país y se sacan las
 * palabras que no nombran nada. Y si una anotación las trae todas, la anotación nombra ese puerto.
 */
function anotacionNombraElPuerto(anotacion: string, puerto: string): boolean {
  const delPuerto = norm(puerto.split(/,|\bin\b/i)[0] ?? "")
    .split(" ")
    .filter((w) => w.length > 2 && !GENERICAS_DE_LUGAR.has(w.toUpperCase()) && w !== "the");
  const enLaAnotacion = new Set(norm(anotacion).split(" "));
  return delPuerto.length > 0 && delPuerto.every((w) => enLaAnotacion.has(w));
}

function reglasLugares(
  doc: DocAnalizado,
  ctx: ContextoCredito,
  fuente: string,
  prefijo: string,
  comoSeLlama: [string, string],
  esMultimodal = false,
): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  for (const [k, delCredito, cual, sufijo] of [
    ["puertoEmbarque", ctx.puertoEmbarque, comoSeLlama[0], "carga"],
    ["puertoDestino", ctx.puertoDestino, comoSeLlama[1], "destino"],
  ] as const) {
    if (!delCredito) continue;
    const enDoc = val(doc, k);
    const id = `${prefijo}-${sufijo}`;
    out.push(
      enDoc
        ? (() => {
            const v = veredictoLugar(enDoc, delCredito, sufijo === "carga");
            /*
             * **Con la casilla «Place of receipt» leída, el aviso de R 638 se vuelve veredicto.**
             *
             * La Opinión dice dónde está el lugar que el crédito nombra —*«The fact that Umea is not shown
             * as the port of loading but as place of receipt reflects the nature of the multimodal
             * transport that occurred»*— y el inciso 19 (a) (iii) pide *«the place of dispatch, taking in
             * charge or shipment … stated in the credit»*. Así que si el lugar de recepción **es** el del
             * crédito, cumple; y si el papel trae la casilla y ni ella ni el puerto de carga son el lugar
             * del crédito, ya no hay casillero sin mirar que pueda salvarlo. Sin la casilla leída queda
             * el aviso de antes: saber menos no puede hacer que el motor concluya más.
             */
            const recepcion = esMultimodal && sufijo === "carga" ? val(doc, "lugarRecepcion") : null;
            if (v.estado === "DISCREPANCIA" && recepcion && !CASILLA_EN_BLANCO.test(recepcion)) {
              const r = veredictoLugar(recepcion, delCredito, true);
              return regla(
                id,
                fuente,
                `${cual} el que indica el crédito ("${delCredito}")`,
                r.estado,
                r.estado === "OK"
                  ? `el casillero de puerto de carga dice "${enDoc}" y el de lugar de recepción dice "${recepcion}", que es el lugar del crédito: en un documento multimodal el puerto de carga es el del tramo oceánico (Opinión R 638 / TA 629 de la ICC)`
                  : r.estado === "DISCREPANCIA"
                    ? `el casillero de puerto de carga dice "${enDoc}" y el de lugar de recepción dice "${recepcion}": ninguno de los dos es el lugar que indica el crédito`
                    : `el casillero de puerto de carga dice "${enDoc}" y el de lugar de recepción dice "${recepcion}"${r.nota}`,
              );
            }
            const ablanda = esMultimodal && v.estado === "DISCREPANCIA";
            const nota = sufijo === "carga" ? NOTA_R638 : NOTA_R355;
            return regla(
              id,
              fuente,
              `${cual} el que indica el crédito ("${delCredito}")`,
              ablanda ? "ATENCION" : v.estado,
              `el documento dice "${enDoc}"${ablanda ? nota : v.nota}`,
            );
          })()
        : sinLeer(id, fuente, `${cual} el que indica el crédito`, cual.toLowerCase()),
    );
  }
  return out;
}

/**
 * El documento que cubre al menos dos modos de transporte (art. 19).
 *
 * Se diferencia del marítimo en dos cosas que importan: la mercadería puede constar **despachada,
 * tomada a cargo o embarcada** —no hace falta que diga «a bordo»— y el transbordo se admite aunque
 * el crédito lo prohíba, siempre que todo el trayecto vaya en el mismo documento, que es
 * justamente lo que un documento multimodal hace.
 */
function reglasMultimodal(ctx: ContextoCredito, doc: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  const constancia = val(doc, "onBoard");
  /*
   * Y «received for shipment» **cuenta**, que es lo que la Opinión R 638 / TA 629 resuelve.
   *
   * El inciso pide que la mercadería conste «dispatched, taken in charge or shipped on board», y un
   * documento multimodal que dice «received for shipment» consta tomada a cargo: la conclusión de la
   * Opinión es explícita —*«Due to the fact that a multimodal transport has occurred, the transport
   * document marked "received for shipment" and dated as of that date is acceptable»*— y el análisis
   * explica por qué, *«Where a multimodal transport document is required or allowed, a shipment from a
   * port to a port is not envisaged»*.
   *
   * El motor lo mandaba a verificar: la lista de palabras tenía «shipped» y no «shipment», así que la
   * leyenda más corriente de un multimodal salía ATENCION. No era un falso positivo —ATENCION no
   * rechaza— pero era el motor sin concluir sobre lo único que el artículo 19 tiene de propio.
   *
   * **El alcance está en que esta regla es solo del artículo 19.** Sobre un marítimo del artículo 20
   * «received for shipment» no alcanza y eso lo decide `ucp-20a-ii`, que pide la anotación de a bordo
   * con fecha y no se tocó. Y si el crédito pidió el documento «on board», la exigencia la mira
   * `ucp-14a-on-board` con los dos frenos de R 638 y R 641.
   */
  const CONSTA_19A_II = /dispatch|taken in charge|shipped|shipment|on board|despach|tomad|recib/i;
  out.push(
    constancia
      ? regla(
          "ucp-19a-ii",
          "UCP 600 19a-ii",
          "La mercadería consta despachada, tomada a cargo o embarcada en el lugar del crédito",
          CONSTA_19A_II.test(constancia) ? "OK" : "ATENCION",
          `dice "${constancia}"`,
        )
      : sinLeer(
          "ucp-19a-ii",
          "UCP 600 19a-ii",
          "La mercadería consta despachada, tomada a cargo o embarcada",
          "esa constancia",
        ),
  );

  out.push(
    ...reglasLugares(
      doc,
      ctx,
      "UCP 600 19a-iii",
      "ucp-19a-iii",
      ["Lugar de despacho o toma a cargo", "Lugar de destino final"],
      true,
    ),
  );

  if (ctx.transbordo && /not\s+allowed|prohib/i.test(ctx.transbordo)) {
    out.push(
      regla(
        "ucp-19c-ii",
        "UCP 600 19c-ii",
        "El transbordo no hace discrepante a un documento multimodal",
        "OK",
        `el crédito dice "${ctx.transbordo}", pero el artículo 19 (c) (ii) lo admite mientras todo el trayecto vaya en el mismo documento`,
      ),
    );
  }

  return out;
}

/**
 * Lo que el crédito pidió «on board» y el artículo 19 no exige.
 *
 * El artículo 19 admite que la mercadería conste **despachada, tomada a cargo o embarcada**: a un
 * documento multimodal no se le pide la anotación de a bordo. Pero un crédito puede pedirla, y
 * entonces la pide: *«the credit expressly requires presentation of a "full set clean on board bill
 * of lading." Consequently, the document must be examined under UCP 600 article 20 […] the
 * discrepancy raised by the issuing bank is valid.»*
 *
 * El caso de la fuente es exactamente ese: un «Multimodal Transport Bill of Lading» con la leyenda
 * «Received for Shipment» y sin anotación de a bordo, contra un 46A que pedía «Full set clean on
 * board bill of lading». El motor clasificaba el papel como multimodal por su título, lo examinaba
 * con el artículo 19 —que no pide «on board»— y la exigencia del crédito **no la miraba nadie**.
 *
 * El fundamento no es el artículo 19 ni el 20: es el **14 (a)**, que es lo que hace que esto se
 * pueda afirmar sin el texto de la ISBP. Los documentos se examinan contra los términos del crédito,
 * y acá el crédito escribió «on board».
 *
 * **El alcance es angosto a propósito, y es la mitad de la decisión.** Corre solo sobre un documento
 * **multimodal**:
 *
 * - sobre un marítimo, un sea waybill o un fletamento la anotación ya la exige el propio artículo
 *   (`ucp-20a-ii`), así que esto sería una segunda línea diciendo lo mismo;
 * - sobre un **aéreo, terrestre o courier no corre nunca**, aunque el crédito escriba «on board».
 *   Un air waybill no dice «on board» jamás, y rechazarlo por no parecerse a un marítimo es el error
 *   que las tres reglas del artículo 23 existen para evitar. Si un crédito pide «on board air
 *   waybill» el problema está en el crédito, y eso lo mira `emision.ts`.
 *
 * Y la otra mitad del par dice qué **no** hay que hacer con esto: un conocimiento titulado
 * «port-to-port» con un lugar de recepción interior y pre-acarreo por camino **no** es un documento
 * multimodal —*«a bill of lading showing either an inland point or other port would be acceptable
 * provided that a valid on board notation was included»* (R 280)— así que la clase sigue saliendo de
 * lo que el papel dice de sí mismo y no de que tenga pre-acarreo.
 */
function reglaOnBoardQuePideElCredito(
  doc: DocAnalizado,
  exigidos: string[],
  condicionesAdicionales: string[] = [],
): ReglaPresentacion[] {
  /*
   * La línea del transporte se busca con `claveDoc` y no con un patrón propio.
   *
   * El patrón de acá decía `/bill of lading|transport document|conocimiento/` y no reconocía
   * «MARINE BILL(S) OF LADING» —el plural entre paréntesis de la Opinión R 638 / TA 629— ni «3/3
   * ORIGINAL B/LS» ni un documento multimodal titulado de cualquiera de las otras seis maneras. O sea
   * que la regla se salteaba en silencio, que es el mismo defecto que la batería de `apareo-46a`
   * existe para frenar, cometido con un patrón paralelo al que esa batería cubre.
   */
  const lineaDeTransporte = exigidos.find((d) => claveDoc(d) === "BL");
  if (!lineaDeTransporte || !/\bon\s*board\b|\bshipped\s+on\s+board\b|a\s+bordo/i.test(lineaDeTransporte)) {
    return [];
  }

  /*
   * Y el freno que trajo R 638 / TA 629: **si el crédito permite el multimodal, el «on board» no se
   * le exige.**
   *
   * En esa Opinión el 46A pide «full set of at least 3/3 original clean on board marine bill(s) of
   * lading» y una condición adicional dice «Multimodal transport document is acceptable». El banco
   * rechazó y la ICC declaró el rechazo inválido: las palabras «on board» pertenecen a la alternativa
   * del marítimo, y quien escribió el crédito así carga con la ambigüedad —*«it can only be the
   * issuing bank (and ultimately, the applicant) that bears the risk of such ambiguity»*—. La
   * conclusión es explícita: *«Due to the fact that a multimodal transport has occurred, the transport
   * document marked "received for shipment" and dated as of that date is acceptable.»*
   *
   * El discriminador es de quién cuelgan las palabras, y lo decide la línea misma:
   *
   * - si la línea que dice «on board» **nombra el documento multimodal** —«clean on board multimodal
   *   transport document», que es el crédito de R 641 / TA 650rev— el crédito sí la pidió para este
   *   papel y la regla corre;
   * - si la línea nombra un **marítimo** y el permiso del multimodal está en otra parte, manda R 638 y
   *   la regla no se emite.
   *
   * Sin este freno el motor producía sobre los hechos de R 638 una discrepancia que la ICC declara
   * inválida, con texto oficial en contra.
   */
  const laLineaNombraElMultimodal = /multimodal|combined transport|intermodal|through bill/i.test(lineaDeTransporte);
  /*
   * **Y el freno del freno, que es la Opinión R 461: admitir el multimodal no quita el «on board» solo.**
   *
   * R 461 tiene la misma forma que R 638 y el veredicto opuesto. El 46A pedía «Clean on board bill of
   * lading drawn to order and blank endorsed», el crédito se enmendó a «Combined Transport Document
   * acceptable» y se presentó un «received for shipment»:
   *
   *   «However, in this case, the requirements for the completion of the document were not amended, only
   *   the type of transport document that was required. The requirement that the document indicate "on
   *   board" was not amended. The transport document that was submitted should have given an on board
   *   notation.»
   *
   * Lo que separa a las dos es mecánico: en R 638 la línea nombra un documento **marítimo** —«marine
   * bill(s) of lading»— y entonces hay una alternativa a la que el «on board» puede pertenecer; en R 461
   * dice «bill of lading» a secas, que es el término que el propio crédito después abre a un combinado,
   * y la exigencia queda en pie. El freno pedía solo que la línea **no nombrara un multimodal**, así que
   * sobre los hechos de R 461 el motor no emitía nada: una discrepancia que la ICC declara válida y que
   * no aparecía en ninguna parte.
   *
   * Y R 461 es, a fortiori, la Opinión que le faltaba a la rama sin permiso —que descansaba en el blog
   * del autor de la ISBP—: si el «on board» sobrevive a un crédito que admite el combinado, sobrevive a
   * uno que no lo admite.
   *
   * **Y una prohibición no es un permiso.** El patrón encontraba «acceptable» adentro de «NOT
   * ACCEPTABLE», así que un 47A que **prohíbe** el multimodal apagaba la exigencia igual que uno que lo
   * admite. Se mira frase por frase, para que la negación de otra frase de la misma condición —«…IS
   * ACCEPTABLE. SHORT FORM B/L NOT ACCEPTABLE»— no anule el permiso.
   */
  const laLineaNombraUnMaritimo = /\b(marine|ocean|mar[ií]timo)\b/i.test(lineaDeTransporte);
  const permitido = condicionesAdicionales
    .flatMap((c) => c.split(/[.;]\s+|[.;]$/))
    .some(
      (frase) =>
        /multimodal|combined transport|intermodal/i.test(frase) &&
        /acceptable|allowed|permitted|acepta|permit/i.test(frase) &&
        !/\b(not|no|never|nor|neither)\b|unacceptable|inaceptable|prohib/i.test(frase),
    );
  if (permitido && laLineaNombraUnMaritimo && !laLineaNombraElMultimodal) return [];
  const elPermisoNoLaQuita =
    permitido && !laLineaNombraElMultimodal
      ? " Que el crédito admita el documento multimodal no quita esa exigencia: la línea del 46A no nombra un documento marítimo al que el «on board» pueda pertenecer. Opinión R 461 de la ICC —cambió el tipo de documento, no lo que el documento tiene que decir—, a diferencia de R 638 / TA 629, donde la línea pedía un conocimiento marítimo"
      : "";
  const constancia = val(doc, "onBoard");
  if (!constancia) {
    return [
      sinLeer(
        "ucp-14a-on-board",
        "UCP 600 14a",
        "El crédito pide el documento «on board» y el documento lo evidencia",
        "la anotación de a bordo",
      ),
    ];
  }
  const estaABordo = /\bon\s*board\b|\bshipped\b|a\s+bordo|embarcad/i.test(constancia);
  /*
   * Y si está a bordo, **con qué fecha**, que es la mitad que faltaba.
   *
   * La Opinión R 641 / TA 650rev contesta exactamente este supuesto —un multimodal contra un crédito
   * que pidió «clean on board multimodal transport document», con la anotación agregada aparte y sin
   * fecha dentro de ella— y le da la razón al banco que rechazó:
   *
   *   «A dated on board notation is clearly required when the credit so requests. It is also required
   *   when the document evidences the first leg of the carriage as a sea shipment from the place
   *   stated in the credit.»
   *
   * Hasta acá esta regla miraba la palabra y no la fecha, así que un conocimiento sin fecha de
   * embarque en ninguna parte salía OK.
   *
   * **Sale ATENCION y no DISCREPANCIA, y el motivo es el párrafo 2 de la misma conclusión:**
   *
   *   «Where a transport document is pre-printed shipped on board, the date of issuance would be
   *   deemed to be the date of shipment.»
   *
   * O sea que el mismo texto significa dos cosas distintas según venga **preimpreso** —y entonces
   * rige la fecha de emisión y el documento cumple— o **agregado** —y entonces no hay fecha de
   * embarque y la discrepancia vale—. El campo trae un solo texto copiado del papel, y «SHIPPED ON
   * BOARD» se escribe igual en los dos. Rechazar un conocimiento preimpreso sería el falso positivo
   * que mata la adopción; dejar pasar uno agregado sin fecha es lo que hacía antes. Lo defendible es
   * ponerlo delante de una persona nombrando la Opinión, que es lo que hace.
   *
   * R 642 / TA 666rev lo amplía a cuatro variantes de leyenda preimpresa y no mueve la conclusión:
   * «the same conclusion will apply notwithstanding the type or title of document presented».
   */
  const conFecha = fechaEnTexto(constancia) !== null;
  return [
    regla(
      "ucp-14a-on-board",
      "UCP 600 14a",
      "El crédito pide el documento «on board» y el documento lo evidencia con fecha",
      estaABordo ? (conFecha ? "OK" : "ATENCION") : "DISCREPANCIA",
      estaABordo
        ? conFecha
          ? `el 46A pide "on board" y el documento dice "${constancia}"`
          : `el 46A pide "on board" y el documento dice "${constancia}" — no se le leyó una fecha: la Opinión R 641 / TA 650rev pide la anotación fechada cuando el crédito la pide, salvo que la leyenda venga preimpresa, y entonces rige la fecha de emisión. Verificar en el papel si está preimpresa o agregada`
        : `el 46A pide "on board" y el documento dice "${constancia}": el artículo 19 admite que conste tomada a cargo, pero este crédito pidió a bordo.${elPermisoNoLaQuita}`,
    ),
  ];
}

/**
 * Carretera, ferrocarril o vía navegable (art. 24).
 *
 * Lo propio de este artículo son los originales: un documento de carretera tiene que ser el
 * original para el expedidor —o no llevar marca de para quién es— y uno ferroviario marcado
 * «duplicate» se acepta como original. Esa última es la que hace rechazar de más, porque la palabra
 * «duplicate» en cualquier otro documento significa lo contrario.
 */
function reglasTerrestre(ctx: ContextoCredito, doc: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  const emision = val(doc, "fechaDocumento");
  const recepcion = val(doc, "onBoard");
  out.push(
    emision || recepcion
      ? regla(
          "ucp-24a-ii",
          "UCP 600 24a-ii",
          "La fecha de embarque es la del sello de recepción o, si no lo hay, la de emisión",
          "OK",
          recepcion
            ? `rige el sello de recepción, "${recepcion}"`
            : `no se leyó sello de recepción: rige la fecha de emisión, "${emision}"`,
        )
      : sinLeer("ucp-24a-ii", "UCP 600 24a-ii", "Fecha de recepción o de emisión", "la fecha"),
  );

  out.push(...reglasLugares(doc, ctx, "UCP 600 24a-iii", "ucp-24a-iii", ["Lugar de embarque", "Lugar de destino"]));

  const marca = val(doc, "juegoOriginales");
  const esFerroviario = /rail|ferrocarril|tren|waterway|navegable/i.test(val(doc, "tipoTransporte") ?? "");
  if (marca) {
    const duplicado = /duplicate|duplicado/i.test(marca);
    /*
     * **«Duplicate» sobre un documento de carretera es discrepancia (Opinión R 851 / TA 781rev).** El
     * 24 (b) (ii) lo admite como original solo en el ferroviario — *«no such allowance is made for road
     * transport documents»* — y el párrafo de la ISBP sobre «Original / Duplicate / Triplicate» no se
     * aplica porque las UCP definen acá qué es el original. Solo concluye cuando la marca dice
     * «duplicate» **y nada más**: si también dice «original» o para quién es el ejemplar, hay dos
     * ejemplares transcritos en un campo y eso se mira.
     */
    const soloDuplicado = duplicado && !/original|consignor|shipper|sender|exp[eé]did|remitente|cargador/i.test(marca);
    out.push(
      regla(
        "ucp-24b",
        esFerroviario ? "UCP 600 24b-ii" : "UCP 600 24b-i",
        esFerroviario
          ? "Un documento ferroviario marcado «duplicate» se acepta como original"
          : "El documento es el original para el expedidor o no lleva marca de destinatario",
        esFerroviario || !duplicado ? "OK" : soloDuplicado ? "DISCREPANCIA" : "ATENCION",
        esFerroviario && duplicado
          ? `dice "${marca}", y el artículo 24 (b) (ii) lo acepta como original`
          : soloDuplicado
            ? `dice "${marca}": el artículo 24 (b) (ii) admite la marca «duplicate» solo en un documento ferroviario, y sobre uno de carretera indica que no es el original (Opinión R 851 de la ICC)`
            : `dice "${marca}"`,
      ),
    );
  }

  return out;
}

/**
 * Recibo de courier, de correo o certificado de imposición (art. 25).
 *
 * Es el más corto de los siete y lo que pide es poco: quién es el courier, su sello o firma, y la
 * fecha de recogida o de recibo, que es la fecha de embarque. No hay originales ni juego que
 * comprobar.
 */
function reglasCourier(doc: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  const nombre = val(doc, "tipoTransporte");

  /*
   * La firma y el sello no se leen de un escaneo con la confianza que haría falta para dictaminar,
   * así que esto va como verificación a mano, igual que en el resto del motor: el examinador mira
   * el papel. Decir «OK» sobre una firma que nadie miró sería lo único peor que no decir nada.
   */
  out.push(
    regla(
      "ucp-25a-i",
      "UCP 600 25a-i",
      "El recibo nombra al courier y está sellado o firmado por él",
      "ATENCION",
      nombre ? `el documento se titula "${nombre}": verificar el sello o la firma a mano` : "verificar a mano",
    ),
  );

  const fecha = val(doc, "fechaDocumento");
  out.push(
    fecha
      ? regla(
          "ucp-25b",
          "UCP 600 25b",
          "La fecha de recogida o de recibo es la fecha de embarque",
          "OK",
          `rige la fecha del recibo, "${fecha}"`,
        )
      : sinLeer("ucp-25b", "UCP 600 25b", "Fecha de recogida o de recibo", "la fecha del recibo"),
  );

  return out;
}

/* ──────────────────── transporte aéreo (art. 23) ──────────────────── */

/**
 * El documento de transporte aéreo.
 *
 * Tres de estas reglas existen porque son las que un examinador se equivoca, y las tres en la misma
 * dirección: rechazar un aéreo por no parecerse a un marítimo. El artículo las resuelve
 * expresamente, así que acá se aplican a favor del documento y se deja dicho por qué.
 */
function reglasAereo(ctx: ContextoCredito, awb: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  // 23a-ii: la mercadería tiene que constar aceptada para transporte —no «a bordo», que es marítimo
  const aceptado = val(awb, "onBoard");
  out.push(
    aceptado
      ? regla(
          "ucp-23a-ii",
          "UCP 600 23a-ii",
          "El documento indica que la mercadería fue aceptada para transporte",
          /accept|received|taken in charge|recib/i.test(aceptado) ? "OK" : "ATENCION",
          `dice "${aceptado}"`,
        )
      : sinLeer("ucp-23a-ii", "UCP 600 23a-ii", "La mercadería consta aceptada para transporte", "esa indicación"),
  );

  /*
   * 23a-iii: la fecha de emisión es la de embarque, salvo notación expresa del embarque real.
   *
   * Y el artículo lo dice con todas las letras: cualquier otra información sobre el número y la
   * fecha del vuelo NO se tiene en cuenta para determinar la fecha de embarque. Es la trampa del
   * artículo: el air waybill trae un recuadro con vuelo y fecha que suele ser posterior, y tomarla
   * corre el embarque unos días —a veces contra el límite del 44C— por un dato que no cuenta.
   */
  const emision = val(awb, "fechaDocumento");
  const notacion = val(awb, "onBoard") ?? "";
  const esSoloVuelo = /flight|vuelo/i.test(notacion) && !/actual date of shipment|fecha real/i.test(notacion);
  /*
   * **La fecha de emisión que falta, cuando quien examina lo afirma** (Opinión TA 862).
   *
   * Con el campo vacío esta regla manda a verificar, porque no sabe si la fecha falta o si nadie la
   * cargó. Marcada «no figura en el papel» ya no es silencio, y la Opinión no deja margen: «An air
   * transport document must always include a date of issuance». La notación de vuelo no la salva —es
   * justo lo que el banco presentador argumentó y la ICC rechazó—, así que la rama no depende de que
   * la haya: solo la cita cuando está. Lo leído manda sobre la marca.
   */
  const faltaLaEmision = !emision && awb.campos.fechaDocumento?.ausente === true;
  out.push(
    faltaLaEmision
      ? regla(
          "ucp-23a-iii",
          "UCP 600 23a-iii",
          "Fecha de emisión del documento aéreo",
          "DISCREPANCIA",
          notacion
            ? `quien examinó indicó que el documento no trae fecha de emisión, y dice "${notacion}": un documento de transporte aéreo tiene que indicar siempre su fecha de emisión${esSoloVuelo ? ", y la del vuelo no la reemplaza" : ""} (Opinión TA 862)`
            : "quien examinó indicó que el documento no trae fecha de emisión: un documento de transporte aéreo tiene que indicar siempre su fecha de emisión (Opinión TA 862)",
        )
      : emision
        ? regla(
            "ucp-23a-iii",
            "UCP 600 23a-iii",
            "La fecha de embarque es la de emisión, salvo notación del embarque real",
            "OK",
            esSoloVuelo
              ? `rige la fecha de emisión, "${emision}": el número de vuelo y su fecha no cuentan para determinar la fecha de embarque`
              : `rige la fecha de emisión, "${emision}"`,
          )
        : esSoloVuelo
          ? /*
             * Sin fecha de emisión y con una notación de vuelo: el aviso nombra la Opinión TA 862.
             *
             * El motor no puede concluir, y el motivo es el límite más de fondo que tiene: un campo vacío
             * significa las dos cosas a la vez —que el papel no trae la fecha, que es la discrepancia que
             * la ICC declara válida, o que nadie la cargó todavía, que no es nada—. Eso lo resuelve el
             * tercer estado del campo («no figura en el papel»), que es la rama de arriba: sin esa marca,
             * esta sigue avisando.
             *
             * Lo que sí puede hacer es no dejar al examinador buscando la Opinión: la frase le dice qué
             * mirar y cuál es la respuesta si el papel de verdad no la trae.
             *
             *   «The date of issuance of an air transport document will be considered as the date of
             *   shipment, unless the air transport document contains a specific notation of the actual
             *   date of shipment. However, neither UCP 600 nor ISBP 745 indicates that the reverse is
             *   permitted. An air transport document must always include a date of issuance.»
             */
            regla(
              "ucp-23a-iii",
              "UCP 600 23a-iii",
              "Fecha de emisión del documento aéreo",
              "ATENCION",
              `no se leyó la fecha de emisión y el documento trae una notación de vuelo, "${notacion}": si el papel no trae fecha de emisión es discrepancia, porque la del vuelo no la reemplaza (Opinión TA 862). Verificar en el papel`,
            )
          : sinLeer("ucp-23a-iii", "UCP 600 23a-iii", "Fecha de emisión del documento aéreo", "la fecha de emisión"),
  );

  // 23a-iv: aeropuerto de salida y de destino, los que fija el crédito
  for (const [k, delCredito, cual] of [
    ["puertoEmbarque", ctx.puertoEmbarque, "de salida"],
    ["puertoDestino", ctx.puertoDestino, "de destino"],
  ] as const) {
    if (!delCredito) continue;
    const enDoc = val(awb, k);
    const id = `ucp-23a-iv-${k === "puertoEmbarque" ? "carga" : "destino"}`;
    out.push(
      enDoc
        ? (() => {
            const v = veredictoLugar(enDoc, delCredito);
            return regla(
              id,
              "UCP 600 23a-iv",
              `Aeropuerto ${cual} el que indica el crédito ("${delCredito}")`,
              v.estado,
              `el documento dice "${enDoc}"${v.nota}`,
            );
          })()
        : sinLeer(id, "UCP 600 23a-iv", `Aeropuerto ${cual} el que indica el crédito`, `el aeropuerto ${cual}`),
    );
  }

  /*
   * 23a-v: alcanza el original del expedidor, aunque el crédito pida el juego completo.
   *
   * El crédito del caso dice «FULL SET OF (3/3) ORIGINAL BILLS OF LADING». En un aéreo eso no se
   * puede cumplir: de los tres originales que emite el transportista, al expedidor le queda uno.
   * El artículo lo resuelve a favor del documento, así que exigir el juego sería rechazar lo único
   * que se entrega.
   */
  const juego = val(awb, "juegoOriginales");
  out.push(
    regla(
      "ucp-23a-v",
      "UCP 600 23a-v",
      "Basta el original para el expedidor, aunque el crédito pida el juego completo",
      "OK",
      juego
        ? `el documento dice "${juego}"; el artículo 23 (a) (v) admite el original del expedidor aunque el crédito exija el juego completo`
        : "el artículo 23 (a) (v) admite el original del expedidor aunque el crédito exija el juego completo",
    ),
  );

  /*
   * 23c-ii: el transbordo se acepta aunque el crédito lo prohíba.
   *
   * Otra que el artículo resuelve expresamente y que a un examinador acostumbrado al marítimo le
   * sale al revés: en el 20 el transbordo prohibido es discrepancia, en el aéreo no.
   */
  if (ctx.transbordo && /not\s+allowed|prohib/i.test(ctx.transbordo)) {
    out.push(
      regla(
        "ucp-23c-ii",
        "UCP 600 23c-ii",
        "El transbordo no hace discrepante a un documento aéreo",
        "OK",
        `el crédito dice "${ctx.transbordo}", pero el artículo 23 (c) (ii) lo admite aunque el crédito lo prohíba`,
      ),
    );
  }

  return out;
}

/**
 * Con qué capacidad se firmó el documento de transporte — el inciso (a) (i) de los siete artículos.
 *
 * Es de lo primero que mira un examinador y el motor no lo miraba: no existía ninguna regla del
 * inciso (a) (i) en ningún artículo del 19 al 25. Se miraban puertos, anotación de a bordo,
 * originales, transbordo y cláusulas, y no quién firma.
 *
 * **Lo que decide es la capacidad declarada contra la clase del documento**, porque las capacidades
 * admitidas no son las mismas: el artículo 22 admite capitán, armador o fletador y **no** al
 * transportista, al revés que el 20. Un conocimiento de fletamento firmado «as agent for the
 * carrier» es discrepante (Opinión R834 / TA 793rev) y el mismo bloque de firma en un conocimiento
 * marítimo está perfecto.
 *
 * Tres decisiones, y las tres son para no rechazar lo conforme:
 *
 * 1. **Una capacidad que no se reconoce nunca da discrepancia.** Sale a verificar citando el texto.
 *    Los bloques de firma se redactan de mil formas y el repositorio ya pagó el precio de concluir
 *    sobre prosa; acá, además, la dirección del error sería la cara — rechazar un documento bien
 *    firmado por no haber entendido cómo lo escribieron.
 * 2. **No se comparan nombres.** La Opinión R754 / TA 750rev resuelve justamente eso: un
 *    conocimiento firmado por una **sucursal** del transportista, con un nombre distinto del de la
 *    casa matriz, cumple — *«Neither is the fact that the name of the branch differs from the name
 *    of the carrier»*. Una regla que exigiera que el firmante se llame como el transportista
 *    rechazaría a media línea marítima.
 * 3. **Con la clase sin determinar no se dictamina.** Las capacidades dependen del artículo, y el
 *    artículo de la clase que no se pudo determinar es una suposición.
 *
 * Lo que esta regla **no** mira, y conviene que esté dicho: la otra mitad del inciso, que el
 * documento **nombre** al transportista. El nombre suele venir en el mismo bloque o en el membrete,
 * y afirmar que falta leyendo este campo sería afirmar sobre lo que no se extrajo.
 */
function reglaFirmaTransporte(bl: DocAnalizado, modo: ModoTransporte): ReglaPresentacion[] {
  const fuente = fuenteDelInciso(modo, "a-i");
  const texto = val(bl, "firmaTransporte");
  if (!texto) {
    return [
      sinLeer(
        "ucp-firma-transporte",
        fuente,
        "Con qué capacidad se firmó el documento de transporte",
        "el bloque de firma",
      ),
    ];
  }

  /*
   * **Dos transportistas en el mismo papel, y ninguno dicho «sucesivo» (Opinión R 632).**
   *
   * Es el par de R 466. Un CMR trae una casilla para el transportista (16), otra para los sucesivos
   * (17) y otra para la firma (23). Si la 16 nombra a uno y en la 23 firma **otro** que no está en la
   * 17: *«The CMR evidences two carrier names, and therefore there is no clear indication of the party
   * that is acting as carrier … ICC Opinion R 466 is not applicable in this case … the CMR is
   * discrepant.»* El motor leía «firma el transportista» y daba OK.
   *
   * Solo corre cuando el texto trae **los dos rótulos** —el del transportista y el de la firma—, que es
   * como una persona o el lector transcriben un formulario con casillas. Una firma corriente —«X AS
   * CARRIER», «Y AS AGENT FOR THE CARRIER X»— no entra: ahí el agente y el transportista son dos
   * nombres a propósito, y eso es lo que el artículo admite.
   */
  const SEPARA = /\s*(?:·|\||\/|;|\bBOX\s*\d+\b)\s*/i;
  const tramos = texto
    .split(SEPARA)
    .map((t) => t.trim())
    .filter(Boolean);
  /* «TRANSPORTEUR» es el rótulo francés del formulario CMR, que es el idioma en que nació (Opinión R 763). */
  const TRANSPORTISTA = "(?:CARRIERS?|TRANSPORTERS?|TRANSPORTEURS?)";
  const ROTULO_NOMBRADO = new RegExp(`^${TRANSPORTISTA}\\s*:\\s*`, "i");
  const ROTULO_FIRMA = new RegExp(`^SIGNATURE\\b[^:]*\\b${TRANSPORTISTA}\\s*:\\s*`, "i");
  const ROTULO_SUCESIVO = new RegExp(
    `^(?:SUCCESSIVE\\s+${TRANSPORTISTA}|${TRANSPORTISTA}\\s+SUCCESSIVE)\\s*:\\s*`,
    "i",
  );
  const limpio = (t: string, rotulo: RegExp) =>
    t
      .replace(rotulo, "")
      .replace(/\bAS\s+(?:SUCCESSIVE\s+)?CARRIER\b.*$/i, "")
      .trim();
  const valorDe = (rotulo: RegExp) => {
    const t = tramos.find((x) => rotulo.test(x));
    return t ? limpio(t, rotulo) : null;
  };
  /*
   * **La casilla del transportista puede traer dos sellos (Opinión R 838 / TA 819rev).** Se juntan los
   * tramos rotulados y los que vienen **sin rótulo** inmediatamente después: «CARRIER: A; B» son dos
   * nombres en la misma casilla, que es como se transcriben dos sellos.
   */
  const CON_ROTULO = /^[A-Z][A-Z ]*:/i;
  const nombrados: string[] = [];
  let enLaCasilla = false;
  for (const t of tramos) {
    if (ROTULO_NOMBRADO.test(t)) {
      enLaCasilla = true;
      const n = limpio(t, ROTULO_NOMBRADO);
      if (n) nombrados.push(n);
    } else if (enLaCasilla && !CON_ROTULO.test(t)) {
      nombrados.push(t);
    } else {
      enLaCasilla = false;
    }
  }
  const nombrado = nombrados[0] ?? null;
  const firmante = valorDe(ROTULO_FIRMA);
  const sucesivos = valorDe(ROTULO_SUCESIVO);
  /* Una firma sin sello ni nombre: el papel dice que alguien firmó y no quién. */
  const firmaSinNombre =
    firmante !== null &&
    /^(?:(?:HAND\s*WRITTEN|MANUAL|ILLEGIBLE)\s+)?(?:SIGNATURE|SIGNED)\b|\b(?:WITHOUT|NO)\s+(?:ANY\s+)?STAMP\b|^ILLEGIBLE\b/i.test(
      firmante,
    );
  const es = (a: string, b: string) => comparaISBP(a, b) !== "DISTINTO";
  const TITULO = "Con qué capacidad se firmó el documento de transporte";

  if (nombrados.length >= 2 && firmante !== null) {
    const quien = firmaSinNombre ? null : nombrados.find((n) => es(n, firmante));
    return [
      quien
        ? regla(
            "ucp-firma-transporte",
            fuente,
            TITULO,
            "OK",
            `la casilla del transportista trae ${nombrados.length} nombres y la de la firma lleva el sello de uno de ellos, "${quien}": eso lo identifica como el transportista (Opinión R 838 de la ICC)`,
          )
        : regla(
            "ucp-firma-transporte",
            fuente,
            TITULO,
            "DISCREPANCIA",
            `la casilla del transportista trae ${nombrados.length} nombres y la de la firma dice "${firmante}", que no identifica a ninguno de ellos: el documento no indica quién es el transportista (Opinión R 838 de la ICC)`,
          ),
    ];
  }

  if (nombrado && firmante && !firmaSinNombre) {
    if (es(nombrado, firmante)) {
      return [
        regla(
          "ucp-firma-transporte",
          fuente,
          TITULO,
          "OK",
          `firma "${firmante}" en la casilla de la firma del transportista, y es el que la casilla del transportista nombra (Opinión R 838 de la ICC)`,
        ),
      ];
    }
    if (sucesivos && es(sucesivos, firmante)) {
      return [
        regla(
          "ucp-firma-transporte",
          fuente,
          TITULO,
          "OK",
          `firma "${firmante}" en la casilla de la firma del transportista, y figura como transportista sucesivo (Opiniones R 466 y R 838 de la ICC)`,
        ),
      ];
    }
    return [
      regla(
        "ucp-firma-transporte",
        fuente,
        TITULO,
        "DISCREPANCIA",
        `el documento nombra como transportista a "${nombrado}" y en la casilla de la firma del transportista firma "${firmante}", que no figura como transportista sucesivo: con dos nombres no queda claro quién actúa como transportista (Opinión R 632 de la ICC; la R 466, que admite al sucesivo, no se aplica)`,
      ),
    ];
  }

  const { capacidad, porAgente, ambigua, sinCapacidadDelFirmante } = leerFirma(texto);
  const admitidas = capacidadesAdmitidas(modo);
  const comoLasLlama = admitidas.map((c) => NOMBRE_CAPACIDAD[c]).join(", ");

  /*
   * **Firma uno por cuenta de otro y no dice en calidad de qué (Opinión TA 890).**
   *
   * Es la única forma de bloque de firma en la que el motor **rechaza por lo que falta** y no por lo que
   * dice, y por eso es angosta: `firmaSinCapacidad` la reconoce solo cuando el bloque empieza por el
   * firmante, nombra al tercero con su capacidad detrás y no trae la palabra «agent» en ninguna parte. Una
   * capacidad que simplemente no se reconoce sigue saliendo en ATENCION, más abajo.
   *
   * Al courier no le toca: el artículo 25 pide el sello o la firma del servicio nombrado y no conoce agentes.
   */
  if (sinCapacidadDelFirmante && modo !== "COURIER") {
    const { firmante, por, capacidad: delTercero } = sinCapacidadDelFirmante;
    return [
      regla(
        "ucp-firma-transporte",
        fuente,
        "Con qué capacidad se firmó el documento de transporte",
        "DISCREPANCIA",
        `dice "${texto}": "${firmante}" firma por cuenta de "${por}", a quien nombra como ${NOMBRE_CAPACIDAD[delTercero]}, y no dice con qué capacidad firma — "on behalf of" no quita la exigencia de indicar que actúa como agente (Opinión TA 890 de la ICC, que da por correcta la forma "as agent on behalf of")`,
      ),
    ];
  }

  /*
   * **El bloque que declara más de una capacidad tiene su propia evidencia (Opinión R 354).**
   *
   * No es el mismo hecho que una capacidad que no se reconoce: acá el papel dice **las dos** y lo que
   * falta es saber en cuál firma. El panel lo decide sobre un preimpreso que dice «for the master/for
   * the carrier» y concluye que *«the capacity in which the agent is signing is unclear»* — pero dice
   * también que lo correcto era **tachar una**, y una tachadura es lo que un campo de texto transcrito
   * no puede representar. Así que el motor pone las dos a la vista y lo dice con esas palabras.
   */
  if (ambigua) {
    return [
      regla(
        "ucp-firma-transporte",
        fuente,
        "Con qué capacidad se firmó el documento de transporte",
        "ATENCION",
        `dice "${texto}" y declara más de una capacidad a la vez: la Opinión R 354 dice que el agente tendría que haber tachado una y que así no se sabe en cuál firma — verificar en el papel si una está tachada`,
      ),
    ];
  }

  if (!capacidad) {
    return [
      regla(
        "ucp-firma-transporte",
        fuente,
        "Con qué capacidad se firmó el documento de transporte",
        "ATENCION",
        `dice "${texto}" y no se reconoció una capacidad: verificar a mano que firme ${comoLasLlama}, o un agente nombrado por cuenta de alguno de ellos`,
      ),
    ];
  }

  if (modo === "SIN_DETERMINAR") {
    return [
      regla(
        "ucp-firma-transporte",
        fuente,
        "Con qué capacidad se firmó el documento de transporte",
        "ATENCION",
        `dice "${texto}", o sea ${NOMBRE_CAPACIDAD[capacidad]}${porAgente ? " por medio de un agente" : ""} — pero no se pudo determinar la clase del documento, y qué capacidad se admite depende del artículo que corresponda`,
      ),
    ];
  }

  const admitida = admitidas.includes(capacidad);
  return [
    regla(
      "ucp-firma-transporte",
      fuente,
      "Con qué capacidad se firmó el documento de transporte",
      admitida ? "OK" : "DISCREPANCIA",
      admitida
        ? `firma ${NOMBRE_CAPACIDAD[capacidad]}${porAgente ? " por medio de un agente nombrado, que el artículo admite" : ""}: "${texto}"`
        : `firma ${NOMBRE_CAPACIDAD[capacidad]} y este documento solo lo puede firmar ${comoLasLlama}: "${texto}"`,
    ),
  ];
}

/* ──────────────────── documento de transporte (arts. 20, 26, 27) ──────────────────── */

/**
 * La ruta comparada por el **artículo 14 (d)**, para cuando el crédito pide solo una copia.
 *
 * El párrafo A6 de la ISBP 745 dice que una copia no es un documento de transporte a los efectos de los
 * artículos 19 a 25, así que el inciso (a) (iii) de esos artículos no la gobierna. Lo que queda es la regla
 * general: los datos del documento **no pueden entrar en conflicto** con los del crédito.
 *
 * El laudo DOCDEX 330 lo aplica y **declara válida** la discrepancia: el crédito decía «44E: Boston
 * Massachussets» y los air waybills decían Washington-Dulles y JFK. *«Since both the standby letter of
 * credit and the air waybill copies indicated an "airport of departure", these must be compared against
 * UCP 600 sub-article 14 (d) and must not be in conflict. For the documents presented, it appeared that
 * they were. The goods were not dispatched from Boston, Massachusetts but rather from Washington and
 * J.F.K.»*
 *
 * El veredicto sale de `veredictoLugar`, el mismo que usan los incisos (a) (iii), para que una copia y un
 * original no den respuestas distintas sobre el mismo par de lugares — incluida la licencia de la zona
 * geográfica y el freno del laudo DOCDEX 361 sobre el puerto de carga que repite la zona.
 */
function reglasRutaPorCatorceD(ctx: ContextoCredito, bl: DocAnalizado): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  const pares: [string, string | null | undefined, string | null | undefined, boolean][] = [
    ["carga", ctx.puertoEmbarque, val(bl, "puertoEmbarque"), true],
    ["destino", ctx.puertoDestino, val(bl, "puertoDestino"), false],
  ];
  for (const [que, delCredito, enDoc, esLaCarga] of pares) {
    if (!delCredito) continue;
    if (!enDoc) {
      out.push(
        regla(
          `ucp-14d-ruta-${que}`,
          "UCP 600 14d · ISBP 745 A6",
          `El lugar de ${que === "carga" ? "salida" : "destino"} de la copia no contradice al del crédito`,
          "ATENCION",
          `no se leyó el lugar de ${que === "carga" ? "salida" : "destino"} en el documento: verificar a mano`,
        ),
      );
      continue;
    }
    const v = veredictoLugar(enDoc, delCredito, esLaCarga);
    out.push(
      regla(
        `ucp-14d-ruta-${que}`,
        "UCP 600 14d · ISBP 745 A6",
        `El lugar de ${que === "carga" ? "salida" : "destino"} de la copia no contradice al del crédito (${delCredito})`,
        v.estado,
        `el documento dice "${enDoc}"${v.nota}`,
      ),
    );
  }
  return out;
}

/**
 * Si el crédito **admite** la carga sobre cubierta, que es la condición del artículo 26 (a).
 *
 * **La prohibición se prueba después y gana**, por el mismo motivo que la cláusula de opción en
 * `ucp-26a`: «ON DECK SHIPMENT NOT ALLOWED» contiene las mismas palabras que «ON DECK SHIPMENT
 * ALLOWED», y leer una prohibición como un permiso encendería el error caro —aceptar una carga sobre
 * cubierta que el crédito prohíbe—. Los dos patrones van con el hueco **acotado y sin alternativas
 * adentro**: la cláusula de fluctuación del 47A ya costó una vez diecisiete minutos de backtracking, y
 * un 47A es justo el campo donde los bancos escriben párrafos.
 */
const ADMITE_CUBIERTA =
  /\bON\s+DECK\b[^.]{0,40}?\b(ALLOWED|PERMITTED|PERMISSIBLE|ACCEPTABLE)\b|\b(ALLOWED|PERMITTED|PERMISSIBLE|ACCEPTABLE)\b[^.]{0,30}?\bON\s+DECK\b/i;

const PROHIBE_CUBIERTA =
  /\bON\s+DECK\b[^.]{0,40}?\b(NOT\s+(ALLOWED|PERMITTED|PERMISSIBLE|ACCEPTABLE)|PROHIBITED|FORBIDDEN|UNACCEPTABLE|EXCLUDED)\b|\bNO\s+ON\s+DECK\b|\b(NOT\s+(ALLOWED|PERMITTED|PERMISSIBLE|ACCEPTABLE)|PROHIBITED|FORBIDDEN)\b[^.]{0,30}?\bON\s+DECK\b/i;

function reglasTransporte(
  ctx: ContextoCredito,
  bl: DocAnalizado,
  exigidos: string[],
  modo: ModoTransporte = "MARITIMO",
  condiciones: string[] = [],
): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  /*
   * El inciso (a) (iii) de los artículos 20, 21 y 22: embarque del puerto de carga al de descarga
   * que fija el crédito.
   *
   * Las tres clases comparten la comprobación y **no comparten el artículo.** Un sea waybill se
   * examina con el 21 y un conocimiento de fletamento con el 22, y la fuente del hallazgo iba fija
   * en «UCP 600 20a-iii» para los tres: sobre un conocimiento de fletamento el motor citaba un
   * artículo que no es el que rige.
   *
   * No es cosmético. La fuente es lo que el banco lee y lo que viaja en el aviso de rechazo del
   * artículo 16 a otro banco, y un aviso que invoca el artículo equivocado es un aviso que el
   * presentador puede discutir. Es el mismo borde que ya estaba anotado para los nombres del
   * artículo 14 —«Conocimiento de embarque» sobre un aéreo— resuelto en esta familia.
   *
   * **El id de la regla no cambia** (`ucp-20a-iii-*`). Es la clave interna con la que los casos del
   * banco de pruebas y los tests nombran la regla, y renombrarla por clase obligaría a cambiarlos
   * todos sin mejorar nada de lo que alguien lee.
   */
  const fuentePuertos = fuenteDelInciso(modo, "a-iii");
  for (const [k, puertoLC, cual] of [
    ["puertoEmbarque", ctx.puertoEmbarque, "de carga"],
    ["puertoDestino", ctx.puertoDestino, "de descarga"],
  ] as const) {
    if (!puertoLC) continue;
    const enDoc = val(bl, k);
    out.push(
      enDoc
        ? (() => {
            const v = veredictoLugar(enDoc, puertoLC, k === "puertoEmbarque");
            /*
             * **El puerto de carga que está en la anotación de a bordo y no en el casillero.**
             *
             * Tres Opiniones lo deciden igual. R 458 —crédito de Bangkok a Kuwait, casillero «Port of
             * loading: Singapore», y al pie «Laden on board the Vessel M, May 9, 1999. Port of loading
             * Bangkok, Thailand»—: *«The inclusion of the on board notation which incorporates not only
             * the name of the vessel but also the port of loading specified in the credit would render
             * the bill of lading as being acceptable. This is despite the port of Singapore being quoted
             * in the pre-printed "port of loading" box»*. R 460 lo repite en su primer ejemplo, y R 462
             * agrega que las palabras «port of loading» no hacen falta: alcanza el nombre del puerto.
             *
             * La regla miraba el casillero y nada más, así que rechazaba un conocimiento con trasbordo
             * emitido de la forma más corriente que hay.
             *
             * **Solo la carga, y solo el puerto.** La anotación de a bordo habla de dónde se cargó: el
             * segundo ejemplo de R 460 tiene la misma anotación y el puerto de **descarga** mal, y ahí
             * la discrepancia vale. Y se busca el **nombre del puerto** del crédito —lo que va antes de
             * la coma—, no el país: «Port of loading Laem Chabang, Thailand» no es Bangkok.
             */
            /*
             * **Y el de descarga, solo si la anotación dice con esas palabras que lo es (Opinión R 676).**
             * Casillero «Rotterdam», lugar de entrega «Manila port» y la anotación «Shipped on board
             * Vessel H 01.06.2006 for shipment to Manila port, port of discharge»: *«a bill of lading
             * including a notation stating that the port of discharge is that which is stated in the
             * credit then the document will be acceptable»* (párrafo 81 de la ISBP de entonces). Que la
             * anotación **nombre** el puerto no alcanza —es el segundo ejemplo de R 460—: tiene que decir
             * «port of discharge».
             */
            const textoOnBoard = val(bl, "onBoard") ?? "";
            const diceQueEsElDeDescarga = /\bport\s+of\s+discharge\b|\bdischarge\s+port\b/i.test(textoOnBoard);
            const anotacion = k === "puertoEmbarque" || diceQueEsElDeDescarga ? textoOnBoard : "";
            /*
             * El nombre del puerto, como lo escribe un 44E de verdad: «MONTEVIDEO PORT IN URUGUAY»,
             * «PORT OF BANGKOK», «BANGKOK, THAILAND». Se corta en la coma o en el «in» que introduce el
             * país y se sacan las palabras que no nombran nada.
             */
            const laAnotacionDaElPuerto = v.estado === "DISCREPANCIA" && anotacionNombraElPuerto(anotacion, puertoLC);
            return regla(
              `ucp-20a-iii-${k}`,
              fuentePuertos,
              `Puerto ${cual} el que indica el crédito ("${puertoLC}")`,
              laAnotacionDaElPuerto ? "OK" : v.estado,
              laAnotacionDaElPuerto
                ? k === "puertoDestino"
                  ? `el casillero dice "${enDoc}", pero la anotación dice que el puerto de descarga es el del crédito: "${anotacion.slice(0, 110)}" — con eso el conocimiento es aceptable aunque el casillero diga el puerto de transbordo (Opinión R 676 de la ICC)`
                  : `el casillero dice "${enDoc}", pero la anotación de a bordo da el puerto de carga del crédito: "${anotacion.slice(0, 110)}" — con eso el conocimiento es aceptable aunque el casillero diga otro puerto (Opiniones R 458 y R 460 de la ICC), y no hace falta que la anotación diga las palabras «port of loading» (R 462)`
                : `el documento dice "${enDoc}"${v.nota}`,
            );
          })()
        : sinLeer(`ucp-20a-iii-${k}`, fuentePuertos, `Puerto ${cual} el que indica el crédito`, `el puerto ${cual}`),
    );
  }

  // 20a-ii: anotación de a bordo con fecha; "intended vessel" la exige sí o sí
  const onBoard = val(bl, "onBoard");
  const buque = val(bl, "buque");
  /*
   * **Qué cuenta como «similar qualification» al buque previsto, y qué no.**
   *
   * El inciso dice que con «intended vessel» **o un calificativo similar** la carga a bordo tiene que
   * constar en una anotación que, además de la fecha, **nombre el buque real**. La Opinión **R 349** —que
   * **da vuelta la R 283** y el Documento 470.TA.18, después de deliberar con la *ICC Commission on
   * Maritime Transport*— decide las dos frases que se confunden, y las decide al revés una de la otra:
   *
   * > Use of the words **"by any additional (vessel)" would be considered to be a similar qualification to
   * > intended vessel** in the context of sub-Article 23(a)(ii).
   *
   * > … a bill of lading which in its pre-printed form uses the words **"or substitute vessel" is not to be
   * > considered as a qualification similar to "intended vessel"** … For the purposes of this and any
   * > future issue(s), a bill of lading using the words "or substitute vessel" or "or any substitute
   * > vessel" **will not be considered discrepant** under the conditions stated in sub-Article 23(a)(ii).
   *
   * **Y el motivo del segundo está en la cita de la Comisión Marítima, que es lo que lo hace mecánico y no
   * una corazonada:** un «intended vessel» equivale a «vessel to be nominated», o sea que **al contratar
   * no había buque convenido**; una cláusula de sustitución es otra cosa —hay un buque convenido y el
   * transportista tiene, si se pactó, la opción de cambiarlo por otro de tipo similar—. *«The named vessel
   * is therefore a firm choice vessel and any equation of a substitution clause with 'intended vessel' is
   * unfounded.»*
   *
   * Así que «substitute» queda **afuera a propósito** y con su propio test: la intuición de que suena
   * parecido es exactamente lo que esta Opinión corrige, y es lo que R 283 había concluido antes.
   *
   * Lo que el motor **no** puede ver queda dicho en el caso de esa Opinión: la frase vive en el texto
   * preimpreso de la cara del papel —la notificación general de aceptación de la carga— y no en el
   * casillero del buque, así que solo llega si una extracción la pone en `buque`.
   */
  const intended = /intended|previsto|\bany\s+additional\s+vessel\b|\badditional\s+vessel\b/i.test(
    `${buque ?? ""} ${onBoard ?? ""}`,
  );
  /*
   * **Con «intended vessel» la anotación tiene que traer la fecha Y el buque (Opinión R 675).**
   *
   * *«The bill of lading under both queries would be discrepant … the principle remains that the on
   * board notation would require the name of the vessel and the date the goods are loaded on board.»*
   * Las dos consultas tienen la anotación sin fecha —una con la leyenda preimpresa refiriéndose al buque
   * previsto, otra con la leyenda simple— y la respuesta es la misma, así que acá no existe la duda de
   * «preimpresa o agregada» que deja en aviso a la rama general. Se miraba solo la fecha: sin fecha
   * avisaba, y con fecha y sin buque daba OK.
   */
  const anotacionConIntended = (() => {
    if (!onBoard || !intended) return null;
    const conFecha = fechaEnTexto(onBoard) !== null;
    const { nombraAlBuque, sobra } = buqueDeLaAnotacion(
      onBoard,
      (buque ?? "").replace(/\b(?:intended|previsto|vessel|buque)\b|\bm\s*\/?\s*v\b\.?/gi, " ").trim(),
      val(bl, "puertoEmbarque"),
    );
    const conBuque = nombraAlBuque || sobra.length > 0;
    return { conFecha, conBuque };
  })();
  out.push(
    onBoard && anotacionConIntended && !(anotacionConIntended.conFecha && anotacionConIntended.conBuque)
      ? regla(
          "ucp-20a-ii",
          "UCP 600 20a-ii",
          "Con «intended vessel» hace falta anotación de a bordo con fecha y buque real",
          "DISCREPANCIA",
          `el documento califica el buque como previsto y la anotación dice "${onBoard}", ${anotacionConIntended.conFecha ? "que no nombra ningún buque" : anotacionConIntended.conBuque ? "que no tiene fecha" : "que no tiene fecha ni nombra ningún buque"}: con «intended vessel» la anotación de a bordo tiene que traer las dos cosas, aunque el documento tenga además la leyenda de a bordo preimpresa (Opinión R 675 de la ICC)`,
        )
      : onBoard
        ? regla(
            "ucp-20a-ii",
            "UCP 600 20a-ii",
            "Anotación de a bordo con fecha de embarque",
            fechaEnTexto(onBoard) ? "OK" : "ATENCION",
            fechaEnTexto(onBoard) ? `dice "${onBoard}"` : `dice "${onBoard}" — no se le leyó una fecha`,
          )
        : intended
          ? regla(
              "ucp-20a-ii",
              "UCP 600 20a-ii",
              "Con «intended vessel» hace falta anotación de a bordo con fecha y buque real",
              "DISCREPANCIA",
              `el documento califica el buque como previsto y no se leyó la anotación de a bordo`,
            )
          : sinLeer("ucp-20a-ii", "UCP 600 20a-ii", "Anotación de a bordo con fecha", "la anotación de a bordo"),
  );

  /*
   * Y qué buque nombra esa anotación, que es otra cosa que la fecha.
   *
   * El motor verificaba que la anotación existiera y tuviera fecha, y nada más. Lo que el par de
   * Opiniones R 350 y TA 743rev decide es **cuál** buque nombra: *«the named vessel is the vessel
   * that leaves the port of loading and not any vessel which may appear in the pre-carriage box»*.
   * Con un conocimiento con pre-acarreo, una anotación que nombra el buque de pre-acarreo es
   * discrepancia válida (R 350) y una que da cuenta del oceánico no lo es (TA 743rev).
   *
   * De eso se automatiza una parte y se dice la otra:
   *
   * - **la anotación nombra al buque oceánico → OK.** Es la afirmación que faltaba.
   * - **nombra algo que no es el buque ni el puerto de carga → ATENCION**, con las dos Opiniones y
   *   el texto a la vista. No DISCREPANCIA: lo que sobra podría ser un puerto de trasbordo o una
   *   terminal, y lo que separa a las dos Opiniones es la redacción de la anotación. Rechazar sobre
   *   una palabra que no se entendió es el error que mata la adopción.
   * - **no nombra nada más → no se emite nada.** «SHIPPED ON BOARD 20-AUG-2026» es la anotación
   *   corriente y no tiene por qué repetir el buque: el documento ya lo trae en su casillero.
   *   Emitir algo acá sería ruido en casi todos los conocimientos, y un aviso sobre casos buenos
   *   enseña a ignorar los avisos.
   */
  /*
   * **Y cuando el papel declara un pre-acarreo, ya no hay que adivinarlo de la anotación.**
   *
   * Todo lo de arriba deduce el pre-acarreo de lo que **sobra** en la anotación, porque el esquema no tenía
   * la casilla «Pre-carriage by». Con la casilla leída, las tres Opiniones que la nombran se vuelven
   * mecánicas:
   *
   * - **R 453 y R 570** (la segunda es la que la primera transcribe): pre-acarreo por el buque X, oceánico
   *   Y, un solo puerto de carga, y una anotación que no nombra ninguno. *«In stating two vessels, the bill
   *   of lading does not meet the requirements of the above sub-Article in showing a "named vessel". **The
   *   on board notation should include the name of the vessel to which the on board notation refers.**»*
   *   El emisor había rechazado con «On board notation on B/L does not mention the name of the vessel», y
   *   la discrepancia vale. El motor no emitía nada.
   * - **R 350 y TA 858rev**: la anotación nombra el buque de **pre-acarreo** — discrepancia. Antes hacía
   *   falta que el papel lo marcara con «MV»; con la casilla, se sabe cuál es.
   * - **TA 743rev**: la anotación que da cuenta del oceánico cumple, aunque nombre también al otro. Ese
   *   camino no cambia: es el OK de más abajo.
   *
   * **Y el pre-acarreo que no es un buque —«TRUCK», «RAIL»— va a verificar y no rechaza.** Las Opiniones
   * R 644 y R 755 dicen qué hay que poder determinar: que la constancia de a bordo *«relates to loading on
   * board the named vessel at the port of loading stated in the credit and not to any pre-carriage»*, y
   * que si no es evidente hace falta una anotación con el buque y el puerto. Lo que decide eso es también
   * el **lugar de recepción**, que sigue sin casilla en el esquema, así que el motor lo dice y no dictamina.
   */
  const preAcarreo = val(bl, "preAcarreo");
  const hayPreAcarreo = !!preAcarreo && !CASILLA_EN_BLANCO.test(preAcarreo);
  const preAcarreoEsBuque =
    hayPreAcarreo &&
    !/\b(?:truck|lorry|road|rail(?:way)?|train|wagon|barge|feeder\s+service|cami[oó]n|ferrocarril|tren)\b/i.test(
      preAcarreo,
    );
  /*
   * **Y la casilla «Place of receipt», que es lo que R 644 y R 755 deciden de verdad.**
   *
   * Las dos Opiniones transcriben el mismo párrafo —*«the document checker must be able to determine that
   * the bill of lading appears to indicate that the shipped on board statement (pre-printed wording or by
   * a separate notation) relates to loading on board the named vessel at the port of loading stated in the
   * credit and not to any pre-carriage of the goods between a place of receipt or taking in charge and the
   * port of loading»*— y concluyen las dos mitades:
   *
   * - **R 644 / TA 665rev**: *«If there is a place of receipt shown on the bill of lading and it is
   *   different from the port of loading stated in the credit, then (b) will apply … **The requirements of
   *   sub-article 20 (a) (ii) are not conditioned on both the pre-carriage and place of receipt fields
   *   being completed** on the bill of lading. If the place of receipt is the same as that of the port of
   *   loading stated in the credit, then any on board notation need only be dated.»* — y (b) es la
   *   anotación fechada con el puerto de carga y el nombre del buque.
   * - **R 755 / TA 679rev**: *«if the bill of lading evidences an inland place of receipt, the bill of
   *   lading will require a dated on board notation bearing the name of the vessel and port of loading
   *   stated in the credit, **even if the bill of lading is pre-printed "shipped on board in apparent good
   *   order and condition ... " or similar**.»*
   *
   * Así que con la casilla leída hay tres salidas, y las tres son mecánicas:
   *
   * - **mismo lugar y sin pre-acarreo → OK**, y es la afirmación que R 644 trae con ejemplo: *«place of
   *   receipt Hong Kong CY and port of loading Hong Kong, and the bill of lading does not evidence any
   *   means of pre-carriage … they are to be deemed one and the same place»*. Con pre-acarreo declarado
   *   esta regla calla: ahí habla `ucp-20a-ii-buque` (TA 858rev tiene la misma plaza y dos buques).
   * - **lugar distinto y la anotación trae el buque y el puerto → OK.**
   * - **lugar distinto y le falta alguno de los dos → DISCREPANCIA**, diciendo cuál. No se pregunta si el
   *   lugar es «tierra adentro» —el motor no sabe geografía—: R 644 lo dice para cualquier lugar de
   *   recepción distinto del puerto, y la anotación completa es justamente lo que lo vuelve «evidente».
   *
   * **«Distinto» lo decide `coincideLugar`**, con su condición mutua: «HONG KONG CY» y «HONG KONG» son el
   * mismo lugar, «ICD BANGALORE» y «CHENNAI» no. El riesgo que queda es el de siempre con los lugares —el
   * mismo puerto escrito con dos nombres, «JNPT» y «NHAVA SHEVA»— y por eso la evidencia pone los dos
   * textos a la vista.
   *
   * **No corre sobre un fletamento:** el artículo 22 no tiene esta exigencia, y con «intended vessel»
   * manda la otra rama del inciso. Y sin la casilla leída no se emite nada: es el estado de antes.
   */
  const lugarRecepcion = val(bl, "lugarRecepcion");
  const puertoDelPapel = val(bl, "puertoEmbarque");
  let dichoPorLaRecepcion = false;
  if (
    modo !== "FLETAMENTO" &&
    onBoard &&
    !intended &&
    lugarRecepcion &&
    !CASILLA_EN_BLANCO.test(lugarRecepcion) &&
    puertoDelPapel
  ) {
    const TITULO = "La anotación de a bordo da el buque y el puerto de carga cuando la carga se recibió en otro lugar";
    if (coincideLugar(lugarRecepcion, puertoDelPapel)) {
      if (!hayPreAcarreo) {
        out.push(
          regla(
            "ucp-20a-ii-recepcion",
            "UCP 600 20a-ii",
            TITULO,
            "OK",
            `el lugar de recepción "${lugarRecepcion}" y el puerto de carga "${puertoDelPapel}" son el mismo lugar y el documento no declara pre-acarreo: la anotación de a bordo solo necesita la fecha (Opinión R 644 de la ICC)`,
          ),
        );
      }
    } else {
      const nombraPuerto =
        anotacionNombraElPuerto(onBoard, puertoDelPapel) ||
        (!!ctx.puertoEmbarque &&
          !esZonaDeLugares(ctx.puertoEmbarque) &&
          anotacionNombraElPuerto(onBoard, ctx.puertoEmbarque));
      /*
       * **Cuál** de los buques del papel es el correcto lo decide `ucp-20a-ii-buque`; acá alcanza con que
       * la anotación nombre uno de los que el documento declara. En la Opinión R 458 —recepción en
       * Bangkok, casillero de carga Singapore— la anotación «Laden on board the Vessel M … Port of loading
       * Bangkok» nombra al de pre-acarreo y el conocimiento es aceptable.
       */
      const buqueNombrado = !buque
        ? null
        : buqueDeLaAnotacion(onBoard, buque, puertoDelPapel).nombraAlBuque
          ? buque
          : preAcarreoEsBuque && buqueDeLaAnotacion(onBoard, preAcarreo ?? "", puertoDelPapel).nombraAlBuque
            ? preAcarreo
            : false;
      const nombraBuque = buqueNombrado === null ? null : buqueNombrado !== false;
      const falta =
        nombraBuque === false && !nombraPuerto
          ? `ni el buque "${buque}" ni el puerto de carga`
          : nombraBuque === false
            ? `el buque "${buque}"`
            : !nombraPuerto
              ? "el puerto de carga"
              : null;
      dichoPorLaRecepcion = falta !== null;
      out.push(
        falta
          ? regla(
              "ucp-20a-ii-recepcion",
              "UCP 600 20a-ii",
              TITULO,
              "DISCREPANCIA",
              `el documento recibe la carga en "${lugarRecepcion}" y la embarca en "${puertoDelPapel}", y la anotación dice "${onBoard}", que no nombra ${falta}: con un lugar de recepción distinto del puerto de carga hace falta una anotación de a bordo fechada con el buque y el puerto de carga, aunque el documento traiga la leyenda de a bordo preimpresa (Opiniones R 644 y R 755 de la ICC)`,
            )
          : nombraBuque === null
            ? regla(
                "ucp-20a-ii-recepcion",
                "UCP 600 20a-ii",
                TITULO,
                "ATENCION",
                `el documento recibe la carga en "${lugarRecepcion}" y la embarca en "${puertoDelPapel}", y la anotación dice "${onBoard}", que nombra el puerto de carga; no se leyó el buque del documento: verificar que la anotación lo nombre (Opiniones R 644 y R 755 de la ICC)`,
              )
            : regla(
                "ucp-20a-ii-recepcion",
                "UCP 600 20a-ii",
                TITULO,
                "OK",
                `el documento recibe la carga en "${lugarRecepcion}" y la embarca en "${puertoDelPapel}", y la anotación dice "${onBoard}", que nombra el buque "${buqueNombrado}" y el puerto de carga (Opiniones R 644 y R 755 de la ICC)`,
              ),
      );
    }
  }

  let dichoPorElPreAcarreo = false;
  if (onBoard && buque && !intended && preAcarreo && hayPreAcarreo && comparaISBP(preAcarreo, buque) === "DISTINTO") {
    const puerto = val(bl, "puertoEmbarque");
    const delOceanico = buqueDeLaAnotacion(onBoard, buque, puerto).nombraAlBuque;
    const delPreAcarreo = preAcarreoEsBuque && buqueDeLaAnotacion(onBoard, preAcarreo, puerto).nombraAlBuque;
    const TITULO = "La anotación de a bordo nombra el buque que salió del puerto de carga";
    /*
     * **Y el buque de pre-acarreo es el correcto cuando es el que sale del puerto del crédito (R 458).**
     *
     * Crédito de Bangkok a Kuwait; casilleros «Pre-carriage by: Vessel M», «Place of receipt: Bangkok»,
     * «Vessel: Vessel P», «Port of loading: Singapore»; y al pie «Laden on board the Vessel M, May 9, 1999.
     * Port of loading Bangkok, Thailand». *«The inclusion of the on board notation which incorporates not
     * only the name of the vessel but also the port of loading specified in the credit would render the
     * bill of lading as being acceptable.»* El «named vessel» de R 350 es *«the vessel which leaves the port
     * of loading»*, y el puerto de carga es **el del crédito**: si el casillero del papel dice otro puerto
     * y la anotación da el del crédito junto con el buque de pre-acarreo, ese es el buque que salió de ahí.
     * Sin esto, la regla rechazaba el conocimiento que R 458 declara aceptable — no se veía porque el caso
     * no cargaba la casilla de pre-acarreo.
     */
    const elPreAcarreoSaleDelPuertoDelCredito =
      delPreAcarreo &&
      !!puerto &&
      !!ctx.puertoEmbarque &&
      !esZonaDeLugares(ctx.puertoEmbarque) &&
      !coincideLugar(puerto, ctx.puertoEmbarque) &&
      anotacionNombraElPuerto(onBoard, ctx.puertoEmbarque);
    if (!delOceanico && elPreAcarreoSaleDelPuertoDelCredito) {
      dichoPorElPreAcarreo = true;
      out.push(
        regla(
          "ucp-20a-ii-buque",
          "UCP 600 20a-ii",
          TITULO,
          "OK",
          `la anotación dice "${onBoard}" y nombra al buque "${preAcarreo}" con el puerto de carga del crédito ("${ctx.puertoEmbarque}"): es el buque que sale del puerto que el crédito fija, aunque el casillero de puerto de carga diga "${puerto}" (Opinión R 458 de la ICC)`,
        ),
      );
    } else if (!delOceanico && !preAcarreoEsBuque && dichoPorLaRecepcion) {
      /*
       * El aviso del pre-acarreo por camión pedía verificar lo que el lugar de recepción decide: si la regla
       * de arriba ya dictaminó la discrepancia, repetirlo acá en ATENCION sería decir lo mismo dos veces y
       * más flojo.
       */
      dichoPorElPreAcarreo = true;
    } else if (!delOceanico) {
      dichoPorElPreAcarreo = true;
      out.push(
        delPreAcarreo
          ? regla(
              "ucp-20a-ii-buque",
              "UCP 600 20a-ii",
              TITULO,
              "DISCREPANCIA",
              `la anotación dice "${onBoard}" y nombra al buque de pre-acarreo, "${preAcarreo}", en vez del oceánico "${buque}": el artículo pide la anotación sobre el buque que sale del puerto de carga (Opiniones R 350 y TA 858rev de la ICC)`,
            )
          : preAcarreoEsBuque
            ? regla(
                "ucp-20a-ii-buque",
                "UCP 600 20a-ii",
                TITULO,
                "DISCREPANCIA",
                `el documento declara dos buques —pre-acarreo por "${preAcarreo}" y oceánico "${buque}"— y la anotación dice "${onBoard}", sin nombrar ninguno: con dos buques la anotación de a bordo tiene que decir a cuál se refiere (Opiniones R 453 y R 570 de la ICC)`,
              )
            : regla(
                "ucp-20a-ii-buque",
                "UCP 600 20a-ii",
                TITULO,
                "ATENCION",
                `el documento declara pre-acarreo por "${preAcarreo}" y la anotación dice "${onBoard}", sin nombrar al buque "${buque}": tiene que poder determinarse que la constancia de a bordo es sobre ese buque en el puerto de carga del crédito y no sobre el pre-acarreo; si no es evidente, hace falta una anotación con el buque y el puerto (Opiniones R 644 y R 755 de la ICC)`,
              ),
      );
    }
  }

  if (onBoard && buque && !intended && !dichoPorElPreAcarreo) {
    const { nombraAlBuque, sobra, sobraUnBuque } = buqueDeLaAnotacion(onBoard, buque, val(bl, "puertoEmbarque"));
    if (nombraAlBuque || sobra.length > 0) {
      /*
       * Y la tercera banda, que trajo la Opinión **TA 858rev**: cuando el papel **marca** lo que sobra
       * como un buque, el aviso se vuelve veredicto.
       *
       * El par R 350 / TA 743rev había dejado esto en ATENCION con un motivo bueno: lo que sobra en una
       * anotación puede ser un puerto de trasbordo o una terminal. La TA 858rev tiene los hechos exactos
       * —misma plaza en lugar de recepción y puerto de carga, dos buques distintos en pre-acarreo y
       * oceánico, y la anotación nombrando el de pre-acarreo— y contesta las dos preguntas:
       *
       *   «1. ICC Opinions R350 and R352 still apply under UCP 600. 2. Yes, the refusal is valid. The
       *   bill of lading requires a dated on board notation indicating vessel O and Port H.»
       *
       * Así que con el marcador delante —«MV W», «M/V W», «SS W»— ya no hay nada que verificar: es un
       * buque y no es el que el documento declara como oceánico. Sin marcador, el aviso queda como
       * estaba.
       */
      out.push(
        regla(
          "ucp-20a-ii-buque",
          "UCP 600 20a-ii",
          "La anotación de a bordo nombra el buque que salió del puerto de carga",
          nombraAlBuque ? "OK" : sobraUnBuque ? "DISCREPANCIA" : "ATENCION",
          nombraAlBuque
            ? `la anotación dice "${onBoard}" y nombra al buque "${buque}"`
            : sobraUnBuque
              ? `la anotación dice "${onBoard}" y nombra como buque a ${sobra.join(", ")}, que no es el que el documento declara como oceánico ("${buque}"): el artículo pide la anotación sobre el buque que sale del puerto de carga, y la Opinión TA 858rev lo da por discrepancia —y confirma que R 350 y R 352 siguen aplicando bajo las UCP 600`
              : `la anotación dice "${onBoard}" y nombra ${sobra.join(", ")} en vez del buque "${buque}": verificar si es el buque que salió del puerto de carga o uno de pre-acarreo — la Opinión R 350 dice que nombrar el de pre-acarreo es discrepancia y la TA 743rev que no lo es cuando la anotación da cuenta del oceánico`,
        ),
      );
    }
  }

  /*
   * 20a-vi: el conocimiento no puede estar sujeto a un contrato de fletamento.
   *
   * Salvo que el crédito pida uno. En los graneles es corriente —un crédito de cereal o de harina a
   * granel exige «CHARTER PARTY BILL OF LADING» en el 46A— y para eso existe el artículo 22, que lo
   * examina con sus propias reglas. Marcarlo como discrepancia por estar sujeto a fletamento sería
   * rechazar el documento que el propio crédito pidió.
   */
  const charter = val(bl, "charterParty");
  if (charter) {
    const loPideElCredito = exigidos.some((d) => /charter\s*part/i.test(d));
    /*
     * **Y el crédito que lo admite en el 47A, que es donde casi siempre lo dice (Opinión R 420).**
     *
     * «Charterparty B/L acceptable» es una condición adicional corriente de cualquier crédito de
     * granel: el 46A pide un conocimiento a secas y el permiso va aparte. La regla miraba solo el 46A,
     * así que sobre el crédito de R 420 —donde el panel concluye *«There is no discrepancy»*— rechazaba
     * por el 20 (a) (vi) el documento que el crédito admitió. Se mira frase por frase y sin negación,
     * igual que el permiso del multimodal: «CHARTER PARTY B/L NOT ACCEPTABLE» no es un permiso.
     */
    const loAdmiteElCredito = condiciones
      .flatMap((c) => c.split(/[.;]\s+|[.;]$/))
      .some(
        (frase) =>
          /charter[\s-]*part/i.test(frase) &&
          /acceptable|allowed|permitted|acepta|permit/i.test(frase) &&
          !/\b(not|no|never|nor|neither)\b|unacceptable|inaceptable|prohib/i.test(frase),
      );
    /*
     * La negación va con límite de palabra. Era `/no|sin|not/` suelto —para «NOT SUBJECT TO CHARTER
     * PARTY»— y encontraba «no» adentro de «NOVEMBER» y «sin» adentro de «SINGAPORE»: un conocimiento
     * «AS PER CHARTER PARTY DATED 12 NOVEMBER» pasaba como si negara el fletamento.
     */
    const loNiega = /\b(no|not|sin|non|none|nil)\b/i.test(charter);
    const cumple = loPideElCredito || loAdmiteElCredito;
    out.push(
      regla(
        "ucp-20a-vi",
        cumple ? "UCP 600 22" : "UCP 600 20a-vi",
        loPideElCredito
          ? "El crédito pide un conocimiento sujeto a fletamento y el presentado lo es"
          : loAdmiteElCredito
            ? "El crédito admite un conocimiento sujeto a fletamento y el presentado lo es"
            : "El conocimiento no indica estar sujeto a contrato de fletamento",
        loNiega || cumple ? "OK" : "DISCREPANCIA",
        loPideElCredito
          ? `el 46A lo exige y el documento dice "${charter}"`
          : loAdmiteElCredito
            ? `el 47A lo admite y el documento dice "${charter}"`
            : `dice "${charter}"`,
      ),
    );
  }

  // 26a: la mercadería no puede ir declarada sobre cubierta
  const onDeck = val(bl, "onDeck");
  if (onDeck) {
    /*
     * El artículo distingue dos cosas: declarar que la mercadería **va** sobre cubierta (discrepancia) y
     * la cláusula de opción que los transportistas imprimen en todos sus conocimientos (aceptable).
     *
     * **Y la declaración no siempre lleva verbo, que era el falso negativo.** La Opinión **R 358** lo
     * decide sobre «**Perishable Cargo on Deck at Shipper's Risk**»: *«A bill of lading which states
     * "Perishable Cargo on Deck at Shipper's Risk" **is a clear indication that the goods are loaded on
     * deck**, and if not allowed by the credit, the bills of lading should be rejected for an on deck
     * shipment having taken place»*. Medido antes de arreglarlo: esa cláusula salía en **OK**.
     *
     * **Es la sobrecorrección del arreglo que esta regla tuvo primero.** El conocimiento de CMA CGM del
     * expediente real trae «the Carrier may carry the goods on deck» y la regla lo marcaba como
     * discrepancia —habría fallado en casi todo conocimiento de línea—; al aflojarla para admitir el
     * permiso general quedó pasando la declaración **en forma nominal**, que es la leyenda estándar de un
     * conocimiento que de verdad lleva carga en cubierta.
     *
     * Las dos formas nominales que entran son las que el comercio escribe: la mercadería **con** «on
     * deck» pegado —«cargo on deck», «on deck cargo», «on deck shipment»— y el reparto de riesgo, «on
     * deck at shipper's risk». **Y el orden de las pruebas es lo que las hace seguras**: la cláusula de
     * opción se evalúa después y gana, así que un «the carrier may carry the goods on deck at shipper's
     * risk» sigue siendo opción y no declaración.
     */
    const declara =
      /\b(shipped|loaded|stowed|carried)\s+on\s+deck\b|sobre cubierta\b(?!.*\bpodr)/i.test(onDeck) ||
      /\b(cargo|goods|containers?|merchandise)\s+on\s+deck\b|\bon\s+deck\s+(cargo|goods|shipment|stowage)\b|\bon\s+deck\s+at\s+(shipper|merchant|owner)s?.{0,2}s?\s+risk\b/i.test(
        onDeck,
      );
    const opcion = /\b(may|can|option|entitled|reserves?)\b/i.test(onDeck);
    const esOpcion =
      opcion && !/\b(is|are|was|were|has been|have been)\s+(shipped|loaded|stowed|carried)\s+on\s+deck\b/i.test(onDeck);
    /*
     * **Y la condición que faltaba está en la cita de arriba: «and if NOT ALLOWED BY THE CREDIT».**
     *
     * La regla iba directo a DISCREPANCIA sin preguntarle nunca al crédito si lo admite, y el inciso
     * es al revés: el artículo prohíbe que el documento diga que la carga va sobre cubierta **salvo que
     * el crédito lo permita** (26 a). La Opinión **R 478** es el expediente del otro lado y no deja
     * margen:
     *
     * > **Where a credit allows the goods to be shipped on deck, banks will accept any notation to that
     * > effect.** A bill of lading which declares that the goods have been shipped on deck at
     * > shippers/receivers' risk without liability to the vessel **is not a reason to reject. This is a
     * > normal provision added by the shipping company.**
     *
     * Así que R 358 y R 478 son el **par exacto**: la misma leyenda, el veredicto opuesto, y lo que lo
     * decide es el crédito. El hueco es más viejo que el arreglo de R 358 —con la forma verbal ya
     * rechazaba— y ese arreglo lo ensanchó a la forma nominal, que es la corriente.
     *
     * **El freno es la prohibición y gana, igual que la cláusula de opción**: un crédito que dice «ON
     * DECK SHIPMENT NOT ALLOWED» contiene las mismas palabras que uno que lo admite, y leerlo al revés
     * volvería a encender el error caro. Medido antes de escribirlo: de los 179 créditos del banco de
     * pruebas **ninguno admite la cubierta**, así que esto solo puede quitar un rechazo.
     */
    const delCredito = [...exigidos, ...condiciones].join(" · ");
    const admiteCubierta = ADMITE_CUBIERTA.test(delCredito) && !PROHIBE_CUBIERTA.test(delCredito);
    out.push(
      regla(
        "ucp-26a",
        "UCP 600 26a",
        "La mercadería no viaja declarada sobre cubierta",
        esOpcion || !declara || admiteCubierta ? "OK" : "DISCREPANCIA",
        esOpcion
          ? `cláusula de opción del transportista, admitida por el artículo: "${onDeck.slice(0, 90)}"`
          : !declara
            ? `cláusula leída: "${onDeck.slice(0, 90)}"`
            : admiteCubierta
              ? `el documento declara la carga sobre cubierta y el crédito lo admite, así que el artículo no la prohíbe: "${onDeck.slice(0, 90)}" (Opinión R 478: «Where a credit allows the goods to be shipped on deck, banks will accept any notation to that effect»)`
              : `el documento declara la carga sobre cubierta y el crédito no lo admite: "${onDeck.slice(0, 90)}"`,
      ),
    );
  }

  // 20a-iv: hay que presentar el juego completo de originales. Un conocimiento marcado
  // "COPY NON NEGOTIABLE", o con cero originales emitidos, no es el documento que el crédito pide.
  const juego = val(bl, "juegoOriginales");
  if (juego) {
    const esCopia = ES_COPIA.test(juego);
    out.push(
      regla(
        "ucp-20a-iv",
        "UCP 600 20a-iv",
        "Se presenta el juego completo de originales, no una copia",
        esCopia ? "DISCREPANCIA" : "OK",
        esCopia ? `el documento dice "${juego}"` : `originales emitidos: "${juego}"`,
      ),
    );
  } else {
    out.push(
      sinLeer(
        "ucp-20a-iv",
        "UCP 600 20a-iv",
        "Se presenta el juego completo de originales",
        "cuántos originales se emitieron",
      ),
    );
  }

  /*
   * 27: el documento de transporte tiene que estar limpio.
   *
   * El artículo lo define por lo que NO tiene: ninguna cláusula que declare defectuosa la
   * mercadería o el embalaje. Así que un campo que dice «N/A», «NIL», «NONE» o un guion es un
   * documento limpio —son las formas de escribir «acá no hay nada»— y el motor las marcaba
   * discrepantes porque solo reconocía cuatro palabras. Marcaba discrepancia sobre un conocimiento
   * impecable.
   */
  /*
   * Y la otra mitad: **«expresamente»** es la palabra del artículo, y el motor la ignoraba.
   *
   * El 27 define el documento limpio como el que no lleva cláusula o anotación que **declare
   * expresamente** defectuosa la mercadería o su embalaje. La regla trataba cualquier cláusula que
   * no fuera un «no hay nada» como una declaración de defecto, así que daba DISCREPANCIA sobre
   * texto que no declara nada.
   *
   * La Opinión TA 941rev es exactamente eso: un conocimiento que decía *«Cargo Conditions As Per
   * Survey Report issued by [surveyor]»*, con el survey report no exigido por el crédito. El banco
   * emisor rechazó diciendo que sin ese informe no podía determinar si el conocimiento estaba
   * limpio, y la ICC contestó: *«There was no wording on the bill of lading which suggested any
   * defective condition of the goods or their packaging»*, y que un documento no exigido se
   * desestima (14 g) — *«this would have remained the case even if the survey report had been
   * presented»*.
   *
   * Es el mismo error que la cláusula «the Carrier may carry the goods on deck» del primer
   * expediente real, que el artículo 26 (a) admite y la regla marcaba: **una condición general del
   * transportista leída como una declaración sobre este embarque.**
   *
   * Lo que no se reconoce sale en ATENCION y no en OK: el silencio no se cuenta como conforme, y
   * acá lo que el motor puede afirmar es que no encontró una declaración de defecto, no que no la
   * haya. La lista es a mano, con el riesgo que eso tiene, y cubre lo que un transportista escribe
   * de verdad — el positivo verdadero del que salió está en los tests: «Ship's remark: All cargo
   * atmospheric rusty», que sí es discrepancia.
   */
  const DECLARA_DEFECTO =
    /\b(rust\w*|oxidad\w*|wet|damp|humed\w*|moj\w*|stain\w*|manchad\w*|torn|tear|roto|rotos|rotas|broken|damag\w*|dañad\w*|avería|averiad\w*|leak\w*|derram\w*|short(?:age)?|faltante|insufficient\s+pack\w*|inadequate\s+pack\w*|embalaje\s+(?:insuficiente|inadecuado|deficiente)|soil\w*|sucio|dent\w*|abollad\w*|mould\w*|mold\w*|enmohecid\w*|contaminat\w*|contaminad\w*|defective|defectuos\w*|hole[ds]?|agujeread\w*|unprotected|second.?hand\s+pack\w*|re.?used\s+(?:bags|packing)|slack\s+barrels?)\b/i;

  const SIN_CLAUSULA =
    /^\s*(n\s*\/\s*a|nil|none|no|not\s+applicable|ninguna?|sin\s+(observaciones|clausulas?|novedad)|[-—–.]+)\s*$/i;
  const defecto = val(bl, "clausulaDefecto");
  out.push(
    defecto
      ? (() => {
          const limpio = SIN_CLAUSULA.test(defecto) || /no clause|limpio|clean/i.test(defecto);
          if (limpio)
            return regla(
              "ucp-27",
              "UCP 600 27",
              "Documento de transporte limpio",
              "OK",
              `cláusula leída: "${defecto}"`,
            );
          /*
           * **Lo que el capitán dice del contenedor no es una declaración sobre el embalaje (Opinión
           * R 878 / TA 846rev).** Nueve observaciones del capitán —«CONTAINERS WET/MOIST BEFORE
           * SHIPMENT», «SOME OF THEM SLIGHTLY DENTED», «SURFACES OF THE CONTAINERS ARE RUST STAINED»— y
           * la regla las leía como óxido, humedad y abolladuras de la mercadería: *«All of the master's
           * remarks … are confined to the exterior condition and appearance of the containers … Containers
           * are not to be considered packing in the meaning of UCP 600 article 27»*, y los conocimientos
           * están limpios. La cláusula se parte en frases y las que hablan **del contenedor y no de la
           * carga** no cuentan; si una sola nombra la mercadería o su embalaje, cuenta entera.
           */
          const frases = defecto
            .split(/\s*(?:\b\d{1,2}[.)]\s+|[;·\n]|\.\s+)\s*/)
            .map((f) => f.trim())
            .filter(Boolean);
          const esDelContenedor = (f: string) =>
            /\b(?:containers?|cntrs?|contenedor(?:es)?)\b/i.test(f) &&
            !/\b(?:goods|cargo|contents?|merchandise|packag\w*|packing|bags?|cartons?|drums?|bales?|coils?|pallets?|cases?|crates?|bundles?|mercader\w*|carga|embalaje|bultos?)\b/i.test(
              f,
            );
          const delContenedor = frases.filter((f) => esDelContenedor(f) && DECLARA_DEFECTO.test(f));
          const declara = frases.some((f) => !esDelContenedor(f) && DECLARA_DEFECTO.test(f));
          if (!declara && delContenedor.length > 0)
            return regla(
              "ucp-27",
              "UCP 600 27",
              "Documento de transporte limpio",
              "ATENCION",
              `cláusula leída: "${defecto}" — lo que observa es el estado de los contenedores, y un contenedor no es el embalaje del artículo 27 (Opinión R 878 de la ICC): no declara defectuosos la mercadería ni su embalaje, y conviene leerla`,
            );
          /*
           * **El crédito que admite un documento con cláusulas.** El artículo 27 es la regla por
           * omisión —«a bank will only accept a clean transport document»— y «claused B/L acceptable»
           * la modifica. La regla no leía el 47A. Sale a verificar y no en OK, a propósito: el permiso
           * puede ser general o estar atado a una cláusula —«…acceptable for atmospheric rust»—, y eso
           * se ve leyendo la frase al lado de lo que el papel dice.
           */
          const admiteClausulas = fraseQueAdmite(condiciones, /\b(?:claused|unclean|foul|dirty)\b/i);
          if (declara && admiteClausulas)
            return regla(
              "ucp-27",
              "UCP 600 27",
              "Documento de transporte limpio",
              "ATENCION",
              `cláusula leída: "${defecto}" — el 47A admite un documento con cláusulas: "${admiteClausulas}". Verificar que la del documento esté dentro de lo que esa condición admite`,
            );
          return regla(
            "ucp-27",
            "UCP 600 27",
            "Documento de transporte limpio",
            declara ? "DISCREPANCIA" : "ATENCION",
            declara
              ? `cláusula leída: "${defecto}"`
              : `cláusula leída: "${defecto}" — no declara expresamente una mercadería o un embalaje defectuosos, así que no se dictamina: hay que leerla`,
          );
        })()
      : sinLeer("ucp-27", "UCP 600 27", "Documento de transporte limpio", "si hay cláusula de mercadería defectuosa"),
  );

  /*
   * **31: el crédito prohíbe los parciales, y lo que hay que mirar NO es cuántos juegos llegaron.**
   *
   * Este aviso decía «verificar que se presenta **un solo juego** de documentos de transporte», y eso es
   * exactamente lo que el inciso (b) corrige. Lo transcribe la Opinión **R 370**:
   *
   * > "Transport documents which appear on their face to indicate that **shipment has been made on the
   * > same means of conveyance and for the same journey, provided they indicate the same destination,
   * > will not be regarded as covering partial shipments, even if the transport documents indicate
   * > different dates of shipment and/or different ports of loading**, places of taking in charge, or
   * > dispatch."
   *
   * > This sub-Article clearly states that whilst transport documents, i.e. **more than one bill of
   * > lading, are acceptable which cover shipment on the same vessel but from different ports of
   * > loading**, they are not acceptable if they show a different destination.
   *
   * O sea que un examinador que contara juegos **rechazaría una presentación conforme**, que es el error
   * que las tres Opiniones de este inciso desarman:
   *
   * - **R 370** — mismo buque, **dos puertos de carga**: no es parcial. El límite es el destino;
   * - **R 369** — **tres vagones del mismo tren** con tres cartas de porte: no es parcial. Y da el
   *   discriminador contra el Documento 470/GE.46, que había dicho que tres camiones sí lo son —*«of the
   *   three trucks in that example, two could arrive, the third having been destroyed by fire or other
   *   incident»*—: lo que importa es si las unidades van **enganchadas al mismo medio**;
   * - **R 368** — y si el **crédito mismo** nombra más de un destino mientras prohíbe los parciales, el
   *   crédito **desplaza** la condición del «same destination»: *«The logical interpretation is that
   *   shipment was to be effected to two … ports in one shipment, thereby overruling the clause in
   *   sub-Article 40(b)»*, y los conocimientos **conforman**.
   *
   * **Sigue en ATENCION y sigue siendo manual**, porque el motor recibe **un** documento por tipo y no
   * puede contar juegos ni comparar sus viajes. Lo que cambia es **qué se le pide mirar**: el medio, el
   * viaje y el destino, no la cantidad. Y la mitad de R 368 queda dicha ahí mismo, porque el crédito que
   * nombra dos destinos tampoco se puede ver — `puertoDestino` es un campo solo.
   */
  if (ctx.parciales && /not allowed|prohibid|no permit/i.test(ctx.parciales)) {
    out.push(
      regla(
        "ucp-31",
        "43P / UCP 600 31b",
        "Embarques parciales prohibidos por el crédito",
        "ATENCION",
        "verificar el medio de transporte, el viaje y el destino, no la cantidad de juegos: varios juegos que evidencian el mismo medio y el mismo viaje al mismo destino NO son un embarque parcial, aunque indiquen fechas o puertos de carga distintos (UCP 600 31b, Opiniones R 370 y R 369). Un camión con acoplado es UN medio de transporte y tampoco es un embarque parcial (Opinión R 478). Y si el crédito nombra más de un destino, eso desplaza la condición del mismo destino (Opinión R 368)",
      ),
    );
  }
  return out;
}

/* ────────────────────────── seguro (art. 28) ────────────────────────── */

function reglasSeguro(
  lc: LcInfo,
  ctx: ContextoCredito,
  seg: DocSeguro,
  factura: DocAnalizado | undefined,
  /** el documento de transporte, que es el que evidencia la fecha de embarque (arts. 19 a 25) */
  transporteSeg: DocAnalizado | undefined,
): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];

  /*
   * **14 (e) sobre el documento de seguro, que no lo miraba nadie.**
   *
   * El cotejo de la descripción corría sobre los documentos de la matriz —`ucp-14e-BL`,
   * `ucp-14e-PACKING`— y el seguro entra por otra puerta, así que su casillero de mercadería se cargaba,
   * se guardaba y no lo leía ninguna regla. La Opinión R 363 de la ICC es exactamente ese papel: el
   * crédito decía «Iron ore concentrate», la póliza «Koolyanobbing Lump Iron Ore», y
   *
   *   «Banks are not required to be experts in the field of goods, their types, characteristics or
   *   branding. The inclusion of "Koolyanobbing Lump" in the description shown on the insurance policy
   *   (unless so additionally described in the invoice) would be grounds for refusal in the context of
   *   sub-Article 37(c)» —el 14 (e) de hoy—.
   *
   * La comparación es la misma de los otros documentos, y hace sola el corte que la Opinión pide: «IRON
   * ORE» son términos generales y cumple; «KOOLYANOBBING LUMP IRON ORE» pierde una palabra del producto
   * y trae dos que el crédito no tiene. **Sale ATENCION y no DISCREPANCIA**, igual que en los demás
   * documentos: el motor no sabe si «lump» contradice a «concentrate» —es justo lo que la Opinión dice
   * que un banco no tiene por qué saber— y la propia conclusión es condicional.
   *
   * Y la salvedad va medida, no supuesta: si **todas** las palabras que el seguro agrega están en la
   * descripción de la factura, es el «unless so additionally described in the invoice» y cumple.
   */
  const mercSeg = val(seg, "mercaderia");
  if (mercSeg && ctx.mercaderia) {
    const delCredito = new Set(propias(ctx.mercaderia));
    const agregadas = propias(mercSeg).filter((w) => !delCredito.has(w));
    const enFactura = new Set(propias(factura ? (val(factura, "mercaderia") ?? "") : ""));
    const laFacturaLasTrae = agregadas.length > 0 && agregadas.every((w) => enFactura.has(w));
    const coincide = coincideDescripcion(mercSeg, ctx.mercaderia);
    out.push(
      regla(
        "ucp-14e-SEGURO",
        "UCP 600 14e",
        "Documento de seguro: la descripción de la mercadería no contradice al crédito",
        coincide || laFacturaLasTrae ? "OK" : "ATENCION",
        coincide
          ? `dice "${mercSeg.slice(0, 70)}"`
          : laFacturaLasTrae
            ? `dice "${mercSeg.slice(0, 70)}", con palabras que el crédito no trae y la factura sí: es la salvedad de la Opinión R 363 de la ICC`
            : `dice "${mercSeg.slice(0, 70)}", que no es la descripción del crédito ni una forma general de ella, y la factura no la describe así: la Opinión R 363 de la ICC lo da por motivo de rechazo, porque un banco no tiene que saber de mercaderías para decidir si las dos descripciones son compatibles. Verificar en el papel`,
      ),
    );
  }

  // 28a: lo emite y firma una compañía de seguros, un asegurador o sus agentes
  const emisor = val(seg, "emisorSeguro") ?? val(seg, "exportador");
  /*
   * **Un corredor no es una aseguradora, aunque se llame «Insurance Brokers» (Opinión R 765 / TA 673rev).**
   *
   *   «An insurance document may be issued and/or signed by a broker **provided it indicates that it is
   *   acting in the capacity of agent or proxy for an insurance company or underwriter**.»
   *
   * La regla miraba que el nombre **pareciera** el de una aseguradora, y «MARSH INSURANCE BROKERS LTD»
   * lo parece: salía OK sin la indicación que la Opinión exige. Ahora un corredor sale OK solo cuando
   * dice que firma como agente o apoderado **y** nombra a la aseguradora; si no, va a verificar. No
   * rechaza: la capacidad suele estar en el casillero de la firma, y el campo que se lee es el del
   * emisor — un campo que no la trae no dice que el papel no la traiga.
   */
  const esCorredor = emisor ? /\bbrokers?\b|\bbroking\b|\bcorredor(?:es)?\b|\bcourtiers?\b/i.test(emisor) : false;
  const trasLaCapacidad = emisor
    ? /\b(?:as\s+(?:the\s+)?(?:agents?|prox(?:y|ies))(?:\s+(?:for|of))?|agents?\s+(?:for|of)|(?:for\s+and\s+)?on\s+behalf\s+of|por\s+cuenta\s+(?:y\s+orden\s+)?de|como\s+agentes?\s+de)\b(.*)$/i.exec(
        emisor,
      )
    : null;
  const corredorComoAgente = esCorredor && /insur|assur|underwrit|segur|aseguradora/i.test(trasLaCapacidad?.[1] ?? "");
  out.push(
    emisor
      ? regla(
          "ucp-28a",
          "UCP 600 28a",
          "El seguro lo emite una compañía de seguros o un asegurador",
          esCorredor
            ? corredorComoAgente
              ? "OK"
              : "ATENCION"
            : /insur|assur|underwrit|segur|aseguradora/i.test(emisor)
              ? "OK"
              : "ATENCION",
          esCorredor
            ? corredorComoAgente
              ? `emisor "${emisor}": un corredor que indica que actúa como agente o apoderado de una aseguradora, que es lo que el artículo admite (Opinión R 765 de la ICC)`
              : `emisor "${emisor}": es un corredor, y no se le leyó que actúe como agente o apoderado de una aseguradora nombrada. Un seguro emitido o firmado por un corredor vale solo con esa indicación (Opinión R 765 de la ICC): verificarla en la firma del documento`
            : `emisor "${emisor}"`,
        )
      : sinLeer("ucp-28a", "UCP 600 28a", "El seguro lo emite una compañía de seguros", "el emisor"),
  );

  /*
   * 28a, segunda mitad: con **dos o más aseguradores** la firma tiene que decir por cuenta de quién.
   *
   * La regla de arriba mira una sola cosa —que el nombre del emisor parezca el de una aseguradora— y
   * con una póliza que nombra dos y firma una seguía saliendo OK. La Opinión **TA 759** dice lo
   * contrario, y de paso explica por qué el caso llegó a la ICC: el párrafo 174 de la ISBP resuelve el
   * coaseguro **en varios documentos** y no dice nada del coaseguro en uno solo.
   *
   *   «When an insurance document indicates that the risks are covered by two or more insurers, the
   *   insurance document must be signed by all the insurers or one insurer on behalf of other
   *   co-insurers.»
   *
   * Y la segunda pregunta de la consulta tiene una respuesta que un examinador no adivina:
   *
   *   «an insurance document signed indicating "leading insurer" only will not be sufficient to comply
   *   with UCP 600 sub-article 28 (a). The leading insurer must also identify that it is signing on
   *   behalf of the other co-insurer(s).»
   *
   * **Solo se emite cuando el papel nombra dos.** Con un asegurador no hay nada que decir, y eso es la
   * enorme mayoría de las pólizas: la regla no aparece para no hacer ruido donde no hay pregunta.
   */
  if (emisor) {
    const cuantos = (emisor.match(/\b(?:insurance|assurance|underwrit\w*|seguros?|aseguradora)\b/gi) ?? []).length;
    const porCuentaDeOtro = /\b(?:for and )?on behalf of\b|\bpor cuenta (?:y orden )?de\b/i.test(emisor);
    /*
     * Un corredor no se cuenta como asegurador ni se le pide el «on behalf of»: su propio nombre
     * trae la palabra «insurance», y con una sola aseguradora atrás esto contaba dos y rechazaba por
     * coaseguro un papel que la Opinión R 765 admite. Lo que le toca al corredor lo dice `ucp-28a`.
     */
    if (cuantos >= 2 && !esCorredor) {
      out.push(
        regla(
          "ucp-28a-coaseguro",
          "UCP 600 28a",
          "Con dos aseguradores, la firma dice por cuenta de quién",
          porCuentaDeOtro ? "OK" : "DISCREPANCIA",
          porCuentaDeOtro
            ? `dice "${emisor}": firma por cuenta del otro asegurador, que es lo que el artículo pide`
            : `dice "${emisor}": el papel nombra más de un asegurador y la firma no indica por cuenta de quién. Tienen que firmar todos, o uno por cuenta de los demás — y decir solo «leading insurer» no alcanza (Opinión TA 759)`,
        ),
      );
    }
  }

  // 28c: las notas de cobertura no se aceptan — salvo que el crédito diga que sí, y lo dice en el 47A
  const tipo = val(seg, "tipoSeguro");
  const admiteNotaDeCobertura = fraseQueAdmite(lc.condicionesAdicionales, /cover\s*notes?|notas? de cobertura/i);
  if (tipo) {
    out.push(
      regla(
        "ucp-28c",
        "UCP 600 28c",
        "No es una nota de cobertura (cover note)",
        /cover note|nota de cobertura/i.test(tipo) && !admiteNotaDeCobertura ? "DISCREPANCIA" : "OK",
        /cover note|nota de cobertura/i.test(tipo) && admiteNotaDeCobertura
          ? `el documento se presenta como "${tipo}", y el 47A la admite: "${admiteNotaDeCobertura}"`
          : `el documento se presenta como "${tipo}"`,
      ),
    );
  }

  /*
   * 28 e: la fecha del seguro no puede ser posterior a la del embarque, con su excepción.
   *
   * Dos cosas que estaban mal. La fecha de embarque se tomaba de la factura, y la que la evidencia
   * es el documento de transporte (arts. 19 a 25): con una factura que trae el ETD de la proforma y
   * un a bordo posterior, un seguro conforme salía discrepante. Y el fallback iba al último día de
   * embarque del crédito, que no es una fecha de embarque sino un límite: por ahí se colaba lo
   * contrario, un seguro tardío dado por bueno.
   *
   * Y falta la excepción, que es el caso corriente: «unless it appears from the insurance document
   * that the cover is effective from a date not later than the date of shipment». Los certificados
   * bajo póliza flotante se emiten después del a bordo con una cláusula de cobertura anterior, y el
   * artículo los acepta expresamente. El motor no puede leer esa fecha —el campo de cobertura es un
   * lugar, no una fecha— así que cuando el documento menciona una cobertura efectiva, manda a
   * verificar en vez de dictaminar.
   */
  const fSeg = val(seg, "fechaSeguro") ?? val(seg, "fechaDocumento");
  /** La fecha de embarque, de la anotación de a bordo primero y del campo después. */
  const embarque = (() => {
    const onBoard = transporteSeg ? val(transporteSeg, "onBoard") : null;
    const delOnBoard = onBoard ? fechaEnTexto(onBoard) : null;
    if (delOnBoard && onBoard) return { fecha: delOnBoard, texto: onBoard };
    const campoFecha = (transporteSeg ? val(transporteSeg, "fechaEmbarque") : null) ?? val(factura, "fechaEmbarque");
    const f = campoFecha ? parseFecha(campoFecha) : null;
    return f && campoFecha ? { fecha: f, texto: campoFecha } : null;
  })();
  const fEmb = embarque?.texto ?? null;
  const a = fSeg ? parseFecha(fSeg) : null;
  const b = embarque?.fecha ?? null;
  /*
   * La excepción del 28 (e): el documento puede estar fechado después del embarque si dice que la
   * cobertura rige desde una fecha no posterior a él.
   *
   * Se buscaba en `coberturaDesde`, que es un **lugar**, así que la excepción era inalcanzable: un
   * certificado bajo póliza flotante emitido después del embarque —el caso corriente— salía
   * discrepante por construcción. La cláusula tiene su propio campo desde ahora.
   */
  const textoDeVigencia = `${val(seg, "vigenciaSeguro") ?? ""} ${val(seg, "coberturaDesde") ?? ""} ${val(seg, "tipoSeguro") ?? ""}`;
  const mencionaCoberturaEfectiva =
    /effective|efectiva|attachment|attaching|desde el|from\s+\d|warehouse to warehouse|(?:insurance\s+)?period\s+start\w*|commenc\w*|inception/i.test(
      textoDeVigencia,
    );
  /*
   * Y cuándo empieza a correr, si el papel lo dice.
   *
   * La Opinión TA 908rev lo pone así: *«The purpose of UCP 600 sub-article 28 (e) is to ensure that the
   * insurance cover is effective from a date no later than the date of shipment; this may be evidenced
   * by the issuance date of the insurance document, **or by wording on the insurance document evidencing
   * the date from which the cover** is effective»*. Con esa frase en el papel el motor puede concluir en
   * vez de avisar, y ahí está la diferencia entre «no sé» y «esto cumple».
   *
   * Lo delicado es **cuál** de las fechas del texto se toma, y es el mismo error que ya se pagó con
   * `fechaDelHecho` de los certificados: la cláusula de esa Opinión nombra dos —«insurance period
   * starting on 02 May 2020» y «warranted free from known and / or reported losses on or before
   * 19.05.2020»— y quedarse con la última, o con la primera del texto, da el veredicto contrario al que
   * la ICC resolvió. Así que se busca la fecha **que sigue a la frase que nombra el inicio** y nada más.
   */
  const inicioDeCobertura = (() => {
    const m =
      /\b(?:effective\s+from|effective\s+as\s+of|attaching\s+from|attachment\s+(?:from|date)|cover(?:age)?\s+(?:is\s+)?effective\s+from|(?:insurance\s+)?period\s+(?:starting|commencing|start(?:s|ing)?)\s+(?:on|from)?|commencing\s+(?:on|from)?|inception\s+(?:date)?\s*:?|desde\s+el)\s*:?\s*([^.;]{0,40})/i.exec(
        textoDeVigencia,
      );
    return m?.[1] ? fechaEnTexto(m[1]) : null;
  })();
  /*
   * **Y la fecha de la contrafirma, cuando el papel no trae ninguna otra (Opinión R 767 / TA 732).**
   *
   * Una póliza con la leyenda preimpresa «Not valid unless countersigned by the insured or the insurance
   * company» y, debajo, «Countersigned at … Date: 13/10/2009». Sin fecha de emisión ni de vigencia; el
   * embarque es del mismo día. La Banking Commission:
   *
   * > The reference to "date" in sub-article 28 (e) … is **not confined merely to the issuance date** of a
   * > document, but can also include a date upon which a document becomes effective or valid. **The date of
   * > the countersignature is the date that the insurance becomes valid (or effective)** …
   * >
   * > **Absent any other date stated to be an issuance date or effective date of insurance, the
   * > countersignature date serves as evidence of the effective date of the insurance coverage. The
   * > document is compliant.**
   *
   * El motor contestaba «no se leyó la fecha del seguro», que es mandar a buscar una fecha que el papel no
   * tiene y no hace falta que tenga. Ahora, **sin fecha de emisión y sin una frase de inicio de cobertura**
   * —que es la condición con la que la Opinión abre—, la fecha que sigue a «countersigned» es la que se
   * compara contra el embarque.
   *
   * **Posterior al embarque va a verificar y no rechaza**, y el motivo es del dato: «sin otra fecha» es
   * algo que el motor no sabe distinguir de «la fecha de emisión no se leyó». Con la contrafirma no
   * posterior al embarque las dos lecturas cumplen; con la contrafirma posterior, una rechaza y la otra
   * no, así que lo decide quien tiene el papel.
   */
  const contrafirma = (() => {
    for (const m of textoDeVigencia.matchAll(/counter-?\s?sign\w*|contrafirma\w*/gi)) {
      const f = fechaEnTexto(textoDeVigencia.slice(m.index + m[0].length, m.index + m[0].length + 60));
      if (f) return f;
    }
    return null;
  })();
  if (!a && b && contrafirma && !inicioDeCobertura) {
    out.push(
      regla(
        "ucp-28e",
        "UCP 600 28e",
        "El seguro no está fechado después del embarque",
        contrafirma <= b ? "OK" : "ATENCION",
        contrafirma <= b
          ? `el documento no trae fecha de emisión y está contrafirmado el ${fmtFecha(contrafirma)} · embarque ${fEmb} — a falta de otra fecha, la de la contrafirma es la de vigencia del seguro, y no es posterior al embarque (Opinión R 767 de la ICC)`
          : `el documento no trae fecha de emisión y está contrafirmado el ${fmtFecha(contrafirma)} · embarque ${fEmb} — a falta de otra fecha, la de la contrafirma es la de vigencia del seguro (Opinión R 767 de la ICC), y es posterior al embarque: verificar a mano que el papel no traiga una fecha de emisión o de inicio de cobertura anterior`,
      ),
    );
  } else
    out.push(
      a && b
        ? a <= b
          ? regla(
              "ucp-28e",
              "UCP 600 28e",
              "El seguro no está fechado después del embarque",
              "OK",
              `seguro ${fSeg} · embarque ${fEmb}`,
            )
          : inicioDeCobertura
            ? /*
               * El papel dice desde cuándo cubre, así que se dictamina en los dos sentidos.
               *
               * Si esa fecha no es posterior al embarque, el inciso lo admite; si lo es, la excepción no
               * aplica y el documento es discrepante — y la evidencia cita **la fecha que se leyó**, para
               * que la persona pueda desarmarlo si el motor eligió mal la frase.
               */
              regla(
                "ucp-28e",
                "UCP 600 28e",
                "El seguro no está fechado después del embarque",
                inicioDeCobertura <= b ? "OK" : "DISCREPANCIA",
                `seguro ${fSeg} · embarque ${fEmb} — el documento declara la cobertura desde ${fmtFecha(inicioDeCobertura)}, que ${inicioDeCobertura <= b ? "no es posterior al embarque, y el artículo lo admite" : "es posterior al embarque, así que la excepción del inciso no aplica"} (Opinión TA 908rev)`,
              )
            : mencionaCoberturaEfectiva
              ? regla(
                  "ucp-28e",
                  "UCP 600 28e",
                  "El seguro no está fechado después del embarque",
                  "ATENCION",
                  `seguro ${fSeg} · embarque ${fEmb} — el documento menciona una cobertura efectiva: si corre desde una fecha no posterior al embarque, el artículo lo admite; verificarlo a mano`,
                )
              : (() => {
                  /* El crédito puede admitirlo, y lo dice en el 47A: el 28 (e) es la regla por omisión. */
                  const admite = fraseQueAdmite(
                    lc.condicionesAdicionales,
                    /insurance[^.;]*\bdated\b[^.;]*\b(?:later|after|subsequent)\b/i,
                  );
                  return regla(
                    "ucp-28e",
                    "UCP 600 28e",
                    "El seguro no está fechado después del embarque",
                    admite ? "OK" : "DISCREPANCIA",
                    admite
                      ? `seguro ${fSeg} · embarque ${fEmb} — el 47A admite el seguro fechado después: "${admite}"`
                      : `seguro ${fSeg} · embarque ${fEmb}`,
                  );
                })()
        : /*
           * Y cuando falta un dato, el aviso dice **cuál**.
           *
           * Decía siempre «no se leyó la fecha del seguro», y esta rama se alcanza también cuando el
           * seguro **sí** trae su fecha y lo que no se pudo leer es la del embarque. Con eso el hallazgo
           * mandaba a mirar un campo que estaba bien — es la misma forma que el `bl-notify` que rechazaba
           * comparando contra una cadena vacía y lo delataba en su propia evidencia.
           *
           * Lo encontró el laudo DOCDEX 259, cuyo conocimiento está fechado «7 LUG. 2005» —julio en
           * italiano, que el motor no lee— así que la fecha del embarque no se puede leer y la del seguro
           * sí.
           */
          sinLeer(
            "ucp-28e",
            "UCP 600 28e",
            "El seguro no está fechado después del embarque",
            a ? "la fecha de embarque" : b ? "la fecha del seguro" : "ni la fecha del seguro ni la del embarque",
          ),
    );

  // 28f-i: el importe asegurado va en la misma moneda que el crédito
  const monedaSeg = val(seg, "monedaAsegurada") ?? val(seg, "moneda");
  if (lc.moneda) {
    out.push(
      monedaSeg
        ? regla(
            "ucp-28f-i",
            "UCP 600 28f-i",
            `Seguro en la moneda del crédito (${lc.moneda})`,
            mismaMoneda(monedaSeg, lc.moneda) ? "OK" : "DISCREPANCIA",
            `seguro en ${monedaSeg}`,
          )
        : sinLeer("ucp-28f-i", "UCP 600 28f-i", "Seguro en la moneda del crédito", "la moneda del seguro"),
    );
  }

  /*
   * 28 f ii: la cobertura mínima, con la base y el porcentaje que el artículo manda.
   *
   * El inciso nombra tres bases y **el monto del crédito no es ninguna**: el valor CIF/CIP, y si no
   * se puede determinar de los documentos, el importe girado o el valor bruto de la factura, el
   * mayor de los dos. Cayendo al monto del crédito, cualquier embarque parcial cuya factura no se
   * lea salía con discrepancia de seguro por un importe que nadie exige.
   *
   * Y el 110 % rige **solo si el crédito no indica nada**: «a requirement in the credit for
   * insurance coverage to be for a percentage … is deemed to be the minimum amount of coverage
   * required». Un seguro que cumple exactamente lo que pidió el banco emisor no puede rechazarse
   * por no llegar a un porcentaje que el crédito no pidió.
   */
  const montoSeg = parseNumero(val(seg, "montoAsegurado") ?? val(seg, "montoTotal") ?? "");
  const base = parseNumero(val(factura, "montoTotal") ?? "");
  const pctDelCredito = (() => {
    const texto = [...(lc.documentosExigidos ?? []), ...(lc.condicionesAdicionales ?? [])].join(" ");
    const m = /(\d{2,3})\s*(?:PCT|%|PER\s*CENT)/i.exec(texto);
    const n = m ? Number(m[1]) : null;
    return n !== null && n >= 100 && n <= 200 ? n : null;
  })();
  const pct = pctDelCredito ?? 110;
  if (montoSeg !== null && base !== null && base > 0) {
    /*
     * El mínimo se compara **a dos decimales**, y eso lo decide una Opinión y no una tolerancia.
     *
     * El 110 % de una factura de USD 93.420,02 son USD 102.762,022, y un certificado por
     * USD 102.762,02 salía en DISCREPANCIA por dos milésimas — con la evidencia mostrando los dos
     * números **iguales**, porque se imprimen a dos decimales. Un rechazo cuya propia evidencia se
     * contradice es el peor que el motor puede producir, y es exactamente el que la Opinión
     * R 768 / TA 687rev declara inválido con esas mismas cifras:
     *
     *   «It is insurance industry practice that insurance documents will evidence coverage to a
     *   maximum of two decimal places. This practice recognizes that in the event of a claim the
     *   insurance company or its agent will not be in a position to effect payment that would
     *   include a currency unit that went to a third decimal point. … for the purposes of
     *   determination of compliance of an insurance document calculation to two decimal places
     *   represents international standard banking practice.»
     *
     * Se trunca y no se redondea porque el inciso pide un **mínimo**: truncar solo puede ablandar, y
     * el redondeo hacia arriba podría exigir un centavo que la aseguradora no puede emitir. Con las
     * dos presentaciones de la Opinión las dos formas dan lo mismo (102.762,022 y 18.880,323), así
     * que la elección se decide por la dirección del error y no por sus cifras.
     *
     * La Opinión reconoce que BHD, KWD, OMR y TND se cotizan a tres decimales y **igual** fija dos
     * para examinar un documento de seguro, así que no hay tabla de monedas que mantener.
     */
    const minimo = Math.floor(((base * pct) / 100) * 100 + 1e-6) / 100;
    const fmt = (n: number) => n.toLocaleString("es-UY", { maximumFractionDigits: 2 });
    out.push(
      regla(
        "ucp-28f-ii",
        "UCP 600 28f-ii",
        pctDelCredito
          ? `Cobertura de al menos el ${pct} % que exige el crédito`
          : "Cobertura de al menos el 110 % del valor de la mercadería",
        montoSeg + 1e-9 >= minimo ? "OK" : "DISCREPANCIA",
        `asegurado ${fmt(montoSeg)} · mínimo exigible ${fmt(minimo)} (${pct} % de ${fmt(base)})`,
      ),
    );
  } else if (montoSeg === null) {
    out.push(sinLeer("ucp-28f-ii", "UCP 600 28f-ii", "Cobertura de al menos el 110 %", "el importe asegurado"));
  }

  // 28f-iii: la cobertura corre entre el lugar de embarque y el de destino
  const desde = val(seg, "coberturaDesde");
  const hasta = val(seg, "coberturaHasta");
  if (ctx.puertoEmbarque && ctx.puertoDestino) {
    /*
     * El campo espera un lugar y el documento puede traer otra cosa.
     *
     * «COVER EFFECTIVE FROM 01-APR-2025» es una cláusula de vigencia, no una plaza: compararla
     * contra el puerto del crédito da discrepancia por un texto que ni siquiera nombra un lugar.
     * Si lo que se leyó trae una fecha, no es un tramo y no se dictamina.
     */
    const pareceLugar = (t: string) => fechaEnTexto(t) === null;
    const veredicto = (t: string, delCredito: string) =>
      pareceLugar(t) ? veredictoLugar(t, delCredito).estado : "ATENCION";
    out.push(
      desde && hasta
        ? regla(
            "ucp-28f-iii",
            "UCP 600 28f-iii",
            "La cobertura va del lugar de embarque al de destino",
            veredicto(desde, ctx.puertoEmbarque) === "OK" && veredicto(hasta, ctx.puertoDestino) === "OK"
              ? "OK"
              : veredicto(desde, ctx.puertoEmbarque) === "DISCREPANCIA" ||
                  veredicto(hasta, ctx.puertoDestino) === "DISCREPANCIA"
                ? "DISCREPANCIA"
                : "ATENCION",
            `cubre de "${desde}" a "${hasta}" · el crédito pide de "${ctx.puertoEmbarque}" a "${ctx.puertoDestino}"`,
          )
        : sinLeer("ucp-28f-iii", "UCP 600 28f-iii", "La cobertura va del embarque al destino", "el tramo cubierto"),
    );
  }

  /*
   * **El seguro que arranca en el puerto cuando el multimodal recibe la carga antes (Opinión R 679).**
   *
   * Crédito con toma a cargo en «USA», multimodal con recepción en Piscataway, NJ y puerto de carga New
   * York, y una póliza de New York a Sovetskaya Gavan:
   *
   *   «The multimodal transport document evidences shipment effected from Piscataway, NJ (an inland
   *   point) to New York port, thence to Sovetskaya Gavan port. The insurance document presented under
   *   the credit must … cover the goods between the point of shipment, dispatch or taking in charge and
   *   the point of discharge or final destination. An insurance document providing coverage from New
   *   York to Sovetskaya Gavan is not acceptable.»
   *
   * La regla de arriba compara contra **el crédito**, y «New York USA» está dentro de «USA»: daba OK
   * sobre lo que la Opinión rechaza. El tramo sin cubrir solo se ve cruzando el seguro con el documento
   * de transporte, y **no hace falta geografía**: los tres textos —recepción, puerto de carga y arranque
   * de la cobertura— salen de los papeles, y lo que se pregunta es si la cobertura arranca en el segundo
   * cuando el primero es otro.
   *
   * Los frenos, cada uno con su motivo:
   * - **solo sobre un multimodal.** En un puerto a puerto el crédito pidió embarque desde el puerto, y un
   *   seguro desde el puerto cumple aunque el conocimiento traiga un lugar de recepción;
   * - **si el crédito nombra ese puerto como su lugar de embarque, ATENCION y no rechazo.** El inciso dice
   *   «as stated in the credit», y el crédito de la Opinión decía «USA», no el puerto: con el puerto
   *   nombrado la Opinión no decide, y se dicen las dos lecturas;
   * - **si la cobertura ya contradice al crédito, calla**: la discrepancia la da la regla de arriba y
   *   sería contar dos veces el mismo defecto;
   * - sin la casilla leída, con la casilla en blanco, con la recepción y el puerto en el mismo lugar o con
   *   la cobertura arrancando en un tercer lugar, no emite nada.
   */
  const recepcionSeg = val(transporteSeg, "lugarRecepcion");
  const puertoDelTransporte = val(transporteSeg, "puertoEmbarque");
  if (
    transporteSeg &&
    modoDelDocumento(transporteSeg.campos).modo === "MULTIMODAL" &&
    recepcionSeg &&
    !CASILLA_EN_BLANCO.test(recepcionSeg) &&
    puertoDelTransporte &&
    !coincideLugar(recepcionSeg, puertoDelTransporte) &&
    desde &&
    fechaEnTexto(desde) === null
  ) {
    const fuente = "UCP 600 28f-iii · Opinión R 679";
    const titulo = "La cobertura arranca donde el documento de transporte recibe la carga";
    if (coincideLugar(desde, recepcionSeg)) {
      out.push(
        regla(
          "ucp-28f-iii-recepcion",
          fuente,
          titulo,
          "OK",
          `el seguro cubre desde "${desde}" y el documento de transporte recibe la carga en "${recepcionSeg}"`,
        ),
      );
    } else if (coincideLugar(desde, puertoDelTransporte)) {
      const delCredito = ctx.puertoEmbarque;
      const yaLaRechazaElCredito = !!delCredito && veredictoLugar(desde, delCredito).estado === "DISCREPANCIA";
      const elCreditoNombraEsePuerto =
        !!delCredito &&
        !esZonaDeLugares(delCredito) &&
        delCredito
          .toUpperCase()
          .split(/[^A-ZÀ-Ý]+/)
          .some((w) => w.length > 3 && !GENERICAS_DE_LUGAR.has(w)) &&
        coincideLugar(delCredito, puertoDelTransporte);
      if (!yaLaRechazaElCredito) {
        out.push(
          regla(
            "ucp-28f-iii-recepcion",
            fuente,
            titulo,
            elCreditoNombraEsePuerto ? "ATENCION" : "DISCREPANCIA",
            elCreditoNombraEsePuerto
              ? `el seguro cubre desde "${desde}", que es el puerto de carga, y el documento de transporte recibe la carga antes, en "${recepcionSeg}"; el crédito nombra "${delCredito}" como lugar de embarque: si ese es el lugar de toma a cargo que el crédito indica, la cobertura cumple, y si el crédito admite la toma a cargo en otro lugar, el tramo de "${recepcionSeg}" a "${puertoDelTransporte}" queda sin cubrir (Opinión R 679 de la ICC). Verificar`
              : `el seguro cubre desde "${desde}", que es el puerto de carga, y el documento de transporte recibe la carga antes, en "${recepcionSeg}": el tramo de "${recepcionSeg}" a "${puertoDelTransporte}" queda sin cubrir, y el seguro tiene que cubrir desde el lugar de toma a cargo que evidencia el documento multimodal (Opinión R 679 de la ICC)`,
          ),
        );
      }
    }
  }
  return out;
}

/* ──────────────────── reglas que valen para cualquier documento ──────────────────── */

/**
 * Si la unidad mide volumen.
 *
 * El 5 % del artículo 30 (b) no corre sobre «a stipulated number of packing units or individual
 * items», y el volumen no es ninguna de las dos: va con el peso. Ponerle tolerancia cero a los
 * litros hacía discrepante un embarque de 19.600 contra 20.000, que cumple.
 */
function esVolumen(unidad: string): boolean {
  return /^(litros?|lt?rs?|liters?|litres?|l|m3|cbm|metros?\s*c[uú]bicos?)$/i.test(unidad.trim());
}

/**
 * Si dos textos nombran la misma unidad, cuando ninguna de las dos se puede llevar a kilos.
 *
 * `unidadNormal` devuelve `null` para lo que no reconoce, y su comentario dice para qué: «sin saber que
 * son la misma unidad no se comparan dos números». La regla de la cantidad preguntaba
 * `unidadNormal(a) === unidadNormal(b)`, y **`null === null`**: dos unidades desconocidas cualesquiera
 * pasaban por la misma. Con el crédito de la Opinión R 366 —«about 180 bales or about 90,388.60lbs»— y
 * la factura en fardos, el motor comparaba 160 contra 90.388,6 y rechazaba con «−100 %»; y al revés,
 * «500 DRUMS» contra «500 PAILS» salía en OK.
 *
 * Lo desconocido se compara por su texto —sin plural, que es lo único que un crédito y una factura
 * escriben distinto de la misma palabra—, que es lo que ya hacía el cotejo entre documentos.
 */
function esLaMismaUnidad(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  const forma = (t: string) => unidadNormal(t) ?? `texto:${norm(t).replace(/s$/, "")}`;
  return forma(a) === forma(b);
}

/**
 * La descripción de un documento contra la del crédito, mirando el 45A entero si la parte recortada no
 * alcanza.
 *
 * `ctx.mercaderia` es el 45A **hasta el término de entrega**, pensando en «57 MTS OF FISH MEAL … CFR
 * COLOMBO». El crédito de la Opinión R 698 lo escribe al revés —«Origin Russia, FOBT Vostochniy, Russia,
 * Abt 60.000 MTS Bituminous Coal»— y lo que quedaba para comparar era «ORIGIN RUSSIA»: un conocimiento
 * que dice «BITUMINOUS COAL», que es exactamente el producto, salía a verificar. Solo ablanda: se prueba
 * el 45A entero cuando la parte recortada no coincidió.
 */
function coincideConElCredito(enDocumento: string, ctx: ContextoCredito): boolean {
  if (ctx.mercaderia && coincideDescripcion(enDocumento, ctx.mercaderia)) return true;
  const entero = ctx.mercaderiaCompleta;
  return Boolean(entero && entero !== ctx.mercaderia && coincideDescripcion(enDocumento, entero));
}

/**
 * Si dos direcciones dan la misma ubicación, **sin saber geografía**.
 *
 * El criterio es el de la Opinión R 733 / TA 702rev: la dirección del documento *«does not imply that
 * it need be exactly the same, merely that it not give a different location»*, y agregar datos que el
 * crédito no da no es motivo de rechazo (conclusión 3). El motor no tiene tabla de topónimos y no
 * conviene que la tenga —`coincideLugar` da false entre «WIEN» y «VIENNA», que es el mismo lugar—,
 * así que la línea es mecánica y tiene tres salidas:
 *
 * - **IGUAL**: una dirección está contenida en la otra. La del documento más corta es «no tiene que
 *   ser idéntica»; la del documento más larga es «datos agregados».
 * - **DISTINTA**: las dos traen números —el de la calle, el código postal— y **no comparten ninguno**,
 *   y además cada una tiene palabras que la otra no. Es el caso de la Opinión: otra calle con otro
 *   número, en la misma ciudad o en otra.
 * - **INCIERTA**: todo lo demás. Dos textos que difieren y comparten el número pueden ser el mismo
 *   lugar escrito en otro idioma, y sin números no hay con qué decidir.
 *
 * Los números largos se descartan: siete cifras o más es un teléfono, y un teléfono agregado no
 * puede fabricar una dirección distinta.
 */
const GENERICOS_DE_DIRECCION = new Set(
  "the and off road street avenue building bldg floor office suite box tel telephone phone fax email mail attn attention".split(
    " ",
  ),
);
export function mismaUbicacion(delDocumento: string, delCredito: string): "IGUAL" | "INCIERTA" | "DISTINTA" {
  const partes = (t: string) => {
    const crudas = t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const numeros = new Set(
      crudas.filter((x) => /^\d+$/.test(x) && x.length < 7).map((x) => x.replace(/^0+(?=\d)/, "")),
    );
    const palabras = new Set(crudas.filter((x) => /^[a-z]{3,}$/.test(x) && !GENERICOS_DE_DIRECCION.has(x)));
    return { numeros, palabras, todo: new Set([...numeros, ...palabras]) };
  };
  const d = partes(delDocumento);
  const c = partes(delCredito);
  if (d.todo.size === 0 || c.todo.size === 0) return "INCIERTA";
  const contenida = (a: Set<string>, b: Set<string>) => [...a].every((x) => b.has(x));
  /* del documento al crédito se comparan también los números; del crédito al documento, igual */
  if (contenida(d.todo, c.todo) || contenida(c.todo, d.todo)) return "IGUAL";
  const compartenNumero = [...d.numeros].some((x) => c.numeros.has(x));
  const cadaUnaTieneLoSuyo =
    [...d.palabras].some((x) => !c.palabras.has(x)) && [...c.palabras].some((x) => !d.palabras.has(x));
  if (d.numeros.size > 0 && c.numeros.size > 0 && !compartenNumero && cadaUnaTieneLoSuyo) return "DISTINTA";
  return "INCIERTA";
}

/**
 * La segunda oración del artículo 14 (j): la dirección del ordenante en el consignatario o el notify
 * de un documento de transporte tiene que ser la del crédito.
 *
 * Lo decide la Opinión **R 733 / TA 702rev** —*«the content of sub-article 14 (j) would prevail when
 * the consignee and notify party are stated to be the applicant. In this event, the address and any
 * contact details must be those stated in the credit»*— y es **el contrapeso del laudo DOCDEX 265**:
 * la primera oración del mismo inciso dice que las direcciones del beneficiario y del ordenante no
 * tienen que coincidir; la segunda hace la excepción para estos dos casilleros.
 *
 * Tres frenos, y cada uno sale del texto del artículo:
 *
 * - **solo cuando el casillero nombra al ordenante.** La dirección de otra parte no es asunto de
 *   este inciso;
 * - **solo cuando la dirección aparece** («when the address … appear»). Un casillero con el nombre
 *   solo no dispara nada, y un crédito que no da dirección tampoco: ahí cualquier dirección es un
 *   dato agregado;
 * - **una dirección leída con poca confianza no decide**: sale a verificar.
 *
 * Y si la dirección no vino en su campo pero el casillero la trae pegada al nombre —que es como la
 * carga una persona a mano—, se toma lo que queda después del nombre.
 */
function reglasDireccionDelOrdenante(ctx: ContextoCredito, bl: DocAnalizado): ReglaPresentacion[] {
  const ordenante = ctx.aplicante?.trim();
  const delCredito = ctx.aplicanteDireccion?.trim();
  if (!ordenante || !delCredito) return [];
  const plano = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const out: ReglaPresentacion[] = [];
  for (const [casillero, campoNombre, campoDireccion] of [
    ["consignatario", "consignatario", "direccionConsignatario"],
    ["notify", "notify", "direccionNotify"],
  ] as const) {
    const nombre = val(bl, campoNombre);
    if (!nombre) continue;
    const loNombra =
      plano(nombre).includes(plano(ordenante)) ||
      veredictoDeNombre(nombre.replace(/^.*\border\s+of\s+/i, ""), ordenante) === "OK";
    if (!loNombra) continue;
    const crudo = bl.campos[campoDireccion];
    const leida = crudo?.valor.trim() ?? "";
    const pocaConfianza = Boolean(leida) && (crudo?.confianza ?? 0) < 0.4;
    /* la dirección pegada al nombre: lo que queda del casillero después del nombre del ordenante */
    const i = plano(nombre).indexOf(plano(ordenante));
    const pegada =
      i >= 0
        ? plano(nombre)
            .slice(i + plano(ordenante).length)
            .trim()
        : "";
    const direccion = leida || (/[a-z]{3,}/.test(pegada) ? pegada.toUpperCase() : "");
    if (!direccion) continue;
    const id = `ucp-14j-${casillero}`;
    const texto =
      casillero === "consignatario"
        ? "La dirección del ordenante en el consignatario es la del crédito"
        : "La dirección del ordenante en el notify es la del crédito";
    const lasDos = `el documento da "${direccion}" · el crédito da "${delCredito}"`;
    if (pocaConfianza) {
      out.push(
        regla(
          id,
          "UCP 600 14j",
          texto,
          "ATENCION",
          `${lasDos}: la dirección se leyó con poca confianza, verificar a mano`,
        ),
      );
      continue;
    }
    const v = mismaUbicacion(direccion, delCredito);
    out.push(
      regla(
        id,
        "UCP 600 14j",
        texto,
        v === "IGUAL" ? "OK" : v === "DISTINTA" ? "DISCREPANCIA" : "ATENCION",
        v === "IGUAL"
          ? lasDos
          : v === "DISTINTA"
            ? `${lasDos}: es otra ubicación, y cuando la dirección del ordenante aparece en este casillero tiene que ser la del crédito (Opinión R 733)`
            : `${lasDos}: no coinciden y el motor no puede decir si es otra ubicación o la misma escrita de otra forma. No tiene que ser idéntica, solo no dar otra ubicación (Opinión R 733): verificar a mano`,
      ),
    );
  }
  return out;
}

function reglasGenerales(lc: LcInfo, ctx: ContextoCredito, docs: DocAnalizado[], hoy: Date): ReglaPresentacion[] {
  const out: ReglaPresentacion[] = [];
  const transporte = docs.find((d) => d.tipo === "BL");
  if (transporte) out.push(...reglasDireccionDelOrdenante(ctx, transporte));

  for (const d of docs) {
    const nombre = d.nombreArchivo ?? NOMBRE[d.tipo];

    // 14i: ningún documento puede estar fechado después de su presentación
    const f = val(d, "fechaDocumento") ?? val(d, "fechaEmbarque");
    const fd = f ? parseFecha(f) : null;
    if (fd) {
      out.push(
        regla(
          `ucp-14i-${d.tipo}`,
          "UCP 600 14i",
          `${nombre}: no está fechado después de la presentación`,
          fd <= hoy ? "OK" : "DISCREPANCIA",
          `documento ${f} · presentación ${hoy.toLocaleDateString("es-UY")}`,
        ),
      );
    }

    // 14e: en los documentos que no son la factura, la descripción puede ser general,
    // pero nunca contradecir la del crédito
    if (d.tipo !== "FACTURA" && ctx.mercaderia) {
      const merc = val(d, "mercaderia");
      if (merc) {
        out.push(
          regla(
            `ucp-14e-${d.tipo}`,
            "UCP 600 14e",
            `${nombre}: la descripción de la mercadería no contradice al crédito`,
            coincideConElCredito(merc, ctx) ? "OK" : "ATENCION",
            `dice "${merc.slice(0, 70)}"`,
          ),
        );
      }
    }
  }

  // 30b: sin tolerancia expresa en el crédito rige el ±5 % sobre la cantidad,
  // salvo que la cantidad esté expresada en bultos o unidades
  if (lc.tolerancia == null) {
    /*
     * La condición es que el crédito exprese LA CANTIDAD en bultos, no que mencione el embalaje.
     *
     * «57 MTS OF FISH MEAL PACKED IN BAGS OF 50 KG» expresa la cantidad en toneladas y el ±5 %
     * corre; antes bastaba con que apareciera la palabra «bags» en cualquier parte del 45A para
     * anunciar lo contrario. Lo que se busca es un número seguido de la unidad de bulto, que es
     * como se escribe una cantidad en bultos.
     */
    /*
     * «Bales» entra por la Opinión R 366, que lo dice con todas las letras: *«Reference to "about 180
     * bales" is a stipulated number of packing units and would therefore not be subject to the 5%
     * tolerance.»*
     */
    const enBultos =
      /\b\d[\d.,]*\s*(bags?|cartons?|boxe?s?|packages?|bultos?|cajas?|units?|pieces?|pcs|bales?|fardos?)\b/i.test(
        ctx.mercaderia ?? "",
      );
    /*
     * Y si el crédito dice «about», lo que rige es el 10 % del 30 (a) y no el 5 % del (b).
     *
     * La regla de abajo ya lo aplicaba; este renglón seguía anunciando «±5 %» al lado, o sea que el
     * mismo examen decía dos tolerancias distintas para la misma cantidad. Es el crédito de R 366.
     */
    const diceAbout = /\b(about|approximately|circa|aproximadamente|aprox)\s+\d/i.test(ctx.mercaderia ?? "");
    out.push(
      diceAbout
        ? regla(
            "ucp-30b",
            "UCP 600 30a",
            "El crédito dice «about» junto a la cantidad: rige el 10 % del artículo 30 (a)",
            "OK",
            "se aplica ±10 % a la cantidad que esa palabra acompaña, y no el 5 % del 30 (b)",
          )
        : regla(
            "ucp-30b",
            "UCP 600 30b",
            enBultos
              ? "El crédito expresa la cantidad en bultos: no corre la tolerancia del 5 %"
              : "Sin tolerancia en el crédito, la cantidad admite ±5 %",
            "OK",
            enBultos
              ? "la cantidad se compara exacta"
              : `se aplica ±${Math.round(toleranciaDeCantidad(lc) * 100)} % a la cantidad`,
          ),
    );
  }

  /*
   * ── art. 30: la cantidad de la factura contra la que pide el crédito ──
   *
   * La regla de arriba solo **anunciaba** la tolerancia; faltaba aplicarla. El único cotejo de
   * cantidad que había era entre documentos (14 d), así que si la factura, el packing y el
   * conocimiento decían todos 48 toneladas contra un crédito de 57, no había nada que marcar: un
   * embarque 16 % corto pasaba en silencio.
   *
   * La tolerancia sale del crédito cuando la declara (39A) y del 30 (b) cuando no. Las magnitudes
   * que no se pueden convertir entre sí —cabezas contra kilos— no se comparan: pueden ser la misma
   * carga, y una discrepancia inventada ahí sería peor que el silencio.
   */
  /*
   * El 45A entero, pero solo si es el MISMO campo que `mercaderia`.
   *
   * Son dos vistas del 45A —una recortada en el incoterm, otra no— y quien arma el contexto puede
   * setear una y olvidar la otra: ahí el crudo viejo le ganaría a la descripción nueva y la regla
   * mediría contra la cantidad de otro crédito. Como el recorte es un prefijo del campo entero, la
   * coherencia se verifica en vez de asumirse.
   */
  const recorte = (ctx.mercaderia ?? "").trim();
  const entero = (ctx.mercaderiaCompleta ?? "").trim();
  const texto45A = entero && (!recorte || entero.includes(recorte)) ? entero : ctx.mercaderia;
  const pedido = cantidadDelCredito(texto45A);
  const factura = docs.find((d) => d.tipo === "FACTURA");
  const cantFac = factura ? val(factura, "cantidad") : null;
  const uniFac = factura ? val(factura, "unidad") : null;
  /*
   * Cuando el crédito trae la cantidad en una forma que no se puede resolver —dos ítems sin un
   * total, «500 MT OF SOYBEAN MEAL AND 300 MT OF SUNFLOWER MEAL»— `cantidadDelCredito` devuelve
   * null a propósito, y su comentario dice «el examen lo dice en vez de decidir». No lo decía:
   * esto era un `if` sin `else` y la regla desaparecía del examen.
   *
   * Una regla ausente no se lee como «no pude»: se lee como «no aplica». El operador ve el examen
   * completo sin una línea de cantidad y concluye que no había nada que mirar, que es exactamente
   * la falla silenciosa que el repo no admite. Si hay factura con cantidad y el crédito no se pudo
   * resolver, se dice.
   */
  /* Y solo cuando el crédito SÍ nombra cantidades: ver `cantidadesDelCredito`. */
  if (!pedido && cantFac) {
    const enumeradas = cantidadesDelCredito(texto45A);
    if (enumeradas.length > 0) {
      /*
       * Y cuando el crédito **enumera** cantidades, se dice contra qué hay que verificar.
       *
       * «No se pudo deducir una cantidad única» es cierto y no alcanza: deja al examinador frente a
       * un 45A con tres ítems sin decirle qué hacer con ellos, y lo primero que se le ocurre a
       * cualquiera es **sumarlos y comparar el total**. Eso es exactamente el error que la Opinión
       * R 688 / TA 619 corrige: con «Item 1: 1000MT Item 2: 500MT Item 3: 600MT» y una tolerancia del
       * 10 %, una factura de 1150 + 350 + 580 da 2080 contra 2100 contratadas —dentro de la
       * tolerancia sobre el total— y **la discrepancia igual es válida**, porque *«the tolerance is
       * to be applied against the individual quantities»*.
       *
       * El motor no puede hacer ese cotejo: ni el crédito ni la factura traen sus renglones en
       * campos, y hay uno solo de cantidad por documento. Pero sí puede **enumerar lo que leyó y
       * nombrar la regla**, que es la diferencia entre «no sé» y «no sé, y esto es lo que hay que
       * mirar».
       */
      const lista = enumeradas.map((q) => q.crudo).join(" · ");
      out.push(
        regla(
          "ucp-30b-cantidad",
          "UCP 600 30a",
          "Cantidad de la factura dentro de lo que pide el crédito",
          "ATENCION",
          `la factura dice ${cantFac} ${uniFac ?? ""} y el crédito enumera ${enumeradas.length} cantidades (${lista}): la tolerancia se aplica a cada una y no a la suma (Opinión R 688 / TA 619), así que hay que verificar ítem por ítem`.replace(
            /\s+/g,
            " ",
          ),
        ),
      );
      return out;
    }
  }
  /*
   * Y el espejo del caso de arriba, que faltaba: **el crédito nombra una cantidad y la factura no.**
   *
   * El comentario de arriba dice la razón entera —«una regla ausente no se lee como "no pude": se
   * lee como "no aplica"»— y estaba resuelta en una sola dirección. Con el crédito pidiendo «1200
   * KGS» y una factura que declara los renglones sin total, el examen no producía **ninguna** línea
   * de cantidad: ni la comparación, ni el aviso. Desde el tablero eso es indistinguible de un
   * crédito que no fija cantidad, y acá el silencio no se cuenta como conforme.
   *
   * Lo encontró la Opinión TA 962rev, que es justamente la que dice que la ausencia de un total
   * agregado **no es discrepancia**. Por eso esto sale en ATENCION y nunca en DISCREPANCIA: lo que
   * el motor puede afirmar es que no tiene con qué comparar, no que el documento esté mal.
   */
  if (pedido && !cantFac) {
    out.push(
      regla(
        "ucp-30b-cantidad",
        "UCP 600 30b",
        "Cantidad de la factura dentro de lo que pide el crédito",
        "ATENCION",
        `el crédito pide ${pedido.valor} ${pedido.unidad} y la factura no declara una cantidad total: verificar a mano. La ausencia de un total no es discrepancia por sí misma (Opinión TA 962rev), pero sin él no hay con qué comparar`,
      ),
    );
    return out;
  }
  if (pedido && cantFac) {
    const n = parseNumero(cantFac);
    const enKgPedido = aKg(pedido.valor, pedido.unidad);

    /*
     * Sin unidad en la factura no se le atribuye la del crédito.
     *
     * La pantalla ofrece «Quantity» y «Unit» por separado, así que una factura cargada con «53.960»
     * y la unidad vacía es corriente — y ponerle «MTS» a un número que está en kilos da +94567 %.
     * Es la misma clase de error de mil veces que este repo ya pagó con «53,960».
     */
    if (!uniFac) {
      out.push(
        regla(
          "ucp-30b-cantidad",
          "UCP 600 30b",
          "Cantidad de la factura dentro de lo que pide el crédito",
          "ATENCION",
          `la factura dice ${cantFac} y no se leyó en qué unidad: sin eso no se puede comparar contra ${pedido.valor} ${pedido.unidad}`,
        ),
      );
      return out;
    }

    /*
     * La tolerancia: «about» manda sobre todo lo demás (30 a), y el 5 % del 30 (b) no corre sobre
     * bultos ni unidades — pero **sí** sobre el volumen, que el artículo nombra junto al peso.
     */
    /*
     * El «about» tiene que ser el de la CANTIDAD, no cualquiera del 45A.
     *
     * El 30 (a) lo dice con todas las letras: «about» or «approximately» «used in connection with
     * the amount of the credit, the quantity or the unit price». Buscarlo en todo el campo le daba
     * el ±10 % a un crédito cuyo «about» era de la fecha —«SHIPMENT ABOUT MID APRIL 2025», que es
     * el 30 (a) hablando de otra cosa— y dejaba pasar una factura 8 % excedida citando ese
     * artículo como respaldo. El falso positivo lo discute el exportador; este pase libre lo paga
     * el banco y no lo ve nadie.
     *
     * Se mira el mismo renglón y los 24 caracteres previos al número, que es donde el 45A lo
     * escribe: «ABOUT 57 MTS», «QUANTITY: ABOUT 57 MTS». Un «about» posterior o de otra línea no
     * cuenta.
     */
    const antesDeLaCantidad = (texto45A ?? "").slice(0, pedido.en);
    const renglonDeLaCantidad = antesDeLaCantidad.slice(antesDeLaCantidad.lastIndexOf("\n") + 1);
    const porAbout = /\b(about|approximately|circa|aproximadamente|aprox)\b[^\n]{0,24}$/i.test(renglonDeLaCantidad);
    const enUnidades = enKgPedido === null && !esVolumen(pedido.unidad);
    const tol = porAbout ? 0.1 : toleranciaDeCantidad(lc, enUnidades);
    const enKgFac = n === null ? null : aKg(n, uniFac);
    /** los dos en kilos, o los dos en la misma unidad que no es de peso. */
    const par =
      enKgPedido !== null && enKgFac !== null
        ? { a: enKgFac, b: enKgPedido }
        : n !== null && esLaMismaUnidad(uniFac, pedido.unidad)
          ? { a: n, b: pedido.valor }
          : null;
    if (par) {
      const desvio = (par.a - par.b) / par.b;
      /*
       * Con embarques parciales permitidos (43P), quedarse corto NO es discrepancia: es un giro.
       *
       * El crédito de este caso pide 500 MT y la primera factura es de 223,27 —el 45 %—, con 43P
       * ALLOWED. Medir cada giro contra el total y marcarlo discrepante sería inventar un rechazo
       * sobre un paquete correcto, que es peor que el silencio que esta regla vino a tapar.
       *
       * Lo que el 43P no autoriza es PASARSE: la tolerancia del 30 (b) es sobre la cantidad del
       * crédito, no un permiso para girar de más. Por eso el exceso sigue siendo discrepancia.
       *
       * Y el corto queda en ATENCION, no en OK: el banco no lo rechaza —es un giro parcial— pero
       * el motor no puede distinguir «embarqué el 45 % a propósito» de «cargué mal la cantidad»,
       * y darlo por conforme sería volver al silencio que esta regla vino a tapar. Lo dice y lo
       * mira una persona.
       *
       * Y la suma de los giros anteriores contra el total son **dos preguntas distintas**, no una, y
       * el laudo **DOCDEX 224** cierra una de las dos:
       *
       * - **pasarse** del total sigue abierto y sigue importando —la tolerancia del 30 (b) no es un
       *   permiso para girar de más, y del lado del importe eso ya lo mira `giro-saldo`—;
       * - y **quedarse corto en el agregado NO se mira, y no por falta de dato**. El panel lo dice
       *   sobre un crédito con parciales permitidos, cantidades globales por mercadería con ±20 % y
       *   un último embarque que dejó el total un 3 % por debajo del mínimo:
       *
       *     «a bank acting under the L/C **is not concerned with any shortfall of the aggregate
       *     quantity of partial deliveries actually effected** (even if the last delivery […] is shown
       *     therein as having been effected on the latest date of shipment pursuant to the L/C) […]
       *     such definite undertaking or any payment thereunder **is not expressly nor impliedly
       *     conditional upon any minimum aggregate quantity stipulated in the L/C**, because neither
       *     the present L/C nor the UCP 500 stipulate or imply this.»
       *
       *   Y el fundamento es el que gobierna la rama de arriba: *«The L/C neither expresses nor implies
       *   any minimum quantities for any partial shipments»*. Así que esto **no es una capacidad que
       *   falte: es una que no hay que construir**, y conviene que esté dicho antes de que alguien
       *   cablee `anteriores` acá pensando que completa la regla.
       */
      const parcialesOk = Boolean(
        ctx.parciales &&
          /allowed|permit/i.test(ctx.parciales) &&
          !/not\s+allowed|no\s+permit|prohib/i.test(ctx.parciales),
      );
      const corto = desvio < 0;
      const dentro = Math.abs(desvio) <= tol + 1e-9;
      /*
       * Y el punto que puede ser de miles o decimal, que el motor **no puede resolver del string**.
       *
       * `parseNumero` lee «994.781» como 994781, y hace bien: en este negocio un punto con tres dígitos
       * detrás es separador de miles, y la primera cosa que este repositorio aprendió fue que
       * «630.000 Kos» son 630.000 kilos y no 630. Pero el caso R 218 es de pulpa de celulosa y ahí
       * «994.781 ADMT» son 994 toneladas con tres decimales — el tercer decimal es literalmente de lo
       * que trata ese caso.
       *
       * Las dos lecturas son legítimas y el string no alcanza para elegir. Lo que **no** se puede hacer
       * es rechazar por un desvío de 99.000 %: eso no es una discrepancia, es un artefacto de lectura, y
       * un banco que lo vea deja de mirar el examen. Así que cuando la otra lectura cae **dentro** de la
       * tolerancia, el motor lo dice con las dos cifras a la vista y manda a verificar.
       *
       * Tampoco se elige la lectura que conviene: elegirla sería decidir sobre una ambigüedad del papel
       * con una corazonada, y `numeros.ts` existe porque este repositorio ya pagó eso una vez.
       *
       * **Y hay una salida que dos paneles enmarcan, y conviene leerlos juntos antes de intentarla.**
       *
       * El laudo **DOCDEX 224** resuelve exactamente esta ambigüedad —una factura con las cantidades en
       * puntuación europea y los importes en americana— **haciendo la cuenta del propio papel**: divide
       * cada subtotal inequívoco por su precio unitario y con eso establece que «420,671 cbm» quiere
       * decir 420 cbm 671/1000. Su conclusión es la regla general: *«A differing use of both commas and
       * full stops to denote decimal places of figures on the same document […] is acceptable, **if the
       * true meaning of each figure can be easily established on the basis of such document**»*.
       *
       * O sea que la ambigüedad **se puede resolver**, y con los campos que el motor ya tiene:
       * `cantidad` × `precioUnitario` contra `montoTotal`. Lo que frenaba implementarlo era el
       * expediente —la factura de ese laudo tiene **dos mercaderías con dos precios unitarios** y
       * `precioUnitario` es un campo solo, así que el caso que trajo el método no lo puede ejercitar—.
       *
       * **Y desde la Opinión R 775 / TA 754rev lo que lo frena es la autoridad, así que la pregunta
       * está cerrada: esa regla no hay que escribirla.** El párrafo 24 de la ISBP 681, que la Opinión
       * transcribe: *«Detailed mathematical calculations in documents will not be checked by banks.
       * Banks are only obliged to check total values against the credit and other required
       * documents»*. El emisor de ese expediente rechazó una factura de 27.181 pcs × 1,874 EUR que
       * declaraba 50.937 en vez de 50.937,194, y el panel lo desarma con la razón mecánica que cierra
       * la puerta: *«multiplying the quantity by the unit price **is not the only means** of concluding
       * a mathematical calculation … **dividing the total amount by the quantity** would give you a
       * unit price … 1.87399286 which, when rounded up, would be 1.874 — the unit price stated in the
       * invoice»*. La misma factura falla por un camino y cumple por el otro, así que elegir el camino
       * sería elegir el veredicto.
       *
       * **Y la Opinión R 308 la cierra por el cuarto lado, que es el que parecía inofensivo: la cuenta
       * tampoco sirve para SUPLIR un dato que falta.** Ahí el crédito pedía que una factura de aduana
       * visada mostrara el precio unitario, el papel llegó con la cantidad total y el valor total, y el
       * presentador argumentó que *«hence the unit price can be calculated»*. El panel:
       *
       * > It is not the duty of the issuing or nominated banks to carry out a calculation as described
       * > to determine acceptability or otherwise. **It does not necessarily follow that the total value
       * > divided by the total quantity would give a unit price that is required in the context of the
       * > credit.** … The document would be discrepant without the inclusion of the unit price, **even
       * > if the document showed the total quantity and total value**.
       *
       * El motivo es mejor que «los bancos no calculan»: **el cociente puede no ser el precio unitario
       * que el crédito quiere** —hay descuentos, bases distintas, bultos de más— así que calcularlo no
       * es un atajo, es inventar un dato. Las cuatro juntas: el laudo 224 admite la cuenta para
       * **deshacer una ambigüedad a favor** del documento, el 310 dice que un banco no está obligado a
       * **contar**, el 775 que no chequea **cálculos detallados** sino totales, y R 308 que tampoco
       * **completa** lo que falta.
       *
       * **Medido con el mutante, que es lo que vuelve la decisión defendible:** esa regla escrita como
       * la escribiría cualquiera —comparar el producto contra el total con medio centavo de
       * tolerancia— produce **tres inventadas** en el banco de pruebas de cotejo: el caso de esta
       * Opinión, el del laudo DOCDEX 224 y *Deutsche Bank v CIMB*. Tres falsos positivos y ninguna
       * discrepancia legítima.
       *
       * Y el contrapeso, que es el que marca hasta dónde llega: el laudo **DOCDEX 310** dice que un
       * examinador **no está obligado a calcular** para encontrar una discrepancia —*«Banks are not
       * required to count the number of units or items not stipulated or required»*, y *«the difference
       * could only be found if the examiner performed a detailed calculation in the document»*—. Los dos
       * juntos dan la línea: **la aritmética del papel sirve para deshacer una ambigüedad a favor del
       * documento, y no para ir a buscar una discrepancia.**
       */
      const otraLectura = /^\d+[.,]\d{3}$/.test((cantFac ?? "").trim())
        ? Number.parseFloat((cantFac ?? "").trim().replace(",", "."))
        : null;
      const otraEnKg = otraLectura !== null ? (aKg(otraLectura, uniFac ?? "") ?? otraLectura) : null;
      const otraDentro =
        !dentro && otraEnKg !== null && enKgFac !== null ? Math.abs(otraEnKg - par.b) / par.b <= tol + 1e-9 : false;
      /*
       * Y la otra lectura puede no entrar en la tolerancia y **tampoco rechazar**, que es lo que el laudo
       * DOCDEX 224 destapó y es peor que el caso de arriba.
       *
       * Su factura dice «268,616 CBM» contra un crédito de 1500 m³ ±20 %, con el 43P en «allowed» y siendo
       * el quinto de cinco embarques parciales. Leída como miles son 268.616 m³ y el desvío es de
       * **+17.800 %**: el motor sacaba **DISCREPANCIA por exceso** sobre un giro que, leído como decimal, es
       * un parcial corto de los que el 43P admite y la rama de abajo deja pasar. O sea que el artefacto de
       * lectura no solo inventaba un número: se llevaba el veredicto al lado **contrario** del que
       * corresponde, porque `corto` y `dentro` se calculan sobre una sola de las dos lecturas.
       *
       * El panel declara ese motivo inválido por el fondo —ni la puntuación mezclada ni el faltante del
       * agregado son discrepancia— así que lo que el motor no puede hacer es rechazar. Queda en ATENCION
       * con las dos cifras a la vista, igual que arriba.
       */
      const otraEsParcialCorto =
        !dentro && otraEnKg !== null && parcialesOk
          ? otraEnKg < par.b && !(Math.abs(otraEnKg - par.b) / par.b <= tol)
          : false;
      const laOtraEntra = otraDentro || otraEsParcialCorto;
      /* el giro corto bajo 43P no es ninguna de las dos cosas: ver el comentario de arriba */
      const porParcial = parcialesOk && corto && !dentro;
      out.push(
        regla(
          "ucp-30b-cantidad",
          porAbout ? "UCP 600 30a" : lc.tolerancia != null ? "39A" : "UCP 600 30b",
          `Cantidad de la factura dentro de lo que pide el crédito (${pedido.valor} ${pedido.unidad} ±${Math.round(tol * 100)} %)`,
          dentro ? "OK" : porParcial || laOtraEntra ? "ATENCION" : "DISCREPANCIA",
          `factura ${cantFac} ${uniFac ?? ""} · el crédito pide ${pedido.valor} ${pedido.unidad}`.trim() +
            (laOtraEntra
              ? ` — el punto de "${cantFac}" puede ser de miles o decimal: leído como miles el desvío es del ${Math.round(desvio * 100)} % y leído como decimal entra en la tolerancia. El motor no puede elegir, hay que mirar el papel`
              : porParcial
                ? ` — es el ${Math.round((par.a / par.b) * 100)} % del crédito, y el 43P admite embarques parciales: no se mide contra el total. Queda por verificar que la SUMA de los giros no lo exceda.`
                : dentro
                  ? ""
                  : ` — ${desvio > 0 ? "+" : ""}${Math.round(desvio * 100)} %`),
        ),
      );
    } else {
      /*
       * **El crédito que da dos formas de medir la cantidad (Opinión R 366).**
       *
       * «About 180 bales **or** about 90,388.60lbs»: *«The credit provided two alternative methods of
       * calculation of the goods shipped … Whilst the number of bales falls outside the 10% tolerance,
       * the quantity by weight falls within the guideline … There is no discrepancy with regard to the
       * quantity of goods shipped.»* Alcanza con cumplir una. La factura puede contar en la otra unidad
       * —fardos— y traer el peso aparte; si el 45A ofrece la alternativa con un «or» pegado a la
       * cantidad y ese peso entra en la tolerancia, cumple.
       *
       * Solo concluye a favor: si el peso tampoco entra, no se sabe qué dice la otra alternativa —los
       * fardos no se leen como cantidad— y la regla sigue a verificar.
       */
      const alrededor = (texto45A ?? "").slice(Math.max(0, pedido.en - 60), pedido.en + 40);
      const ofreceAlternativa = /\d[\d.,]*\s*[a-z]+\s+or\s+(?:about\s+|approximately\s+|circa\s+)?$/i.test(
        (texto45A ?? "").slice(Math.max(0, pedido.en - 60), pedido.en),
      );
      const pesoFac = factura ? (val(factura, "pesoNeto") ?? val(factura, "pesoBruto")) : null;
      const mPeso = pesoFac ? /(\d[\d.,]*)\s*([a-z]+)/i.exec(pesoFac) : null;
      const nPeso = mPeso ? parseNumero(mPeso[1] ?? "") : null;
      const pesoEnKg = nPeso !== null && mPeso ? aKg(nPeso, mPeso[2] ?? "") : null;
      const tolAlt = /\b(about|approximately|circa|aproximadamente|aprox)\b/i.test(alrededor)
        ? 0.1
        : toleranciaDeCantidad(lc);
      const cumplePorPeso =
        ofreceAlternativa &&
        enKgPedido !== null &&
        pesoEnKg !== null &&
        Math.abs(pesoEnKg - enKgPedido) / enKgPedido <= tolAlt + 1e-9;
      out.push(
        cumplePorPeso
          ? regla(
              "ucp-30b-cantidad",
              "UCP 600 30a",
              "Cantidad de la factura dentro de lo que pide el crédito",
              "OK",
              `la factura dice ${cantFac} ${uniFac ?? ""} y pesa ${pesoFac} · el crédito da dos formas de medir la cantidad y una es ${pedido.valor} ${pedido.unidad}: el peso entra en la tolerancia, y alcanza con cumplir una de las dos (Opinión R 366 de la ICC)`,
            )
          : regla(
              "ucp-30b-cantidad",
              "UCP 600 30b",
              "Cantidad de la factura dentro de lo que pide el crédito",
              "ATENCION",
              `la factura dice ${cantFac} ${uniFac ?? ""} y el crédito ${pedido.valor} ${pedido.unidad}: magnitudes que no se pueden comparar, verificar a mano`.trim(),
            ),
      );
    }
  }
  return out;
}

/* ─────────────────────────────── entrada pública ─────────────────────────────── */

/**
 * Corre las reglas de las UCP 600 que el examen base no cubre.
 * Devuelve la lista en el mismo formato, para concatenarla con aquella.
 */
export function reglasUCP(input: {
  lc: LcInfo;
  credito?: ContextoCredito;
  docs: DocAnalizado[];
  /** el documento de seguro, si el crédito lo exige y se presentó */
  seguro?: DocSeguro;
  hoy: Date;
}): ReglaPresentacion[] {
  const ctx = input.credito ?? {};
  const doc = (t: TipoDocExterno) => input.docs.find((d) => d.tipo === t);
  const out: ReglaPresentacion[] = [];

  const fac = doc("FACTURA");
  if (fac) out.push(...reglasFactura(input.lc, ctx, fac));

  /*
   * El documento de transporte se examina con el artículo que le corresponde.
   *
   * Las UCP dedican siete artículos al transporte —19 a 25— y cada uno pide cosas distintas. Antes
   * acá se aplicaba siempre el 20, el marítimo, que era el único implementado: a un air waybill se
   * le pedía la anotación de a bordo, que no tiene nunca. Ahora se determina primero de qué clase
   * es el documento y se deja dicho, porque de eso depende todo lo que sigue; si no se pudo
   * determinar, no se aplica ninguno a ciegas.
   */
  const bl = doc("BL");
  if (bl) {
    const exigidos = input.lc.documentosExigidos ?? [];
    const clase = modoDelDocumento(bl.campos);
    /*
     * **Y si esa clase es la que el crédito pidió**, que no lo preguntaba nadie.
     *
     * Se determinaba la clase del papel, se lo examinaba con su artículo y la regla salía en OK. Contra
     * un 46A de «full set of clean on board ocean bills of lading», un air waybill pasaba así: el examen
     * era correcto y era de otro documento. Lo encontró una batería de condiciones del 47A, no una
     * Opinión.
     *
     * Sale a verificar y no a discrepancia. La clase se **deduce** —del título, de la forma del número,
     * de los lugares— y puede estar mal; y la ICC decide por el contenido y no por el título (R 638:
     * «it is the content of the document that determines the applicable article of UCP 600 and not the
     * title»). No opina cuando la línea no nombra una clase o nombra más de una, cuando el 47A admite
     * la presentada, ni entre el marítimo y el fletamento, que decide el 20 (a) (vi).
     */
    const lineaDelTransporte = exigidos.find((d) => claveDoc(d) === "BL");
    const pedida = lineaDelTransporte ? modoQueNombra(lineaDelTransporte) : null;
    const PERMISO: Partial<Record<ModoTransporte, RegExp>> = {
      MULTIMODAL: /multimodal|combined transport|intermodal/i,
      AEREO: /air ?way ?bills?|\bawbs?\b|air transport/i,
      SEA_WAYBILL: /sea ?way ?bills?/i,
      TERRESTRE: /\bcmr\b|road ?way ?bills?|rail ?way ?bills?|truck/i,
      COURIER: /courier|post receipt/i,
    };
    const noEsLaPedida =
      pedida !== null &&
      clase.modo !== "SIN_DETERMINAR" &&
      clase.modo !== pedida &&
      !(pedida === "MARITIMO" && clase.modo === "FLETAMENTO") &&
      !(pedida === "FLETAMENTO" && clase.modo === "MARITIMO") &&
      !(PERMISO[clase.modo] && fraseQueAdmite(input.lc.condicionesAdicionales, PERMISO[clase.modo]!));
    /*
     * **La línea que nombra dos clases con «or» (Opinión R 660 / TA 636rev, consulta 2).** Un crédito
     * que pide el transporte por mar **o** por aire y un documento combinado que hace un tramo por mar y
     * otro por aire: *«Use of the word "or" does not allow for the goods to be shipped by sea AND air …
     * would not be acceptable.»* Con dos clases en la línea esta regla no opinaba y el combinado pasaba
     * en OK. Sale a verificar por lo mismo que con una sola clase: la clase se deduce del título.
     */
    const pedidas = lineaDelTransporte ? modosQueNombra(lineaDelTransporte) : [];
    const noEsNingunaDeLasDos =
      pedidas.length >= 2 &&
      /\bor\b/i.test(lineaDelTransporte ?? "") &&
      clase.modo !== "SIN_DETERMINAR" &&
      !pedidas.includes(clase.modo) &&
      !(pedidas.includes("MARITIMO") && clase.modo === "FLETAMENTO") &&
      !(PERMISO[clase.modo] && fraseQueAdmite(input.lc.condicionesAdicionales, PERMISO[clase.modo]!));
    out.push(
      regla(
        "ucp-transporte-clase",
        articuloDelModo(clase.modo),
        "Clase del documento de transporte",
        clase.modo === "SIN_DETERMINAR" || noEsLaPedida || noEsNingunaDeLasDos ? "ATENCION" : "OK",
        clase.modo === "SIN_DETERMINAR"
          ? `${clase.porQue}. Se examinó con el artículo 20, el del conocimiento marítimo: si el documento es aéreo, terrestre o multimodal, este examen no corresponde.`
          : noEsNingunaDeLasDos
            ? `${NOMBRE_MODO[clase.modo]}: ${clase.porQue} — y el crédito pide una de dos clases de documento, no esta: "${(lineaDelTransporte ?? "").slice(0, 90)}". Una alternativa con «or» no admite combinar las dos (Opinión R 660 de la ICC): verificar si el crédito admite esa clase`
            : noEsLaPedida
              ? `${NOMBRE_MODO[clase.modo]}: ${clase.porQue} — y el crédito pide otra clase de documento: "${(lineaDelTransporte ?? "").slice(0, 90)}". Se examinó con el artículo que le corresponde al documento presentado, que no es el que el crédito nombra: verificar si el crédito admite esa clase`
              : `${NOMBRE_MODO[clase.modo]}: ${clase.porQue}`,
      ),
    );
    /*
     * Y si el crédito pide **solo una copia** del documento de transporte, los artículos 19 a 25 no lo
     * gobiernan: lo que queda es comparar los datos por el 14 (d).
     *
     * Lo dice el párrafo **A6 de la ISBP 745** —que el laudo DOCDEX 330 cita— y el panel lo aplica con
     * todas las letras: *«Copies of transport documents are not transport documents for the purpose of
     * UCP 600 articles 19-25 […] since the standby letter of credit required a copy of the air waybill,
     * the UCP 600 transport articles did not apply. Consequently article 19 did not apply. Since both the
     * standby letter of credit and the air waybill copies indicated an "airport of departure", **these
     * must be compared against UCP 600 sub-article 14 (d)** and must not be in conflict»*.
     *
     * Con eso el panel declaró **válida** la discrepancia del aeropuerto de salida. O sea que lo que cambia
     * no es el veredicto sino **el artículo que lo sostiene**, y eso no es cosmético: la fuente es lo que
     * viaja en el aviso del artículo 16, y un aviso que invoca el artículo equivocado es un aviso que el
     * presentador puede discutir — ya es la tercera vez que este motor lo arregla, después de la familia de
     * los puertos y de los nombres del artículo 14.
     *
     * Y de paso dejan de salir las exigencias **del artículo**: pedirle a una copia la anotación de
     * despacho del 23 (a) (ii) o el bloque de firma del 23 (a) (i) es pedirle lo que el párrafo A6 dice que
     * no se le pide. El motor ya hacía esto mismo con los plazos —ver `pideSoloCopiaDelTransporte`— y le
     * faltaba el resto del capítulo.
     */
    /*
     * Y el crédito que **admite** original o copia, con una copia presentada, va por la misma rama.
     *
     * La Opinión **R 455** lo decide: *«Requesting **or allowing** a copy overrides the sub-Article
     * 23(a)(iv) requirement regarding the presentation of a sole original or a full set thereof»*, y
     * sobre la firma: *«a copy need not be signed. Where the agent or the carrier provides a true
     * non-negotiable copy of the bill of lading **it will bear no signatures or other markings of
     * authentication**»*. Su 46A dice «Bill of lading - original or copy» y el emisor rechazó por tres
     * cosas que son la misma: que la copia no nombra al transportista, que no está firmada y que no es
     * el juego completo. Ninguna vale.
     *
     * **Y mira la presentación y no solo el crédito**, que es la mitad que lo hace correcto: si el
     * crédito admite las dos cosas y el beneficiario presenta un **original**, los artículos se aplican
     * enteros. Es la misma forma que el laudo DOCDEX 238 dejó escrita para el plazo del 14 (c).
     */
    const laCopiaPresentada = admiteCopiaDelTransporte(exigidos) && esCopiaElDocumento(bl);
    const soloLaCopia = pideSoloCopiaDelTransporte(exigidos) || laCopiaPresentada;
    /*
     * Y la tercera forma de lo mismo: **el recibo de un agente de carga** (Opinión R 640 / TA 641).
     *
     * *«A forwarding agent's "goods receipt" is not a transport document covered by the content of UCP
     * 600 articles 19-25 … **there is no requirement for the document to evidence a place of delivery,
     * merely the receipt of goods**»*. El 46A de esa Opinión ofrece tres alternativas y el confirmador
     * rechazó el recibo por no acreditar el destino; el panel dice que no hay discrepancia.
     *
     * El freno es el de la copia, y por el mismo motivo: **se mira la presentación y no solo el
     * crédito**. Si el crédito no ofrece la alternativa, el capítulo corre sobre lo que se presente; y
     * si la ofrece pero llega un conocimiento, también. Ver `admiteReciboDeAgente` y
     * `ES_RECIBO_DE_AGENTE`, donde está escrito por qué el artículo 25 queda afuera.
     */
    const elReciboPresentado =
      admiteReciboDeAgente(exigidos) && ES_RECIBO_DE_AGENTE.test(val(bl, "tipoTransporte") ?? "");
    if (soloLaCopia || elReciboPresentado) {
      out.push(
        elReciboPresentado && !soloLaCopia
          ? regla(
              "ucp-transporte-recibo-de-agente",
              "Opinión R 640 · UCP 600 14f",
              "El crédito admite el recibo de un agente de carga, que los artículos 19 a 25 no gobiernan",
              "OK",
              "un recibo de agente de carga acredita que la mercadería se recibió y no que se haya embarcado entre dos lugares, así que las exigencias de los artículos no se le piden —el lugar de entrega incluido— y los datos se comparan por el artículo 14 (d)",
            )
          : regla(
              "ucp-transporte-copia",
              "ISBP 745 A6 · Laudo DOCDEX 330",
              "El crédito pide una copia del documento de transporte, así que los artículos 19 a 25 no lo gobiernan",
              "OK",
              "una copia no es un documento de transporte a los efectos de los artículos 19 a 25, así que sus exigencias no se le piden y los datos se comparan por el artículo 14 (d)",
            ),
      );
      out.push(...reglasRutaPorCatorceD(ctx, bl));
    } else out.push(...reglaFirmaTransporte(bl, clase.modo));

    /*
     * 22 (b): el banco no examina los contratos de fletamento, aunque el crédito exija presentarlos.
     *
     * Se dice cuando el crédito los pide, porque ahorra el trabajo de revisar cien páginas que no
     * cambian el resultado y evita que alguien invoque una discrepancia sobre algo que, por el
     * artículo, no se examina. Presentarlo sigue siendo obligatorio: lo que no se revisa es su
     * contenido.
     */
    if (!soloLaCopia && exigidos.some((d) => /charter\s*part/i.test(d) && /contract|contrato/i.test(d))) {
      out.push(
        regla(
          "ucp-22b",
          "UCP 600 22b",
          "El contrato de fletamento se presenta pero no se examina",
          "OK",
          "el crédito exige presentarlo; el artículo 22 (b) dice que el banco no examina contratos de fletamento",
        ),
      );
    }

    /*
     * Los artículos 21 y 22 comparten con el 20 la anotación de a bordo, los puertos y el buque: un
     * sea waybill y un conocimiento de fletamento se examinan con las mismas comprobaciones.
     *
     * Y cuando no se pudo determinar la clase, también se examina con el 20 — pero dicho. No
     * examinar sería peor: el documento marítimo es el caso mayoritario y el examinador ya lo
     * cargó como conocimiento de embarque, de modo que callarse dejaría sin revisar un documento
     * que casi siempre sí corresponde. Lo que se arriesga está acotado: las comprobaciones del 20
     * que un aéreo no pasa dan ATENCION —«verificar a mano»— y no discrepancia.
     */
    if (soloLaCopia || elReciboPresentado) {
      /*
       * Ya se comparó por el 14 (d): los artículos no gobiernan ni una copia —ISBP 745 A6, laudo
       * DOCDEX 330— ni el recibo de un agente de carga —Opinión R 640—. A los dos se les pedía acá el
       * puerto de descarga, que es exactamente la discrepancia que esa Opinión declara inválida.
       */
    } else if (clase.modo === "MARITIMO" || clase.modo === "SEA_WAYBILL" || clase.modo === "FLETAMENTO") {
      out.push(...reglasTransporte(ctx, bl, exigidos, clase.modo, input.lc.condicionesAdicionales ?? []));
    } else if (clase.modo === "AEREO") {
      out.push(...reglasAereo(ctx, bl));
    } else if (clase.modo === "MULTIMODAL") {
      out.push(...reglasMultimodal(ctx, bl));
      out.push(...reglaOnBoardQuePideElCredito(bl, exigidos, input.lc.condicionesAdicionales ?? []));
    } else if (clase.modo === "TERRESTRE") {
      out.push(...reglasTerrestre(ctx, bl));
    } else if (clase.modo === "COURIER") {
      out.push(...reglasCourier(bl));
    } else if (clase.modo === "SIN_DETERMINAR") {
      out.push(...reglasTransporte(ctx, bl, exigidos, clase.modo, input.lc.condicionesAdicionales ?? []));
    }
  }

  if (input.seguro) out.push(...reglasSeguro(input.lc, ctx, input.seguro, fac, doc("BL")));

  out.push(...reglasAplicacion(input.lc, ctx));
  out.push(...reglasCostosAdicionales(input.lc, doc("BL")));
  out.push(...reglasQueDocumentoEs(input.docs));
  out.push(...reglasQuienEmite(input.lc, ctx, input.docs));
  out.push(...reglasGenerales(input.lc, ctx, input.docs, input.hoy));

  /*
   * Un standby no mueve mercadería, así que las reglas de la carga no tienen a qué aplicarse.
   *
   * Se filtra acá, al final y en un solo lugar, en vez de poner una condición adentro de cada
   * familia: así se puede leer de un vistazo qué queda desactivado y por qué, y un artículo nuevo
   * no se olvida de preguntar.
   *
   * Reproducido antes de escribirlo: con un standby de garantía de cumplimiento el examen afirmaba
   * «[OK] UCP 600 30b · Sin tolerancia en el crédito, la cantidad admite ±5 %». Decir «cumple»
   * sobre una cantidad que no existe es peor que no decir nada.
   */
  /*
   * Y el filtro **no corre** cuando el standby sí mueve mercadería (ver `standbyConMercaderia`).
   *
   * El laudo DOCDEX 330 es un standby de pago sobre once embarques de langosta: el panel aplicó el
   * artículo 18 (c) a la factura y declaró **válida** la discrepancia del aeropuerto de salida contra el
   * campo 44E. Con el filtro corriendo sobre ese crédito el motor no podía ver ninguna de las dos.
   */
  if (
    esStandby({ formaCredito: ctx.formaCredito, reglasAplicables: ctx.reglasAplicables }) &&
    !standbyConMercaderia(input.lc)
  ) {
    return out.filter((r) => !noAplicaAStandby(r.fuente));
  }
  return out;
}
