import { parseFecha } from "./fechas";
import { diasPresentacion } from "./lc";
import type { LcSwift } from "./swift-lc";
import { aJuegoSwift, envolver, importeSwift, yymmdd } from "./swift-salida";
import { sePuedeTransferir } from "./transferible";
import type { LcInfo } from "./types";

/**
 * El crédito transferido, como mensaje SWIFT (MT720).
 *
 * La pantalla de transferencia ya revisaba el artículo 38 —qué términos se pueden reducir y cuáles
 * no—, y lo que faltaba era el papel que sale del escritorio: el mensaje con el que el banco
 * transferente avisa el crédito al segundo beneficiario.
 *
 * ── La decisión que gobierna este archivo ───────────────────────────────────────────────────────
 * **El mensaje no se emite si la transferencia no se puede hacer.** No es una validación de
 * formulario: un MT720 lleva el nombre del banco transferente en un crédito que el artículo 38 no
 * permite transferir así, y lo que llega al segundo beneficiario es un compromiso que nadie tenía
 * por qué asumir. Igual que el MT734 no se arma sin discrepancias que avisar, este no se arma sobre
 * una transferencia inválida: devuelve vacío y dice qué habría que corregir.
 *
 * ── Qué cambia respecto de un MT700, y es fácil de confundir ────────────────────────────────────
 * En un MT700 el campo **50 es el ordenante**. En un 720 el 50 es el **primer beneficiario** —quien
 * pide la transferencia— y el 59 es el segundo beneficiario. Confundirlos pondría al importador como
 * quien transfiere.
 *
 * Y el campo 21 es el número del **crédito original**: es el crédito que se está transfiriendo, y es
 * con ese número que el segundo beneficiario y su banco van a poder rastrearlo.
 *
 * ── Lo que viaja sin tocar ──────────────────────────────────────────────────────────────────────
 * El 38 (g) dice que el crédito transferido «debe reflejar con exactitud los términos y condiciones
 * del crédito», y enumera lo único que se puede reducir. Todo lo demás —las reglas (40E), la
 * tolerancia (39A), los parciales y el transbordo (43P, 43T), de dónde a dónde (44A, 44E, 44F, 44B),
 * la mercadería (45A), los gastos (71D), la confirmación (49) y el lugar donde vence (31D)— se copia
 * del mensaje del emisor. Este archivo armaba el 720 sin nada de eso: el segundo beneficiario recibía
 * un crédito que no decía qué embarcar ni a dónde. El formato de cada uno es el del propio mensaje
 * del emisor, que es de donde sale el dato; por eso entran estos y no otros.
 *
 * **El 78 queda afuera a propósito.** Son las instrucciones del emisor al banco designado —a dónde
 * despachar los documentos—, y la presentación del segundo beneficiario se hace al banco
 * transferente (38 k): copiarlas le diría que mande los papeles al emisor.
 *
 * ── Lo que no se escribe ────────────────────────────────────────────────────────────────────────
 * Los campos cuyo contenido no se pudo verificar contra fuente pública no se inventan. El 720 admite
 * más campos que los que se arman acá —39C para importes adicionales, 44D para un período de
 * embarque, 71B para los gastos del transferente— y esos quedan afuera hasta poder comprobar su
 * formato: un mensaje con un campo mal armado rebota en la red, y uno con un campo plausible pero
 * equivocado es peor, porque llega.
 */

/** Lo que el 38 (g) no deja cambiar: sale del mensaje del emisor (`parseMT700(...).extra`) y se copia. */
export type TerminosDelOriginal = Pick<
  LcSwift["extra"],
  | "reglas"
  | "lugarVencimiento"
  | "toleranciaImporte"
  | "parciales"
  | "transbordo"
  | "lugarRecepcion"
  | "puertoCarga"
  | "puertoDescarga"
  | "lugarDestinoFinal"
  | "bienes"
  | "cargos"
  | "confirmacion"
>;

export interface DatosMT720 {
  /** campo 20: la referencia del banco transferente */
  referenciaPropia: string;
  /** el crédito tal como lo emitió su banco */
  original: LcInfo;
  /** el crédito como se transfiere: solo con lo que el 38 (g) deja reducir */
  transferido: LcInfo;
  /** los términos que viajan tal cual: `extra` del crédito leído */
  terminos: TerminosDelOriginal;
  /** campo 40B del original: lo único que hace transferible a un crédito (38 b) */
  formaDelCredito: string | null;
  /** campo 50 en un 720: quien pide la transferencia */
  primerBeneficiario: string[];
  /** campo 59: a quién se transfiere */
  segundoBeneficiario: string[];
  /**
   * Campo 41: con quién queda disponible el crédito transferido, y por qué vía.
   *
   * No se deriva del original: lo decide el banco transferente, habitualmente a favor de sí mismo,
   * y eso no está en ningún campo del crédito que se transfiere.
   */
  disponibleCon?: string | null;
  /** la fecha del mensaje */
  fecha: Date;
  /** campo 72Z */
  informacion?: string[];
}

export interface MensajeMT720 {
  /** el mensaje, o "" si la transferencia no se puede hacer */
  texto: string;
  /** lo que hubo que cambiar, recortar, o por qué no se emitió */
  avisos: string[];
}

const MAX_LINEA = 35;
/** el ancho de los campos de texto largo (45A, 46A, 47A): el mensaje del emisor trae renglones de más de 60 */
const MAX_NARRATIVA = 65;

export function mt720(d: DatosMT720): MensajeMT720 {
  const avisos: string[] = [];

  /*
   * Antes de armar nada: ¿se puede transferir?
   *
   * Solo es transferible el crédito que lo dice expresamente (38 b). Sin eso no hay mensaje que
   * emitir, y emitirlo igual sería avisarle a un segundo beneficiario un crédito que su emisor no
   * autorizó a transferir.
   */
  const puede = sePuedeTransferir(d.formaDelCredito);
  if (!puede.puede) {
    return { texto: "", avisos: [`No transfer message was built: ${puede.porQue} (UCP 600 38b).`] };
  }

  /*
   * Y lo segundo: ¿esta transferencia respeta el 38 (g)?
   *
   * El artículo deja **reducir o acortar** el importe, el vencimiento, el plazo de presentación y el
   * último embarque, y nada más. Aumentarlos no es transferir: es emitir otro crédito con el nombre
   * del original. Se revisa acá además de en la pantalla porque el mensaje es lo que sale del banco,
   * y lo que sale es lo que compromete.
   */
  const impedimentos: string[] = [];
  /*
   * Y lo que el original fija y en el transferido no se pudo leer.
   *
   * Un vencimiento que no se entiende dejaba el 31D fuera del mensaje sin decir nada —`campo()`
   * descarta lo vacío—, y un importe en blanco, el 32B. No es un campo de menos: son los dos que
   * el segundo beneficiario mira primero, y un mensaje que no los trae no reduce lo que el 38 (g)
   * deja reducir, lo borra.
   */
  const sinLeer = (nombre: string, escrito: string | null | undefined) =>
    impedimentos.push(
      `the transferred ${nombre}${escrito?.trim() ? ` ("${escrito.trim()}")` : ""} could not be read: the original credit fixes it, so the transferred credit has to state it`,
    );
  if (d.original.monto != null && d.transferido.monto == null) sinLeer("amount", null);
  if (d.original.monto != null && d.transferido.monto != null && d.transferido.monto > d.original.monto) {
    impedimentos.push(
      `the transferred amount (${d.transferido.monto}) is higher than the original (${d.original.monto}): under article 38 (g) it may only be reduced, never increased`,
    );
  }
  const fechaMayor = (campo: "vencimiento" | "limiteEmbarque", nombre: string) => {
    const a = parseFecha(d.original[campo]);
    const b = parseFecha(d.transferido[campo]);
    if (a && !b) sinLeer(nombre, d.transferido[campo]);
    if (a && b && b.getTime() > a.getTime()) {
      impedimentos.push(
        `the transferred ${nombre} (${d.transferido[campo]}) is later than the original (${d.original[campo]}): under article 38 (g) it may only be brought forward`,
      );
    }
  };
  fechaMayor("vencimiento", "expiry date");
  fechaMayor("limiteEmbarque", "latest shipment date");
  const p1 = diasPresentacion(d.original.plazoPresentacion);
  const p2 = diasPresentacion(d.transferido.plazoPresentacion);
  if (p1 != null && p2 == null) sinLeer("presentation period", d.transferido.plazoPresentacion);
  if (p1 != null && p2 != null && p2 > p1) {
    impedimentos.push(
      `the transferred presentation period (${p2} days) is longer than the original (${p1}): under article 38 (g) it may only be shortened`,
    );
  }
  if (impedimentos.length > 0) {
    return {
      texto: "",
      avisos: [
        `No transfer message was built, because this is not a transfer under UCP 600 38 (g): ${impedimentos.join("; ")}.`,
      ],
    };
  }

  let hubeQueCambiar = false;
  const limpiar = (s: string) => {
    const r = aJuegoSwift(s);
    hubeQueCambiar = hubeQueCambiar || r.hubeQueCambiar;
    return r.texto;
  };

  const L: string[] = [];
  const campo = (tag: string, lineas: string[]) => {
    const utiles = lineas.filter((x) => x.trim().length > 0);
    if (utiles.length === 0) return;
    L.push(`:${tag}:${utiles[0]}`);
    for (const extra of utiles.slice(1)) L.push(extra);
  };
  const deTexto = (tag: string, valor: string | null | undefined, maxLineas = 6) => {
    if (!valor?.trim()) return;
    campo(tag, envolver(limpiar(valor), MAX_LINEA).slice(0, maxLineas));
  };
  const deLista = (tag: string, items: string[] | null | undefined, maxLineas = 50) => {
    if (!items?.length) return;
    // cada ítem conserva su numeración, que es la que citan los hallazgos («46A+2»)
    const lineas = items.flatMap((x, i) => envolver(limpiar(`+${i + 1}) ${x}`), MAX_NARRATIVA));
    campo(tag, lineas.slice(0, maxLineas));
  };
  /** un campo de un solo renglón que se copia del original */
  const deRenglon = (tag: string, valor: string | null | undefined, ancho = MAX_NARRATIVA) => {
    if (!valor?.trim()) return;
    campo(tag, [limpiar(valor).slice(0, ancho)]);
  };
  const faltaObligatorio = (tag: string, nombre: string) =>
    avisos.push(
      `Field ${tag} (${nombre}) was left out because the original credit as read does not state it: it is a mandatory field of the transfer message, so complete it before sending.`,
    );
  const t = d.terminos;
  const fechaSwift = (v: string) => {
    const f = parseFecha(v);
    return f ? yymmdd(f) : "";
  };

  const ref = limpiar(d.referenciaPropia).slice(0, 16);
  if (d.referenciaPropia.length > 16) {
    avisos.push(`The transferring bank reference was trimmed to 16 characters: "${ref}".`);
  }

  campo("27", ["1/1"]);
  /*
   * El 40B son dos renglones —la forma, y si quien avisa agrega su confirmación— y el crédito leído
   * los trae pegados. Envuelto a lo ancho salía «IRREVOCABLE TRANSFERABLE WITHOUT» y abajo «OUR
   * CONFIRMATION». Se vio leyendo el mensaje armado.
   */
  campo(
    "40B",
    limpiar(d.formaDelCredito ?? "")
      .split(/\s+(?=(?:WITHOUT|ADDING)\s+OUR\s+CONFIRMATION\b)/i)
      .flatMap((x) => envolver(x, MAX_LINEA))
      .slice(0, 2),
  );
  campo("20", [ref]);
  // el 21 es el crédito que se transfiere: con ese número lo rastrean el segundo beneficiario y su banco
  campo("21", [limpiar(d.original.numero).slice(0, 16)]);
  campo("31C", [yymmdd(d.fecha)]);
  if (t.reglas?.trim()) deRenglon("40E", t.reglas, MAX_LINEA);
  else faltaObligatorio("40E", "applicable rules");
  // la fecha es la del transferido, que se puede adelantar; el lugar no está entre lo que el 38 (g) deja cambiar
  const lugar = limpiar(t.lugarVencimiento ?? "").slice(0, 29);
  const vence = fechaSwift(d.transferido.vencimiento);
  campo("31D", [vence && lugar ? `${vence} ${lugar}` : vence]);
  deTexto("52D", d.original.bancoEmisor, 4);
  // en un 720 el 50 es el primer beneficiario, no el ordenante
  campo("50", d.primerBeneficiario.flatMap((x) => envolver(limpiar(x), MAX_LINEA)).slice(0, 4));
  campo("59", d.segundoBeneficiario.flatMap((x) => envolver(limpiar(x), MAX_LINEA)).slice(0, 4));
  /*
   * Sin el 59 el borrador sale igual, como sin el 41, y por el mismo motivo se avisa: es un campo
   * obligatorio, y además es a quién se le está avisando el crédito. Salía sin él y sin una palabra.
   */
  if (!d.segundoBeneficiario.some((x) => x.trim())) {
    avisos.push(
      "Field 59 (second beneficiary) was left out because it was not given: a transfer message has to name the second beneficiary it is advised to.",
    );
  }
  if (d.transferido.monto != null && d.transferido.moneda) {
    campo("32B", [`${d.transferido.moneda.toUpperCase().slice(0, 3)}${importeSwift(d.transferido.monto)}`]);
  }
  // el 39A solo si tiene la forma del campo —«10/10»—: lo que no la tiene no se adivina
  const t39 = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(t.toleranciaImporte?.trim() ?? "");
  if (t39) campo("39A", [`${t39[1]}/${t39[2]}`]);
  /*
   * El 41 y el 42 no son lo mismo, y confundirlos cambia el mensaje.
   *
   * El **41D** es «disponible con… por…» y el **42D** es el librado. Acá estaba el librado metido en
   * el 41D: con el crédito real, el mensaje decía «disponible con MERIDIAN BANK PLC» cuando el
   * original dice «ANY BANK IN URUGUAY BY NEGOTIATION». Lo encontré mirando el mensaje armado, no
   * leyendo el código.
   *
   * Y el 41 del transferido **no se deriva**: con quién queda disponible el crédito transferido lo
   * decide el banco transferente —habitualmente él mismo— y eso no está en ningún campo del
   * original. Entra como dato; si no viene, el campo no se escribe y se avisa, porque un 720 sin 41
   * deja al segundo beneficiario sin saber dónde presentar.
   */
  if (d.disponibleCon?.trim()) {
    deTexto("41D", d.disponibleCon, 4);
  } else {
    avisos.push(
      "Field 41 (available with... by...) was left out because it was not given: the transferring bank decides with whom the transferred credit is available, and without it the second beneficiary does not know where to present.",
    );
  }
  deTexto("42C", d.transferido.giros, 2);
  deTexto("42D", d.transferido.librado, 4);
  deRenglon("43P", t.parciales, MAX_LINEA);
  deRenglon("43T", t.transbordo, MAX_LINEA);
  deRenglon("44A", t.lugarRecepcion);
  deRenglon("44E", t.puertoCarga);
  deRenglon("44F", t.puertoDescarga);
  deRenglon("44B", t.lugarDestinoFinal);
  campo("44C", [fechaSwift(d.transferido.limiteEmbarque)]);
  if (t.bienes?.trim()) {
    // cada ítem numerado en su renglón: el crédito leído los trae pegados
    campo("45A", envolver(limpiar(t.bienes).replace(/\s+(?=\+\d+\))/g, "\n"), MAX_NARRATIVA).slice(0, 100));
    /*
     * El 38 (g) deja reducir el importe **y el precio unitario**, y el precio y la cantidad suelen
     * estar escritos acá. Se copia —que es lo que el artículo pide— y se dice, porque «57 MTS» por
     * menos plata es justo lo que el primer beneficiario quiso cambiar o lo que se le pasó.
     */
    if (d.original.monto != null && d.transferido.monto != null && d.transferido.monto < d.original.monto) {
      avisos.push(
        "Field 45A (description of goods) was copied from the original credit as it stands. The transferred amount is lower, so if the description states a quantity or a unit price, check that it still agrees before sending.",
      );
    }
  }
  deLista("46A", d.transferido.documentosExigidos);
  deLista("47A", d.transferido.condicionesAdicionales);
  const dias = diasPresentacion(d.transferido.plazoPresentacion);
  /*
   * **Un 720 no tiene campo para el ordenante**: el 50 es el primer beneficiario. Un crédito que pide
   * «NOTIFY APPLICANT AS PER FIELD 50» pasa, copiado, a decir que se notifique al primer beneficiario,
   * y el que solo dice «applicant» deja al segundo sin saber quién es. El 38 (g) lo prevé: si el
   * crédito exige el nombre del ordenante en un documento que no sea la factura, el transferido tiene
   * que reflejarlo. El texto del emisor no se reescribe —es un borrador para revisar—; se avisa.
   */
  const nombraAlOrdenante = [
    ...(d.transferido.documentosExigidos ?? []),
    ...(d.transferido.condicionesAdicionales ?? []),
  ].some((x) => /\bapplicant\b|\bfield\s*50\b/i.test(x));
  if (nombraAlOrdenante) {
    avisos.push(
      "The documents required or the additional conditions refer to the applicant, and a transfer message has no applicant field: there, field 50 is the first beneficiary. Where the credit requires the applicant's name in a document other than the invoice, write the name and address out in 46A or 47A before sending (UCP 600 38 g).",
    );
  }
  deTexto("71D", t.cargos, 6);
  if (dias != null) campo("48", [String(dias)]);
  if (t.confirmacion?.trim()) deRenglon("49", t.confirmacion, MAX_LINEA);
  else faltaObligatorio("49", "confirmation instructions");
  if (d.informacion?.length) campo("72Z", envolver(limpiar(d.informacion.join("\n")), MAX_LINEA).slice(0, 6));

  if (hubeQueCambiar) {
    avisos.push(
      "Some characters are not in the SWIFT X character set and were replaced with the closest equivalent: check the names and places before sending.",
    );
  }

  return { texto: L.join("\n"), avisos };
}
