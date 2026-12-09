import type { CamposDoc } from "./consistencia";
import { terminoDeEntrega } from "./isbp";
import { modoDelDocumento } from "./transporte";

/**
 * Dónde la pantalla ofrece «no figura en el papel» (`CampoDoc.ausente`).
 *
 * Uno por regla que sepa qué hacer con la ausencia, y no todos de una vez: una casilla que ninguna
 * regla lee es una pregunta al vacío. Por eso la respuesta depende del **documento** y no solo del
 * campo:
 *
 * - `endoso`, en el documento de transporte: la falta rechaza (Opinión TA 814rev4, `bl-endoso`).
 * - `fechaDocumento`, **solo en un documento aéreo**: «An air transport document must always include
 *   a date of issuance» (Opinión TA 862, `ucp-23a-iii`). En una factura o en un conocimiento marítimo
 *   la falta de fecha no tiene esa autoridad detrás, así que ahí no se pregunta.
 * - `origenDeclarado`, en un certificado de origen: si el papel no indica el origen que el crédito
 *   nombra, la discrepancia vale (Opinión TA 864rev, `cert-origen`). El `tipo` de un certificado es
 *   la línea del 46A y no una clave, así que acá manda el campo: esa casilla no existe en otro papel.
 * - `importador`, **solo en la factura**: tiene que estar emitida a nombre del ordenante, y una que no
 *   nombra a ningún comprador no lo está (artículo 18 (a) (ii), laudo DOCDEX 325, `ucp-18a-ii`). El
 *   packing list tiene el mismo campo y ninguna regla que exija ese nombre.
 * - `incoterm`, en la factura y **solo si el crédito pone un término de entrega en la descripción**:
 *   ahí la factura tiene que repetirlo (párrafo C8 de la ISBP, Opinión TA 873rev,
 *   `ucp-18c-incoterm`). Sin término en el 45A no hay regla que lea la falta, y por eso la pregunta
 *   necesita el crédito (`credito`): es el primer caso que no se decide con el documento solo.
 *
 * Antes era una lista plana de campos (`CAMPOS_CON_AUSENCIA`) y alcanzaba mientras el único fuera el
 * endoso, que existe en un solo tipo. La fecha existe en todos.
 */
export function ofreceAusencia(
  tipo: string,
  campo: string,
  campos?: CamposDoc,
  /** el 45A del crédito (entero si se tiene): solo lo mira el término de entrega de la factura */
  credito?: { mercaderia?: string | null; mercaderiaCompleta?: string | null } | null,
): boolean {
  /* la casilla del origen solo existe en un certificado de origen: ahí siempre hay regla que la lea */
  if (campo === "origenDeclarado") return true;
  if (tipo === "FACTURA") {
    if (campo === "importador") return true;
    if (campo === "incoterm") return terminoDeEntrega(credito?.mercaderiaCompleta ?? credito?.mercaderia) !== null;
    return false;
  }
  if (tipo !== "BL") return false;
  if (campo === "endoso") return true;
  if (campo === "fechaDocumento") return campos ? modoDelDocumento(campos).modo === "AEREO" : false;
  return false;
}
