import { describe, expect, it } from "vitest";
import { ofreceAusencia } from "./ausencia";
import type { CamposDoc } from "./consistencia";
import { contextoDesdeSwift } from "./examen";
import { SWIFT_CSU2025099 } from "./fixtures";
import { quedaEspanol, textoEnIngles } from "./ingles";
import type { DocAnalizado } from "./presentacion";
import { type ContextoCredito, reglasUCP } from "./reglas-ucp";
import { parseMT700 } from "./swift-lc";
import type { LcInfo } from "./types";

/**
 * Las reglas de las UCP 600 que el examen base no cubre, probadas contra el crédito real
 * del caso CSU2025099 y contra documentos armados para romper cada regla a propósito.
 */

const swift = parseMT700(SWIFT_CSU2025099)!;
const LC: LcInfo = swift.lc;
const CTX: ContextoCredito = contextoDesdeSwift(swift);

const campo = (valor: string, confianza = 0.95) => ({ valor, confianza });
const vacio = { valor: "", confianza: 0 };

function doc(
  over: Partial<Record<keyof CamposDoc, { valor: string; confianza: number; ausente?: boolean }>>,
): CamposDoc {
  const base = {
    exportador: vacio,
    importador: vacio,
    montoTotal: vacio,
    moneda: vacio,
    cantidad: vacio,
    unidad: vacio,
    mercaderia: vacio,
    puertoEmbarque: vacio,
    puertoDestino: vacio,
    fechaEmbarque: vacio,
    incoterm: vacio,
    numeroDoc: vacio,
  } as CamposDoc;
  return { ...base, ...over } as CamposDoc;
}

const HOY = new Date(2025, 3, 22);
const corre = (docs: DocAnalizado[], seguro?: { campos: CamposDoc }) =>
  reglasUCP({ lc: LC, credito: CTX, docs, seguro, hoy: HOY });
const buscar = (docs: DocAnalizado[], id: string, seguro?: { campos: CamposDoc }) =>
  corre(docs, seguro).find((r) => r.id === id);

/*
 * **El aviso de los parciales prohibidos no tenía ningún test, y por eso su texto sobrevivió al revés.**
 *
 * Decía «verificar que se presenta **un solo juego** de documentos de transporte», que es exactamente lo
 * que el inciso (b) corrige y lo que las tres Opiniones de ese inciso desarman: **R 370** (mismo buque,
 * dos puertos de carga: no es parcial), **R 369** (tres vagones del mismo tren con tres cartas de porte:
 * tampoco, y el discriminador contra los tres camiones del Documento 470/GE.46 es si van **enganchadas al
 * mismo medio**) y **R 368** (si el crédito nombra más de un destino, eso desplaza la condición del mismo
 * destino). Un examinador que contara juegos rechazaría una presentación conforme.
 */
describe("ucp-31: los embarques parciales prohibidos", () => {
  const conParciales = (parciales: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, parciales },
      docs: [{ tipo: "BL", campos: doc({ onBoard: campo("SHIPPED ON BOARD 08-APR-2025") }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-31");

  it("pide mirar el medio, el viaje y el destino, y NO la cantidad de juegos", () => {
    const r = conParciales("NOT ALLOWED");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.fuente).toBe("43P / UCP 600 31b");
    expect(r?.evidencia).toContain("no la cantidad de juegos");
    expect(r?.evidencia).toContain("NO son un embarque parcial");
    /* y las tres autoridades del inciso quedan nombradas donde la persona las lee */
    for (const o of ["R 370", "R 369", "R 368"]) expect(r?.evidencia, o).toContain(o);
  });

  it("y no se emite si el crédito los permite", () => {
    expect(conParciales("ALLOWED")).toBeUndefined();
  });
});

describe("contexto del crédito", () => {
  it("saca del SWIFT los puertos, la mercadería y el ordenante", () => {
    expect(CTX.puertoEmbarque).toMatch(/MONTEVIDEO/i);
    expect(CTX.puertoDestino).toMatch(/COLOMBO/i);
    expect(CTX.aplicante).toBe("ORIENT FEED (PVT) LTD");
    expect(CTX.parciales).toMatch(/ALLOWED/i);
  });
});

/*
 * Lo que el 46A le pide **declarar** a la factura (laudo DOCDEX 363).
 *
 * El panel declara **relevante** esa discrepancia: el crédito le pedía a la factura una declaración y
 * el papel no la traía. La regla señala **qué palabra falta** y no concluye nunca, con el límite de
 * *Fortis Bank v Indian Overseas Bank* —el texto del 46A viene mezclado con su parte administrativa—.
 */
/*
 * El crédito que admite original **o** copia, con la copia presentada (Opinión R 455).
 *
 * Seis motivos de rechazo y ninguno válido, y tres de ellos son el mismo: que la copia no nombra al
 * transportista, que no está firmada y que no es el juego completo. El panel: *«Requesting or allowing
 * a copy overrides the sub-Article 23(a)(iv) requirement»* y *«a copy need not be signed … it will
 * bear no signatures or other markings of authentication»*.
 *
 * **Y mira la presentación, no solo el crédito**: con el mismo crédito y un original presentado, los
 * artículos se aplican enteros. Es la forma del laudo DOCDEX 238 para el plazo del 14 (c).
 */
describe("la copia que el crédito admite (Opinión R 455)", () => {
  const ALTERNATIVA = "BILL OF LADING - ORIGINAL OR COPY";
  const correrCon = (exigidos: string[], juego: string, titulo = "BILL OF LADING") =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: exigidos },
      credito: CTX,
      docs: [
        {
          tipo: "BL",
          campos: doc({
            tipoTransporte: campo(titulo),
            juegoOriginales: campo(juego),
            onBoard: campo("SHIPPED ON BOARD"),
          }),
        },
      ],
      hoy: HOY,
    });

  it("con la copia presentada, el capítulo del transporte no la gobierna y no se pide el juego", () => {
    const r = correrCon([ALTERNATIVA], "COPY NON NEGOTIABLE", "NON-NEGOTIABLE COPY OF BILL OF LADING");
    expect(r.find((x) => x.id === "ucp-transporte-copia")?.estado).toBe("OK");
    expect(r.find((x) => x.id === "ucp-20a-iv")?.estado).not.toBe("DISCREPANCIA");
    expect(r.find((x) => x.id === "ucp-firma-transporte")).toBeUndefined();
  });

  it("y con un original presentado bajo el mismo crédito, los artículos se aplican enteros", () => {
    const r = correrCon([ALTERNATIVA], "3/3 ORIGINALS");
    expect(r.find((x) => x.id === "ucp-transporte-copia")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-20a-iv")?.estado).toBe("OK");
    expect(r.find((x) => x.id === "ucp-firma-transporte")).toBeDefined();
  });

  /* Y el freno: un crédito que pide el juego completo y recibe una copia sigue rechazando. */
  it("si el crédito pide el juego completo, una copia sigue siendo discrepancia", () => {
    const r = correrCon(["FULL SET OF 3/3 ORIGINAL BILLS OF LADING"], "COPY NON NEGOTIABLE");
    expect(r.find((x) => x.id === "ucp-20a-iv")?.estado).toBe("DISCREPANCIA");
  });
});

/*
 * El recibo de un agente de carga, que tampoco lo gobiernan los artículos (Opinión R 640 / TA 641).
 *
 * El 46A ofrece tres alternativas —«package of consignment notes (originals), or set of bills of lading
 * (originals) or forwarding agent's "goods receipt"»— y el confirmador rechazó el recibo porque *«does
 * not evidence shipment to Russia»*. El panel: *«A forwarding agent's "goods receipt" is not a transport
 * document covered by the content of UCP 600 articles 19-25 … **there is no requirement for the document
 * to evidence a place of delivery, merely the receipt of goods**»*. **No hay discrepancia.**
 *
 * Lo que el motor hacía era pedirle cinco cosas del capítulo, todas en ATENCION: no rechazaba, pero
 * cinco avisos sobre un papel que un panel declara conforme es ruido, y el ruido enseña a ignorar.
 */
describe("el recibo del agente de carga (Opinión R 640)", () => {
  const TRES_ALTERNATIVAS =
    "PACKAGE OF CONSIGNMENT NOTES (ORIGINALS), OR SET OF BILLS OF LADING (ORIGINALS) OR FORWARDING AGENT'S GOODS RECEIPT - 1 ORIGINAL";
  const correrCon = (exigidos: string[], titulo: string) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: exigidos },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ tipoTransporte: campo(titulo), puertoEmbarque: campo("GDYNIA") }) }],
      hoy: HOY,
    });

  it("con el recibo presentado, el capítulo no lo gobierna y no se le pide el lugar de entrega", () => {
    const r = correrCon([TRES_ALTERNATIVAS], "GOODS RECEIPT");
    expect(r.find((x) => x.id === "ucp-transporte-recibo-de-agente")?.estado).toBe("OK");
    expect(r.find((x) => x.id === "ucp-20a-iii-puertoDestino")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-20a-ii")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-firma-transporte")).toBeUndefined();
  });

  it.each(["FORWARDER'S CERTIFICATE OF RECEIPT", "FREIGHT FORWARDER'S RECEIPT", "FCR"])(
    "y «%s» entra por la misma rama",
    (titulo) => {
      expect(
        correrCon([TRES_ALTERNATIVAS], titulo).find((x) => x.id === "ucp-transporte-recibo-de-agente")?.estado,
      ).toBe("OK");
    },
  );

  /*
   * Los dos frenos, y los dos son la mitad de la decisión.
   *
   * El primero: con la alternativa admitida y un **conocimiento** presentado, los artículos se aplican
   * enteros — igual que la rama de la copia de R 455. El segundo: un crédito que **solo** pide el
   * conocimiento no se ablanda porque llegue un recibo, y entonces la ruta se sigue comparando.
   */
  it("con un conocimiento presentado bajo el mismo crédito, los artículos se aplican enteros", () => {
    const r = correrCon([TRES_ALTERNATIVAS], "OCEAN BILL OF LADING");
    expect(r.find((x) => x.id === "ucp-transporte-recibo-de-agente")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-20a-iii-puertoDestino")).toBeDefined();
  });

  it("si el crédito no admite el recibo, el capítulo corre igual sobre lo que llegue", () => {
    const r = correrCon(["FULL SET OF ORIGINAL BILLS OF LADING"], "GOODS RECEIPT");
    expect(r.find((x) => x.id === "ucp-transporte-recibo-de-agente")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-20a-iii-puertoDestino")).toBeDefined();
  });

  /*
   * **Y el borde del artículo 25, que es el que no se puede pisar.** Un «courier receipt» y un «post
   * receipt» **sí** son documentos de transporte y tienen su propio artículo: si entraran por esta
   * rama, el motor dejaría de examinar el artículo 25 entero.
   */
  it.each(["COURIER RECEIPT", "POST RECEIPT"])("y «%s» sigue siendo un documento de transporte", (titulo) => {
    const r = correrCon(["COURIER RECEIPT EVIDENCING DISPATCH"], titulo);
    expect(r.find((x) => x.id === "ucp-transporte-recibo-de-agente")).toBeUndefined();
    expect(r.find((x) => x.id === "ucp-transporte-clase")?.evidencia).toContain("courier");
  });
});

/**
 * El crédito que pide el transporte por mar **o** por aire (Opinión R 660 / TA 636rev, consulta 2): *«Use
 * of the word "or" does not allow for the goods to be shipped by sea AND air. … The presentation of a
 * combined transport document evidencing goods shipped by sea … and then onward dispatched by air …
 * would not be acceptable.»*
 */
describe("la línea que nombra dos clases de transporte con «or» (R 660)", () => {
  const LINEA = "FULL SET OF BILLS OF LADING OR AIR WAYBILL CONSIGNED TO APPLICANT";
  const clase = (titulo: string) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: [LINEA] },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ tipoTransporte: campo(titulo) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-transporte-clase");

  it("un documento combinado no es ninguna de las dos: sale a verificar, con la Opinión", () => {
    const r = clase("COMBINED TRANSPORT DOCUMENT");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("R 660");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bclase\b/i);
  });

  it("cualquiera de las dos que la línea nombra cumple", () => {
    expect(clase("BILL OF LADING")?.estado).toBe("OK");
    expect(clase("AIR WAYBILL")?.estado).toBe("OK");
  });
});

describe("factura — lo que el crédito le pide declarar (DOCDEX 363)", () => {
  const conLinea = (linea: string, declara?: string) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: [linea] },
      credito: CTX,
      docs: [
        {
          tipo: "FACTURA",
          campos: doc(declara === undefined ? {} : { declaracion: campo(declara) }),
        },
      ],
      hoy: HOY,
    }).find((x) => x.id === "ucp-14a-fac-declara");

  const PIDE = "COMMERCIAL INVOICE IN TRIPLICATE STATING THAT THE GOODS ARE OF EUROPEAN UNION ORIGIN";

  it("señala la palabra que la factura no repite", () => {
    const r = conLinea(PIDE, "WE DECLARE THAT THE GOODS ARE OF ASIAN ORIGIN");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("european");
    expect(r?.evidencia).toContain("union");
  });

  it("cuando la factura repite el texto, lo dice y sigue sin concluir", () => {
    const r = conLinea(PIDE, "WE CERTIFY THAT THE GOODS ARE OF EUROPEAN UNION ORIGIN");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("repite las palabras");
  });

  it("sin el texto leído manda a leerlo, y nunca rechaza", () => {
    const r = conLinea(PIDE);
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("leer el texto de la factura");
  });

  /*
   * **El freno, que es la mitad de la regla.** `textoDeLaExigencia` devuelve todo lo que sigue al
   * nombre del documento, y en un 46A corriente eso es el destinatario: con el disparador abierto la
   * regla le pediría a la factura «declarar» el nombre del ordenante en casi todos los créditos. Se
   * exige un verbo de declaración seguido de «that».
   */
  it.each([
    "SIGNED COMMERCIAL INVOICE IN TRIPLICATE ISSUED TO IMPORTADORA DEL ESTE S.A.",
    "COMMERCIAL INVOICE IN 3 ORIGINALS AND 2 COPIES",
    "COMMERCIAL INVOICE COVERING 100 PCT OF THE GOODS VALUE",
    "COMMERCIAL INVOICE SHOWING NET AND GROSS WEIGHT",
  ])("no se emite sobre un 46A que no pide declarar nada: %s", (linea) => {
    expect(conLinea(linea, "CUALQUIER TEXTO")).toBeUndefined();
  });
});

describe("factura — artículo 18", () => {
  it("18a-ii: a nombre de quien no es el ordenante es discrepancia", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ importador: campo("OTRA EMPRESA LTD") }) }], "ucp-18a-ii");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("18a-ii: a nombre del ordenante del crédito pasa", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ importador: campo("ORIENT FEED (PVT) LTD") }) }], "ucp-18a-ii");
    expect(r?.estado).toBe("OK");
  });

  /*
   * Y la cuarta regla de nombres de parte del motor, que había quedado con el matcher de lugares.
   *
   * *Bulgrains & Co Ltd v Shinhan Bank* obligó a que las tres que se conocían pasaran por
   * `veredictoDeNombre`; ésta quedó afuera, un párrafo más abajo en el mismo archivo. Lo que costaba es
   * del lado caro: `coincideLugar` da por coincidentes «BULGRAINS & CO LTD» y «BULGRAINS CO LTD», que es
   * palabra por palabra la diferencia que el High Court declaró material — así que la regla que verifica
   * que la factura esté a nombre del ordenante aceptaba justo el nombre que esa sentencia rechazó.
   *
   * Lo encontró el laudo DOCDEX 325, que es sobre esta regla.
   */
  it("18a-ii: el nombre del ordenante pasa por el comparador de nombres y no por el de lugares", () => {
    const r = buscar(
      [{ tipo: "FACTURA", campos: doc({ importador: campo("ORIENT FEED AND CO (PVT) LTD") }) }],
      "ucp-18a-ii",
    );
    expect(r?.estado, "«ORIENT FEED AND CO» no es «ORIENT FEED»: es la forma de Bulgrains").toBe("DISCREPANCIA");
  });

  it("18a-iii: una factura en euros contra un crédito en dólares es discrepancia", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ moneda: campo("EUR") }) }], "ucp-18a-iii");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("EUR");
  });

  it("no inventa reglas cuando el campo no se leyó: queda a verificar, nunca conforme", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({}) }], "ucp-18a-ii");
    expect(r?.estado).toBe("ATENCION");
  });

  /*
   * El tercer estado en el 18 (a) (ii): quien examina afirma que la factura no nombra a ningún
   * comprador. Es el hecho del laudo DOCDEX 325 —el ordenante iba solo como notify party y la factura
   * no estaba emitida a nombre de nadie—, que el panel declara discrepancia válida por unanimidad.
   */
  describe("18a-ii: el comprador marcado «no figura en el papel»", () => {
    const AUSENTE = { valor: "", confianza: 0, ausente: true };

    it("es discrepancia y nombra el laudo", () => {
      const r = buscar([{ tipo: "FACTURA", campos: doc({ importador: AUSENTE }) }], "ucp-18a-ii");
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("DOCDEX 325");
      expect(r?.evidencia).toContain(CTX.aplicante ?? "¿?");
      expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), r?.evidencia).toBeNull();
    });

    it("lo leído manda sobre la marca", () => {
      const r = buscar(
        [{ tipo: "FACTURA", campos: doc({ importador: { valor: CTX.aplicante ?? "", confianza: 1, ausente: true } }) }],
        "ucp-18a-ii",
      );
      expect(r?.estado).toBe("OK");
    });

    it("la pantalla la ofrece en la factura y no en el packing, que no tiene regla que la lea", () => {
      expect(ofreceAusencia("FACTURA", "importador", doc({}))).toBe(true);
      expect(ofreceAusencia("PACKING", "importador", doc({}))).toBe(false);
      expect(ofreceAusencia("BL", "importador", doc({}))).toBe(false);
    });
  });

  it("un campo leído con baja confianza se trata como no leído", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ moneda: campo("EUR", 0.2) }) }], "ucp-18a-iii");
    expect(r?.estado).toBe("ATENCION");
  });
});

describe("documento de transporte — artículos 20, 26 y 27", () => {
  it("20a-iii: un puerto de carga distinto del que fija el crédito es discrepancia", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ puertoEmbarque: campo("BUENOS AIRES, ARGENTINA") }) }],
      "ucp-20a-iii-puertoEmbarque",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /*
   * **El puerto de carga que está en la anotación de a bordo y no en el casillero (R 458, R 460, R 462).**
   *
   * Tres Opiniones dicen lo mismo. R 458: crédito de Bangkok a Kuwait, casillero «Port of loading:
   * Singapore», y al pie «Laden on board the Vessel M, May 9, 1999. Port of loading Bangkok, Thailand» —
   * *«The inclusion of the on board notation which incorporates not only the name of the vessel but also
   * the port of loading specified in the credit would render the bill of lading as being acceptable.
   * This is despite the port of Singapore being quoted in the pre-printed "port of loading" box»*. R 460
   * lo repite en su primer ejemplo, y R 462 agrega que las palabras «port of loading» no hacen falta.
   *
   * El motor miraba el casillero y nada más: rechazaba el conocimiento que las tres declaran aceptable.
   */
  /*
   * **Y el de descarga, cuando la anotación dice con esas palabras que lo es (Opinión R 676).** Casillero
   * «Port of discharge: Rotterdam», «Place of delivery: Manila port» y la anotación «Shipped on board
   * Vessel H 01.06.2006 for shipment to Manila port, port of discharge»: *«a bill of lading including a
   * notation stating that the port of discharge is that which is stated in the credit then the document
   * will be acceptable»*. No alcanza con que la anotación nombre el puerto —ese es el segundo ejemplo de
   * R 460, donde la discrepancia vale—: tiene que decir que es el de descarga.
   */
  describe("el puerto de descarga que da la anotación (R 676)", () => {
    const con = (onBoard: string) =>
      buscar(
        [
          {
            tipo: "BL",
            campos: doc({
              puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
              puertoDestino: campo("ROTTERDAM"),
              onBoard: campo(onBoard),
            }),
          },
        ],
        "ucp-20a-iii-puertoDestino",
      );
    const PUERTO = (CTX.puertoDestino ?? "").split(",")[0];

    it("la anotación dice que el puerto del crédito es el de descarga: cumple, con la Opinión", () => {
      const r = con(`SHIPPED ON BOARD VESSEL H 01.06.2025 FOR SHIPMENT TO ${PUERTO} PORT, PORT OF DISCHARGE`);
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("R 676");
      expect(r?.evidencia).toContain("ROTTERDAM");
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcasillero\b|\banotación\b/i);
    });

    it("si solo lo nombra, sin decir que es el de descarga, la discrepancia vale (R 460)", () => {
      expect(con(`SHIPPED ON BOARD VESSEL H 01.06.2025 FOR ${PUERTO}`)?.estado).toBe("DISCREPANCIA");
    });

    it("y si dice que el de descarga es otro, también", () => {
      expect(con("SHIPPED ON BOARD VESSEL H 01.06.2025, PORT OF DISCHARGE SINGAPORE")?.estado).toBe("DISCREPANCIA");
    });
  });

  describe("el puerto de carga que da la anotación de a bordo (R 458)", () => {
    const con = (casillero: string, onBoard: string) =>
      buscar(
        [{ tipo: "BL", campos: doc({ puertoEmbarque: campo(casillero), onBoard: campo(onBoard) }) }],
        "ucp-20a-iii-puertoEmbarque",
      );

    it("el casillero dice otro puerto y la anotación el del crédito: cumple, nombrando la Opinión", () => {
      const r = con("BUENOS AIRES", "LADEN ON BOARD THE VESSEL M, MAY 9, 2025. PORT OF LOADING MONTEVIDEO, URUGUAY");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("R 458");
      expect(r?.evidencia).toContain("BUENOS AIRES");
    });

    it("y las palabras «port of loading» no hacen falta (R 462)", () => {
      expect(con("BUENOS AIRES", "SHIPPED ON BOARD VESSEL M AT MONTEVIDEO 09.05.25")?.estado).toBe("OK");
    });

    it("otro puerto del mismo país en la anotación no lo arregla", () => {
      expect(
        con("BUENOS AIRES", "LADEN ON BOARD VESSEL M 09.05.25. PORT OF LOADING NUEVA PALMIRA, URUGUAY")?.estado,
      ).toBe("DISCREPANCIA");
    });

    it("ni una anotación que no nombra ningún puerto", () => {
      expect(con("BUENOS AIRES", "SHIPPED ON BOARD 09.05.25")?.estado).toBe("DISCREPANCIA");
    });

    /* Y no cruza al otro casillero: es el segundo ejemplo de R 460, donde la discrepancia vale. */
    it("la anotación no cura el puerto de descarga", () => {
      const r = buscar(
        [
          {
            tipo: "BL",
            campos: doc({
              puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
              puertoDestino: campo("ROTTERDAM"),
              onBoard: campo(`SHIPPED ON BOARD 09.05.25 AT MONTEVIDEO FOR ${CTX.puertoDestino}`),
            }),
          },
        ],
        "ucp-20a-iii-puertoDestino",
      );
      expect(r?.estado).toBe("DISCREPANCIA");
    });

    it("el texto nuevo se traduce", () => {
      const r = con("BUENOS AIRES", "LADEN ON BOARD THE VESSEL M, MAY 9, 2025. PORT OF LOADING MONTEVIDEO, URUGUAY");
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcasillero\b|\banotación\b|\bcrédito\b/i);
    });
  });

  it("20a-iii: el puerto del caso de referencia coincide con el 44E del crédito", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ puertoEmbarque: campo("MONTEVIDEO, URUGUAY") }) }],
      "ucp-20a-iii-puertoEmbarque",
    );
    expect(r?.estado).toBe("OK");
  });

  it("20a-ii: la anotación de a bordo con fecha legible pasa", () => {
    const r = buscar([{ tipo: "BL", campos: doc({ onBoard: campo("SHIPPED ON BOARD 08-APR-2025") }) }], "ucp-20a-ii");
    expect(r?.estado).toBe("OK");
  });

  it("20a-ii: «intended vessel» sin anotación de a bordo es discrepancia", () => {
    const r = buscar([{ tipo: "BL", campos: doc({ buque: campo("INTENDED VESSEL EVER LINKING") }) }], "ucp-20a-ii");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /*
   * **Las dos frases que se confunden, decididas al revés una de la otra por la Opinión R 349** —que da
   * vuelta la R 283 después de deliberar con la *ICC Commission on Maritime Transport*—:
   *
   * > Use of the words **"by any additional (vessel)" would be considered to be a similar qualification to
   * > intended vessel**.
   *
   * > … a bill of lading using the words "or substitute vessel" or "or any substitute vessel" **will not be
   * > considered discrepant** under the conditions stated in sub-Article 23(a)(ii).
   */
  it("20a-ii: «any additional vessel» es un calificativo similar al buque previsto (R 349)", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ buque: campo("M/V EVER LINKING OR ANY ADDITIONAL VESSEL") }) }],
      "ucp-20a-ii",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Y el freno, que es la mitad que la intuición rompe: «substitute» **suena** parecido y no lo es. El
   * motivo lo da la Comisión Marítima en la propia Opinión —un «intended vessel» equivale a «vessel to be
   * nominated», o sea que al contratar **no había buque convenido**, mientras una cláusula de sustitución
   * tiene un buque convenido y una opción de cambiarlo— : *«The named vessel is therefore a firm choice
   * vessel and any equation of a substitution clause with 'intended vessel' is unfounded.»*
   */
  it("20a-ii: pero «or substitute vessel» NO lo es, y no se rechaza (R 349, que da vuelta la R 283)", () => {
    for (const b of ["M/V EVER LINKING OR SUBSTITUTE VESSEL", "M/V EVER LINKING OR ANY SUBSTITUTE VESSEL"]) {
      const r = buscar([{ tipo: "BL", campos: doc({ buque: campo(b) }) }], "ucp-20a-ii");
      expect(r?.estado, b).not.toBe("DISCREPANCIA");
    }
  });

  it("20a-vi: un conocimiento sujeto a contrato de fletamento es discrepancia", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ charterParty: campo("SUBJECT TO CHARTER PARTY DATED 01-MAR-2025") }) }],
      "ucp-20a-vi",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /*
   * **«Charterparty B/L acceptable» va en el 47A, y la regla solo miraba el 46A (Opinión R 420).**
   *
   * El crédito de esa Opinión pide un conocimiento a secas en el 46A y dice en sus condiciones
   * especiales «charterparty B/L acceptable» — la redacción más corriente que hay para un granel—. Se
   * presentó un conocimiento de fletamento, el emisor rechazó por otra cosa y el panel: *«There is no
   * discrepancy»*. El motor lo rechazaba por el 20 (a) (vi), que es justamente lo que el crédito admitió.
   *
   * Y al lado había un falso negativo: la regla daba por bueno cualquier texto que contuviera las letras
   * «no», «sin» o «not» —pensado para «NOT SUBJECT TO CHARTER PARTY»— sin límite de palabra, así que
   * «AS PER CHARTER PARTY DATED 12 **NO**VEMBER» pasaba como si negara el fletamento.
   */
  describe("el fletamento que el crédito admite en el 47A (R 420)", () => {
    const con = (charter: string, condiciones: string[]) =>
      reglasUCP({
        lc: { ...LC, condicionesAdicionales: condiciones },
        credito: CTX,
        docs: [{ tipo: "BL", campos: doc({ charterParty: campo(charter) }) }],
        hoy: HOY,
      }).find((r) => r.id === "ucp-20a-vi");
    const CP = "FREIGHT PAYABLE AS PER CHARTER-PARTY DATED 12 MARCH 2025";

    it.each([
      "CHARTERPARTY B/L ACCEPTABLE",
      "CHARTER PARTY BILLS OF LADING ARE ACCEPTABLE.",
      "CHARTER PARTY BILL OF LADING ALLOWED",
      "THIRD PARTY DOCUMENTS ACCEPTABLE. CHARTER-PARTY B/L IS ALSO ACCEPTABLE.",
    ])("«%s» lo admite: el conocimiento de fletamento cumple", (condicion) => {
      const r = con(CP, [condicion]);
      expect(r?.estado).toBe("OK");
      expect(r?.fuente).toBe("UCP 600 22");
      expect(r?.evidencia).toContain("47A");
    });

    it.each([
      "CHARTER PARTY B/L NOT ACCEPTABLE",
      "CHARTER PARTY BILLS OF LADING ARE NOT ALLOWED",
      "SHORT FORM B/L ACCEPTABLE",
    ])("«%s» no lo admite: sigue siendo discrepancia", (condicion) => {
      expect(con(CP, [condicion])?.estado).toBe("DISCREPANCIA");
    });

    it("«NOVEMBER» no niega el fletamento", () => {
      expect(con("AS PER CHARTER PARTY DATED 12 NOVEMBER 2025", [])?.estado).toBe("DISCREPANCIA");
      expect(con("CHARTER PARTY SIGNED IN SINGAPORE", [])?.estado).toBe("DISCREPANCIA");
    });

    it("y la negación de verdad sigue cumpliendo", () => {
      expect(con("NOT SUBJECT TO CHARTER PARTY", [])?.estado).toBe("OK");
      expect(con("NO", [])?.estado).toBe("OK");
      expect(con("SIN CONTRATO DE FLETAMENTO", [])?.estado).toBe("OK");
    });

    it("el texto nuevo se traduce", () => {
      const r = con(CP, ["CHARTERPARTY B/L ACCEPTABLE"]);
      for (const t of [r?.regla, r?.evidencia])
        expect(textoEnIngles(t ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bconocimiento\b|\badmite\b/i);
    });
  });

  it("26a: mercadería declarada sobre cubierta es discrepancia; «may be carried on deck» no lo es", () => {
    expect(buscar([{ tipo: "BL", campos: doc({ onDeck: campo("SHIPPED ON DECK") }) }], "ucp-26a")?.estado).toBe(
      "DISCREPANCIA",
    );
    expect(
      buscar([{ tipo: "BL", campos: doc({ onDeck: campo("goods may be loaded on deck") }) }], "ucp-26a")?.estado,
    ).toBe("OK");
  });

  /*
   * **Y la declaración no siempre lleva verbo (Opinión R 358).**
   *
   * *«A bill of lading which states "Perishable Cargo on Deck at Shipper's Risk" **is a clear indication
   * that the goods are loaded on deck**, and if not allowed by the credit, the bills of lading should be
   * rejected for an on deck shipment having taken place»*. Medido antes de arreglarlo: salía en **OK**.
   *
   * **Es la sobrecorrección del arreglo que esta regla tuvo primero** — el «the Carrier may carry the
   * goods on deck» de CMA CGM, que la regla marcaba y habría fallado en casi todo conocimiento de línea.
   * Al aflojarla quedó pasando la forma nominal, que es la leyenda estándar de un conocimiento que de
   * verdad lleva carga en cubierta.
   */
  it.each([
    "PERISHABLE CARGO ON DECK AT SHIPPER'S RISK",
    "ON DECK CARGO",
    "CONTAINERS ON DECK",
    "ON DECK SHIPMENT",
    "ON DECK AT SHIPPERS RISK",
  ])("26a: «%s» declara la carga sobre cubierta aunque no lleve verbo", (c) => {
    expect(buscar([{ tipo: "BL", campos: doc({ onDeck: campo(c) }) }], "ucp-26a")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * **Los dos frenos, y el segundo es el que el orden de las pruebas sostiene.**
   *
   * La cláusula de opción se evalúa **después** y gana, así que un permiso general que además reparte el
   * riesgo —que es como lo escribe media línea marítima— sigue siendo opción y no declaración. Y una
   * cláusula que dice que la carga va **bajo** cubierta no puede entrar por acá.
   */
  it.each([
    "THE CARRIER MAY CARRY THE GOODS ON DECK AT SHIPPER'S RISK",
    "CARRIER HAS THE OPTION TO STOW CARGO ON DECK",
    "CARRIED UNDER DECK",
    "UNDER DECK STOWAGE",
  ])("y «%s» no es una declaración", (c) => {
    expect(buscar([{ tipo: "BL", campos: doc({ onDeck: campo(c) }) }], "ucp-26a")?.estado).toBe("OK");
  });

  /*
   * **Y la otra mitad del inciso, que la regla no preguntaba nunca: si el crédito lo admite.**
   *
   * La cita de R 358 que esta regla lleva arriba dice «and **if not allowed by the credit**», y la
   * Opinión **R 478** es el expediente del otro lado: *«Where a credit allows the goods to be shipped on
   * deck, **banks will accept any notation to that effect**. A bill of lading which declares that the
   * goods have been shipped on deck at shippers/receivers' risk without liability to the vessel **is not
   * a reason to reject. This is a normal provision added by the shipping company**»*.
   *
   * Los dos juntos son el **par exacto**: la misma leyenda, el veredicto opuesto, y lo que lo decide es
   * el crédito.
   */
  const conCredito = (onDeck: string, ...condiciones: string[]) =>
    reglasUCP({
      lc: { ...LC, condicionesAdicionales: condiciones },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ onDeck: campo(onDeck) }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-26a");

  it.each([
    "ON DECK SHIPMENT ALLOWED",
    "ON DECK SHIPMENT IS PERMITTED",
    "SHIPMENT ON DECK ACCEPTABLE",
    "ON DECK STOWAGE PERMISSIBLE",
  ])("26a: con «%s» en el crédito, la declaración NO es discrepancia (R 478)", (permiso) => {
    const r = conCredito("SHIPPED ON DECK AT SHIPPERS/RECEIVERS RISK WITHOUT LIABILITY TO THE VESSEL", permiso);
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toContain("R 478");
  });

  /*
   * **El freno, y es el que sostiene todo lo demás:** una prohibición contiene las mismas palabras que
   * un permiso, y leerla al revés encendería el error caro — aceptar una carga sobre cubierta que el
   * crédito prohíbe. La prohibición se prueba después y gana.
   */
  it.each([
    "ON DECK SHIPMENT NOT ALLOWED",
    "ON DECK SHIPMENT IS NOT ACCEPTABLE",
    "ON DECK SHIPMENT PROHIBITED",
    "NO ON DECK SHIPMENT",
    "ON DECK STOWAGE NOT PERMITTED",
  ])("y con «%s» sigue siendo discrepancia", (prohibicion) => {
    expect(conCredito("SHIPPED ON DECK", prohibicion)?.estado).toBe("DISCREPANCIA");
  });

  it("y un crédito que no dice nada de la cubierta sigue rechazando la declaración", () => {
    expect(conCredito("PERISHABLE CARGO ON DECK AT SHIPPER'S RISK")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * El 47A es el campo donde los bancos escriben párrafos, y la cláusula de fluctuación ya costó una vez
   * **diecisiete minutos** de backtracking catastrófico con un patrón de huecos. Los dos de acá van
   * acotados y sin alternativas adentro del hueco; el test afirma el tiempo además del veredicto, porque
   * un fallo de performance en una regla no se ve en ningún otro lado.
   */
  it("y una condición de doce mil caracteres no cuelga la regla", () => {
    const largo = `ON DECK SHIPMENT ALLOWED ${"THE BENEFICIARY MUST PRESENT ALL DOCUMENTS IN ENGLISH AND ".repeat(200)}`;
    const t0 = Date.now();
    const r = conCredito("SHIPPED ON DECK", largo);
    expect(Date.now() - t0, "la regla no puede tardar un segundo").toBeLessThan(1000);
    expect(r?.estado).toBe("OK");
  });

  it("27: una cláusula que declara el embalaje defectuoso ensucia el documento", () => {
    const r = buscar([{ tipo: "BL", campos: doc({ clausulaDefecto: campo("BAGS TORN AND STAINED") }) }], "ucp-27");
    expect(r?.estado).toBe("DISCREPANCIA");
  });
});

describe("seguro — artículo 28", () => {
  const facturaCIF: DocAnalizado = {
    tipo: "FACTURA",
    campos: doc({ montoTotal: campo("51.262,00"), moneda: campo("USD"), fechaEmbarque: campo("08-APR-2025") }),
  };

  it("28f-ii: cubrir menos del 110 % del valor de la mercadería es discrepancia", () => {
    const r = buscar([facturaCIF], "ucp-28f-ii", { campos: doc({ montoAsegurado: campo("52.000,00") }) });
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("56.388,2");
  });

  it("28f-ii: justo el 110 % alcanza", () => {
    const r = buscar([facturaCIF], "ucp-28f-ii", { campos: doc({ montoAsegurado: campo("56.388,20") }) });
    expect(r?.estado).toBe("OK");
  });

  /*
   * Las dos presentaciones de la Opinión R 768 / TA 687rev, con sus cifras.
   *
   * El emisor rechazó las dos exigiendo la tercera decimal —«The correct insurance amount should be
   * at least USD 102,762.022, which must not be rounded down from 3 places of decimals»— y la ICC
   * declaró que no hay discrepancia: dos decimales son la práctica bancaria estándar para examinar
   * un documento de seguro. Antes del arreglo las dos salían en DISCREPANCIA **con la evidencia
   * mostrando los dos importes iguales**, porque se imprimen a dos decimales.
   */
  it("28f-ii: el mínimo se compara a dos decimales (Opinión R 768)", () => {
    const factura = (total: string): DocAnalizado => ({
      tipo: "FACTURA",
      campos: doc({ montoTotal: campo(total), moneda: campo("USD"), fechaEmbarque: campo("08-APR-2025") }),
    });
    const primera = buscar([factura("93.420,02")], "ucp-28f-ii", {
      campos: doc({ montoAsegurado: campo("102.762,02") }),
    });
    expect(primera?.estado).toBe("OK");
    const segunda = buscar([factura("17.163,93")], "ucp-28f-ii", {
      campos: doc({ montoAsegurado: campo("18.880,32") }),
    });
    expect(segunda?.estado).toBe("OK");
  });

  /* Y el freno: truncar a dos decimales no puede perdonar un centavo entero. */
  it("28f-ii: un centavo por debajo del mínimo sigue siendo discrepancia", () => {
    const factura: DocAnalizado = {
      tipo: "FACTURA",
      campos: doc({ montoTotal: campo("93.420,02"), moneda: campo("USD"), fechaEmbarque: campo("08-APR-2025") }),
    };
    const r = buscar([factura], "ucp-28f-ii", { campos: doc({ montoAsegurado: campo("102.762,01") }) });
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("28f-i: el seguro en otra moneda que el crédito es discrepancia", () => {
    const r = buscar([facturaCIF], "ucp-28f-i", { campos: doc({ monedaAsegurada: campo("EUR") }) });
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("28e: un seguro fechado después del embarque es discrepancia", () => {
    const r = buscar([facturaCIF], "ucp-28e", { campos: doc({ fechaSeguro: campo("15-APR-2025") }) });
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("28e: fechado el mismo día del embarque pasa", () => {
    const r = buscar([facturaCIF], "ucp-28e", { campos: doc({ fechaSeguro: campo("08-APR-2025") }) });
    expect(r?.estado).toBe("OK");
  });

  /*
   * Y cuando falta una de las dos fechas, el aviso dice **cuál**.
   *
   * Decía siempre «no se leyó la fecha del seguro», y esta rama se alcanza también cuando el seguro sí
   * la trae y lo que no se pudo leer es la del embarque: con eso mandaba a mirar un campo que estaba
   * bien. Lo encontró el laudo DOCDEX 259, cuyo conocimiento está fechado «7 LUG. 2005» —julio en
   * italiano— así que la fecha del embarque no se lee y la del seguro sí.
   */
  it("28e: con la fecha del seguro leída y la del embarque no, el aviso nombra la del embarque", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ incoterm: campo("CIF MONTEVIDEO") }) }], "ucp-28e", {
      campos: doc({ fechaSeguro: campo("08-APR-2025") }),
    });
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("la fecha de embarque");
  });

  it("28c: una nota de cobertura no se acepta", () => {
    const r = buscar([facturaCIF], "ucp-28c", { campos: doc({ tipoSeguro: campo("COVER NOTE") }) });
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("28a: emitido por alguien que no es una aseguradora queda a verificar", () => {
    const r = buscar([facturaCIF], "ucp-28a", { campos: doc({ emisorSeguro: campo("MOLSUR S.A.") }) });
    expect(r?.estado).toBe("ATENCION");
  });

  it("no corre ninguna regla de seguro si no se presentó el documento", () => {
    expect(corre([facturaCIF]).some((r) => r.id.startsWith("ucp-28"))).toBe(false);
  });
});

describe("reglas generales", () => {
  it("14i: un documento fechado después de la presentación es discrepancia", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ fechaDocumento: campo("30-APR-2025") }) }], "ucp-14i-FACTURA");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("14i: fechado antes de la presentación pasa", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({ fechaDocumento: campo("08-APR-2025") }) }], "ucp-14i-FACTURA");
    expect(r?.estado).toBe("OK");
  });

  it("14e: en un documento que no es la factura, una mercadería que no se parece queda a verificar", () => {
    const r = buscar([{ tipo: "PACKING", campos: doc({ mercaderia: campo("SOYBEAN MEAL") }) }], "ucp-14e-PACKING");
    expect(r?.estado).toBe("ATENCION");
  });

  it("14e: la misma mercadería del crédito pasa", () => {
    const r = buscar(
      [{ tipo: "PACKING", campos: doc({ mercaderia: campo("FISH MEAL 54PCT MIN") }) }],
      "ucp-14e-PACKING",
    );
    expect(r?.estado).toBe("OK");
  });

  it("30b: el crédito del caso fija tolerancia propia, así que la regla por defecto no aparece", () => {
    expect(LC.tolerancia).toBe(0.1);
    expect(corre([{ tipo: "FACTURA", campos: doc({}) }]).some((r) => r.id === "ucp-30b")).toBe(false);
  });

  it("30b: sin tolerancia en el crédito, se explicita el ±5 % sobre la cantidad", () => {
    const sinTol = reglasUCP({
      lc: { ...LC, tolerancia: null },
      credito: { mercaderia: "FISH MEAL IN BULK" },
      docs: [{ tipo: "FACTURA", campos: doc({}) }],
      hoy: HOY,
    });
    const r = sinTol.find((x) => x.id === "ucp-30b");
    expect(r?.evidencia).toContain("±5 %");
  });

  it("30b: cuando la cantidad va en bultos, la tolerancia del 5 % no corre", () => {
    const enBultos = reglasUCP({
      lc: { ...LC, tolerancia: null },
      credito: { mercaderia: "1360 BAGS OF FISH MEAL" },
      docs: [{ tipo: "FACTURA", campos: doc({}) }],
      hoy: HOY,
    });
    expect(enBultos.find((x) => x.id === "ucp-30b")?.regla).toContain("no corre la tolerancia");
  });
});

describe("el paquete real del caso CSU2025099", () => {
  it("no levanta ninguna discrepancia nueva sobre los documentos que el banco aceptó", () => {
    const docs: DocAnalizado[] = [
      {
        tipo: "FACTURA",
        campos: doc({
          importador: campo("ORIENT FEED (PVT) LTD"),
          moneda: campo("USD"),
          mercaderia: campo("FISH MEAL 54PCT MIN (FOR ANIMAL FEED USE)"),
          fechaDocumento: campo("08/04/25"),
        }),
      },
      {
        tipo: "BL",
        campos: doc({
          puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
          puertoDestino: campo("COLOMBO, SRI LANKA"),
          onBoard: campo("SHIPPED ON BOARD 08-APR-2025"),
          mercaderia: campo("FISH MEAL 54PCT MIN (FOR ANIMAL FEED USE)"),
        }),
      },
    ];
    const r = corre(docs);
    expect(r.filter((x) => x.estado === "DISCREPANCIA")).toEqual([]);
  });
});

describe("el conocimiento de embarque real, leído del papel escaneado", () => {
  /* Los valores salen de las dos hojas del BL MVD0990117 de OCEANLINE — el documento que el
     Meridian Bank aceptó. Si alguna de estas reglas lo marca, la regla está mal. */
  const BL_REAL: DocAnalizado = {
    tipo: "BL",
    campos: doc({
      puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
      puertoDestino: campo("COLOMBO, SRI LANKA"),
      onBoard: campo("Shipped on Board STELLA AUSTRAL 08-APR-2025 OCEANLINE Uruguay As agents for the Carrier"),
      buque: campo("STELLA AUSTRAL"),
      onDeck: campo(
        "The shipper acknowledges that the Carrier may carry the goods identified in this bill of lading on the deck of any vessel",
      ),
      juegoOriginales: campo("three (3) original Bills of Lading"),
      numeroLC: campo("LCMRDN25000471"),
    }),
  };

  it("26a: la cláusula de opción que OCEANLINE imprime en todos sus conocimientos NO es discrepancia", () => {
    expect(buscar([BL_REAL], "ucp-26a")?.estado).toBe("OK");
  });

  it("26a: pero declarar la carga sobre cubierta sí lo es", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ onDeck: campo("CARGO SHIPPED ON DECK AT SHIPPER'S RISK") }) }],
      "ucp-26a",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("20a-ii: la anotación de a bordo real, con buque y fecha, pasa", () => {
    expect(buscar([BL_REAL], "ucp-20a-ii")?.estado).toBe("OK");
  });

  it("20a-iv: tres originales emitidos es el juego completo", () => {
    expect(buscar([BL_REAL], "ucp-20a-iv")?.estado).toBe("OK");
  });

  it("20a-iv: presentar la copia no negociable en lugar del original es discrepancia", () => {
    const r = buscar([{ tipo: "BL", campos: doc({ juegoOriginales: campo("COPY NON NEGOTIABLE") }) }], "ucp-20a-iv");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("el conocimiento real no levanta ninguna discrepancia", () => {
    expect(corre([BL_REAL]).filter((r) => r.estado === "DISCREPANCIA")).toEqual([]);
  });
});

describe("el documento de transporte se examina con el artículo que le corresponde", () => {
  /*
   * El motor examinaba todo documento de transporte con el artículo 20, el marítimo, porque era el
   * único que conocía. Las UCP dedican siete artículos al transporte —19 a 25— y cada uno pide
   * cosas distintas: a un aéreo se le pedía la anotación de a bordo, que no tiene nunca.
   */

  it("un crédito que EXIGE un conocimiento de fletamento no puede rechazarlo por serlo", () => {
    /*
     * El caso de referencia de los graneles: un crédito de cereal o de harina a granel pide «CHARTER PARTY
     * BILL OF LADING» en el 46A, y existe el artículo 22 justamente para examinarlo. Marcarlo como
     * discrepancia por estar sujeto a fletamento es rechazar el documento que el propio crédito
     * pidió.
     */
    const lcConFletamento: LcInfo = {
      ...LC,
      documentosExigidos: ["CHARTER PARTY BILL OF LADING PLUS 02 NON NEGOTIABLE COPIES"],
    };
    const r = reglasUCP({
      lc: lcConFletamento,
      credito: CTX,
      docs: [
        {
          tipo: "BL",
          campos: doc({
            charterParty: campo("SUBJECT TO CHARTER PARTY DATED 01-MAR-2025"),
            buque: campo("STELLA AUSTRAL"),
          }),
        },
      ],
      hoy: HOY,
    });
    expect(r.find((x) => x.id === "ucp-20a-vi")?.estado).not.toBe("DISCREPANCIA");
  });

  it("pero si el crédito no lo pide, sigue siendo discrepancia", () => {
    expect(
      buscar([{ tipo: "BL", campos: doc({ charterParty: campo("SUBJECT TO CHARTER PARTY") }) }], "ucp-20a-vi")?.estado,
    ).toBe("DISCREPANCIA");
  });

  it("a un aéreo no se le pide la anotación de a bordo", () => {
    const aereo = doc({
      tipoTransporte: campo("AIR WAYBILL"),
      numeroDoc: campo("020-12345678"),
      fechaDocumento: campo("08-APR-2025"),
    });
    const r = corre([{ tipo: "BL", campos: aereo }]);
    expect(r.find((x) => x.id.startsWith("ucp-20a-ii"))).toBeUndefined();
  });

  it("y se dice con qué artículo se lo examinó: sin eso el examen no se puede discutir", () => {
    const aereo = doc({ tipoTransporte: campo("AIR WAYBILL"), numeroDoc: campo("020-12345678") });
    const clase = corre([{ tipo: "BL", campos: aereo }]).find((x) => x.id === "ucp-transporte-clase");
    expect(clase?.evidencia).toMatch(/a[ée]reo|air waybill/i);
    expect(clase?.fuente).toContain("23");
  });

  it("si no se pudo determinar la clase, se examina con el 20 pero se dice", () => {
    /*
     * No examinar sería peor que examinar con el artículo equivocado: el marítimo es el caso
     * mayoritario y el examinador ya cargó el papel como conocimiento de embarque. Lo que se
     * arriesga está acotado —las comprobaciones que un aéreo no pasa dan ATENCION, no
     * discrepancia— pero tiene que quedar escrito con qué se lo examinó.
     */
    const r = corre([{ tipo: "BL", campos: doc({ numeroDoc: campo("X-1") }) }]);
    const clase = r.find((x) => x.id === "ucp-transporte-clase");
    expect(clase?.estado).toBe("ATENCION");
    expect(clase?.evidencia).toMatch(/artículo 20/);
    expect(r.some((x) => x.id.startsWith("ucp-20a"))).toBe(true);
  });
});

describe("el documento de transporte aéreo (UCP 600 art. 23)", () => {
  const aereo = (over: Partial<Record<keyof CamposDoc, { valor: string; confianza: number }>> = {}) =>
    doc({
      tipoTransporte: campo("AIR WAYBILL"),
      numeroDoc: campo("020-12345678"),
      fechaDocumento: campo("08-APR-2025"),
      puertoEmbarque: campo("MONTEVIDEO AIRPORT, URUGUAY"),
      puertoDestino: campo("COLOMBO AIRPORT, SRI LANKA"),
      ...over,
    });
  const corrAereo = (over = {}, lc: Partial<LcInfo> = {}) =>
    reglasUCP({ lc: { ...LC, ...lc }, credito: CTX, docs: [{ tipo: "BL", campos: aereo(over) }], hoy: HOY });

  it("23a-ii: tiene que decir que la mercadería fue aceptada para transporte", () => {
    const r = corrAereo({ onBoard: campo("") }).find((x) => x.id === "ucp-23a-ii");
    expect(r?.estado).toBe("ATENCION");
    const ok = corrAereo({ onBoard: campo("RECEIVED FOR CARRIAGE 08-APR-2025") }).find((x) => x.id === "ucp-23a-ii");
    expect(ok?.estado).toBe("OK");
  });

  it("23a-iii: sin notación del embarque real, la fecha de embarque es la de emisión", () => {
    const r = corrAereo().find((x) => x.id === "ucp-23a-iii");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/08-APR-2025|emisi/i);
  });

  it("23a-iii: y el número de vuelo con su fecha NO cuenta para esa fecha", () => {
    /*
     * Es la trampa del artículo: el AWB trae un recuadro con vuelo y fecha —«FLIGHT UX042 / 10
     * APR»— que no es la fecha de embarque. Tomarla corre el embarque unos días y puede inventar
     * un embarque tardío contra el 44C.
     */
    const r = corrAereo({ onBoard: campo("FLIGHT UX042 DATED 10 APR 2025") }).find((x) => x.id === "ucp-23a-iii");
    expect(r?.evidencia).toMatch(/vuelo/i);
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y **sin** fecha de emisión, con la notación de vuelo: el aviso nombra la Opinión TA 862.
   *
   * El motor no puede concluir —un campo vacío significa que el papel no la trae, que es la
   * discrepancia que la ICC declara válida, o que nadie la cargó, que no es nada— pero sí puede evitar
   * que el examinador tenga que saberse la Opinión de memoria: «An air transport document must always
   * include a date of issuance».
   *
   * El estado es el mismo que el del aviso genérico, así que **el banco de pruebas no distingue las dos
   * ramas**: lo que las separa es la frase, y por eso se prueba acá.
   */
  it("23a-iii: sin fecha de emisión y con notación de vuelo, el aviso nombra la TA 862", () => {
    const r = corrAereo({ fechaDocumento: campo(""), onBoard: campo("FLIGHT DATE: 16 DEC 2015") }).find(
      (x) => x.id === "ucp-23a-iii",
    );
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("TA 862");
    expect(r?.evidencia).toContain("FLIGHT DATE: 16 DEC 2015");
  });

  it("y sin notación de vuelo queda el aviso genérico", () => {
    const r = corrAereo({ fechaDocumento: campo(""), onBoard: campo("RECEIVED FOR CARRIAGE") }).find(
      (x) => x.id === "ucp-23a-iii",
    );
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).not.toContain("TA 862");
  });

  /*
   * El tercer estado: quien examina afirma que el papel no trae la fecha. Ahí ya no es silencio, y la
   * Opinión TA 862 dice que la discrepancia vale — con notación de vuelo (el caso) o sin ella.
   */
  describe("23a-iii: la fecha de emisión marcada «no figura en el papel»", () => {
    const AUSENTE = { valor: "", confianza: 0, ausente: true };
    const r23 = (over = {}) => corrAereo(over).find((x) => x.id === "ucp-23a-iii");

    it("es discrepancia, con la notación de vuelo a la vista", () => {
      const r = r23({ fechaDocumento: AUSENTE, onBoard: campo("FLIGHT DATE: 16 DEC 2015") });
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("TA 862");
      expect(r?.evidencia).toContain("FLIGHT DATE: 16 DEC 2015");
    });

    it("la frase del vuelo va solo cuando la anotación es de vuelo", () => {
      const conVuelo = r23({ fechaDocumento: AUSENTE, onBoard: campo("FLIGHT DATE: 16 DEC 2015") })?.evidencia ?? "";
      const sinVuelo = r23({ fechaDocumento: AUSENTE, onBoard: campo("RECEIVED FOR CARRIAGE") })?.evidencia ?? "";
      expect(conVuelo).toContain("la del vuelo no la reemplaza");
      expect(sinVuelo).not.toContain("vuelo");
      expect(sinVuelo).toContain("RECEIVED FOR CARRIAGE");
      expect(quedaEspanol(textoEnIngles(sinVuelo)), sinVuelo).toBeNull();
    });

    it("y sin notación de vuelo también", () => {
      const r = r23({ fechaDocumento: AUSENTE, onBoard: campo("") });
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("TA 862");
    });

    it("sin la marca, el campo vacío sigue sin rechazar", () => {
      expect(r23({ fechaDocumento: campo(""), onBoard: campo("FLIGHT DATE: 16 DEC 2015") })?.estado).toBe("ATENCION");
    });

    it("lo leído manda sobre la marca", () => {
      expect(r23({ fechaDocumento: { valor: "08-APR-2025", confianza: 1, ausente: true } })?.estado).toBe("OK");
    });

    it("la marca no rechaza un marítimo: fuera del aéreo no hay autoridad que lo diga", () => {
      const rs = reglasUCP({
        lc: LC,
        credito: CTX,
        docs: [{ tipo: "BL", campos: doc({ fechaDocumento: AUSENTE }) }],
        hoy: HOY,
      });
      const conFecha = reglasUCP({
        lc: LC,
        credito: CTX,
        docs: [{ tipo: "BL", campos: doc({ fechaDocumento: campo("") }) }],
        hoy: HOY,
      });
      expect(rs.map((x) => `${x.id}:${x.estado}`)).toEqual(conFecha.map((x) => `${x.id}:${x.estado}`));
    });

    it("ninguna de las dos salidas queda con castellano en inglés", () => {
      for (const over of [
        { fechaDocumento: AUSENTE, onBoard: campo("FLIGHT DATE: 16 DEC 2015") },
        { fechaDocumento: AUSENTE, onBoard: campo("") },
      ]) {
        const texto = r23(over)?.evidencia ?? "";
        expect(quedaEspanol(textoEnIngles(texto)), texto).toBeNull();
      }
    });

    it("la pantalla la ofrece solo en el aéreo, y el endoso en todo documento de transporte", () => {
      expect(ofreceAusencia("BL", "fechaDocumento", aereo())).toBe(true);
      expect(ofreceAusencia("BL", "fechaDocumento", doc({}))).toBe(false);
      expect(ofreceAusencia("FACTURA", "fechaDocumento", aereo())).toBe(false);
      expect(ofreceAusencia("BL", "endoso", doc({}))).toBe(true);
      expect(ofreceAusencia("BL", "buque", aereo())).toBe(false);
    });
  });

  it("23a-v: alcanza el original del expedidor aunque el crédito pida el juego completo", () => {
    /*
     * El crédito real dice «FULL SET OF (3/3) ... BILLS OF LADING». En un aéreo eso no se puede
     * cumplir —el expedidor recibe un solo original— y el artículo lo resuelve: basta ese. Marcarlo
     * como juego incompleto es rechazar lo único que el transportista entrega.
     */
    const r = corrAereo({ juegoOriginales: campo("ORIGINAL 3 (FOR SHIPPER)") }).find((x) => x.id === "ucp-23a-v");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/expedidor|shipper/i);
  });

  it("23c-ii: el transbordo se acepta aunque el crédito lo prohíba", () => {
    const ctxSinTransbordo = { ...CTX, transbordo: "NOT ALLOWED" };
    const r = reglasUCP({
      lc: LC,
      credito: ctxSinTransbordo,
      docs: [{ tipo: "BL", campos: aereo() }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-23c-ii");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/aunque el crédito lo prohíba|23 ?\(?c/i);
  });

  it("23a-iv: los aeropuertos son los que fija el crédito", () => {
    const malo = corrAereo({ puertoEmbarque: campo("BUENOS AIRES AIRPORT") }).find((x) => x.id === "ucp-23a-iv-carga");
    expect(malo?.estado).toBe("DISCREPANCIA");
  });

  it("y ninguna regla del artículo 20 se aplica a un aéreo", () => {
    expect(corrAereo().some((x) => x.id.startsWith("ucp-20a"))).toBe(false);
  });
});

describe("los transportes que no son marítimos ni aéreos", () => {
  const corr = (campos: CamposDoc, ctx: Partial<ContextoCredito> = {}) =>
    reglasUCP({ lc: LC, credito: { ...CTX, ...ctx }, docs: [{ tipo: "BL", campos }], hoy: HOY });

  describe("multimodal (art. 19)", () => {
    const multi = (over = {}) =>
      doc({
        tipoTransporte: campo("MULTIMODAL TRANSPORT DOCUMENT"),
        numeroDoc: campo("MMD-2025-0417"),
        puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
        puertoDestino: campo("COLOMBO, SRI LANKA"),
        onBoard: campo("TAKEN IN CHARGE 08-APR-2025"),
        ...over,
      });

    it("19a-ii: vale despachado, tomado a cargo o a bordo — no solo a bordo", () => {
      const r = corr(multi()).find((x) => x.id === "ucp-19a-ii");
      expect(r?.estado).toBe("OK");
    });

    /*
     * Y «received for shipment» también, por R 638 / TA 629: es la leyenda más corriente de un
     * multimodal y el motor la mandaba a verificar porque la lista decía «shipped» y no «shipment».
     */
    it("19a-ii: y «received for shipment» cumple (R 638 / TA 629)", () => {
      const r = corr(multi({ onBoard: campo("RECEIVED FOR SHIPMENT 08-APR-2025") })).find((x) => x.id === "ucp-19a-ii");
      expect(r?.estado).toBe("OK");
    });

    it("pero sobre un marítimo del artículo 20 no alcanza: ahí manda la anotación de a bordo", () => {
      const r = reglasUCP({
        lc: LC,
        credito: CTX,
        docs: [
          {
            tipo: "BL" as const,
            campos: doc({
              tipoTransporte: campo("OCEAN BILL OF LADING"),
              puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
              puertoDestino: campo("COLOMBO, SRI LANKA"),
              onBoard: campo("RECEIVED FOR SHIPMENT"),
            }),
          },
        ],
        hoy: HOY,
      }).find((x) => x.id === "ucp-20a-ii");
      expect(r?.estado).toBe("ATENCION");
    });

    /*
     * Y acá **cambió el veredicto**, por la Opinión R 638 / TA 629.
     *
     * Este test afirmaba DISCREPANCIA, que es exactamente el rechazo que la Opinión declara inválido:
     * en un multimodal el casillero del puerto de carga es el del tramo oceánico, y el lugar que el
     * crédito nombra aparece en el de lugar de recepción, que el motor no lee. Queda ATENCION con la
     * Opinión nombrada — el documento puede de verdad estar cargando donde no corresponde, y eso lo
     * decide una persona mirando el casillero que falta.
     */
    it("19a-iii: el lugar de carga distinto no se rechaza en un multimodal (R 638 / TA 629)", () => {
      const r = corr(multi({ puertoEmbarque: campo("BUENOS AIRES") })).find((x) => x.id === "ucp-19a-iii-carga");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("R 638");
      expect(r?.evidencia).toContain("lugar de recepción");
    });

    /*
     * **Y con la casilla «Place of receipt» leída, el aviso se vuelve veredicto.** Son los hechos de la
     * propia Opinión: el 44E dice Umea, el papel dice «place of receipt: Umea» y «port of loading:
     * Hamburg» — *«The fact that Umea is not shown as the port of loading but as place of receipt reflects
     * the nature of the multimodal transport that occurred.»*
     */
    it("19a-iii: el lugar de recepción que es el del crédito cumple (R 638 / TA 629)", () => {
      const r = corr(multi({ puertoEmbarque: campo("BUENOS AIRES"), lugarRecepcion: campo("MONTEVIDEO") })).find(
        (x) => x.id === "ucp-19a-iii-carga",
      );
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("R 638");
      const en = textoEnIngles(r?.evidencia ?? "");
      expect(quedaEspanol(en), en).toBeNull();
    });

    it("19a-iii: y si ni el puerto de carga ni el lugar de recepción son el del crédito, es discrepancia", () => {
      const r = corr(multi({ puertoEmbarque: campo("BUENOS AIRES"), lugarRecepcion: campo("ROSARIO") })).find(
        (x) => x.id === "ucp-19a-iii-carga",
      );
      expect(r?.estado).toBe("DISCREPANCIA");
      const en = textoEnIngles(r?.evidencia ?? "");
      expect(quedaEspanol(en), en).toBeNull();
    });

    it("19a-iii: la casilla en blanco deja el aviso de antes", () => {
      const r = corr(multi({ puertoEmbarque: campo("BUENOS AIRES"), lugarRecepcion: campo("N/A") })).find(
        (x) => x.id === "ucp-19a-iii-carga",
      );
      expect(r?.estado).toBe("ATENCION");
    });

    /*
     * **Y el destino también, por la Opinión R 355** — este test afirmaba DISCREPANCIA y se reescribe al
     * revés con la autoridad, que es lo que corresponde a un test que codificaba una decisión ya
     * contestada. El inciso lo dice con todas las letras: *«the place of final destination stipulated in
     * the Credit **which may be different from the port, airport or place of discharge**»*, y el panel
     * resuelve que con puerto de descarga Port Elizabeth y lugar de entrega East London **no hay
     * discrepancia**.
     */
    it("19a-iii: el lugar de destino distinto tampoco se rechaza en un multimodal (R 355)", () => {
      const r = corr(multi({ puertoDestino: campo("BUENOS AIRES") })).find((x) => x.id === "ucp-19a-iii-destino");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("R 355");
      expect(r?.evidencia).toContain("lugar de entrega");
    });

    /*
     * El par de la Opinión R 348: **sobre un marítimo del artículo 20 el puerto de descarga sigue
     * mandando.** Ahí el papel traía «Port of discharge: Hong Kong» y «Place of destination: Shenzhen»
     * contra un crédito que pedía «to Shenzhen», y el panel dijo que «Shenzhen should have been stated to
     * be the port of discharge». Con un campo solo, lo que manda depende del artículo.
     *
     * **Y este test pasa por construcción, que conviene decirlo:** el marítimo tiene su propio bucle en
     * `reglasTransporte` y no pasa por `reglasLugares`, así que el ablandado no puede alcanzarlo. Lo que
     * vigila es que nadie unifique los dos caminos sin volver a leer este par. Lo que `esMultimodal` sí
     * separa es el 19 del **24**: quitando esa puerta se rompe el test del ferroviario, y con razón —el
     * «may be different» es del inciso del 19—.
     */
    it("pero en un marítimo del artículo 20 el puerto de descarga distinto sigue siendo discrepancia", () => {
      const maritimo = doc({
        tipoTransporte: campo("OCEAN BILL OF LADING"),
        numeroDoc: campo("BL-2025-0417"),
        puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
        puertoDestino: campo("BUENOS AIRES"),
        onBoard: campo("SHIPPED ON BOARD 08-APR-2025"),
      });
      const r = corr(maritimo).find((x) => x.id === "ucp-20a-iii-puertoDestino");
      expect(r?.estado).toBe("DISCREPANCIA");
    });

    it("19a-iii: y «intended» no lo hace discrepante, que es lo que el artículo aclara", () => {
      const r = corr(multi({ puertoEmbarque: campo("INTENDED PORT OF LOADING MONTEVIDEO, URUGUAY") })).find(
        (x) => x.id === "ucp-19a-iii-carga",
      );
      expect(r?.estado).toBe("OK");
    });

    it("19c-ii: el transbordo se acepta aunque el crédito lo prohíba", () => {
      const r = corr(multi(), { transbordo: "NOT ALLOWED" }).find((x) => x.id === "ucp-19c-ii");
      expect(r?.estado).toBe("OK");
    });

    it("19a-vi: pero sujeto a fletamento sigue sin servir", () => {
      const r = corr(multi({ charterParty: campo("SUBJECT TO CHARTER PARTY") }));
      // Con cláusula de fletamento el documento pasa a examinarse por el artículo 22, no por el 19.
      expect(r.find((x) => x.id === "ucp-transporte-clase")?.fuente).toContain("22");
    });
  });

  describe("carretera, ferrocarril o vía navegable (art. 24)", () => {
    const cmr = (over = {}) =>
      doc({
        tipoTransporte: campo("CMR CONSIGNMENT NOTE"),
        numeroDoc: campo("CMR-88213"),
        fechaDocumento: campo("08-APR-2025"),
        puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
        puertoDestino: campo("COLOMBO, SRI LANKA"),
        ...over,
      });

    it("24a-ii: sin sello de recepción fechado, la fecha de emisión es la de embarque", () => {
      const r = corr(cmr()).find((x) => x.id === "ucp-24a-ii");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toMatch(/08-APR-2025/);
    });

    it("24a-iii: el lugar de embarque y el de destino son los del crédito", () => {
      const malo = corr(cmr({ puertoDestino: campo("MUMBAI") })).find((x) => x.id === "ucp-24a-iii-destino");
      expect(malo?.estado).toBe("DISCREPANCIA");
    });

    it("24b-ii: un documento ferroviario marcado «duplicate» se acepta como original", () => {
      const r = corr(cmr({ tipoTransporte: campo("RAIL WAYBILL"), juegoOriginales: campo("DUPLICATE") })).find(
        (x) => x.id === "ucp-24b",
      );
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toMatch(/duplicate/i);
    });
  });

  describe("courier (art. 25)", () => {
    const courier = (over = {}) =>
      doc({
        tipoTransporte: campo("COURIER RECEIPT"),
        numeroDoc: campo("DHL-7712340098"),
        fechaDocumento: campo("08-APR-2025"),
        exportador: campo("CEREALSUR S.A"),
        ...over,
      });

    it("25a: tiene que nombrar al courier y estar sellado o firmado", () => {
      const r = corr(courier()).find((x) => x.id === "ucp-25a-i");
      expect(r?.estado).toBe("ATENCION");
    });

    it("25b: la fecha de recogida o de recibo es la fecha de embarque", () => {
      const r = corr(courier()).find((x) => x.id === "ucp-25b");
      expect(r?.evidencia).toMatch(/08-APR-2025/);
    });
  });
});

describe("cuando el crédito indica una zona y no un puerto", () => {
  /*
   * El artículo 22 (a) (iii) lo dice para el fletamento —el puerto de descarga puede mostrarse como
   * un rango de puertos o una zona geográfica— y en la práctica aparece en cualquier crédito de
   * graneles: «EUROPEAN MAIN PORTS», «ARAG RANGE», «ANY PORT IN SRI LANKA».
   *
   * El motor no sabe geografía y no puede saber si Rotterdam está en «EUROPEAN MAIN PORTS». Lo que
   * no puede decidir no lo dictamina: lo manda a verificar. Marcar discrepancia sobre un embarque
   * correcto es peor que pedir que alguien lo mire.
   */
  const conDestino = (enCredito: string, enDoc: string, charter = true) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, puertoDestino: enCredito },
      docs: [
        {
          tipo: "BL",
          campos: doc({
            puertoDestino: campo(enDoc),
            buque: campo("STELLA AUSTRAL"),
            ...(charter ? { charterParty: campo("SUBJECT TO CHARTER PARTY DATED 01-MAR-25") } : {}),
          }),
        },
      ],
      hoy: HOY,
    }).find((x) => x.id.includes("puertoDestino"));

  it("un puerto dentro de una zona no se marca como discrepancia: se manda a verificar", () => {
    const r = conDestino("EUROPEAN MAIN PORTS", "ROTTERDAM");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/zona|rango/i);
  });

  it.each([
    ["ARAG RANGE", "ANTWERP"],
    ["ANY PORT IN SRI LANKA", "GALLE"],
    ["US GULF PORTS", "HOUSTON"],
    ["COLOMBO/CHENNAI", "CHENNAI"],
  ])("«%s» con «%s» tampoco", (enCredito, enDoc) => {
    expect(conDestino(enCredito, enDoc)?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Las dos redacciones que la ICC ya resolvió, y que el motor marcaba como discrepancia.
   *
   * `\bANY\s+PORT\b` exigía las dos palabras pegadas, así que un `ANY` con el área en el medio no
   * contaba como zona — y «AIRPORT» no estaba en el vocabulario. El motor terminaba afirmando que
   * Amberes no está en el norte de Europa y que Amsterdam no es un aeropuerto europeo, cuando lo
   * que pasa es que no sabe geografía.
   *
   * En TA 796rev el banco emisor defendió su rechazo citando un sitio web que clasifica a Bélgica
   * como Europa occidental, y la ICC contestó que no le toca a un banco definir áreas geográficas:
   * la redacción vaga del crédito corre contra el ordenante, y el documento no es discrepante. En
   * TA 937, con «Any Europe Airport» y un air waybill que decía «Amsterdam», tampoco.
   */
  it.each([
    ["ANY NORTH EUROPEAN PORT", "ANTWERP", "TA 796rev"],
    ["ANY EUROPE AIRPORT", "AMSTERDAM", "TA 937"],
    ["ANY PANAMA AIRPORT", "PANAMA CIUDAD DE", "TA 937"],
    ["ANY SEAPORT IN EGYPT", "ALEXANDRIA", "TA 957rev"],
    /*
     * Y las dos del laudo DOCDEX 202, cuyo crédito dice «From Black Sea port or Azov Port».
     *
     * Ninguna de las dos formas entraba: no hay «ANY», ni plural, ni barra. El motor comparaba el
     * puerto real contra esa frase y rechazaba — y el panel dice que no corresponde, con un ejemplo que
     * vale guardado: *«This is similar to a case where a credit says, for example, "Mediterranean port"
     * and the B/L shows "Marseille" as the port of loading»*.
     *
     * Entran por dos lados independientes: un mar o un golfo calificando al puerto, y **dos puertos
     * unidos por «or»**, que es nombrar un rango por definición.
     */
    ["FROM BLACK SEA PORT OR AZOV PORT", "ODESSA", "DOCDEX 202"],
    ["BLACK SEA PORT", "ODESSA", "DOCDEX 202"],
    ["ARABIAN GULF PORT", "DUBAI", "DOCDEX 202"],
    ["MONTEVIDEO PORT OR NUEVA PALMIRA PORT", "NUEVA PALMIRA", "DOCDEX 202"],
  ])("«%s» con «%s» no es discrepancia (%s)", (enCredito, enDoc) => {
    expect(conDestino(enCredito, enDoc)?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y el hueco que queda declarado, del lado que importa saber: «MEDITERRANEAN PORT» a secas —el ejemplo
   * **hipotético** del panel, no sus hechos— sigue sin reconocerse como zona, porque distinguirlo
   * necesitaría una lista de mares y regiones y eso es lo que este repositorio decidió no mantener
   * cuando apareció el mismo problema con los países.
   *
   * El test afirma el estado actual para que el día que alguien lo arregle venga a leer el comentario, y
   * no para defenderlo: es un hueco del lado caro —el motor rechaza cuando no debería— y si aparece un
   * caso con esa redacción, se arregla acá y con el caso al lado.
   */
  it("«MEDITERRANEAN PORT» a secas todavía no se reconoce como zona, y es un hueco declarado", () => {
    expect(conDestino("MEDITERRANEAN PORT", "MARSEILLE")?.estado).toBe("DISCREPANCIA");
  });

  it("un aeropuerto concreto sigue siendo un aeropuerto concreto, no una zona", () => {
    /* Lo que marca la zona es `ANY`, no la palabra «airport»: sin este límite, cualquier crédito
       aéreo dejaría de dictaminar sobre la ruta y el artículo 23 (a) (iv) quedaría decorativo. */
    expect(conDestino("MONTEVIDEO AIRPORT", "SINGAPORE")?.estado).toBe("DISCREPANCIA");
  });

  it("y dos lugares distintos no coinciden por la palabra «port» que los dos llevan", () => {
    /*
     * Encontrado escribiendo el test de arriba, que pasaba por el motivo equivocado: «MONTEVIDEO
     * AIRPORT» contra «BUENOS AIRES AIRPORT» daba OK porque `coincideLugar` solo descarta las
     * palabras de tres letras o menos, y «PORT», «AIRPORT» y «TERMINAL» son más largas. Con eso
     * **cualquier** par de puertos escritos con su genérico coincidía, que es un falso negativo del
     * lado que paga de más: el documento de transporte podía ir a otro puerto y la regla salía OK.
     *
     * Es el mismo defecto que las once contrapartes del ERP que coincidían con las listas de
     * sanciones por la palabra «LLC»: una coincidencia apoyada en una palabra que está en todos los
     * nombres del rubro no dice nada.
     */
    expect(conDestino("MONTEVIDEO AIRPORT", "BUENOS AIRES AIRPORT")?.estado).toBe("DISCREPANCIA");
    expect(conDestino("MONTEVIDEO PORT", "SINGAPORE PORT")?.estado).toBe("DISCREPANCIA");
    expect(conDestino("SHANGHAI CONTAINER TERMINAL", "BUSAN CONTAINER TERMINAL")?.estado).toBe("DISCREPANCIA");
  });

  it("pero el mismo puerto escrito con y sin su genérico sigue coincidiendo", () => {
    /* Es la redacción del crédito real: «MONTEVIDEO PORT IN URUGUAY» contra «MONTEVIDEO, URUGUAY». */
    expect(conDestino("MONTEVIDEO PORT IN URUGUAY", "MONTEVIDEO, URUGUAY")?.estado).toBe("OK");
    expect(conDestino("COLOMBO PORT", "COLOMBO, SRI LANKA")?.estado).toBe("OK");
  });

  it("pero un puerto concreto contra otro puerto concreto sigue siendo discrepancia", () => {
    // El aflojamiento vale para las zonas. Si el crédito nombra un puerto, sigue mandando.
    expect(conDestino("COLOMBO,SRI LANKA", "MUMBAI, INDIA")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Y en el **destino** sigue estando bien, que es la asimetría del laudo DOCDEX 361.
   *
   * Un fletamento con rango de puertos de descarga es redacción normal: cuando el conocimiento se emite el
   * puerto de descarga puede estar sin decidir, y eso está medido en el caso del CPBL con rango. En la
   * **carga** no: la mercadería se cargó en un lugar definido y el papel lo sabe.
   */
  it("y si el documento repite la zona en el DESTINO, está bien sin más vueltas", () => {
    expect(conDestino("EUROPEAN MAIN PORTS", "EUROPEAN MAIN PORTS")?.estado).toBe("OK");
  });
});

/**
 * Repetir la zona no es nombrar un puerto de carga (laudo DOCDEX 361)
 *
 * La licencia de la zona corre en una sola dirección: el crédito puede nombrar un área y el documento tiene
 * que nombrar **el puerto real que está dentro**. Si el papel copia el área en el casillero del puerto de
 * carga no dice dónde cargó, y el motor le daba **OK** porque los dos textos coinciden — el acierto más
 * vacío que tenía esta familia.
 *
 * El panel rinde el párrafo G5 (g) de la ISBP 745 así: *«when a credit indicates a geographical area or
 * range of ports of loading, a charter party bill of lading is to indicate **the actual port or ports of
 * loading**, which are to be within that geographical area or range of ports»*, y agrega que *«the charter
 * party bill of lading need not indicate the geographical area»*.
 */
describe("repetir la zona no es nombrar un puerto de carga (laudo DOCDEX 361)", () => {
  const conCarga = (enElCredito: string, enElDocumento: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, puertoEmbarque: enElCredito },
      docs: [{ tipo: "BL", campos: doc({ puertoEmbarque: campo(enElDocumento) }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-20a-iii-puertoEmbarque");

  it.each(["ANY NORTH EUROPEAN PORT", "BLACK SEA PORT OR AZOV PORT", "EUROPEAN MAIN PORTS"])(
    "el documento que copia «%s» en el puerto de carga es discrepancia",
    (zona) => {
      const r = conCarga(zona, zona);
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("DOCDEX 361");
    },
  );

  /*
   * **Una barra en el casillero del documento no es una zona: es «puerto/país» (Opinión R 453).**
   *
   * La rama de arriba usaba la misma prueba para el crédito y para el papel, y esa prueba toma
   * cualquier barra entre dos palabras por una lista de alternativas. En un 44E tiene sentido
   * —«HAMBURG/ROTTERDAM»—; en el casillero de un conocimiento la barra es casi siempre «IZMIR/TURKEY»,
   * «QINGDAO/CHINA». Con el crédito y el papel de la Opinión R 453, que dicen los dos «Izmir/Turkey»,
   * el motor daba **DISCREPANCIA** con el texto «eso es la zona que nombra el crédito y no un puerto»:
   * rechazaba dos cadenas idénticas. El motor no sabe si Turquía es un país —no sabe geografía—, así
   * que no afirma ninguna de las dos lecturas: si el crédito también es ambiguo, va a verificar
   * diciéndolas; si el crédito nombra un puerto, compara como siempre.
   */
  it("«IZMIR/TURKEY» contra «IZMIR/TURKEY» no es discrepancia: va a verificar con las dos lecturas", () => {
    const r = conCarga("IZMIR/TURKEY", "IZMIR/TURKEY");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).not.toContain("eso es la zona");
    expect(r?.evidencia).toContain("barra");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bbarra\b|\bcrédito\b|\bpuerto\b/i);
  });

  it("y con el crédito nombrando un puerto, «QINGDAO/CHINA» en el papel cumple sin más", () => {
    expect(conCarga("QINGDAO, CHINA", "QINGDAO/CHINA")?.estado).toBe("OK");
    expect(conCarga("QINGDAO, CHINA", "SHANGHAI/CHINA")?.estado).toBe("DISCREPANCIA");
  });

  it("y el puerto real dentro de la zona sigue saliendo a verificar, no a rechazar", () => {
    const r = conCarga("ANY NORTH EUROPEAN PORT", "ANTWERP, BELGIUM");
    expect(r?.estado, "el motor no sabe geografía y no conviene que la sepa").toBe("ATENCION");
  });

  it("y un puerto contra un puerto no se toca", () => {
    expect(conCarga("MONTEVIDEO PORT IN URUGUAY", "MONTEVIDEO, URUGUAY")?.estado).toBe("OK");
    expect(conCarga("MONTEVIDEO, URUGUAY", "BUENOS AIRES, ARGENTINA")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * **Y el hueco que este laudo deja abierto, afirmado como está hoy para que quien lo arregle venga a
   * leer el motivo.**
   *
   * El 44E del laudo dice «Sumatra, Indonesia» y el conocimiento dice lo mismo, y la discrepancia **vale**:
   * *«No "Sumatra port" exists in Sumatra or Indonesia»*. El motor no lo puede ver por los dos lados —
   * «SUMATRA, INDONESIA» no tiene ninguna de las marcas de zona (ni «any», ni plural, ni «or», ni la
   * palabra «port»), así que no entra por la rama de arriba; y si el papel nombrara el puerto real de
   * Sumatra, el motor lo **rechazaría** por no coincidir, que es el falso positivo del lado caro.
   *
   * Las dos mitades necesitan lo mismo: saber si «Sumatra» es un puerto o una isla. Eso es geografía, y es
   * exactamente lo que este repositorio decidió no mantener cuando apareció el mismo problema con los
   * países y con «MEDITERRANEAN PORT» del laudo DOCDEX 202. El propio panel lo resuelve con conocimiento
   * externo —el mismo que la Opinión TA 796rev dice que un banco no tendría que necesitar—, y eso un panel
   * de la ICC puede hacerlo y un motor de reglas no.
   */
  it("y «Sumatra, Indonesia» no se reconoce como zona: el hueco queda afirmado", () => {
    expect(conCarga("SUMATRA, INDONESIA", "SUMATRA, INDONESIA")?.estado, "la discrepancia del laudo 361").toBe("OK");
    expect(conCarga("SUMATRA, INDONESIA", "BELAWAN")?.estado, "y el puerto real sale rechazado").toBe("DISCREPANCIA");
  });
});

describe("el contrato de fletamento, que el banco no examina (art. 22 b)", () => {
  const conExigencia = (exigidos: string[]) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: exigidos },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ buque: campo("STELLA AUSTRAL") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-22b");

  it("si el crédito lo pide, se dice que se presenta pero no se revisa", () => {
    /*
     * El artículo es terminante: el banco no examina los contratos de fletamento, aunque las
     * condiciones del crédito exijan presentarlos. Decirlo ahorra el trabajo de revisar cien
     * páginas que no cambian el resultado, y evita que alguien invoque una discrepancia sobre algo
     * que no se examina.
     */
    const r = conExigencia(["CHARTER PARTY CONTRACT", "COMMERCIAL INVOICE IN 03 FOLD"]);
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/no se examina|no examina/i);
  });

  it("y si no lo pide, no se dice nada: una regla de más es ruido", () => {
    expect(conExigencia(["COMMERCIAL INVOICE IN 03 FOLD"])).toBeUndefined();
  });
});

describe("quién emite y quién embarca, que no son la misma pregunta (arts. 18 a i y 14 k)", () => {
  /*
   * El motor las mezclaba en un solo aviso que terminaba diciendo «si la LC no admite documentos de
   * terceros, es discrepancia». Para el embarcador eso es falso: el artículo 14 (k) dice que el
   * shipper indicado en cualquier documento no necesita ser el beneficiario, sin condición alguna.
   * Lo que sí tiene que emitir el beneficiario es la factura (18 a i).
   */
  const conBeneficiario = (ctx: Partial<ContextoCredito>, docs: DocAnalizado[]) =>
    reglasUCP({ lc: LC, credito: { ...CTX, beneficiario: "CEREALSUR S.A", ...ctx }, docs, hoy: HOY });

  it("18 a i: una factura emitida por alguien que no es el beneficiario es discrepancia", () => {
    const r = conBeneficiario({}, [{ tipo: "FACTURA", campos: doc({ exportador: campo("MOLSUR S.A.") }) }]);
    const x = r.find((y) => y.id === "ucp-18a-i");
    expect(x?.estado).toBe("DISCREPANCIA");
    expect(x?.fuente).toContain("18a-i");
  });

  it("y emitida por el beneficiario, pasa", () => {
    const r = conBeneficiario({}, [{ tipo: "FACTURA", campos: doc({ exportador: campo("CEREALSUR S.A") }) }]);
    expect(r.find((y) => y.id === "ucp-18a-i")?.estado).toBe("OK");
  });

  it("14 k: el shipper del conocimiento NO tiene que ser el beneficiario, y eso no es discrepancia", () => {
    /*
     * Es el caso del expediente: la factura la emite Cerealsur, que es el beneficiario, y embarca
     * Molsur, que es el productor. El motor lo marcaba como «puede ser discrepancia» y el artículo
     * dice que no lo es.
     */
    const r = conBeneficiario({}, [
      { tipo: "FACTURA", campos: doc({ exportador: campo("CEREALSUR S.A") }) },
      { tipo: "BL", campos: doc({ exportador: campo("MOLSUR S.A."), buque: campo("STELLA AUSTRAL") }) },
    ]);
    const x = r.find((y) => y.id === "ucp-14k");
    expect(x?.estado).toBe("OK");
    expect(x?.regla).toMatch(/no tiene que ser el beneficiario/i);
    expect(x?.evidencia).toMatch(/admite que no coincidan/i);
    expect(r.filter((y) => y.estado === "DISCREPANCIA" && /shipper|embarcador/i.test(y.regla))).toHaveLength(0);
  });

  /*
   * **Y la otra mitad del artículo, que la Opinión R 531 / TA 526 dice en una línea.**
   *
   * *«Sub-Article 31(iii) allows for the consignor (shipper) to be a party other than the beneficiary
   * of the credit. There is no discrepancy **unless the credit specifies that the consignor (shipper)
   * must be the named beneficiary**»*. O sea que el 14 (k) es una regla **por omisión** y el crédito
   * la puede desplazar — y mientras la regla salía siempre en OK, un crédito que lo exigiera quedaba
   * sin examinar: un falso **negativo**.
   *
   * Y no es hipotético: el 46A de la Opinión R 775 pide el CMR «SHOWING EXPEDITOR AS BENEFICIARY», y
   * ese caso ya estaba en el banco de pruebas.
   */
  const EXIGE = ["CMR SHOWING EXPEDITOR AS BENEFICIARY", "FULL SET OF B/L SHOWING BENEFICIARY AS SHIPPER"];

  it.each(EXIGE)("si el crédito lo exige («%s»), el embarcador distinto es discrepancia", (linea) => {
    const r = reglasUCP({
      lc: { ...LC, documentosExigidos: [linea] },
      credito: { ...CTX, beneficiario: "CEREALSUR S.A" },
      docs: [{ tipo: "BL", campos: doc({ exportador: campo("MOLSUR S.A."), buque: campo("STELLA AUSTRAL") }) }],
      hoy: HOY,
    });
    const x = r.find((y) => y.id === "ucp-14k");
    expect(x?.estado).toBe("DISCREPANCIA");
    expect(x?.fuente).toContain("R 531");
    expect(x?.evidencia).toMatch(/salvo que el crédito lo pida, y lo pide/i);
  });

  /*
   * Los dos frenos, y el segundo es el que vuelve seguro un cambio que **agrega** discrepancias.
   *
   * El primero: con la exigencia escrita y el embarcador que **es** el beneficiario, no se emite nada
   * —`coincideLugar` ya los da por iguales—. El segundo: una línea del 46A que nombre al beneficiario
   * **sin nombrar el rol del embarcador** no activa nada, porque no es esta exigencia.
   */
  it("con la exigencia escrita y el beneficiario embarcando, no hay hallazgo", () => {
    const r = reglasUCP({
      lc: { ...LC, documentosExigidos: [EXIGE[0]] },
      credito: { ...CTX, beneficiario: "CEREALSUR S.A" },
      docs: [{ tipo: "BL", campos: doc({ exportador: campo("CEREALSUR S.A"), buque: campo("STELLA AUSTRAL") }) }],
      hoy: HOY,
    });
    expect(r.find((y) => y.id === "ucp-14k")).toBeUndefined();
  });

  it.each([
    "FULL SET OF ORIGINAL BILLS OF LADING CONSIGNED TO APPLICANT",
    "B/L ISSUED TO THE ORDER OF THE BENEFICIARY AND BLANK ENDORSED",
  ])("y «%s» no activa la exigencia, porque no nombra el rol del embarcador", (linea) => {
    const r = reglasUCP({
      lc: { ...LC, documentosExigidos: [linea] },
      credito: { ...CTX, beneficiario: "CEREALSUR S.A" },
      docs: [{ tipo: "BL", campos: doc({ exportador: campo("MOLSUR S.A."), buque: campo("STELLA AUSTRAL") }) }],
      hoy: HOY,
    });
    expect(r.find((y) => y.id === "ucp-14k")?.estado).toBe("OK");
  });

  it("si no hay beneficiario cargado, no se inventa el veredicto", () => {
    // El contexto del caso de referencia sí lo trae, así que acá se lo saca a propósito: lo que se prueba es
    // qué hace el motor cuando el crédito llegó sin el campo 59 legible.
    const r = reglasUCP({
      lc: LC,
      credito: { ...CTX, beneficiario: null },
      docs: [{ tipo: "FACTURA", campos: doc({ exportador: campo("CUALQUIERA") }) }],
      hoy: HOY,
    });
    expect(r.find((y) => y.id === "ucp-18a-i")?.estado).toBe("ATENCION");
  });
});

describe("la cantidad en bultos (UCP 600 art. 30 b)", () => {
  /*
   * La condición del inciso es que el crédito exprese LA CANTIDAD en bultos o unidades, no que
   * mencione el embalaje. «57 MTS OF FISH MEAL PACKED IN BAGS OF 50 KG» expresa la cantidad en
   * toneladas: el ±5 % corre. El motor miraba si aparecía la palabra «bags» en cualquier parte del
   * 45A y anunciaba lo contrario.
   */
  const con45A = (mercaderia: string) =>
    reglasUCP({
      lc: { ...LC, tolerancia: null },
      credito: { ...CTX, mercaderia },
      docs: [],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b");

  it("la cantidad en toneladas admite el 5 %, aunque el crédito diga cómo va embalada", () => {
    const r = con45A("57 MTS OF FISH MEAL 54PCT MIN PACKED IN BAGS OF 50 KG");
    expect(r?.regla).toMatch(/admite ±5|±5 %/);
    expect(r?.regla).not.toMatch(/en bultos/i);
  });

  it("pero si la cantidad va en bultos, no corre", () => {
    expect(con45A("1360 BAGS OF FISH MEAL")?.regla).toMatch(/en bultos/i);
  });

  it("y con la mercadería del caso de referencia, corre el 5 %", () => {
    expect(con45A("57 MTS OF FISH MEAL 54PCT MIN (FOR ANIMAL FEED USE)")?.regla).toMatch(/±5/);
  });
});

describe("el documento de seguro (UCP 600 art. 28), lo que el artículo sí dice", () => {
  const seguro = (over: Partial<Record<keyof CamposDoc, { valor: string; confianza: number }>> = {}) => ({
    campos: doc({
      tipoSeguro: campo("INSURANCE POLICY"),
      emisorSeguro: campo("SURA SEGUROS S.A."),
      montoAsegurado: campo("56.388,20"),
      monedaAsegurada: campo("USD"),
      fechaSeguro: campo("07-APR-2025"),
      coberturaDesde: campo("MONTEVIDEO"),
      coberturaHasta: campo("COLOMBO"),
      ...over,
    }),
  });
  const conSeguro = (
    segOver: Parameters<typeof seguro>[0] = {},
    docs: DocAnalizado[] = [],
    lcOver: Partial<LcInfo> = {},
    ctxOver: Partial<ContextoCredito> = {},
  ) =>
    reglasUCP({
      lc: { ...LC, ...lcOver },
      credito: { ...CTX, ...ctxOver },
      docs,
      seguro: seguro(segOver),
      hoy: HOY,
    });

  /*
   * **El 14 (e) sobre el seguro, que es la Opinión R 363.**
   *
   * El casillero de mercadería del seguro se cargaba y no lo leía ninguna regla: el cotejo de la
   * descripción corría sobre los documentos de la matriz y el seguro entra por otra puerta. El crédito
   * de la Opinión decía «Iron ore concentrate» y la póliza «Koolyanobbing Lump Iron Ore»: *«would be
   * grounds for refusal»*, *«unless so additionally described in the invoice»*.
   */
  describe("la descripción de la mercadería en el seguro (14 e, Opinión R 363)", () => {
    const CONCENTRADO = { mercaderia: "50000 MTS OF IRON ORE CONCENTRATE", mercaderiaCompleta: "" };
    const en = (enSeguro: string, enFactura = "IRON ORE CONCENTRATE") =>
      conSeguro(
        { mercaderia: campo(enSeguro) },
        [{ tipo: "FACTURA", campos: doc({ mercaderia: campo(enFactura) }) }],
        {},
        CONCENTRADO,
      ).find((r) => r.id === "ucp-14e-SEGURO");

    it("«Koolyanobbing Lump Iron Ore» contra «Iron ore concentrate» va a verificar nombrando la Opinión", () => {
      const r = en("KOOLYANOBBING LUMP IRON ORE");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("R 363");
      expect(r?.evidencia).toContain("KOOLYANOBBING LUMP IRON ORE");
    });

    it("los términos generales cumplen: «Iron ore» no contradice nada", () => {
      expect(en("IRON ORE")?.estado).toBe("OK");
    });

    it("y la misma descripción del crédito, también", () => {
      expect(en("IRON ORE CONCENTRATE")?.estado).toBe("OK");
    });

    it("la salvedad: si la factura la describe con esas palabras, cumple", () => {
      const r = en("KOOLYANOBBING LUMP IRON ORE", "IRON ORE CONCENTRATE, KOOLYANOBBING LUMP");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("salvedad");
    });

    it("nunca rechaza: un banco no tiene que saber si «lump» contradice a «concentrate»", () => {
      expect(en("KOOLYANOBBING LUMP IRON ORE")?.estado).not.toBe("DISCREPANCIA");
      expect(en("COPPER CATHODES")?.estado).toBe("ATENCION");
    });

    it("sin descripción leída en el seguro no se emite nada", () => {
      expect(conSeguro({}, [], {}, CONCENTRADO).find((r) => r.id === "ucp-14e-SEGURO")).toBeUndefined();
    });

    it("y las dos evidencias se traducen enteras", () => {
      for (const r of [
        en("KOOLYANOBBING LUMP IRON ORE"),
        en("KOOLYANOBBING LUMP IRON ORE", "KOOLYANOBBING LUMP IRON ORE"),
      ]) {
        const t = textoEnIngles(`${r?.regla} · ${r?.evidencia}`);
        expect(t).not.toMatch(/[áéíóúñ¿¡]|\bque no es\b|\bla factura\b|\bcrédito\b|\bseguro\b/i);
        expect(t).toContain("R 363");
      }
    });
  });

  it("28 f ii: sin el total de la factura no se cae al monto del crédito, se manda a verificar", () => {
    /*
     * El artículo nombra tres bases y ninguna es el monto del crédito: el valor CIF/CIP, y si no se
     * puede determinar, el importe girado o el valor bruto de la factura, el mayor. Con el monto del
     * crédito como base, cualquier embarque parcial cuyo total de factura no se lea sale con
     * discrepancia de seguro por un importe que nadie exige.
     */
    const r = conSeguro({ montoAsegurado: campo("30.000") }, [
      { tipo: "FACTURA", campos: doc({ montoTotal: campo("") }) },
    ]).find((x) => x.id === "ucp-28f-ii");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  it("28 f ii: si el crédito fija un porcentaje, ese es el mínimo, no el 110 %", () => {
    // «A requirement in the credit for insurance coverage to be for a percentage … is deemed to be
    // the minimum amount of coverage required.» Un seguro que cumple lo que el crédito pidió no
    // puede rechazarse por no llegar a un 110 % que el crédito no exigió.
    const r = conSeguro(
      { montoAsegurado: campo("51.262,00") },
      [{ tipo: "FACTURA", campos: doc({ montoTotal: campo("51.262,00") }) }],
      {
        documentosExigidos: ["INSURANCE POLICY OR CERTIFICATE FOR 100 PCT OF INVOICE VALUE"],
      },
    ).find((x) => x.id === "ucp-28f-ii");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/100/);
  });

  it("28 e: la fecha de embarque sale del documento de transporte, no de la factura", () => {
    const r = conSeguro({ fechaSeguro: campo("07-APR-2025") }, [
      { tipo: "FACTURA", campos: doc({ fechaEmbarque: campo("05-APR-2025") }) },
      { tipo: "BL", campos: doc({ onBoard: campo("SHIPPED ON BOARD 08-APR-2025"), buque: campo("STELLA AUSTRAL") }) },
    ]).find((x) => x.id === "ucp-28e");
    expect(r?.estado).toBe("OK");
  });

  it("28 e: un seguro posterior al embarque con cobertura efectiva anterior no es discrepancia", () => {
    // La excepción del inciso, que es el caso corriente de los certificados bajo póliza flotante.
    const r = conSeguro(
      {
        fechaSeguro: campo("15-APR-2025"),
        coberturaDesde: campo("COVER EFFECTIVE FROM 01-APR-2025 WAREHOUSE MONTEVIDEO"),
      },
      [{ tipo: "BL", campos: doc({ onBoard: campo("SHIPPED ON BOARD 08-APR-2025") }) }],
    ).find((x) => x.id === "ucp-28e");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  it("28 f iii: con el destino expresado como zona, no se dictamina", () => {
    const r = conSeguro({ coberturaHasta: campo("COLOMBO") }, [], {}, { puertoDestino: "ANY PORT IN SRI LANKA" }).find(
      (x) => x.id === "ucp-28f-iii",
    );
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  it("28 f iii: si el campo trae una cláusula y no un lugar, no se compara como lugar", () => {
    /*
     * El campo de cobertura espera un lugar, y el documento puede traer otra cosa: «COVER EFFECTIVE
     * FROM 01-APR-2025». Compararla como lugar contra el puerto del crédito da discrepancia por un
     * texto que ni siquiera nombra una plaza.
     */
    const r = conSeguro({ coberturaDesde: campo("COVER EFFECTIVE FROM 01-APR-2025") }).find(
      (x) => x.id === "ucp-28f-iii",
    );
    expect(r?.estado).toBe("ATENCION");
  });

  it("28 f iii: una cobertura más amplia que la pedida tampoco", () => {
    // «at least between … and …»: almacén a almacén cubre de más, no de menos.
    const r = conSeguro({
      coberturaDesde: campo("WAREHOUSE MONTEVIDEO"),
      coberturaHasta: campo("WAREHOUSE COLOMBO"),
    }).find((x) => x.id === "ucp-28f-iii");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * **El seguro que arranca en el puerto cuando el multimodal recibe la carga antes (Opinión R 679).**
   *
   * Crédito con toma a cargo en «USA», multimodal con recepción en Piscataway, NJ y puerto de carga New
   * York, y una póliza que cubre de New York a Sovetskaya Gavan: *«An insurance document providing
   * coverage from New York to Sovetskaya Gavan is not acceptable.»* Contra el crédito solo, «New York
   * USA» está dentro de «USA» y el 28 (f) (iii) daba OK: el tramo sin cubrir solo se ve cruzando el
   * seguro con el documento de transporte.
   */
  describe("la cobertura arranca donde el multimodal recibe la carga (Opinión R 679)", () => {
    const multimodal = (over: Partial<Record<keyof CamposDoc, { valor: string; confianza: number }>> = {}) => ({
      tipo: "BL" as const,
      campos: doc({
        tipoTransporte: campo("MULTIMODAL"),
        lugarRecepcion: campo("PISCATAWAY, NJ"),
        puertoEmbarque: campo("NEW YORK USA"),
        puertoDestino: campo("SOVETSKAYA GAVAN, RUSSIA"),
        ...over,
      }),
    });
    const R679 = { puertoEmbarque: "USA", puertoDestino: "SOVETSKAYA GAVAN, RUSSIA" };
    const cruce = (desde: string, transporte: DocAnalizado = multimodal(), ctxOver: Partial<ContextoCredito> = R679) =>
      conSeguro(
        { coberturaDesde: campo(desde), coberturaHasta: campo("SOVETSKAYA GAVAN") },
        [transporte],
        {},
        ctxOver,
      ).find((x) => x.id === "ucp-28f-iii-recepcion");

    it("desde el puerto de carga, con la recepción en otro lugar: discrepancia", () => {
      const r = cruce("NEW YORK USA");
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toMatch(/PISCATAWAY/);
      expect(r?.evidencia).toMatch(/NEW YORK/);
      expect(r?.evidencia).toMatch(/R 679/);
    });

    it("desde el lugar de recepción: cumple", () => {
      expect(cruce("WAREHOUSE PISCATAWAY NJ")?.estado).toBe("OK");
    });

    it("si el crédito nombra ese puerto como lugar de embarque, no rechaza: lo manda a verificar", () => {
      // 28 (f) (iii): «as stated in the credit». El crédito de R 679 decía «USA», no el puerto.
      expect(cruce("NEW YORK USA", multimodal(), { ...R679, puertoEmbarque: "NEW YORK" })?.estado).toBe("ATENCION");
    });

    it("si el crédito nombra el lugar de recepción, la discrepancia ya la da el 28 (f) (iii) y no se duplica", () => {
      const reglas = conSeguro(
        { coberturaDesde: campo("NEW YORK USA"), coberturaHasta: campo("SOVETSKAYA GAVAN") },
        [multimodal()],
        {},
        { ...R679, puertoEmbarque: "PISCATAWAY, NJ" },
      );
      expect(reglas.find((x) => x.id === "ucp-28f-iii")?.estado).toBe("DISCREPANCIA");
      expect(reglas.find((x) => x.id === "ucp-28f-iii-recepcion")).toBeUndefined();
    });

    it("sobre un marítimo puerto a puerto no corre: el crédito pidió embarque desde el puerto", () => {
      expect(cruce("NEW YORK USA", multimodal({ tipoTransporte: campo("MARITIMO") }))).toBeUndefined();
    });

    it("con la recepción y el puerto en el mismo lugar no hay tramo previo", () => {
      expect(cruce("NEW YORK USA", multimodal({ lugarRecepcion: campo("NEW YORK CY") }))).toBeUndefined();
    });

    it("sin la casilla de recepción leída, o en blanco, no emite nada", () => {
      expect(cruce("NEW YORK USA", multimodal({ lugarRecepcion: undefined }))).toBeUndefined();
      expect(cruce("NEW YORK USA", multimodal({ lugarRecepcion: campo("N/A") }))).toBeUndefined();
    });

    it("si la cobertura arranca en un tercer lugar, calla: no sabe geografía", () => {
      expect(cruce("NEW JERSEY")).toBeUndefined();
    });

    it("si el campo trae una cláusula con fecha y no un lugar, calla", () => {
      expect(cruce("COVER EFFECTIVE FROM 01-APR-2025 NEW YORK USA")).toBeUndefined();
    });

    it("los tres estados salen enteros en inglés", () => {
      const tres = [
        cruce("NEW YORK USA"),
        cruce("WAREHOUSE PISCATAWAY NJ"),
        cruce("NEW YORK USA", multimodal(), { ...R679, puertoEmbarque: "NEW YORK" }),
      ];
      expect(tres.map((r) => r?.estado)).toEqual(["DISCREPANCIA", "OK", "ATENCION"]);
      for (const r of tres) {
        for (const texto of [r?.regla ?? "", r?.evidencia ?? ""]) {
          const en = textoEnIngles(texto);
          expect(en, texto).not.toBe(texto);
          expect(quedaEspanol(en), en).toBeNull();
        }
      }
      expect(textoEnIngles(tres[0]?.evidencia ?? "")).toMatch(
        /^the insurance covers from "NEW YORK USA", which is the port of loading.*\(ICC Opinion R 679\)$/,
      );
    });
  });
});

describe("si las UCP 600 se aplican a este crédito (UCP 600 art. 1)", () => {
  /*
   * El primer artículo es el que habilita a todos los demás: las reglas «se aplican a cualquier
   * crédito documentario cuando el texto del crédito indica expresamente que está sujeto a ellas».
   * El motor extraía el campo 40E y no lo miraba, así que examinaba con las UCP 600 un crédito que
   * podía no estar sujeto a ellas —o estarlo a una versión anterior— sin decir una palabra.
   *
   * Y la segunda mitad: son vinculantes «salvo que el crédito las modifique o excluya
   * expresamente». Un crédito que excluye un sub-artículo se examina hoy como si no lo excluyera.
   */
  const conReglas = (reglas: string | null, condiciones: string[] = []) =>
    reglasUCP({
      lc: { ...LC, condicionesAdicionales: condiciones },
      credito: { ...CTX, reglasAplicables: reglas },
      docs: [],
      hoy: HOY,
    });

  it("con «UCP LATEST VERSION» no se dice nada: es lo normal", () => {
    expect(conReglas("UCP LATEST VERSION").find((x) => x.id === "ucp-1")).toBeUndefined();
  });

  it("sin mención a las UCP, se avisa que el examen puede no corresponder", () => {
    const r = conReglas(null).find((x) => x.id === "ucp-1");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/no dice|expresamente/i);
  });

  it("y con una versión anterior, también: este motor examina con las 600", () => {
    const r = conReglas("UCP 500").find((x) => x.id === "ucp-1");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/500/);
  });

  it("si el crédito excluye un sub-artículo, se dice que el examen no lo contempla", () => {
    // El propio motor ya menciona esta posibilidad en la regla del transbordo, sin implementarla.
    const r = conReglas("UCP LATEST VERSION", ["SUB-ARTICLE 20(C) OF UCP 600 IS EXPRESSLY EXCLUDED"]).find(
      (x) => x.id === "ucp-1-exclusion",
    );
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/20/);
  });

  it("y si no excluye nada, no se inventa el aviso", () => {
    expect(
      conReglas("UCP LATEST VERSION", ["ALL DOCUMENTS IN ENGLISH"]).find((x) => x.id === "ucp-1-exclusion"),
    ).toBeUndefined();
  });
});

describe("una proforma no es una factura comercial (ISBP 821 C1)", () => {
  /*
   * El motor tenía la regla escrita, exportada y probada —`esFacturaComercial`— y nadie la
   * llamaba: código muerto en el examen. Apareció en un backtest contra los tipos de documento
   * reales del ERP, donde «Proforma invoice» se clasificaba como factura comercial.
   *
   * Importa más desde que se desestima lo no exigido (14 g): si la proforma cuenta como la factura,
   * el crédito queda dado por cumplido con un documento que no lo cumple.
   */
  const conFactura = (titulo: string) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [{ tipo: "FACTURA", campos: doc({ tipoDocumento: campo(titulo), exportador: campo("CEREALSUR S.A") }) }],
      hoy: HOY,
    }).find((x) => x.id === "isbp-c1");

  it("una factura titulada proforma no satisface la exigencia", () => {
    const r = conFactura("PROFORMA INVOICE");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.fuente).toMatch(/C1/);
  });

  it("una provisional tampoco", () => {
    expect(conFactura("PROVISIONAL INVOICE")?.estado).toBe("DISCREPANCIA");
  });

  it("una factura comercial pasa", () => {
    expect(conFactura("COMMERCIAL INVOICE")?.estado).toBe("OK");
  });

  it("y si no se leyó cómo se titula, se verifica a mano", () => {
    expect(conFactura("")?.estado).toBe("ATENCION");
  });
});

describe("la descripción de la factura cuando el crédito lista mercaderías (art. 18 c)", () => {
  /*
   * Salió de cruzar 57 pares reales del ERP: la descripción de una operación contra la factura de
   * otra. El motor marcó 49 y dejó pasar 8, todas por lo mismo — compartían «WAGYU» y «BEEF», que
   * en un crédito de carne no distinguen nada. Dos palabras del rubro alcanzaban para dar por buena
   * una factura que describe un corte que el crédito no pidió.
   *
   * Cuando el 45A enumera —y en carne enumera siempre, son decenas de cortes— lo que corresponde es
   * mirar si la factura cae en alguno de los ítems, no si comparte palabras con la lista entera.
   */
  const ctxCon = (mercaderia: string) => ({ ...CTX, mercaderia });
  const conFactura = (mercaderiaCredito: string, enLaFactura: string) =>
    reglasUCP({
      lc: LC,
      credito: ctxCon(mercaderiaCredito),
      docs: [{ tipo: "FACTURA", campos: doc({ mercaderia: campo(enLaFactura) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18c");

  const LISTA_REAL =
    "WAGYU SHOULDER CLOD - BMS 4-5, WAGYU CHUCK ROLL - BMS 4-5, WAGYU KNUCKLE - BMS 4-5, WAGYU NECK - BMS 6-7";

  it("un corte que está en la lista, pasa", () => {
    expect(conFactura(LISTA_REAL, "WAGYU KNUCKLE - BMS 4-5")?.estado).toBe("OK");
  });

  it("y uno que no está, se manda a verificar aunque comparta «wagyu»", () => {
    expect(conFactura(LISTA_REAL, "OUTSIDE SKIRT WAGYU BMS 4-5")?.estado).toBe("ATENCION");
  });

  it.each([
    ["BEEF SILVERSIDE FLAT WAGYU BMS 6-7", "BIFE ANCHO WAGYU (BMS 6-7), BIFE ANGOSTO WAGYU (BMS 6-7)"],
    ["BEEF OYSTER BLADE WAGYU BMS 6-7", "BEEF TENDERLOIN WAGYU BMS 4-5, BEEF RIBEYE WAGYU BMS 4-5"],
    ["FROZEN BONELESS BEEF HEEL MUSCLE", "BEEF CHUCK, BEEF CHUCK RIB MEAT, BEEF RIB PLATE"],
  ])("«%s» no está en «%s»", (factura, credito) => {
    expect(conFactura(credito, factura)?.estado).toBe("ATENCION");
  });

  it("si el crédito no enumera, sigue bastando el parecido", () => {
    // El crédito del caso de referencia describe una sola mercadería, sin lista.
    expect(conFactura("57 MTS OF FISH MEAL 54PCT MIN", "FISH MEAL 54PCT MIN (FOR ANIMAL FEED USE)")?.estado).toBe("OK");
  });
});

describe("los nombres cortos, que el motor hacía desaparecer", () => {
  /*
   * `coincideLugar` se queda con las palabras de más de tres letras —para que «S.A.» o «de» no
   * hagan coincidir a nadie— y si no sobrevive ninguna devuelve false. Con eso, un ordenante
   * llamado IBM, DHL, ABB o SMC escrito idéntico en el crédito y en la factura daba DISCREPANCIA, y
   * un puerto como GOA o RIO también.
   *
   * Es el falso positivo más barato de disparar del motor: no hace falta ningún error en los
   * documentos, solo que alguien se llame con tres letras. Y toca siete reglas: 18 a i, 18 a ii,
   * 19 a iii, 20 a iii, 23 a iv, 24 a iii y 28 f iii.
   */
  const conOrdenante = (nombre: string, enFactura: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, aplicante: nombre },
      docs: [{ tipo: "FACTURA", campos: doc({ importador: campo(enFactura) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18a-ii");

  it.each(["IBM", "DHL", "ABB", "SMC", "BBC"])("«%s» a nombre de sí mismo no es discrepancia", (nombre) => {
    expect(conOrdenante(nombre, nombre)?.estado).toBe("OK");
  });

  it("y dos nombres cortos distintos siguen siendo distintos", () => {
    expect(conOrdenante("IBM", "DHL")?.estado).toBe("DISCREPANCIA");
  });

  it("un nombre corto dentro de uno largo también coincide", () => {
    expect(conOrdenante("IBM", "IBM WORLD TRADE CORPORATION")?.estado).toBe("OK");
  });

  it("y los nombres largos siguen comparándose como antes", () => {
    expect(conOrdenante("ORIENT FEED (PVT) LTD", "ORIENT FEED PVT LTD")?.estado).toBe("OK");
    expect(conOrdenante("ORIENT FEED (PVT) LTD", "OTRA EMPRESA CUALQUIERA")?.estado).toBe("DISCREPANCIA");
  });
});

describe("el documento limpio del artículo 27", () => {
  /*
   * El artículo 27 define el documento limpio por lo que NO tiene: ninguna cláusula que declare
   * defectuosa la mercadería o el embalaje. Cuando el campo viene con una forma de decir «no hay»
   * —«N/A», «NIL», «NONE», un guion— eso es un documento limpio, y el motor lo marcaba discrepante
   * porque solo reconocía cuatro palabras.
   *
   * La dirección del error importa: marcaba discrepancia sobre un conocimiento impecable.
   */
  const conClausula = (texto: string) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ clausulaDefecto: campo(texto), buque: campo("STELLA AUSTRAL") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-27");

  it.each(["N/A", "NIL", "NONE", "NOT APPLICABLE", "—", "-", "NO", "SIN OBSERVACIONES"])(
    "«%s» quiere decir que no hay cláusula",
    (texto) => {
      expect(conClausula(texto)?.estado).not.toBe("DISCREPANCIA");
    },
  );

  it("y «CLEAN ON BOARD» sigue pasando", () => {
    expect(conClausula("CLEAN ON BOARD")?.estado).toBe("OK");
  });

  it("pero una cláusula de verdad sigue siendo discrepancia", () => {
    expect(conClausula("BAGS TORN AND STAINED")?.estado).toBe("DISCREPANCIA");
    expect(conClausula("3 CARTONS WET")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * «Expresamente» es la palabra del artículo, y la regla la ignoraba.
   *
   * El 27 pide una cláusula que **declare expresamente** defectuosa la mercadería o su embalaje. La
   * regla trataba cualquier texto que no fuera un «no hay nada» como una declaración de defecto, así
   * que daba DISCREPANCIA sobre texto que no declara nada.
   *
   * La Opinión TA 941rev es ese caso: un conocimiento que decía «Cargo Conditions As Per Survey
   * Report issued by [surveyor]», con el informe no exigido por el crédito. El banco emisor rechazó
   * porque sin ese informe no podía determinar si el conocimiento estaba limpio, y la ICC contestó
   * que «There was no wording on the bill of lading which suggested any defective condition of the
   * goods or their packaging» — y que un documento no exigido se desestima, así que «this would have
   * remained the case even if the survey report had been presented».
   *
   * Es el mismo error que la cláusula «the Carrier may carry the goods on deck» del primer
   * expediente real: una condición general del transportista leída como una declaración sobre este
   * embarque.
   */
  it.each([
    "CARGO CONDITIONS AS PER SURVEY REPORT ISSUED BY SGS",
    "SHIPPER'S LOAD, STOW AND COUNT",
    "SAID TO CONTAIN",
    "THE CARRIER MAY CARRY THE GOODS ON DECK",
  ])("«%s» no declara un defecto, así que no se dictamina", (texto) => {
    const r = conClausula(texto);
    expect(r?.estado, "declarar discrepancia acá es rechazar un conocimiento impecable").not.toBe("DISCREPANCIA");
    /* Y tampoco OK: el motor no puede afirmar que no haya defecto, solo que no lo encontró. */
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/no declara expresamente/);
  });

  it("y la declaración de defecto se reconoce aunque venga como observación del buque", () => {
    /* El positivo verdadero del que salió la lista: óxido declarado sobre toda la carga. */
    expect(conClausula("SHIP'S REMARK: ALL CARGO ATMOSPHERIC RUSTY")?.estado).toBe("DISCREPANCIA");
    expect(conClausula("INSUFFICIENT PACKING")?.estado).toBe("DISCREPANCIA");
    expect(conClausula("2 BAGS SHORT")?.estado).toBe("DISCREPANCIA");
  });
});

describe("la cantidad de la factura contra la que pide el crédito (art. 30)", () => {
  /*
   * No existía la regla, y es un falso negativo de los que cuestan: el crédito real pide «57 MTS»
   * con 10 % de tolerancia (51,3 a 62,7) y una factura por 48 MT —un 16 % corto— pasaba en
   * silencio. El único cotejo de cantidad que había era **entre documentos**: si la factura, el
   * packing y el conocimiento decían todos 48, no había nada que marcar.
   *
   * La tolerancia sale del crédito cuando la declara (39A) y del artículo 30 (b) cuando no, que da
   * 5 % — y ese 5 % no corre cuando la cantidad está expresada en bultos o unidades, porque el
   * artículo lo limita a peso y volumen.
   */
  const conCantidad = (cantidad: string, unidad = "MT", lcOver: Partial<typeof LC> = {}) =>
    reglasUCP({
      lc: { ...LC, ...lcOver },
      credito: { ...CTX, mercaderia: "57 MTS OF FISH MEAL 54PCT MIN (FOR ANIMAL FEED USE)" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: campo(unidad) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");

  it("dentro de la tolerancia del crédito, cumple", () => {
    expect(conCantidad("57")?.estado).toBe("OK");
    expect(conCantidad("52")?.estado).toBe("OK");
    expect(conCantidad("62")?.estado).toBe("OK");
  });

  /*
   * ── Cambio de criterio (8-oct): el giro CORTO bajo 43P ALLOWED es ATENCION, no DISCREPANCIA ──
   *
   * Con embarques parciales permitidos, presentar por menos cantidad que el total del crédito es
   * un giro parcial y el banco no lo rechaza: llamarlo discrepancia era inventar un rechazo. El
   * caso que lo destapó es real — 223,27 MT contra un crédito de 500 con 43P ALLOWED, primer
   * embarque de un contrato, aceptado por el banco.
   *
   * Tampoco pasa a OK: el motor no distingue «embarqué el 45 % a propósito» de «cargué mal la
   * cantidad». Queda dicho y lo mira una persona.
   *
   * El EXCESO sigue siendo discrepancia con o sin parciales, y el corto vuelve a serlo cuando el
   * crédito los prohíbe. El crédito de referencia de estos tests tiene 43P ALLOWED, y por eso
   * varios de abajo cambiaron de veredicto.
   */
  it("un embarque corto fuera de tolerancia queda en atención: el 43P admite parciales", () => {
    const r = conCantidad("48");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/48/);
    expect(r?.evidencia).toMatch(/57/);
  });

  it("y uno excedido también", () => {
    expect(conCantidad("70")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Los tres de abajo son indulgencias del artículo 30: el motor dejaba pasar cantidades que el
   * crédito no autoriza. Para un banco eso es peor que una discrepancia de más — la discrepancia
   * la discute el exportador, el pase libre lo paga el banco y nadie lo ve.
   */
  it("«about» en la fecha de embarque NO le da ±10 % a la cantidad", () => {
    /* El 30 (a) exige que «about» esté «used in connection with the amount of the credit, the
       quantity or the unit price». Un «SHIPMENT ABOUT MID APRIL» habla de la fecha: tomarlo como
       tolerancia de cantidad daba por buena una factura 8 % excedida citando el artículo
       equivocado en la evidencia. */
    const r = reglasUCP({
      lc: { ...LC, tolerancia: undefined },
      credito: { ...CTX, mercaderia: "57 MTS OF FISH MEAL 54PCT MIN\nSHIPMENT ABOUT MID APRIL 2025" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("61.5"), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r?.estado, "+7,9 % con el 5 % del 30 (b) es discrepancia").toBe("DISCREPANCIA");
    expect(r?.fuente, "el «about» de la fecha no es el del 30 (a)").not.toBe("UCP 600 30a");
  });

  it("pero «about» pegado a la cantidad sí da el ±10 % del 30 (a)", () => {
    const r = reglasUCP({
      lc: { ...LC, tolerancia: undefined },
      credito: { ...CTX, mercaderia: "ABOUT 57 MTS OF FISH MEAL 54PCT MIN" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("61.5"), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r?.estado, "+7,9 % entra en el ±10 %").toBe("OK");
    expect(r?.fuente).toBe("UCP 600 30a");
  });

  it("una tolerancia declarada MENOR al 5 % rige: no se ensancha al 30 (b)", () => {
    /* El 30 (b) da 5 % «unless the credit stipulates…». Si el crédito estipula 3 %, rige el crédito
       (art. 1): ensancharlo al 5 % con `Math.max` daba por conforme un +4,4 % que el crédito no
       autoriza, y la evidencia lo atribuía al 39A — un número que el 39A no dijo. */
    const r = conCantidad("59.5", "MT", { tolerancia: 0.03 });
    expect(r?.estado, "+4,4 % sobre un crédito que admite 3 %").toBe("DISCREPANCIA");
    expect(r?.regla, "el enunciado tiene que decir el 3 %, no el 5 %").toMatch(/±3\s*%/);
  });

  it("una tolerancia declarada MAYOR sigue rigiendo", () => {
    expect(conCantidad("62", "MT", { tolerancia: 0.1 })?.estado).toBe("OK");
  });

  it("cuando el crédito tiene dos cantidades y no hay total, lo DICE en vez de callarse", () => {
    /* `cantidadDelCredito` devuelve null a propósito —dos ítems no tienen un total deducible— y su
       comentario dice «el examen lo dice en vez de decidir». No lo decía: el llamador tenía un `if`
       sin `else` y la regla desaparecía del examen. Una regla ausente se lee como «no aplica». */
    const r = reglasUCP({
      lc: { ...LC, tolerancia: undefined },
      credito: { ...CTX, mercaderia: "500 MT OF SOYBEAN MEAL AND 300 MT OF SUNFLOWER MEAL" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("800"), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r, "la regla no puede faltar: faltar se lee como «no aplica»").toBeDefined();
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia, "tiene que decir qué leyó y por qué no decide").toMatch(/500|300|a mano/i);
  });

  /*
   * Un 45A real que pone el incoterm ANTES de la cantidad.
   *
   * El crédito de AMS2026164 numera el campo: «3.UNIT PRICE: USD780/MT CFR XINGANG,CHINA» y recién
   * en el punto 4 «QUANTITY: 500MTS (+/-5%)». El parser recorta la descripción en el primer
   * incoterm —correcto para comparar descripciones contra los documentos— y con eso perdía la
   * cantidad, el total, el packing y el fabricante. Resultado: esta regla NO corría contra ese
   * crédito, y un embarque corto o excedido pasaba sin que nada lo dijera.
   */
  const CUARENTA_Y_CINCO_A = [
    "1.NAME OF COMMODITY: BOVINE MEAT AND BONE MEAL",
    "2.SPECIFICATION: PROTEIN: MIN 45% FAT: MAX 12%",
    "3.UNIT PRICE: USD780/MT CFR XINGANG,CHINA",
    "4.QUANTITY: 500MTS (+/-5%)",
    "5.TOTAL AMOUNT: USD 390,000.00",
    "6. PACKING: BULK IN CONTAINERS",
  ].join(" ");

  const conElCreditoEntero = (cantidad: string, parciales: string | null = null) =>
    reglasUCP({
      lc: { ...LC, tolerancia: undefined },
      credito: { ...CTX, mercaderia: "BOVINE MEAT AND BONE MEAL", mercaderiaCompleta: CUARENTA_Y_CINCO_A, parciales },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");

  it("la cantidad se lee aunque el 45A la ponga después del incoterm", () => {
    const r = conElCreditoEntero("500");
    expect(r, "sin la cantidad del crédito la regla no existe y el examen se queda mudo").toBeDefined();
    expect(r?.estado).toBe("OK");
    expect(r?.regla, "tiene que decir contra qué compara").toMatch(/500/);
  });

  it("y entonces un embarque excedido es discrepancia", () => {
    expect(conElCreditoEntero("530")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Con parciales PERMITIDOS, un embarque corto NO es discrepancia: es un giro parcial.
   *
   * Sin esto, leer la cantidad habría sido peor que no leerla. El caso real es una factura de
   * 223,27 MT contra un crédito de 500 con 43P ALLOWED —el 45 % del total— y marcarla discrepante
   * sería inventar un rechazo sobre un paquete que el banco aceptó. Pasarse del total sigue siendo
   * discrepancia aunque los parciales estén permitidos: lo que el 30 (b) tolera es la variación de
   * la cantidad, no girar por encima del crédito.
   */
  it("con parciales permitidos, un embarque corto es un parcial y no una discrepancia", () => {
    const r = conElCreditoEntero("223.27", "ALLOWED");
    expect(r?.estado, "223 de 500 con 43P ALLOWED es un giro parcial, no un faltante").toBe("ATENCION");
    expect(r?.evidencia, "la evidencia tiene que decir por qué no se marca").toMatch(/parcial/i);
  });

  it("pero pasarse del crédito es discrepancia aunque los parciales estén permitidos", () => {
    expect(conElCreditoEntero("530", "ALLOWED")?.estado).toBe("DISCREPANCIA");
  });

  it("con parciales NO permitidos, el embarque corto vuelve a ser discrepancia", () => {
    expect(conElCreditoEntero("223.27", "NOT ALLOWED")?.estado).toBe("DISCREPANCIA");
  });

  it("la unidad se convierte: el crédito en toneladas y la factura en kilos", () => {
    expect(conCantidad("53960", "KGS")?.estado).toBe("OK");
    // corto con 43P ALLOWED → atención (ver la nota de criterio de arriba)
    expect(conCantidad("48000", "KGS")?.estado).toBe("ATENCION");
  });

  it("sin tolerancia declarada, rige el 5 % del artículo 30 (b)", () => {
    // 57 ± 5 % = 54,15 a 59,85
    expect(conCantidad("55", "MT", { tolerancia: undefined })?.estado).toBe("OK");
    expect(conCantidad("52", "MT", { tolerancia: undefined })?.estado).toBe("ATENCION");
  });

  it("pero ese 5 % no corre sobre bultos: el artículo lo limita a peso y volumen", () => {
    const r = reglasUCP({
      lc: { ...LC, tolerancia: undefined },
      credito: { ...CTX, mercaderia: "1360 BAGS OF FISH MEAL" },
      /* Por EXCESO y no por defecto: el crédito de referencia permite parciales, y un giro corto
         queda en atención por eso (ver la nota de criterio). Pasarse sigue siendo discrepancia con
         o sin parciales, así que el exceso aísla lo que este test quiere probar — que sobre bultos
         no hay 5 % que valga. */
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("1390"), unidad: campo("BAGS") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("magnitudes que no se pueden comparar no se comparan", () => {
    // Cabezas contra kilos pueden ser la misma carga: callarse es lo correcto.
    const r = reglasUCP({
      lc: LC,
      credito: { ...CTX, mercaderia: "120 CABEZAS DE GANADO EN PIE" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("54000"), unidad: campo("KGS") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  it("sin cantidad en el 45A no hay nada contra qué comparar", () => {
    const r = reglasUCP({
      lc: LC,
      /* Las DOS vistas del 45A: `mercaderia` es el campo recortado en el incoterm y
         `mercaderiaCompleta` el campo entero. Pisar una sola dejaría la cantidad del crédito de
         referencia asomando por la otra, y el test mediría contra «57 MTS» creyendo que no hay
         cantidad. */
      credito: { ...CTX, mercaderia: "FISH MEAL 54PCT MIN", mercaderiaCompleta: "FISH MEAL 54PCT MIN" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo("48"), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");
    expect(r).toBeUndefined();
  });
});

describe("el seguro fechado después del embarque (art. 28 e)", () => {
  /*
   * El artículo admite un documento de seguro fechado después del embarque si dice que la cobertura
   * rige desde una fecha no posterior a él. Esa excepción se buscaba dentro de `coberturaDesde`,
   * que es un **lugar** —la pantalla ofrece «Cover from» para escribir «MONTEVIDEO»—, así que era
   * inalcanzable: un certificado bajo póliza flotante emitido después del embarque, que es el caso
   * corriente, salía discrepante por construcción y no por lo que decía el papel.
   */
  const conSeguro = (campos: Partial<CamposDoc>) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ fechaEmbarque: campo("08-abr-25") }) }],
      seguro: {
        campos: doc({
          tipoSeguro: campo("INSURANCE CERTIFICATE"),
          fechaSeguro: campo("10-abr-25"),
          coberturaDesde: campo("MONTEVIDEO"),
          coberturaHasta: campo("COLOMBO"),
          ...campos,
        }),
      },
      hoy: HOY,
    }).find((x) => x.id === "ucp-28e");

  it("sin cláusula de vigencia, fechado después es discrepancia", () => {
    expect(conSeguro({})?.estado).toBe("DISCREPANCIA");
  });

  it("con la cláusula, la excepción del artículo se alcanza", () => {
    const r = conSeguro({ vigenciaSeguro: campo("COVER EFFECTIVE FROM 05-APR-2025") });
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  it("y «warehouse to warehouse» también la alcanza", () => {
    expect(conSeguro({ vigenciaSeguro: campo("WAREHOUSE TO WAREHOUSE") })?.estado).not.toBe("DISCREPANCIA");
  });

  it("un seguro fechado antes del embarque no necesita ninguna cláusula", () => {
    expect(conSeguro({ fechaSeguro: campo("05-abr-25") })?.estado).toBe("OK");
  });

  /**
   * Y cuándo se puede concluir en vez de avisar (Opinión TA 908rev)
   *
   * *«this may be evidenced by the issuance date of the insurance document, **or by wording on the
   * insurance document evidencing the date from which the cover** is effective»*. Con esa frase y su
   * fecha en el papel, el motor dictamina.
   *
   * Y la cláusula de esa Opinión trae la trampa en el mismo campo: nombra **dos** fechas, el inicio de
   * la cobertura y la de emisión, y quedarse con la última da el veredicto contrario al que la ICC
   * resolvió. Es el mismo error que ya se pagó con `fechaDelHecho` de los certificados.
   */
  describe("cuándo el papel dice desde cuándo cubre (TA 908rev)", () => {
    /*
     * La cláusula de la Opinión, con las fechas trasladadas a las del fixture de este bloque: el
     * embarque es el 8 de abril y el seguro se emite el 10, así que la cobertura arranca el 8 —no
     * posterior al embarque, que es lo que el inciso pide— y la segunda frase nombra el 10.
     *
     * Trasladarlas es lo que hace que el caso **mida**: con las fechas de 2020 las dos quedarían antes
     * del embarque del fixture y la trampa no podría bitir. Las fechas reales de la Opinión están en el
     * caso del banco de pruebas, donde el expediente es el de ella.
     */
    const CLAUSULA =
      "THIS INSURANCE POLICY HAS BEEN ISSUED ON 10.04.2025 FOR THE INSURANCE PERIOD STARTING ON 08 APR 2025. THE END OF THE INSURANCE COVER IN ACCORDANCE WITH THE INSURANCE TERMS C100/2015. WARRANTED FREE FROM KNOWN AND / OR REPORTED LOSSES ON OR BEFORE 10.04.2025.";

    it("«insurance period starting on» con su fecha da OK y nombra la Opinión", () => {
      const r = conSeguro({ vigenciaSeguro: campo(CLAUSULA) });
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("TA 908rev");
    });

    /*
     * El freno: la fecha que se toma es la que sigue a la frase del inicio, no otra del mismo texto.
     *
     * Si se tomara el 10.04.2025 de la última frase —la de los siniestros conocidos— el papel saldría
     * discrepante, que es exactamente el rechazo que la Opinión declara inválido. Es el mismo error que
     * ya se pagó con `fechaDelHecho` de los certificados.
     */
    it("y no se queda con la otra fecha de la misma cláusula", () => {
      expect(conSeguro({ vigenciaSeguro: campo(CLAUSULA) })?.evidencia).toContain("desde 08-abr-25");
    });

    it("si la cobertura empieza después del embarque, sigue siendo discrepancia", () => {
      expect(conSeguro({ vigenciaSeguro: campo("INSURANCE PERIOD STARTING ON 12 APR 2025") })?.estado).toBe(
        "DISCREPANCIA",
      );
    });

    it("una frase de cobertura sin fecha legible sigue saliendo a verificar", () => {
      expect(conSeguro({ vigenciaSeguro: campo("WAREHOUSE TO WAREHOUSE") })?.estado).toBe("ATENCION");
    });
  });

  /**
   * La póliza que no trae más fecha que la de su contrafirma (Opinión R 767 / TA 732)
   *
   * *«Absent any other date stated to be an issuance date or effective date of insurance, the
   * countersignature date serves as evidence of the effective date of the insurance coverage. The document
   * is compliant.»* El motor contestaba «no se leyó la fecha del seguro».
   */
  describe("la contrafirma como fecha de vigencia (R 767)", () => {
    /* La leyenda de la Opinión, con la fecha trasladada a la del embarque de este bloque: 8 de abril. */
    const LEYENDA = (fecha: string) =>
      `NOT VALID UNLESS COUNTERSIGNED BY THE INSURED OR THE INSURANCE COMPANY - COUNTERSIGNED AT ... DATE: ${fecha}`;
    const sinFecha = (vigencia: string, extra: Partial<CamposDoc> = {}) =>
      conSeguro({ fechaSeguro: campo("", 0), vigenciaSeguro: campo(vigencia), ...extra });

    it("contrafirmada el día del embarque y sin otra fecha: cumple, y lo dice con la Opinión", () => {
      const r = sinFecha(LEYENDA("08/04/2025"));
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("contrafirmado el 08-abr-25");
      expect(r?.evidencia).toContain("R 767");
      expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), textoEnIngles(r?.evidencia ?? "")).toBeNull();
    });

    it("contrafirmada después del embarque va a verificar: no se sabe si falta la fecha o no se leyó", () => {
      const r = sinFecha(LEYENDA("11/04/2025"));
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("es posterior al embarque");
      expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), textoEnIngles(r?.evidencia ?? "")).toBeNull();
    });

    it("la leyenda sin fecha no es una fecha: sigue faltando el dato", () => {
      const r = sinFecha("NOT VALID UNLESS COUNTERSIGNED BY THE INSURED OR THE INSURANCE COMPANY");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("no se leyó la fecha del seguro");
    });

    it("con fecha de emisión, manda la de emisión: la Opinión habla de cuando no hay otra", () => {
      const r = conSeguro({ fechaSeguro: campo("10-abr-25"), vigenciaSeguro: campo(LEYENDA("08/04/2025")) });
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).not.toContain("R 767");
    });

    it("y con una frase de inicio de cobertura, manda esa", () => {
      const r = sinFecha(`COVER EFFECTIVE FROM 05-APR-2025. ${LEYENDA("11/04/2025")}`);
      expect(r?.evidencia ?? "").not.toContain("R 767");
    });
  });
});

/**
 * Dos unidades alternativas en el 45A, y dos unidades que el motor no conoce (Opinión R 366).
 *
 * El crédito decía «about 180 bales or about 90,388.60lbs Raw Cotton» y se presentaron 160 fardos que
 * pesaban 84.304 libras: *«Whilst the number of bales falls outside the 10% tolerance, the quantity by
 * weight falls within the guideline … There is no discrepancy with regard to the quantity of goods
 * shipped.»*
 *
 * Sondearlo encontró un defecto que no es de esa Opinión y es más ancho: `unidadNormal` devuelve `null`
 * para lo que no reconoce —su propio comentario dice que así «no se comparan dos números»— y la regla
 * preguntaba `unidadNormal(a) === unidadNormal(b)`. **`null === null`**: dos unidades desconocidas
 * cualesquiera se comparaban como si fueran la misma. Con la factura en fardos el motor rechazaba «160
 * BALES» contra «90388.6 LBS» con un desvío del −100 %.
 */
describe("dos unidades que el motor no conoce no son la misma unidad (R 366)", () => {
  const ALGODON = "ABOUT 180 BALES OR ABOUT 90,388.60LBS RAW COTTON";
  const con = (mercaderia: string, cantidad: string, unidad: string) =>
    reglasUCP({
      lc: { ...LC, tolerancia: null },
      credito: { ...CTX, mercaderia, mercaderiaCompleta: mercaderia },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: campo(unidad) }) }],
      hoy: HOY,
    });
  const cantidad = (mercaderia: string, c: string, u: string) =>
    con(mercaderia, c, u).find((x) => x.id === "ucp-30b-cantidad");

  it("fardos contra libras no se comparan: va a verificar, no a discrepancia", () => {
    const r = cantidad(ALGODON, "160", "BALES");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("no se pueden comparar");
  });

  it("y el peso, que es la alternativa que la factura sí trae, cumple dentro del 10 % del «about»", () => {
    const r = cantidad(ALGODON, "84304", "LBS");
    expect(r?.estado).toBe("OK");
    expect(r?.fuente).toBe("UCP 600 30a");
  });

  it("tambores contra baldes tampoco son la misma unidad, aunque el número coincida", () => {
    expect(cantidad("500 DRUMS OF LUBRICANT", "500", "PAILS")?.estado).toBe("ATENCION");
  });

  it("pero la misma unidad desconocida sigue comparándose, en singular o en plural", () => {
    expect(cantidad("2700 PCS OF ELECTRONIC COMPONENTS", "2700", "PCS")?.estado).toBe("OK");
    expect(cantidad("2700 PCS OF ELECTRONIC COMPONENTS", "3000", "PC")?.estado).toBe("DISCREPANCIA");
    expect(cantidad("40 DRUMS OF LUBRICANT", "40", "DRUM")?.estado).toBe("OK");
  });

  /*
   * **Y el «or» del 45A, que es la conclusión de la Opinión y no se aplicaba.** *«The credit provided two
   * alternative methods of calculation of the goods shipped: a) a stipulated number of packing units …
   * and b) a quantity of goods by weight … Whilst the number of bales falls outside the 10% tolerance,
   * the quantity by weight falls within the guideline … There is no discrepancy with regard to the
   * quantity of goods shipped.»* Con la factura contando en fardos, el motor decía que no podía
   * comparar. Ahora, si el crédito ofrece las dos formas y la factura trae además el peso, se mide por
   * el peso: alcanza con cumplir una.
   */
  describe("el crédito que da dos formas de medir la cantidad", () => {
    const conPeso = (cantidadFardos: string, pesoNeto: string, mercaderia = ALGODON) =>
      reglasUCP({
        lc: { ...LC, tolerancia: null },
        credito: { ...CTX, mercaderia, mercaderiaCompleta: mercaderia },
        docs: [
          {
            tipo: "FACTURA",
            campos: doc({ cantidad: campo(cantidadFardos), unidad: campo("BALES"), pesoNeto: campo(pesoNeto) }),
          },
        ],
        hoy: HOY,
      }).find((x) => x.id === "ucp-30b-cantidad");

    it("160 fardos que pesan 84.304 libras: cumple por el peso, y nombra la Opinión", () => {
      const r = conPeso("160", "84304 LBS");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("R 366");
      expect(r?.evidencia).toContain("84304");
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bfactura\b|\bpeso\b/i);
    });

    it("si el peso también queda fuera, no afirma nada: sigue a verificar", () => {
      expect(conPeso("160", "70000 LBS")?.estado).toBe("ATENCION");
    });

    it("sin peso en la factura sigue como estaba", () => {
      expect(cantidad(ALGODON, "160", "BALES")?.estado).toBe("ATENCION");
    });

    it("y un crédito que no ofrece alternativa no usa el peso para saltear la cantidad", () => {
      expect(conPeso("160", "84304 LBS", "ABOUT 90,388.60LBS RAW COTTON IN 180 BALES")?.estado).toBe("ATENCION");
    });
  });

  /*
   * Y el anuncio de la tolerancia, que decía «±5 %» sobre un crédito que dice «about» y que nombra
   * fardos: las dos cosas que la Opinión corrige en su primer párrafo —*«Reference to "about 180 bales"
   * is a stipulated number of packing units and would therefore not be subject to the 5% tolerance»*—.
   */
  it("el anuncio del 30 (b) no promete el 5 % cuando el crédito dice «about»", () => {
    const r = con(ALGODON, "84304", "LBS").find((x) => x.id === "ucp-30b");
    expect(r?.fuente).toBe("UCP 600 30a");
    expect(r?.evidencia).toContain("10 %");
    expect(r?.evidencia).not.toContain("±5 %");
  });

  it("y un fardo es un bulto: sobre «180 BALES» a secas no corre el 5 %", () => {
    const r = con("180 BALES OF RAW COTTON", "180", "BALES").find((x) => x.id === "ucp-30b");
    expect(r?.regla).toContain("bultos");
  });

  it("los dos textos nuevos se traducen", () => {
    const r = con(ALGODON, "84304", "LBS").find((x) => x.id === "ucp-30b");
    for (const t of [r?.regla, r?.evidencia])
      expect(textoEnIngles(t ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bcantidad\b/i);
  });
});

describe("la cantidad, con lo que la auditoría encontró", () => {
  const conCantidad = (cantidad: string, unidad: string, mercaderia: string, lcOver: Partial<typeof LC> = {}) =>
    reglasUCP({
      lc: { ...LC, ...lcOver },
      credito: { ...CTX, mercaderia },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: unidad ? campo(unidad) : vacio }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");

  it("sin unidad en la factura no se le atribuye la del crédito", () => {
    /*
     * La pantalla ofrece «Quantity» y «Unit» por separado, así que una factura cargada con «53.960»
     * y la unidad vacía era corriente. El motor le ponía la unidad del crédito —toneladas— a un
     * número que estaba en kilos: +94567 %, la misma clase de error de mil veces de siempre.
     */
    const r = conCantidad("53.960", "", "57 MTS OF FISH MEAL");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/unidad/i);
  });

  it("los litros llevan la tolerancia del 30 (b), que es de peso y volumen", () => {
    // El artículo excluye del 5 % los bultos y las unidades, no el volumen.
    expect(conCantidad("19600", "LITRES", "20000 LITRES OF SUNFLOWER OIL", { tolerancia: undefined })?.estado).toBe(
      "OK",
    );
    expect(conCantidad("490", "M3", "500 M3 OF SAWN TIMBER", { tolerancia: undefined })?.estado).toBe("OK");
  });

  it("pero los bultos siguen sin tolerancia", () => {
    // por exceso, para que el 43P del crédito de referencia no se cruce (ver la nota de criterio)
    expect(conCantidad("1390", "BAGS", "1360 BAGS OF FISH MEAL", { tolerancia: undefined })?.estado).toBe(
      "DISCREPANCIA",
    );
  });

  it("«about» sobre la cantidad da ±10 % y cita el 30 (a)", () => {
    /*
     * El 30 (a) dice que «about» admite ±10 %. El motor aplicaba el 5 % del 30 (b) y encima citaba
     * ese artículo, que no es el que rige el caso: un embarque a +7 % contra «ABOUT 57 MTS» cumple.
     */
    const r = conCantidad("61", "MTS", "ABOUT 57 MTS OF FISH MEAL", { tolerancia: undefined });
    expect(r?.estado).toBe("OK");
    expect(r?.fuente).toMatch(/30a/);
  });
});

/**
 * Dos transportistas en el mismo CMR, y ninguno dicho «sucesivo» (Opinión R 632).
 *
 * Es el par de R 466. Allá la casilla 16 nombra a un transportista, la 17 —«Successive carriers»— a
 * otro, y firma el sucesivo: aceptable. Acá la 16 dice «Company S», la 23 —«Signature and name of the
 * carrier»— dice «Company C» con su firma, y la 17 está vacía: *«The CMR evidences two carrier names,
 * and therefore there is no clear indication of the party that is acting as carrier … ICC Opinion R 466
 * is not applicable in this case … the CMR is discrepant.»*
 *
 * El motor leía la firma —«firma el transportista»— y daba OK sin mirar que el papel nombraba a dos.
 */
describe("dos transportistas en el mismo documento y ninguno sucesivo (R 632)", () => {
  const cmr = (firma: string) =>
    buscar(
      [{ tipo: "BL", campos: doc({ tipoTransporte: campo("CMR"), firmaTransporte: campo(firma) }) }],
      "ucp-firma-transporte",
    );

  it("la casilla 16 nombra a uno y la 23 firma otro: discrepancia, con los dos nombres y las dos Opiniones", () => {
    const r = cmr("BOX 16 CARRIER: COMPANY S · BOX 23 SIGNATURE OF CARRIER: COMPANY C");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("COMPANY S");
    expect(r?.evidencia).toContain("COMPANY C");
    expect(r?.evidencia).toContain("R 632");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\btransportista\b|\bcasilla\b|\bfirma\b/i);
  });

  it("con otra redacción del rótulo de la firma, también", () => {
    expect(
      cmr("CARRIER: TRANSPORTS DUPONT SA / SIGNATURE AND STAMP OF THE CARRIER: SPEDITION MEIER GMBH")?.estado,
    ).toBe("DISCREPANCIA");
  });

  it("si firma el mismo que la casilla nombra, cumple", () => {
    expect(cmr("BOX 16 CARRIER: COMPANY S · BOX 23 SIGNATURE OF CARRIER: COMPANY S")?.estado).toBe("OK");
  });

  it("y si el que firma está en la casilla de los sucesivos, es R 466 y cumple", () => {
    expect(
      cmr(
        "BOX 16 CARRIER: TRANSPORTS DUPONT SA · BOX 17 SUCCESSIVE CARRIERS: TRANSPORTS MARTIN SARL · BOX 23 SIGNATURE OF CARRIER: TRANSPORTS MARTIN SARL AS SUCCESSIVE CARRIER",
      )?.estado,
    ).toBe("OK");
  });

  it("una firma corriente, sin casillas, no entra acá", () => {
    expect(cmr("TRANSPORTS DUPONT SA AS CARRIER")?.estado).toBe("OK");
    expect(cmr("SPEDITION MEIER GMBH AS AGENT FOR THE CARRIER TRANSPORTS DUPONT SA")?.estado).toBe("OK");
  });
});

/**
 * Lo que el capitán observa del contenedor (Opinión R 878 / TA 846rev): *«All of the master's remarks on
 * the bills of lading are confined to the exterior condition and appearance of the containers … Containers
 * are not to be considered packing in the meaning of UCP 600 article 27.»* — **«The bills of lading
 * presented are clean and are therefore not discrepant.»**
 */
describe("las observaciones del capitán sobre los contenedores (R 878)", () => {
  const limpio = (clausula: string) =>
    buscar(
      [{ tipo: "BL", campos: doc({ tipoTransporte: campo("BILL OF LADING"), clausulaDefecto: campo(clausula) }) }],
      "ucp-27",
    );
  const REMARKS =
    "MASTERS REMARKS 1. CONTAINERS STORED IN AN OPEN AREA 2. CONTAINERS EXPOSED TO WEATHER BEFORE SHIPMENT 3. CONTAINERS LOADED FROM OPEN STORAGE 4. CONTAINERS WET/MOIST BEFORE SHIPMENT 5. CONTAINERS LOADED DURING RAIN 6. CONTAINERS COVERED WITH DIRT /DUST PRIOR TO SHIPMENT 7. CONTAINERS ARE SECOND HAND, SOME OF THEM SLIGHTLY DENTED PRIOR TO SHIPMENT 8. SURFACES OF THE CONTAINERS ARE RUST STAINED, WITH SCRATCHES BEFORE SHIPMENT 9. THE MARKS OF SOME CONTAINERS ARE NOT CLEAR / MISSING";

  it("las nueve de la Opinión no hacen discrepante el conocimiento, y la evidencia la nombra", () => {
    const r = limpio(REMARKS);
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("R 878");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcláusula\b|\bcontenedor/i);
  });

  it("pero si una frase habla de la carga, sigue siendo discrepancia", () => {
    expect(limpio("1. CONTAINERS WET BEFORE SHIPMENT 2. CARGO PARTLY RUSTY")?.estado).toBe("DISCREPANCIA");
    expect(limpio("CONTAINER DAMAGED AND BAGS TORN")?.estado).toBe("DISCREPANCIA");
    expect(limpio("ALL CARGO ATMOSPHERIC RUSTY")?.estado).toBe("DISCREPANCIA");
  });
});

/**
 * Las tres casillas del CMR, cuatro maneras de llenarlas (Opinión R 838 / TA 819rev).
 *
 * *«Where field 16 embodies two stamps, without further explanation as to the role of the parties, data
 * is inconclusive and does not identify the carrier. A sole signature in field 23 … does not remedy the
 * failure to identify the carrier. Where field 23 includes a signature, as well as a stamp of one of the
 * companies included in field 16, it could be construed that this company is acting as the carrier.»*
 */
describe("dos sellos en la casilla del transportista (R 838)", () => {
  const cmr = (firma: string) =>
    buscar(
      [{ tipo: "BL", campos: doc({ tipoTransporte: campo("CMR"), firmaTransporte: campo(firma) }) }],
      "ucp-firma-transporte",
    );
  const F23 = "BOX 23 SIGNATURE AND STAMP OF TRANSPORTER";

  it("CMR 1: dos sellos en la 16 y una firma sin sello en la 23 — discrepancia", () => {
    const r = cmr(`BOX 16 TRANSPORTER: COMPANY A; COMPANY B · ${F23}: HANDWRITTEN SIGNATURE WITHOUT STAMP`);
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("R 838");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\btransportista\b|\bcasilla\b|\bfirma\b/i);
  });

  it("CMR 2: dos sellos en la 16 y el sello de uno de ellos en la 23 — cumple", () => {
    const r = cmr(`BOX 16 TRANSPORTER: COMPANY A; COMPANY B · ${F23}: COMPANY B`);
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toContain("COMPANY B");
    expect(r?.evidencia).toContain("R 838");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\btransportista\b|\bcasilla\b|\bfirma\b/i);
  });

  it("y un tercero en la 23, que no es ninguno de los dos, no lo remedia", () => {
    expect(cmr(`BOX 16 TRANSPORTER: COMPANY A; COMPANY B · ${F23}: COMPANY C`)?.estado).toBe("DISCREPANCIA");
  });

  it("CMR 3: A en la 16, B en la 17 y firma B — cumple", () => {
    const r = cmr(`BOX 16 TRANSPORTER: COMPANY A · BOX 17 TRANSPORTER SUCCESSIVE: COMPANY B · ${F23}: COMPANY B`);
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toContain("R 466");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\btransportista\b|\bcasilla\b|\bfirma\b/i);
  });

  it("CMR 4: A en la 16, B en la 17 y firma A — cumple", () => {
    const r = cmr(`BOX 16 TRANSPORTER: COMPANY A · BOX 17 TRANSPORTER SUCCESSIVE: COMPANY B · ${F23}: COMPANY A`);
    expect(r?.estado).toBe("OK");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\btransportista\b|\bcasilla\b|\bfirma\b/i);
  });

  it("un solo nombre en la 16 y una firma sin sello en la 23 no es la discrepancia de R 632", () => {
    expect(cmr(`BOX 16 CARRIER: COMPANY S · BOX 23 SIGNATURE OF CARRIER: HANDWRITTEN SIGNATURE`)?.estado).not.toBe(
      "DISCREPANCIA",
    );
    expect(cmr(`BOX 16 CARRIER: COMPANY S · BOX 23 SIGNATURE OF CARRIER: SIGNED`)?.estado).not.toBe("DISCREPANCIA");
  });
});

/**
 * «Duplicate» sobre un documento de carretera (Opinión R 851 / TA 781rev): *«while UCP 600 sub-article
 * 24 (b) (ii) states "A rail transport document marked 'duplicate' will be accepted as an original." no
 * such allowance is made for road transport documents»* — **«The discrepancy is valid.»**
 */
describe("un documento de carretera marcado «duplicate» (R 851)", () => {
  const marca = (titulo: string, juego: string) =>
    buscar([{ tipo: "BL", campos: doc({ tipoTransporte: campo(titulo), juegoOriginales: campo(juego) }) }], "ucp-24b");

  it("es discrepancia, con la Opinión", () => {
    const r = marca("TRUCK CONSIGNMENT NOTE", "DUPLICATE");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("R 851");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bdice\b|\bcarretera\b/i);
  });

  it("el ferroviario sigue valiendo como original", () => {
    expect(marca("RAIL WAYBILL", "DUPLICATE")?.estado).toBe("OK");
  });

  it("y si la marca trae también el original, no se concluye", () => {
    expect(marca("CMR", "1 ORIGINAL FOR SENDER AND 1 DUPLICATE")?.estado).toBe("ATENCION");
    expect(marca("CMR", "ORIGINAL FOR SHIPPER")?.estado).toBe("OK");
  });
});

describe("con qué capacidad se firmó el documento de transporte (inciso (a) (i))", () => {
  /*
   * No existía ninguna regla del inciso (a) (i) en ningún artículo del 19 al 25: se miraban puertos,
   * anotación de a bordo, originales, transbordo y cláusulas, y **quién firma no se examinaba**. Es de
   * lo primero que mira un examinador.
   *
   * Lo que decide es la capacidad declarada contra la clase del documento, porque las capacidades
   * admitidas no son las mismas: el artículo 22 admite capitán, armador o fletador y **no** al
   * transportista, al revés que el 20.
   */
  const conFirma = (firma: string, extra: Partial<Record<string, ReturnType<typeof campo>>> = {}) =>
    buscar(
      [
        {
          tipo: "BL",
          campos: doc({
            tipoTransporte: campo("BILL OF LADING"),
            buque: campo("STELLA AUSTRAL"),
            firmaTransporte: campo(firma),
            ...extra,
          } as Partial<CamposDoc>),
        },
      ],
      "ucp-firma-transporte",
    );

  /*
   * **El bloque que declara dos capacidades, y acá se mide la evidencia (Opinión R 354).**
   *
   * El estado no distingue este hecho de una capacidad que no se reconoce —los dos son ATENCION, y está
   * bien que lo sean— así que **lo que esta rama cambia es la redacción**: en vez de «no se reconoció una
   * capacidad», dice que el papel declara más de una y manda a mirar si en el original hay una tachada,
   * que es lo que el panel dice que tendría que haber pasado. Sin esta aserción la rama sería decorativa
   * —medido: apagarla deja los 338 tests en verde— y es la misma división de trabajo que la Opinión
   * TA 862 dejó escrita: lo que no cambia un veredicto se mide donde nace.
   */
  it("R 354: el bloque con dos capacidades avisa de la tachadura y no elige", () => {
    const r = conFirma("SIGNED FOR THE MASTER/FOR THE CARRIER AS AGENTS - OCEAN AGENCIES LTD");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("más de una capacidad");
    expect(r?.evidencia).toContain("R 354");
    expect(r?.evidencia).toMatch(/tachad/i);
    /* Y no dice lo que diría una firma que no se entiende, que es otro hecho. */
    expect(r?.evidencia).not.toContain("no se reconoció una capacidad");
  });

  /*
   * **Opinión TA 890: «on behalf of» no dice en calidad de qué se firma.**
   *
   * Es la única forma de bloque en la que el motor rechaza por lo que **falta**. Las dos firmas de la
   * Opinión, una al lado de la otra: la que el emisor rechazó y la que él mismo dio por correcta.
   */
  it("TA 890: «ROH on behalf of HAP – the Carrier» es discrepante, y lo dice con la Opinión", () => {
    const r = conFirma("ROH on behalf of HAP - the Carrier");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain('"ROH" firma por cuenta de "HAP", a quien nombra como el transportista');
    expect(r?.evidencia).toContain("TA 890");
    expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), textoEnIngles(r?.evidencia ?? "")).toBeNull();
    expect(textoEnIngles(r?.evidencia ?? "")).toContain(
      '"ROH" signs on behalf of "HAP", which it names as the carrier, and does not state the capacity in which it signs',
    );
  });

  it("TA 890: «ROH as agent on behalf of HAP – the Carrier» es la forma correcta", () => {
    const r = conFirma("ROH as agent on behalf of HAP - the Carrier");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/agente nombrado/);
  });

  it("TA 890: y una redacción que no se entiende sigue sin rechazarse", () => {
    expect(conFirma("ROH for HAP - the Carrier")?.estado).toBe("ATENCION");
    expect(conFirma("STAMPED AND SIGNED")?.estado).toBe("ATENCION");
  });

  /** El mismo bloque de firma sobre un conocimiento sujeto a contrato de fletamento (art. 22). */
  const enFletamento = (firma: string) =>
    conFirma(firma, { charterParty: campo("SUBJECT TO CHARTER PARTY DATED 01-MAR-2025") });

  it("TA 923rev: un agente nombrado del transportista nombrado está bien", () => {
    const r = conFirma("AS AGENT FOR THE CARRIER: XYZ SHIPPING COMPANY FOR AND ON BEHALF OF ABC LTD");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toMatch(/agente/);
  });

  it("R754 / TA 750rev: una sucursal del transportista, con otro nombre, también", () => {
    /*
     * Es el falso positivo que una regla nueva cometería, y la Opinión lo cierra: «Neither is the
     * fact that the name of the branch differs from the name of the carrier». Una regla que exigiera
     * que el firmante se llame como el transportista rechazaría a media línea marítima — por eso esta
     * no compara nombres, solo capacidades.
     */
    const r = conFirma("SIGNED AS THE CARRIER APM-M TRADING AS M LINE AS CARRIER / M LINE COUNTRY U BRANCH (BRANCH)");
    expect(r?.estado).toBe("OK");
  });

  it("R834 / TA 793rev: un fletamento firmado por el transportista es discrepancia", () => {
    const r = enFletamento(
      "XXX AS AGENT FOR AND ON BEHALF OF THE CARRIER DAMPSKIBSSELSKABET NORDEN A/S CAPTAIN: CAPT MABE T. BENAGUA",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.fuente, "y se dice con qué artículo").toMatch(/22/);
  });

  it("y el nombre de un capitán en el texto no salva esa firma", () => {
    /*
     * La trampa del caso anterior, aislada: el bloque **nombra** un capitán y la capacidad declarada
     * sigue siendo «agente del transportista». Buscar «captain» en todo el texto lo habría dado por
     * bueno, que es justo lo que la Opinión corrige.
     */
    const conCapitan = enFletamento("AS AGENT FOR THE CARRIER XYZ LINE. CAPTAIN: CAPT J. PEREYRA");
    expect(conCapitan?.estado).toBe("DISCREPANCIA");
    /* Firmado DE VERDAD por el capitán, en cambio, cumple. */
    expect(enFletamento("SIGNED AS MASTER OF THE VESSEL STELLA AUSTRAL")?.estado).toBe("OK");
  });

  it("el artículo 22 admite armador y fletador, que el 20 no", () => {
    expect(enFletamento("FOR AND ON BEHALF OF THE OWNERS")?.estado).toBe("OK");
    expect(enFletamento("AS AGENT FOR THE CHARTERERS")?.estado).toBe("OK");
    /* Y al revés: un marítimo firmado por el fletador no cumple el artículo 20. */
    const maritimo = conFirma("FOR AND ON BEHALF OF THE CHARTERERS");
    expect(maritimo?.estado).toBe("DISCREPANCIA");
    expect(maritimo?.fuente).toMatch(/20/);
  });

  it("una capacidad que no se reconoce sale a verificar y NUNCA a discrepancia", () => {
    /*
     * La dirección del error importa: los bloques de firma se redactan de mil formas, y rechazar un
     * documento bien firmado por no haber entendido cómo lo escribieron es el error que mata la
     * adopción. Acá el motor dice qué leyó y pide que alguien lo mire.
     */
    for (const raro of ["FIRMADO", "AUTHORISED SIGNATORY", "SELLO Y FIRMA", "P.P. XYZ LINE"]) {
      const r = conFirma(raro);
      expect(r?.estado, `«${raro}» no puede dar discrepancia`).toBe("ATENCION");
      expect(r?.evidencia).toContain(raro);
    }
  });

  it("sin el bloque de firma no se concluye nada, y se dice qué falta", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ tipoTransporte: campo("BILL OF LADING"), buque: campo("STELLA AUSTRAL") }) }],
      "ucp-firma-transporte",
    );
    expect(r?.estado).not.toBe("DISCREPANCIA");
    expect(r?.evidencia).toMatch(/firma/i);
  });

  it("con la clase sin determinar no se dictamina, porque el artículo sería una suposición", () => {
    const r = buscar(
      [{ tipo: "BL", campos: doc({ firmaTransporte: campo("FOR AND ON BEHALF OF THE CHARTERERS") }) }],
      "ucp-firma-transporte",
    );
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/no se pudo determinar la clase/);
  });

  it("y la regla corre en las demás clases, con su artículo", () => {
    const aereo = buscar(
      [
        {
          tipo: "BL",
          campos: doc({
            tipoTransporte: campo("AIR WAYBILL"),
            numeroDoc: campo("020-12345678"),
            firmaTransporte: campo("AS AGENT FOR THE CARRIER IBERIA CARGO"),
          }),
        },
      ],
      "ucp-firma-transporte",
    );
    expect(aereo?.estado).toBe("OK");
    expect(aereo?.fuente).toMatch(/23/);

    const courier = buscar(
      [
        {
          tipo: "BL",
          campos: doc({
            tipoTransporte: campo("COURIER RECEIPT"),
            firmaTransporte: campo("STAMPED AS COURIER SERVICE DHL EXPRESS"),
          }),
        },
      ],
      "ucp-firma-transporte",
    );
    expect(courier?.estado).toBe("OK");
    expect(courier?.fuente).toMatch(/25/);
  });
});

/**
 * ISBP 821 C8 — la versión del término de entrega, que estaba escrita y no corría.
 *
 * `cotejarIncotermISBP` vivía en `isbp.ts`, exportada desde `index.ts` y con sus cuatro tests en
 * verde, y **ninguna regla la llamaba**: el párrafo C8 no se examinaba. Es el defecto que este
 * repositorio persigue —lo escrito y no ejecutado— y lo que faltaba era el nivel de la regla, que es
 * donde se decide la severidad y donde se lee el 45A entero.
 *
 * Estos tests corren contra el crédito real, que dice «CFR COLOMBO,SRI LANKA INCOTERMS 2020», así
 * que la rama se alcanza sin armar un crédito a medida.
 */
describe("la versión del término de entrega (ISBP 821 C8)", () => {
  const facturaCon = (incoterm: string) =>
    [{ tipo: "FACTURA" as const, campos: doc({ incoterm: campo(incoterm) }) }] satisfies DocAnalizado[];

  it("la misma versión cumple", () => {
    expect(buscar(facturaCon("CFR COLOMBO, SRI LANKA INCOTERMS 2020"), "isbp-c8")).toMatchObject({
      estado: "OK",
    });
  });

  it("dos versiones distintas son discrepancia: es una contradicción entre papeles (art. 14 d)", () => {
    const r = buscar(facturaCon("CFR COLOMBO, SRI LANKA INCOTERMS 2010"), "isbp-c8");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("2010");
  });

  /*
   * La omisión sale a verificar y no a discrepancia, y es deliberado: cuánto exige C8 cuando el
   * crédito nombra la versión y la factura no depende de su redacción exacta, y el texto de la
   * ISBP 821 no está comprado. Rechazar un documento apoyándose en un párrafo que no se pudo leer
   * es lo que este repositorio decidió no hacer — la misma decisión que con el certificado que no
   * dice cuándo ocurrió lo que acredita.
   */
  it("la factura que no indica la versión sale a verificar, con los dos textos a la vista", () => {
    const r = buscar(facturaCon("CFR COLOMBO, SRI LANKA"), "isbp-c8");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("Incoterms 2020");
    expect(r?.evidencia).toContain("CFR COLOMBO");
  });

  /*
   * Y la factura que no indica **ningún término** sale a verificar con otra frase: la que nombra el
   * párrafo C8 y la Opinión TA 873rev, donde la ICC lo transcribe y concluye que la omisión del término
   * es discrepancia. Sigue avisando y no rechazando por el límite de la TA 862 —un término que no
   * aparece puede ser un papel que no lo dice o un campo que nadie cargó— pero el examinador se lleva
   * la cita en la línea.
   */
  it("y la que no indica ningún término avisa nombrando C8 y la TA 873rev", () => {
    const r = buscar(facturaCon("PIPEBURSTER PULLING UNIT"), "isbp-c8");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("C8");
    expect(r?.evidencia).toContain("TA 873rev");
  });

  it("sin término de entrega leído no se dictamina: queda como verificación pendiente", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({}) }], "isbp-c8");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("no se leyó");
  });

  /*
   * Y el freno que importa: cuando el crédito **no** nombra la versión, la regla no se emite.
   *
   * Emitir un OK en todos esos créditos —que son la mayoría— pondría en el tablero una regla que no
   * dictamina nada, y es el mismo criterio por el que las reglas del artículo 13 corren solo si el
   * crédito tiene 53A. Se comprueba sobre un contexto con el 45A sin versión.
   */
  it("no se emite cuando el crédito no nombra la versión", () => {
    const sinVersion: ContextoCredito = {
      ...CTX,
      mercaderia: "57 MTS OF FISH MEAL 54PCT MIN",
      mercaderiaCompleta: "57 MTS OF FISH MEAL 54PCT MIN CFR COLOMBO,SRI LANKA",
    };
    const reglas = reglasUCP({
      lc: LC,
      credito: sinVersion,
      docs: facturaCon("CFR COLOMBO, SRI LANKA INCOTERMS 2020"),
      hoy: HOY,
    });
    expect(reglas.find((r) => r.id === "isbp-c8")).toBeUndefined();
  });
});

/**
 * El espejo que faltaba: el crédito nombra una cantidad y la factura no declara ninguna.
 *
 * La regla resolvía una sola dirección —factura con cantidad y crédito ambiguo— y en la otra no
 * emitía nada: con el crédito pidiendo «57 MTS» y una factura que declara los renglones sin total, el
 * examen no producía **ninguna** línea de cantidad. Desde el tablero eso es indistinguible de un
 * crédito que no fija cantidad, y acá el silencio no se cuenta como conforme.
 *
 * Lo encontró la Opinión TA 962rev, que es la que dice que la ausencia de un total agregado **no es
 * discrepancia**. De ahí la severidad: ATENCION y nunca DISCREPANCIA.
 */
describe("la cantidad que el crédito pide y la factura no declara", () => {
  it("avisa en vez de callarse, y no la convierte en discrepancia", () => {
    const r = buscar(
      [{ tipo: "FACTURA", campos: doc({ mercaderia: campo("FISH MEAL IN THREE LOTS") }) }],
      "ucp-30b-cantidad",
    );
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("no declara una cantidad total");
    /* Que el aviso diga contra qué no se pudo comparar, no solo que no pudo. */
    expect(r?.evidencia).toContain("57");
  });

  it("y nombra la Opinión, para que nadie la endurezca sin leerla", () => {
    const r = buscar([{ tipo: "FACTURA", campos: doc({}) }], "ucp-30b-cantidad");
    expect(r?.evidencia).toContain("TA 962rev");
  });
});

/**
 * La fuente del hallazgo es el artículo que rige, no el 20 para todos.
 *
 * Los artículos 20, 21 y 22 comparten la comprobación del inciso (a) (iii) —los puertos que el
 * crédito fija— y **no comparten el artículo**. La fuente iba fija en «UCP 600 20a-iii» para los
 * tres, así que sobre un sea waybill o un conocimiento de fletamento el motor citaba un artículo que
 * no es el que lo gobierna.
 *
 * No es cosmético: la fuente es lo que viaja en el aviso de rechazo del artículo 16 a otro banco, y
 * un aviso que invoca el artículo equivocado es un aviso que el presentador puede discutir.
 *
 * El **id** no cambia a propósito: es la clave con la que los casos del banco de pruebas nombran la
 * regla.
 */
describe("el artículo que se cita sobre los puertos depende de la clase del documento", () => {
  const conTipo = (
    tipoTransporte: string,
    extra: Partial<Record<keyof CamposDoc, { valor: string; confianza: number }>> = {},
  ) =>
    [
      {
        tipo: "BL" as const,
        campos: doc({
          tipoTransporte: campo(tipoTransporte),
          puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
          puertoDestino: campo("COLOMBO, SRI LANKA"),
          ...extra,
        }),
      },
    ] satisfies DocAnalizado[];

  it.each([
    ["BILL OF LADING", "UCP 600 20a-iii", {}],
    ["NON-NEGOTIABLE SEA WAYBILL", "UCP 600 21a-iii", {}],
    ["CHARTER PARTY BILL OF LADING", "UCP 600 22a-iii", { charterParty: campo("CHARTER PARTY DATED 01-APR-2025") }],
  ])("un %s cita %s", (tipo, fuente, extra) => {
    const r = buscar(conTipo(tipo, extra as never), "ucp-20a-iii-puertoDestino");
    expect(r?.fuente).toBe(fuente);
  });

  /*
   * Sin clase determinada se examina con el 20 igual, pero la fuente lo dice: «UCP 600 19 a 25».
   *
   * Y va sin el inciso pegado, que es por lo que existe `fuenteDelInciso`: «UCP 600 19 a 25a-iii» no
   * se lee, y esa cadena viaja en el aviso de rechazo a otro banco.
   */
  it("sin clase determinada la fuente no finge saber cuál es, y se puede leer", () => {
    const r = buscar(conTipo("TRANSPORT DOCUMENT"), "ucp-20a-iii-puertoDestino");
    expect(r?.fuente).toBe("UCP 600 19 a 25");
  });
});

/**
 * Qué buque nombra la anotación de a bordo, al nivel de la regla.
 *
 * El helper ya está probado contra los textos literales de las dos Opiniones; esto comprueba las
 * tres salidas de la regla, y sobre todo **la tercera**: que la anotación corriente no emita nada.
 * Si emitiera, el motor diría algo en casi todos los conocimientos y nadie lo leería.
 */
describe("el buque de la anotación de a bordo (R 350 contra TA 743rev)", () => {
  const conAnotacion = (onBoard: string, buque: string) =>
    [
      {
        tipo: "BL" as const,
        campos: doc({
          tipoTransporte: campo("BILL OF LADING"),
          puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
          puertoDestino: campo("COLOMBO, SRI LANKA"),
          onBoard: campo(onBoard),
          buque: campo(buque),
        }),
      },
    ] satisfies DocAnalizado[];

  it("la anotación que nombra al buque oceánico cumple", () => {
    const r = buscar(
      conAnotacion(
        "SHIPPED ON BOARD VESSEL N AT SIBU, MALAYSIA ON 18.11.2010 FOR TRANSHIPMENT VIA BINTULU ON VESSEL L",
        "Vessel L",
      ),
      "ucp-20a-ii-buque",
    );
    expect(r?.estado).toBe("OK");
  });

  it("la que nombra otro buque sale a verificar, con las dos Opiniones a la vista", () => {
    const r = buscar(conAnotacion("JUL.16, 2013 UNI-PROMOTE 198B", "EVER DELUXE 0689-106E"), "ucp-20a-ii-buque");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("UNI-PROMOTE");
    expect(r?.evidencia).toContain("R 350");
    expect(r?.evidencia).toContain("TA 743rev");
  });

  /*
   * **Sin el marcador no rechaza**, por más que la Opinión R 350 diga que el rechazo valía: lo que sobra
   * en la anotación podría ser un puerto de trasbordo o una terminal, y rechazar sobre una palabra que
   * no se entendió es el error que mata la adopción.
   *
   * El test se llamaba «y nunca rechaza» y dejó de ser cierto con la Opinión TA 858rev: cuando el papel
   * **marca** lo que sobra como un buque sí rechaza, y eso está abajo. Lo que sigue en pie es que una
   * palabra suelta no alcanza.
   */
  it("una palabra suelta que sobra no alcanza para rechazar", () => {
    const r = buscar(conAnotacion("JUL.16, 2013 UNI-PROMOTE 198B", "EVER DELUXE 0689-106E"), "ucp-20a-ii-buque");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y la tercera banda, que es la Opinión **TA 858rev**: con el marcador delante, el aviso se vuelve
   * veredicto.
   *
   * Los hechos de esa Opinión son exactos — misma plaza en lugar de recepción y puerto de carga, dos
   * buques distintos en pre-acarreo y oceánico, y la anotación nombrando el de pre-acarreo con su «MV»
   * adelante. «Yes, the refusal is valid. The bill of lading requires a dated on board notation
   * indicating vessel O and Port H.»
   */
  it("un buque marcado que no es el oceánico es discrepancia (TA 858rev)", () => {
    const r = buscar(conAnotacion("SHIPPED ON BOARD MV VESSELW 04.05.2016 FROM PORT H", "VESSELO"), "ucp-20a-ii-buque");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("TA 858rev");
  });

  it.each(["M/V", "MS", "S/S", "VSL"])("y el marcador vale en sus formas: «%s»", (m) => {
    const r = buscar(conAnotacion(`SHIPPED ON BOARD ${m} VESSELW 04.05.2016`, "VESSELO"), "ucp-20a-ii-buque");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /* Y el marcador tiene que estar **antes**: «on board the vessel» es redacción corriente. */
  it("un «vessel» suelto en la frase no convierte nada en buque", () => {
    const r = buscar(
      conAnotacion("SHIPPED ON BOARD THE VESSEL AT UNI-PROMOTE TERMINAL 16-JUL-2013", "EVER DELUXE"),
      "ucp-20a-ii-buque",
    );
    expect(r?.estado).toBe("ATENCION");
  });

  it("la anotación corriente no emite nada", () => {
    expect(buscar(conAnotacion("SHIPPED ON BOARD 20-AUG-2026", "STELLA AUSTRAL"), "ucp-20a-ii-buque")).toBeUndefined();
  });

  /*
   * **Con la casilla «Pre-carriage by» leída, las Opiniones dejan de depender de lo que sobra.**
   *
   * R 453 y R 570: pre-acarreo por un buque, oceánico otro, y una anotación que no nombra ninguno — *«In
   * stating two vessels, the bill of lading does not meet the requirements … The on board notation should
   * include the name of the vessel to which the on board notation refers»*. El motor no emitía nada: para
   * un papel con un solo buque, la anotación corriente está bien.
   */
  describe("la casilla de pre-acarreo (R 453 / R 570, R 350 / TA 858rev, R 644 / R 755)", () => {
    const conPre = (onBoard: string, preAcarreo: string, buque = "OCEAN PEARL") => {
      const [bl] = conAnotacion(onBoard, buque);
      return buscar([{ ...bl, campos: { ...bl.campos, preAcarreo: campo(preAcarreo) } }], "ucp-20a-ii-buque");
    };
    const enIngles = (r: ReturnType<typeof conPre>) => textoEnIngles(r?.evidencia ?? "");

    it("dos buques y una anotación que no nombra ninguno: discrepancia (R 453 y R 570)", () => {
      const r = conPre("SHIPPED ON BOARD 20-AUG-2026", "FEEDER STAR");
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain('pre-acarreo por "FEEDER STAR" y oceánico "OCEAN PEARL"');
      expect(r?.evidencia).toContain("R 453 y R 570");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("la anotación nombra el de pre-acarreo: discrepancia, sin necesidad del «MV» (R 350 y TA 858rev)", () => {
      const r = conPre("SHIPPED ON BOARD FEEDER STAR 20-AUG-2026", "FEEDER STAR");
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("nombra al buque de pre-acarreo");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("la anotación nombra el oceánico: cumple, aunque nombre también al otro (TA 743rev)", () => {
      expect(conPre("SHIPPED ON BOARD OCEAN PEARL AT MONTEVIDEO 20-AUG-2026", "FEEDER STAR")?.estado).toBe("OK");
      expect(
        conPre("PRE-CARRIAGE FEEDER STAR · SHIPPED ON BOARD OCEAN PEARL AT MONTEVIDEO 20-AUG-2026", "FEEDER STAR")
          ?.estado,
      ).toBe("OK");
    });

    it("el pre-acarreo por camión no es un segundo buque: va a verificar, con lo que hay que mirar (R 644 y R 755)", () => {
      const r = conPre("SHIPPED ON BOARD 20-AUG-2026", "TRUCK");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("y no sobre el pre-acarreo");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("la casilla en blanco, con una raya o con el mismo buque no dice nada", () => {
      for (const vacio of ["", "-", "N/A", "NIL", "NONE", "NO", "NOT APPLICABLE", "OCEAN PEARL"]) {
        expect(conPre("SHIPPED ON BOARD 20-AUG-2026", vacio), vacio).toBeUndefined();
      }
    });

    it("y con «intended vessel» manda la otra rama del inciso", () => {
      expect(conPre("SHIPPED ON BOARD 20-AUG-2026", "FEEDER STAR", "INTENDED VESSEL OCEAN PEARL")).toBeUndefined();
    });
  });

  /*
   * **La casilla «Place of receipt», que es lo que R 644 y R 755 deciden.**
   *
   * R 644: *«If there is a place of receipt shown on the bill of lading and it is different from the port
   * of loading stated in the credit, then (b) will apply … If the place of receipt is the same as that of
   * the port of loading stated in the credit, then any on board notation need only be dated.»* R 755: con
   * un lugar de recepción tierra adentro hace falta la anotación con buque y puerto *«even if the bill of
   * lading is pre-printed "shipped on board in apparent good order and condition ... " or similar»*.
   */
  describe("la casilla de lugar de recepción (R 644 / R 755)", () => {
    const conRecepcion = (onBoard: string, lugarRecepcion: string, over: Partial<CamposDoc> = {}) => {
      const [bl] = conAnotacion(onBoard, "OCEAN PEARL");
      return corre([{ ...bl, campos: { ...bl.campos, lugarRecepcion: campo(lugarRecepcion), ...over } }]);
    };
    const regla = (rs: ReturnType<typeof conRecepcion>) => rs.find((r) => r.id === "ucp-20a-ii-recepcion");
    const enIngles = (r: ReturnType<typeof regla>) => textoEnIngles(r?.evidencia ?? "");

    it("lugar de recepción tierra adentro y solo la leyenda preimpresa: discrepancia (R 755)", () => {
      const r = regla(
        conRecepcion("SHIPPED ON BOARD IN APPARENT GOOD ORDER AND CONDITION · 20-AUG-2026", "ICD PASO DE LOS TOROS"),
      );
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain('ni el buque "OCEAN PEARL" ni el puerto de carga');
      expect(r?.evidencia).toContain("R 644 y R 755");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("la anotación fechada con el buque y el puerto cumple", () => {
      const r = regla(conRecepcion("SHIPPED ON BOARD OCEAN PEARL AT MONTEVIDEO 20-AUG-2026", "ICD PASO DE LOS TOROS"));
      expect(r?.estado).toBe("OK");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("y dice cuál de los dos falta", () => {
      const sinPuerto = regla(conRecepcion("SHIPPED ON BOARD OCEAN PEARL 20-AUG-2026", "ICD PASO DE LOS TOROS"));
      expect(sinPuerto?.estado).toBe("DISCREPANCIA");
      expect(sinPuerto?.evidencia).toContain("que no nombra el puerto de carga:");
      expect(quedaEspanol(enIngles(sinPuerto)), enIngles(sinPuerto)).toBeNull();
      const sinBuque = regla(conRecepcion("SHIPPED ON BOARD AT MONTEVIDEO 20-AUG-2026", "ICD PASO DE LOS TOROS"));
      expect(sinBuque?.estado).toBe("DISCREPANCIA");
      expect(sinBuque?.evidencia).toContain('que no nombra el buque "OCEAN PEARL":');
      expect(quedaEspanol(enIngles(sinBuque)), enIngles(sinBuque)).toBeNull();
    });

    it("el mismo lugar —«MONTEVIDEO CY» y «MONTEVIDEO»— solo necesita la fecha (R 644)", () => {
      const r = regla(conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "MONTEVIDEO CY"));
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("son el mismo lugar");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    it("y con el mismo lugar y un pre-acarreo declarado calla: ahí habla la regla del buque (TA 858rev)", () => {
      const rs = conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "MONTEVIDEO CY", { preAcarreo: campo("FEEDER STAR") });
      expect(regla(rs)).toBeUndefined();
      expect(rs.find((r) => r.id === "ucp-20a-ii-buque")?.estado).toBe("DISCREPANCIA");
    });

    it("con camión y lugar distinto, la discrepancia reemplaza al aviso del pre-acarreo", () => {
      const rs = conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "ICD PASO DE LOS TOROS", { preAcarreo: campo("TRUCK") });
      expect(regla(rs)?.estado).toBe("DISCREPANCIA");
      expect(rs.find((r) => r.id === "ucp-20a-ii-buque")).toBeUndefined();
    });

    it("la casilla en blanco no dice nada, y sin ella el aviso del camión queda como estaba", () => {
      for (const vacio of ["", "-", "N/A", "NIL"]) {
        expect(regla(conRecepcion("SHIPPED ON BOARD 20-AUG-2026", vacio)), vacio).toBeUndefined();
      }
      const rs = conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "", { preAcarreo: campo("TRUCK") });
      expect(rs.find((r) => r.id === "ucp-20a-ii-buque")?.estado).toBe("ATENCION");
    });

    it("sin el buque leído y con el puerto en la anotación va a verificar, no rechaza", () => {
      const r = regla(
        conRecepcion("SHIPPED ON BOARD AT MONTEVIDEO 20-AUG-2026", "ICD PASO DE LOS TOROS", { buque: campo("") }),
      );
      expect(r?.estado).toBe("ATENCION");
      expect(quedaEspanol(enIngles(r)), enIngles(r)).toBeNull();
    });

    /*
     * La Opinión R 458, con sus casilleros: crédito desde Montevideo, recepción en Montevideo, casillero de
     * carga en el puerto del trasbordo, y la anotación con el buque de pre-acarreo y el puerto del crédito.
     */
    it("la anotación con el buque de pre-acarreo y el puerto del crédito cumple, y no la rechaza la regla del buque (R 458)", () => {
      const rs = conRecepcion(
        "LADEN ON BOARD THE VESSEL FEEDER STAR, 20-AUG-2026. PORT OF LOADING MONTEVIDEO, URUGUAY",
        "MONTEVIDEO, URUGUAY",
        {
          puertoEmbarque: campo("SANTOS"),
          preAcarreo: campo("FEEDER STAR"),
        },
      );
      expect(regla(rs)?.estado).toBe("OK");
      const delBuque = rs.find((r) => r.id === "ucp-20a-ii-buque");
      expect(delBuque?.estado).toBe("OK");
      expect(delBuque?.evidencia).toContain("R 458");
      expect(quedaEspanol(enIngles(delBuque)), enIngles(delBuque)).toBeNull();
    });

    it("pero el de pre-acarreo con el puerto del casillero, que es el del crédito, sigue siendo discrepancia (R 350)", () => {
      const rs = conRecepcion("SHIPPED ON BOARD FEEDER STAR AT MONTEVIDEO 20-AUG-2026", "MONTEVIDEO CY", {
        preAcarreo: campo("FEEDER STAR"),
      });
      expect(rs.find((r) => r.id === "ucp-20a-ii-buque")?.estado).toBe("DISCREPANCIA");
    });

    it("no corre con «intended vessel» ni sobre un conocimiento de fletamento", () => {
      expect(
        regla(
          conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "ICD PASO DE LOS TOROS", {
            buque: campo("INTENDED VESSEL OCEAN PEARL"),
          }),
        ),
      ).toBeUndefined();
      expect(
        regla(
          conRecepcion("SHIPPED ON BOARD 20-AUG-2026", "ICD PASO DE LOS TOROS", {
            tipoTransporte: campo("CHARTER PARTY BILL OF LADING"),
            charterParty: campo("SUBJECT TO CHARTER PARTY"),
          }),
        ),
      ).toBeUndefined();
    });
  });

  /*
   * **La leyenda preimpresa de un conocimiento «shipped» no nombra ningún buque (Opinión R 832).** Es la
   * del caso —«SHIPPED, as far as ascertained by reasonable means of checking, in apparent good order and
   * condition unless otherwise stated herein»— con la fecha en la casilla «Shipped on Board Date». El
   * aviso pedía verificar si «ASCERTAINED», «REASONABLE», «MEANS»… eran un buque de pre-acarreo.
   */
  it("la leyenda preimpresa «shipped … in apparent good order» no emite nada (R 832)", () => {
    const r = buscar(
      conAnotacion(
        "SHIPPED, AS FAR AS ASCERTAINED BY REASONABLE MEANS OF CHECKING, IN APPARENT GOOD ORDER AND CONDITION UNLESS OTHERWISE STATED HEREIN · SHIPPED ON BOARD DATE: 20-AUG-2026",
        "STELLA AUSTRAL",
      ),
      "ucp-20a-ii-buque",
    );
    expect(r).toBeUndefined();
  });

  /*
   * **Ni «the vessel named above», que es la leyenda preimpresa del laudo DOCDEX 218.** Con un buque de
   * nombre real salía en DISCREPANCIA —«nombra como buque a NAMED»—: el marcador «VESSEL» delante de una
   * palabra que sobraba. No se veía porque el caso del laudo llama al buque «VESSEL J», y «VESSEL» contaba
   * como palabra de ese nombre.
   */
  it.each(["SHIPPED ON BOARD THE VESSEL NAMED ABOVE", "SHIPPED ON BOARD THE ABOVE MENTIONED VESSEL 20-AUG-2026"])(
    "«%s» no nombra otro buque (DOCDEX 218)",
    (anotacion) => {
      expect(buscar(conAnotacion(anotacion, "STELLA AUSTRAL"), "ucp-20a-ii-buque")).toBeUndefined();
    },
  );

  it("ni la variante «for carriage to the port of discharge» (R 644)", () => {
    const r = buscar(
      conAnotacion(
        "SHIPPED ON BOARD IN APPARENT GOOD ORDER AND CONDITION FOR CARRIAGE TO THE PORT OF DISCHARGE",
        "STELLA AUSTRAL",
      ),
      "ucp-20a-ii-buque",
    );
    expect(r).toBeUndefined();
  });

  it("y con «intended vessel» tampoco: ahí manda la otra rama del inciso", () => {
    expect(
      buscar(conAnotacion("SHIPPED ON BOARD UNI-PROMOTE ON 20-AUG-2026", "INTENDED VESSEL STELLA"), "ucp-20a-ii-buque"),
    ).toBeUndefined();
  });

  /*
   * **Y las palabras del casillero tampoco (Opinión R 472).**
   *
   * «SHIPPED AT THE PORT OF LOADING ON BOARD THE VESSEL» es la leyenda preimpresa de cualquier
   * conocimiento —es la que esa Opinión transcribe— y «LOADING» no estaba en la lista, así que el aviso
   * pedía verificar si «LOADING» era el buque que salió del puerto de carga. Un aviso que grita sobre la
   * redacción más corriente que hay enseña a ignorar los avisos, que es lo que ya había pasado con
   * «GOODS» en el laudo DOCDEX 259.
   */
  it.each([
    "SHIPPED AT THE PORT OF LOADING ON BOARD THE VESSEL",
    "LADEN ON BOARD THE VESSEL AT THE PORT OF LOADING",
    "SHIPPED ON BOARD FOR DISCHARGE AT THE PORT OF DESTINATION 20-AUG-2026",
  ])("«%s» no nombra ningún buque", (anotacion) => {
    expect(buscar(conAnotacion(anotacion, "STELLA AUSTRAL"), "ucp-20a-ii-buque")).toBeUndefined();
  });

  /* Y el freno: un nombre de verdad en la anotación sigue levantando el aviso. */
  it("pero un buque de pre-acarreo en la misma frase sí lo levanta", () => {
    const r = buscar(
      conAnotacion("SHIPPED AT THE PORT OF LOADING ON BOARD UNI-PROMOTE 198B", "EVER DELUXE"),
      "ucp-20a-ii-buque",
    );
    expect(r?.estado).toBe("ATENCION");
  });
});

/**
 * Lo que el crédito pidió «on board» y el artículo 19 no exige.
 *
 * El artículo 19 admite que la mercadería conste despachada, tomada a cargo o embarcada, así que a un
 * documento multimodal no se le pide la anotación de a bordo. Pero un crédito puede pedirla, y
 * entonces la pide — y esa exigencia no la miraba nadie: el motor clasificaba el papel por su título,
 * lo examinaba con el artículo 19 y la línea del 46A quedaba sin verificar.
 *
 * El fundamento es el **14 (a)** y no el 19 ni el 20, que es lo que permite afirmarlo sin el texto de
 * la ISBP: los documentos se examinan contra los términos del crédito.
 */
/**
 * Lo que el crédito admite en el 47A, y cuatro reglas que no lo leían.
 *
 * Los artículos de las UCP son la regla **por omisión**: el artículo 1 dice que obligan «unless
 * expressly modified or excluded by the credit», y el lugar donde un crédito los modifica es casi
 * siempre el campo 47A. Dos permisos ya se habían encontrado de a uno, cada uno con su Opinión —el
 * multimodal (R 638) y el fletamento (R 420)—. Esta batería salió de preguntar lo mismo por los demás:
 * un crédito limpio, una condición adicional corriente, y el papel haciendo exactamente lo que la
 * condición admite. El motor rechazaba en los cuatro.
 *
 * Los cuatro se miran frase por frase y sin negación, con la misma función: «COVER NOTE NOT
 * ACCEPTABLE» no es un permiso.
 */
/**
 * La tolerancia que el crédito escribe sobre la cantidad vale también cuando la cantidad va en bultos.
 *
 * La exclusión del 30 (b) para bultos y unidades es del 5 % **por omisión**. Lo que el crédito dice
 * expresamente —«10 PCT MORE OR LESS IN QUANTITY AND AMOUNT ACCEPTABLE»— es un término del crédito.
 */
describe("la tolerancia expresa de la cantidad sobre bultos (arts. 1 y 30 b)", () => {
  const con = (condiciones: string[], tolerancia: number | null, cantidad: string) =>
    reglasUCP({
      lc: { ...LC, tolerancia, toleranciaAplicaA: "AMBAS", condicionesAdicionales: condiciones },
      credito: { ...CTX, mercaderia: "800 CARTONS OF HAND TOOLS", mercaderiaCompleta: "800 CARTONS OF HAND TOOLS" },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: campo("CARTONS") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");

  it("con la condición que nombra la cantidad, 864 cartones contra 800 ±10 % cumple", () => {
    expect(con(["10 PCT MORE OR LESS IN QUANTITY AND AMOUNT ACCEPTABLE"], 0.1, "864")?.estado).toBe("OK");
  });

  it("y fuera de esa tolerancia sigue siendo discrepancia", () => {
    expect(con(["10 PCT MORE OR LESS IN QUANTITY AND AMOUNT ACCEPTABLE"], 0.1, "900")?.estado).toBe("DISCREPANCIA");
  });

  it("un 39A solo no se extiende a los bultos: es tolerancia del importe", () => {
    expect(con([], 0.1, "864")?.estado).toBe("DISCREPANCIA");
  });

  it("ni una condición que habla solo del importe", () => {
    expect(con(["10 PCT MORE OR LESS IN AMOUNT ACCEPTABLE"], 0.1, "864")?.estado).toBe("DISCREPANCIA");
  });
});

/**
 * La clase del documento presentado contra la clase que pide el crédito.
 *
 * El motor determina de qué clase es el papel —marítimo, aéreo, multimodal— y lo examina con el
 * artículo que le corresponde. Lo que no hacía era preguntar si **eso es lo que el crédito pidió**: un
 * air waybill contra un 46A de «full set of clean on board ocean bills of lading» salía con la regla de
 * la clase en OK y sin una sola línea que lo dijera. El examen era correcto y era de otro documento.
 *
 * Sale a verificar y no a discrepancia, por dos motivos. La clase se deduce —del título, de la forma
 * del número, de los lugares— y puede estar mal. Y la ICC decide por el contenido y no por el título
 * (R 638: *«it is the content of the document that determines the applicable article of UCP 600 and
 * not the title»*): un «multimodal transport bill of lading» que muestra un embarque de puerto a puerto
 * con su anotación de a bordo puede cumplir el artículo 20.
 */
describe("la clase del documento presentado contra la que pide el crédito", () => {
  const MARITIMO = [
    "1. SIGNED COMMERCIAL INVOICE",
    "2. FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER",
  ];
  const con = (exigidos: string[], titulo: string, condiciones: string[] = [], extra: Parameters<typeof doc>[0] = {}) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: exigidos, condicionesAdicionales: condiciones },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ tipoTransporte: campo(titulo), ...extra }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-transporte-clase");

  it.each(["AIR WAYBILL", "MULTIMODAL TRANSPORT BILL OF LADING", "NON-NEGOTIABLE SEA WAYBILL", "CMR"])(
    "el crédito pide un conocimiento marítimo y se presenta «%s»: lo dice",
    (titulo) => {
      const r = con(MARITIMO, titulo);
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("el crédito pide");
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bdocumento\b|\bverificar\b/i);
    },
  );

  it("el marítimo contra el marítimo sigue en OK", () => {
    expect(con(MARITIMO, "OCEAN BILL OF LADING")?.estado).toBe("OK");
  });

  it("si el 47A admite la clase presentada, no avisa", () => {
    expect(
      con(MARITIMO, "MULTIMODAL TRANSPORT BILL OF LADING", ["MULTIMODAL TRANSPORT DOCUMENT IS ACCEPTABLE"])?.estado,
    ).toBe("OK");
    expect(
      con(MARITIMO, "NON-NEGOTIABLE SEA WAYBILL", ["SEA WAYBILL ACCEPTABLE IN LIEU OF BILL OF LADING"])?.estado,
    ).toBe("OK");
  });

  it("y una prohibición no es un permiso", () => {
    expect(
      con(MARITIMO, "MULTIMODAL TRANSPORT BILL OF LADING", ["MULTIMODAL TRANSPORT DOCUMENT IS NOT ACCEPTABLE"])?.estado,
    ).toBe("ATENCION");
  });

  it("una línea que ofrece alternativas o que no nombra una clase no opina", () => {
    expect(con(["2. BILL OF LADING OR AIR WAYBILL CONSIGNED TO APPLICANT"], "AIR WAYBILL")?.estado).toBe("OK");
    expect(con(["2. TRANSPORT DOCUMENT EVIDENCING DISPATCH TO THE APPLICANT"], "AIR WAYBILL")?.estado).toBe("OK");
  });

  it("el fletamento contra un conocimiento marítimo no entra acá: lo decide el 20 (a) (vi)", () => {
    expect(
      con(MARITIMO, "CHARTER PARTY BILL OF LADING", [], { charterParty: campo("AS PER CHARTER PARTY") })?.estado,
    ).toBe("OK");
  });

  it("cada clase contra su propia línea cumple", () => {
    expect(con(["2. AIR WAYBILL CONSIGNED TO APPLICANT"], "AIR WAYBILL")?.estado).toBe("OK");
    expect(con(["2. MULTIMODAL TRANSPORT DOCUMENT IN 3 ORIGINALS"], "COMBINED TRANSPORT BILL OF LADING")?.estado).toBe(
      "OK",
    );
    expect(con(["2. COPY OF ROADWAYBILL"], "CMR")?.estado).toBe("OK");
  });
});

/**
 * La zona franca es parte del nombre del lugar (Opinión R 594).
 *
 * El crédito pedía transporte a «Alexandria Port (free zone)», el casillero del conocimiento decía
 * «Alexandria» y la zona franca aparecía solo junto a la descripción de la mercadería —«CFR Alexandria
 * Port Free Zone»—. *«A free zone is a specific part of the port where import duties and associated
 * costs are maintained at a level lower than the main port area … The bill of lading is discrepant.»*
 * El comparador de lugares daba OK: «ALEXANDRIA» está contenido en el nombre del crédito.
 */
describe("la zona franca que el crédito nombra y el documento no (R 594)", () => {
  const destino = (enElCredito: string, enElDocumento: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, puertoDestino: enElCredito },
      docs: [{ tipo: "BL", campos: doc({ puertoDestino: campo(enElDocumento) }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-20a-iii-puertoDestino");

  it("«ALEXANDRIA» contra «ALEXANDRIA PORT (FREE ZONE)» es discrepancia y nombra la Opinión", () => {
    const r = destino("ALEXANDRIA PORT (FREE ZONE)", "ALEXANDRIA");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("R 594");
    expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bzona\b|\bpuerto\b/i);
  });

  it.each(["ALEXANDRIA PORT (FREE ZONE)", "ALEXANDRIA FREE ZONE", "ALEXANDRIA FREE TRADE ZONE"])(
    "y «%s» en el casillero cumple",
    (enElDocumento) => {
      expect(destino("ALEXANDRIA PORT (FREE ZONE)", enElDocumento)?.estado).toBe("OK");
    },
  );

  it("sin zona franca en el crédito, nada cambia", () => {
    expect(destino("ALEXANDRIA PORT", "ALEXANDRIA")?.estado).toBe("OK");
    expect(destino("ALEXANDRIA", "ALEXANDRIA FREE ZONE")?.estado).toBe("OK");
  });
});

/**
 * «Intended vessel»: la anotación de a bordo tiene que traer la fecha **y** el buque (Opinión R 675).
 *
 * *«The bill of lading under both queries would be discrepant … the principle remains that the on board
 * notation would require the name of the vessel and the date the goods are loaded on board.»* Las dos
 * consultas tienen la anotación sin fecha, una con la leyenda de a bordo preimpresa refiriéndose al
 * buque previsto y otra con la leyenda preimpresa simple: discrepante en las dos, así que acá la
 * duda de «preimpresa o agregada» que deja en aviso a la regla general no existe.
 *
 * El motor miraba solo la fecha: sin fecha avisaba, y con fecha y **sin buque** daba OK.
 */
describe("«intended vessel»: la anotación con fecha y con buque (R 675)", () => {
  const con = (buque: string, onBoard: string) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [
        {
          tipo: "BL",
          campos: doc({ buque: campo(buque), onBoard: campo(onBoard), puertoEmbarque: campo("MONTEVIDEO") }),
        },
      ],
      hoy: HOY,
    }).find((r) => r.id === "ucp-20a-ii");

  it("la anotación nombra el buque real y no tiene fecha: discrepancia, nombrando la Opinión", () => {
    const r = con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD MV AURORA");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("R 675");
  });

  it("la anotación tiene fecha y no nombra ningún buque: discrepancia", () => {
    const r = con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD 20-MAY-2025");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("R 675");
  });

  it("con fecha y con buque, cumple — aunque sea el mismo que el previsto", () => {
    expect(con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD MV AURORA 20-MAY-2025")?.estado).toBe("OK");
    expect(con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD MV STELLA 20-MAY-2025")?.estado).toBe("OK");
  });

  it("sin «intended», la anotación sin fecha sigue saliendo a verificar y no a discrepancia", () => {
    expect(con("MV STELLA", "SHIPPED ON BOARD")?.estado).toBe("ATENCION");
    expect(con("MV STELLA", "SHIPPED ON BOARD 20-MAY-2025")?.estado).toBe("OK");
  });

  it("los dos textos nuevos se traducen", () => {
    for (const r of [
      con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD MV AURORA"),
      con("INTENDED VESSEL STELLA", "SHIPPED ON BOARD 20-MAY-2025"),
    ])
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bbuque\b|\banotación\b|\bfecha\b/i);
  });
});

/**
 * El 45A que nombra el producto **después** del término de entrega (Opinión R 698).
 *
 * La descripción que el examen compara se corta en el incoterm, pensando en «57 MTS OF FISH MEAL … CFR
 * COLOMBO». El crédito de esa Opinión lo escribe al revés —«Origin Russia, FOBT Vostochniy, Russia, Abt
 * 60.000 MTS Bituminous Coal»— y entonces lo que quedaba para comparar era «ORIGIN RUSSIA»: un
 * conocimiento que dice «BITUMINOUS COAL», que es el producto, salía a verificar.
 */
describe("el 45A con el producto después del término de entrega (R 698)", () => {
  const CREDITO = {
    mercaderia: "ORIGIN RUSSIA",
    mercaderiaCompleta: "ORIGIN RUSSIA FOBT VOSTOCHNIY, RUSSIA ABT 60.000 MTS BITUMINOUS COAL",
  };
  const con = (tipo: "FACTURA" | "BL", mercaderia: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, ...CREDITO },
      docs: [{ tipo, campos: doc({ mercaderia: campo(mercaderia) }) }],
      hoy: HOY,
    }).find((r) => r.id === (tipo === "FACTURA" ? "ucp-18c" : "ucp-14e-BL"));

  it("el conocimiento que nombra el producto cumple", () => {
    expect(con("BL", "BITUMINOUS COAL")?.estado).toBe("OK");
  });

  it("y la factura que lo describe como el crédito, también", () => {
    expect(con("FACTURA", "RUSSIAN BITUMINOUS COAL FOBT VOSTOCHNIY, RUSSIA")?.estado).toBe("OK");
  });

  it("otra mercadería sigue saliendo a verificar", () => {
    expect(con("BL", "ANTHRACITE FINES")?.estado).toBe("ATENCION");
    expect(con("FACTURA", "CRUDE PALM OIL")?.estado).toBe("ATENCION");
  });
});

describe("lo que el crédito admite en el 47A", () => {
  const con = (condiciones: string[], bl: Parameters<typeof doc>[0] = {}, seguro?: Parameters<typeof doc>[0]) =>
    reglasUCP({
      lc: { ...LC, condicionesAdicionales: condiciones },
      credito: CTX,
      docs: [
        { tipo: "FACTURA", campos: doc({ incoterm: campo("CIF COLOMBO") }) },
        {
          tipo: "BL",
          campos: doc({ fechaEmbarque: campo("08-APR-2025"), onBoard: campo("SHIPPED ON BOARD 08-APR-2025"), ...bl }),
        },
      ],
      seguro: seguro ? { campos: doc(seguro) } : undefined,
      hoy: HOY,
    });
  const regla = (r: ReturnType<typeof con>, id: string) => r.find((x) => x.id === id);

  describe("el conocimiento con cláusulas (art. 27)", () => {
    const SUCIO = { clausulaDefecto: campo("PACKAGING DAMAGED") };

    it("sin permiso es discrepancia, como siempre", () => {
      expect(regla(con([], SUCIO), "ucp-27")?.estado).toBe("DISCREPANCIA");
    });

    it.each(["CLAUSED BILLS OF LADING ARE ACCEPTABLE", "CLAUSED B/L ACCEPTABLE.", "UNCLEAN BILL OF LADING ALLOWED"])(
      "«%s»: no rechaza, y muestra la condición para que una persona vea su alcance",
      (condicion) => {
        const r = regla(con([condicion], SUCIO), "ucp-27");
        expect(r?.estado).toBe("ATENCION");
        expect(r?.evidencia).toContain("47A");
        expect(r?.evidencia).toContain("PACKAGING DAMAGED");
      },
    );

    it("y una prohibición no es un permiso", () => {
      expect(regla(con(["CLAUSED BILLS OF LADING ARE NOT ACCEPTABLE"], SUCIO), "ucp-27")?.estado).toBe("DISCREPANCIA");
    });
  });

  describe("la nota de cobertura (art. 28 c)", () => {
    const NOTA = { tipoSeguro: campo("COVER NOTE"), fechaSeguro: campo("07-APR-2025") };

    it("sin permiso es discrepancia", () => {
      expect(regla(con([], {}, NOTA), "ucp-28c")?.estado).toBe("DISCREPANCIA");
    });

    it("«INSURANCE COVER NOTE ACCEPTABLE»: cumple, y dice por qué", () => {
      const r = regla(con(["INSURANCE COVER NOTE ACCEPTABLE"], {}, NOTA), "ucp-28c");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("47A");
    });

    it("«COVER NOTES ARE NOT ACCEPTABLE» sigue siendo discrepancia", () => {
      expect(regla(con(["COVER NOTES ARE NOT ACCEPTABLE"], {}, NOTA), "ucp-28c")?.estado).toBe("DISCREPANCIA");
    });
  });

  describe("el seguro fechado después del embarque (art. 28 e)", () => {
    const TARDE = { tipoSeguro: campo("INSURANCE POLICY"), fechaSeguro: campo("15-APR-2025") };

    it("sin permiso es discrepancia", () => {
      expect(regla(con([], {}, TARDE), "ucp-28e")?.estado).toBe("DISCREPANCIA");
    });

    it("con el permiso escrito, cumple", () => {
      const r = regla(
        con(["INSURANCE DOCUMENT DATED LATER THAN THE DATE OF SHIPMENT IS ACCEPTABLE"], {}, TARDE),
        "ucp-28e",
      );
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("47A");
    });
  });

  it("los textos nuevos se traducen", () => {
    const textos = [
      regla(con(["CLAUSED B/L ACCEPTABLE"], { clausulaDefecto: campo("PACKAGING DAMAGED") }), "ucp-27"),
      regla(con(["INSURANCE COVER NOTE ACCEPTABLE"], {}, { tipoSeguro: campo("COVER NOTE") }), "ucp-28c"),
      regla(
        con(
          ["INSURANCE DOCUMENT DATED LATER THAN THE DATE OF SHIPMENT IS ACCEPTABLE"],
          {},
          {
            tipoSeguro: campo("INSURANCE POLICY"),
            fechaSeguro: campo("15-APR-2025"),
          },
        ),
        "ucp-28e",
      ),
    ];
    for (const r of textos)
      expect(textoEnIngles(r?.evidencia ?? "x")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\badmite\b|\bcláusula\b/i);
  });
});

describe("el «on board» que pide el crédito sobre un documento multimodal", () => {
  const PIDE_ON_BOARD = ["1. SIGNED COMMERCIAL INVOICE.", "2. FULL SET CLEAN ON BOARD BILL OF LADING."];
  const NO_LO_PIDE = ["1. SIGNED COMMERCIAL INVOICE.", "2. MULTIMODAL TRANSPORT DOCUMENT IN 3 ORIGINALS."];

  const multimodal = (constancia: string) =>
    [
      {
        tipo: "BL" as const,
        campos: doc({
          tipoTransporte: campo("MULTIMODAL TRANSPORT BILL OF LADING"),
          puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
          puertoDestino: campo("COLOMBO, SRI LANKA"),
          ...(constancia ? { onBoard: campo(constancia) } : {}),
        }),
      },
    ] satisfies DocAnalizado[];

  const con = (docs: DocAnalizado[], exigidos: string[]) =>
    reglasUCP({ lc: { ...LC, documentosExigidos: exigidos }, credito: CTX, docs, hoy: HOY }).find(
      (r) => r.id === "ucp-14a-on-board",
    );

  it("«Received for Shipment» contra un 46A que pide «on board» es discrepancia", () => {
    const r = con(multimodal("Received for Shipment"), PIDE_ON_BOARD);
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("Received for Shipment");
  });

  it("y con la anotación de a bordo cumple", () => {
    expect(con(multimodal("SHIPPED ON BOARD 20-AUG-2026"), PIDE_ON_BOARD)?.estado).toBe("OK");
  });

  /*
   * La anotación **sin fecha**, que es la Opinión R 641 / TA 650rev.
   *
   * «A dated on board notation is clearly required when the credit so requests»: la palabra sola no
   * alcanza cuando el crédito pidió el documento a bordo. Y sale ATENCION y no DISCREPANCIA porque el
   * párrafo 2 de la misma conclusión dice que con la leyenda **preimpresa** rige la fecha de emisión,
   * y el campo trae un solo texto copiado donde las dos se escriben igual.
   */
  it("la anotación sin fecha no cumple sola: va a verificar nombrando R 641", () => {
    const r = con(multimodal("SHIPPED ON BOARD"), PIDE_ON_BOARD);
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("R 641");
    expect(r?.evidencia).toContain("preimpresa");
  });

  it("y nunca rechaza por la fecha que falta: eso lo decide una persona con el papel", () => {
    expect(con(multimodal("ON BOARD"), PIDE_ON_BOARD)?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y el freno: la fecha se le pide a la anotación, no al documento que no está a bordo. Un
   * «Received for Shipment» sin fecha sigue siendo la discrepancia del 14 (a) y no un aviso.
   */
  it("«Received for Shipment» sin fecha sigue siendo discrepancia, no aviso", () => {
    expect(con(multimodal("Received for Shipment"), PIDE_ON_BOARD)?.estado).toBe("DISCREPANCIA");
  });

  it("sin leer la constancia no se dictamina", () => {
    expect(con(multimodal(""), PIDE_ON_BOARD)?.estado).toBe("ATENCION");
  });

  /*
   * Y los dos frenos, que son la mitad de la decisión.
   *
   * Si el crédito no pidió «on board», el artículo 19 manda y «Received for Shipment» cumple: la
   * regla no se emite. Y sobre un aéreo no corre nunca, aunque el crédito lo escriba — un air waybill
   * no dice «on board» jamás, y rechazarlo por no parecerse a un marítimo es el error que las tres
   * reglas del artículo 23 existen para evitar.
   */
  it("si el crédito no lo pide, la regla no se emite", () => {
    expect(con(multimodal("Received for Shipment"), NO_LO_PIDE)).toBeUndefined();
  });

  it("y sobre un documento aéreo no corre, aunque el crédito escriba «on board»", () => {
    const aereo = [
      {
        tipo: "BL" as const,
        campos: doc({
          tipoTransporte: campo("AIR WAYBILL"),
          puertoEmbarque: campo("MONTEVIDEO, URUGUAY"),
          puertoDestino: campo("COLOMBO, SRI LANKA"),
          onBoard: campo("Received for carriage"),
        }),
      },
    ] satisfies DocAnalizado[];
    expect(con(aereo, ["1. FULL SET CLEAN ON BOARD BILL OF LADING."])).toBeUndefined();
  });

  /*
   * **El par R 638 / R 461: el permiso del multimodal no quita el «on board» solo.**
   *
   * Las dos Opiniones tienen la misma forma —el 46A pide el conocimiento «on board», otra parte del
   * crédito admite el documento multimodal, se presenta un «received for shipment»— y el veredicto
   * opuesto:
   *
   * - R 638 / TA 629, «clean on board **marine** bill(s) of lading»: el documento cumple, porque el «on
   *   board» pertenece a la alternativa marítima;
   * - R 461, «clean on board bill of lading» a secas: *«the requirements for the completion of the
   *   document were not amended, only the type of transport document that was required. The requirement
   *   that the document indicate "on board" was not amended.»*
   *
   * Lo que las separa es que la línea nombre un documento **marítimo**. El freno pedía solo que no
   * nombrara un multimodal, así que sobre los hechos de R 461 el motor se callaba: una discrepancia que
   * la ICC declara válida y que no salía en ninguna parte. Y el freno de R 638 no tenía test en el motor
   * —solo el caso del banco de pruebas—, así que va acá con su par.
   */
  describe("cuando el crédito admite el multimodal en otra parte (R 638 contra R 461)", () => {
    const MARITIMA = ["1. FULL SET OF AT LEAST 3/3 ORIGINAL CLEAN ON BOARD MARINE BILL(S) OF LADING."];
    const GENERICA = ["1. CLEAN ON BOARD BILL OF LADING DRAWN TO ORDER AND BLANK ENDORSED."];
    const conPermiso = (exigidos: string[], condiciones: string[], constancia = "Received for Shipment") =>
      reglasUCP({
        lc: { ...LC, documentosExigidos: exigidos, condicionesAdicionales: condiciones },
        credito: CTX,
        docs: multimodal(constancia),
        hoy: HOY,
      }).find((r) => r.id === "ucp-14a-on-board");

    it("R 638: la línea nombra un marítimo y el permiso está en el 47A → la regla no se emite", () => {
      expect(conPermiso(MARITIMA, ["MULTIMODAL TRANSPORT DOCUMENT IS ACCEPTABLE."])).toBeUndefined();
    });

    it("y «ocean» es un marítimo igual que «marine»", () => {
      expect(
        conPermiso(
          ["1. FULL SET CLEAN ON BOARD OCEAN BILLS OF LADING."],
          ["MULTIMODAL TRANSPORT DOCUMENT ACCEPTABLE."],
        ),
      ).toBeUndefined();
    });

    it("R 461: la línea dice «bill of lading» a secas → el «on board» sigue exigido, y lo dice", () => {
      const r = conPermiso(GENERICA, ["COMBINED TRANSPORT DOCUMENT ACCEPTABLE."]);
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("R 461");
      expect(r?.evidencia).toContain("R 638");
    });

    it("y con la anotación de a bordo fechada, el mismo crédito cumple", () => {
      expect(
        conPermiso(GENERICA, ["COMBINED TRANSPORT DOCUMENT ACCEPTABLE."], "SHIPPED ON BOARD 20-AUG-2026")?.estado,
      ).toBe("OK");
    });

    it("sin permiso no se nombra R 461: la evidencia no afirma un permiso que el crédito no dio", () => {
      const r = conPermiso(GENERICA, []);
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).not.toContain("R 461");
    });

    /*
     * **Y una prohibición no es un permiso.** El patrón del permiso buscaba «acceptable» y lo
     * encontraba adentro de «NOT ACCEPTABLE», así que un crédito que **prohíbe** el multimodal —el 47A
     * del caso port-to-port del banco de pruebas, palabra por palabra— apagaba la exigencia de «on
     * board» igual que uno que lo admite. Lo encontró el sondeo de este arreglo, corriendo el patrón
     * contra los 47A que el banco ya tenía.
     */
    it.each([
      "MULTIMODAL BILL OF LADING IS NOT ACCEPTABLE.",
      "MULTIMODAL TRANSPORT DOCUMENT NOT ALLOWED.",
      "COMBINED TRANSPORT DOCUMENTS ARE UNACCEPTABLE.",
      "NO SE ACEPTA DOCUMENTO DE TRANSPORTE MULTIMODAL.",
    ])("«%s» no apaga la exigencia, ni con la línea marítima", (condicion) => {
      expect(conPermiso(MARITIMA, [condicion])?.estado).toBe("DISCREPANCIA");
    });

    it("y la negación de otra frase de la misma condición no anula el permiso", () => {
      expect(
        conPermiso(MARITIMA, ["MULTIMODAL TRANSPORT DOCUMENT IS ACCEPTABLE. SHORT FORM B/L NOT ACCEPTABLE."]),
      ).toBeUndefined();
    });

    it("la evidencia de R 461 se traduce entera", () => {
      const en = textoEnIngles(conPermiso(GENERICA, ["COMBINED TRANSPORT DOCUMENT ACCEPTABLE."])?.evidencia ?? "");
      expect(en).not.toMatch(/[áéíóúñ¿¡]|\bel crédito\b|\bla línea\b|\bdocumento\b|\bexigencia\b/i);
      expect(en).toContain("R 461");
    });
  });
});

/**
 * El crédito que enumera cantidades, y la tolerancia que va por ítem.
 *
 * «No se pudo deducir una cantidad única» es cierto y no alcanza: deja al examinador frente a un 45A
 * con tres ítems sin decirle qué hacer, y lo primero que se le ocurre a cualquiera es **sumarlos y
 * comparar el total**. Ese es el error que la Opinión R 688 / TA 619 corrige — *«the tolerance is to
 * be applied against the individual quantities»*— y es el que cometió el banco negociador del caso.
 *
 * El motor no puede hacer el cotejo por ítem: ni el crédito ni la factura traen sus renglones en
 * campos. Lo que sí puede es enumerar lo que leyó y nombrar la regla.
 */
describe("el 45A que enumera cantidades (R 688 / TA 619)", () => {
  /* Las cifras de la Opinión: 1000 + 500 + 600 contratadas, 1150 + 350 + 580 embarcadas. */
  const T45 = "ITEM 1: 1000MT ITEM 2: 500MT ITEM 3: 600MT QUANTITY: MORE OR LESS 10PCT IS ACCEPTABLE";
  const conItems = (cantidad: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, mercaderia: T45, mercaderiaCompleta: T45 },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(cantidad), unidad: campo("MT") }) }],
      hoy: HOY,
    }).find((r) => r.id === "ucp-30b-cantidad");

  it("enumera los tres ítems en vez de decir solo que no pudo", () => {
    const r = conItems("2080");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("1000MT");
    expect(r?.evidencia).toContain("500MT");
    expect(r?.evidencia).toContain("600MT");
  });

  it("y nombra la regla, que es lo que evita sumar y comparar el total", () => {
    const r = conItems("2080");
    expect(r?.evidencia).toContain("no a la suma");
    expect(r?.evidencia).toContain("R 688 / TA 619");
    expect(r?.fuente).toBe("UCP 600 30a");
  });

  /* Y en inglés, porque esta rama no aparece en ningún escenario de cobertura. */
  it("se traduce entero", () => {
    const en = textoEnIngles(conItems("2080")?.evidencia ?? "");
    expect(en).not.toMatch(/[áéíóúñ¿¡]|\bla tolerancia\b|\bel crédito\b|\bverificar\b/i);
    expect(en).toContain("R 688 / TA 619");
  });
});
/**
 * El calificativo que cambia la categoría de la mercadería, que es la Opinión TA 756.
 *
 * Dos vueltas antes, *Bulgrains v Shinhan Bank* dejó escrito que agregar datos que el crédito no trae
 * no contradice nada. Esta Opinión le pone el borde: «The words "second hand" indicate a different
 * category or classification of the goods».
 */
describe("la factura que agrega un calificativo de categoría (TA 756)", () => {
  const con = (enElCredito: string, enLaFactura: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, mercaderia: enElCredito, mercaderiaCompleta: enElCredito },
      docs: [{ tipo: "FACTURA", campos: doc({ mercaderia: campo(enLaFactura) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18c");

  it("«SECOND HAND» agregado es discrepancia y nombra la Opinión", () => {
    const r = con("HYDRAULIC DRILLING RIG ABI 12/14300", "SECOND HAND HYDRAULIC DRILLING RIG ABI 12/14300");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("TA 756");
  });

  it.each(["USED", "RECONDITIONED", "DAMAGED", "DEFECTIVE", "OFF-GRADE"])("y «%s» también", (w) => {
    expect(con("HYDRAULIC DRILLING RIG", `${w} HYDRAULIC DRILLING RIG`)?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Y los frenos, que son la mitad de la decisión.
   *
   * Si el crédito **pide** mercadería usada, la factura que la llama usada se corresponde con él: el
   * freno es lo que evita que el motor rechace justamente el caso bueno. Y el origen no es una
   * categoría: esa adición sigue siendo inocua, que es lo que dejó escrito Bulgrains.
   */
  it("si el crédito la pide usada, no es discrepancia", () => {
    expect(con("USED HYDRAULIC DRILLING RIG", "SECOND HAND HYDRAULIC DRILLING RIG")?.estado).not.toBe("DISCREPANCIA");
  });

  it("y el origen agregado sigue siendo una adición inocua", () => {
    expect(con("WHEAT BRAN PELLETS IN BULK", "BULGARIAN WHEAT BRAN PELLETS IN BULK")?.estado).toBe("OK");
  });

  /*
   * **El otro ejemplo del párrafo C5, que es el que faltaba (Opinión R 584 / TA 564rev).**
   *
   * El párrafo da dos y la lista nació del segundo. El primero es *«a credit requires shipment of
   * "Suede Shoes", but the invoice describes the goods as "Imitation Suede Shoes"»*, y la Opinión es su
   * expediente: crédito «Men's suede jackets, plain suede fabric», factura con «(imitation suede with
   * 100 per cent polyester knitted backing)» en el medio, y la Banking Commission dando el rechazo por
   * válido — *«The word "imitation" indicates a different category or classification of the goods»*.
   *
   * El paréntesis en el medio importa: lo que la factura de esa Opinión agrega **no va al principio**,
   * así que un patrón anclado al arranque de la descripción no lo vería.
   */
  it("«imitation» en el medio de la descripción es discrepancia (R 584)", () => {
    const r = con(
      "MEN'S SUEDE JACKETS, PLAIN SUEDE FABRIC",
      "MEN'S SUEDE JACKETS (IMITATION SUEDE WITH 100 PER CENT POLYESTER KNITTED BACKING) PLAIN SUEDE FABRIC",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("imitation");
  });

  it("y si el crédito ya la pide de imitación, no es discrepancia", () => {
    expect(con("IMITATION SUEDE JACKETS", "MEN'S IMITATION SUEDE JACKETS, PLAIN FABRIC")?.estado).not.toBe(
      "DISCREPANCIA",
    );
  });

  /*
   * **Y los parientes que NO entran, que es la mitad que sostiene la lista.** «Synthetic», «artificial»,
   * «faux» y «replica» suenan a lo mismo y no están en el párrafo C5 ni en ninguna Opinión. Lo que hace
   * defendible esta lista es que la escribió la ICC; el día que haya expediente, entra con él y este
   * test se reescribe al revés con la autoridad.
   */
  it.each(["SYNTHETIC", "ARTIFICIAL", "FAUX", "REPLICA"])("y «%s» no está en la lista, a propósito", (w) => {
    expect(con("SUEDE JACKETS", `${w} SUEDE JACKETS`)?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y la segunda señal mecánica del mismo borde: la factura que **niega** el nombre del producto.
   *
   * El laudo DOCDEX 351 —por mayoría— da por válida la discrepancia de una factura que escribió «OX HIDES
   * NO HIDES NO TICKS, NO GRUBS, NO HUMPS» bajo un crédito de «OX HIDES» con esos tres calificativos:
   * *«The words "NO HIDES" evidently negate the nature of the goods as described»*. Y contesta el
   * argumento del error de tipeo, que es lo que lo vuelve mecanizable: *«it did not actually matter
   * whether the data in question was inserted intentionally or by an error»*.
   */
  const HIDES = "NSW BRINECURED F AND T OX HIDES NO TICKS, NO GRUBS, NO HUMPS";

  it("«NO HIDES» sobre un crédito de hides es discrepancia y nombra el laudo", () => {
    const r = con(HIDES, "NSW BRINECURED F AND T OX HIDES NO HIDES NO TICKS, NO GRUBS, NO HUMPS");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("DOCDEX 351");
  });

  /*
   * Y los tres frenos, que son lo que impide que esta regla sea un generador de falsos positivos.
   *
   * El primero: los calificativos negados que el crédito **pide** —«NO TICKS, NO GRUBS, NO HUMPS»— no
   * disparan nada. Y acá hay que ser preciso sobre **por qué**, porque el mutante lo corrigió: esta
   * aserción pasa por el freno del texto del crédito, no por el del nombre del producto. Las dos cosas se
   * prueban aparte, en el test siguiente.
   */
  it("los calificativos negados que el crédito pide no disparan nada", () => {
    expect(con(HIDES, HIDES)?.estado).toBe("OK");
  });

  /*
   * Y el freno que de verdad separa un calificativo de una negación del producto: **la palabra negada
   * tiene que ser del nombre de la mercadería.**
   *
   * Acá el crédito **no** menciona los calificativos y la factura los agrega, que es el caso corriente y
   * el que *Bulgrains* protege —agregar no es contradecir—. Sin esta condición, cualquier «NO <algo>» en
   * una descripción saldría discrepante, y una factura de cueros que dice «NO TICKS» es lo más normal del
   * mundo. **Lo encontró un mutante que no mordía**: el test de arriba pasaba por el otro freno, así que
   * esta mitad de la regla estaba sin cubrir.
   */
  it("un calificativo negado que el crédito no pide tampoco dispara: no es el nombre del producto", () => {
    expect(con("NSW BRINECURED F AND T OX HIDES", "NSW BRINECURED F AND T OX HIDES NO TICKS")?.estado).toBe("OK");
  });

  /*
   * El segundo es el borde detrás de la palabra negada, y es el que más vale: sin él, un «NO FISH OIL
   * ADDED» sobre un crédito de «FISH MEAL» saldría discrepante porque «FISH» está en el nombre del
   * producto — cuando lo que se niega es el aceite. La negación tiene que aplicarse al nombre solo.
   */
  it("una negación que apunta a otra cosa no dispara, aunque empiece con una palabra del producto", () => {
    expect(con("FISH MEAL 54 PCT MIN", "FISH MEAL 54 PCT MIN, NO FISH OIL ADDED")?.estado).not.toBe("DISCREPANCIA");
  });

  /* Y el tercero es el de la familia: si el crédito escribe esa misma negación, no hay nada que marcar. */
  it("si el crédito escribe la misma negación, no es discrepancia", () => {
    expect(con("COW HIDES, NO HIDES OF OTHER ORIGIN", "COW HIDES NO HIDES")?.estado).not.toBe("DISCREPANCIA");
  });

  /*
   * Y la cantidad del 45A no es parte del nombre del producto (laudo DOCDEX 203)
   *
   * Un 45A escribe «20000 PCS OF MEN'S PANT», y el motor contaba la cantidad como dos palabras del
   * nombre. Con eso, un papel que **no repite la cantidad** —que es lo normal— y que **agrega** un dato
   * —el origen— daba las dos condiciones a la vez: falta una palabra «del nombre» y sobra una que el
   * crédito no tiene, o sea que se leía como un reemplazo de producto. Es el borde de Bulgrains entrando
   * por la puerta de la cantidad, y el laudo lo resuelve: *«the same description of the goods, "MEN'S
   * PANT", is referenced in all of the above three documents […] Obviously, they are not [in
   * contradiction]»*.
   */
  it("la cantidad del 45A no cuenta como palabra del nombre, y el origen agregado sigue siendo inocuo", () => {
    expect(con("20000 PCS OF MEN'S PANT", "MEN'S PANT · ORIGIN: CHINA")?.estado).toBe("OK");
    expect(con("57 MTS OF FISH MEAL", "FISH MEAL · ORIGIN: URUGUAY")?.estado).toBe("OK");
  });

  /* Y el freno: con la cantidad afuera, un reemplazo de producto sigue cayendo del lado de la duda. */
  it("pero un reemplazo del producto sigue saliendo a verificar", () => {
    expect(con("20000 PCS OF MEN'S PANT", "MEN'S SHIRT · ORIGIN: CHINA")?.estado).toBe("ATENCION");
  });

  /* El crédito puede admitirla usada en las condiciones adicionales y no en el 45A. */
  it("y alcanza con que el crédito lo diga en el 47A", () => {
    const r = reglasUCP({
      lc: { ...LC, condicionesAdicionales: ["USED MACHINERY IS ACCEPTABLE"] },
      credito: { ...CTX, mercaderia: "HYDRAULIC DRILLING RIG", mercaderiaCompleta: "HYDRAULIC DRILLING RIG" },
      docs: [{ tipo: "FACTURA", campos: doc({ mercaderia: campo("USED HYDRAULIC DRILLING RIG") }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18c");
    expect(r?.estado).not.toBe("DISCREPANCIA");
  });
});
/**
 * El término de entrega del crédito contra el de la factura, que es la Opinión **TA 765rev**.
 *
 * `isbp-c8` mira la **versión** —«Incoterms 2020»— que es el párrafo C8 de la ISBP. Esto mira **el
 * término**, que es el artículo 18 (c): en esa Opinión el 45A decía «FOB Singapore», la factura «FCA
 * Singapore Changi Airport» y el crédito no nombraba ninguna versión, así que la otra regla ni corría.
 */
describe("el término de entrega de la factura (TA 765rev)", () => {
  const con = (enElCredito: string, enLaFactura: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, mercaderia: enElCredito, mercaderiaCompleta: enElCredito },
      docs: [{ tipo: "FACTURA", campos: doc({ incoterm: campo(enLaFactura) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18c-incoterm");

  it("FCA contra FOB es discrepancia y nombra la Opinión", () => {
    const r = con("400 CASES OF COMPUTER CHIPS, FOB SINGAPORE", "FCA SINGAPORE CHANGI AIRPORT");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("TA 765rev");
  });

  it("y el mismo término cumple, aunque el lugar se escriba distinto", () => {
    expect(con("FOB SINGAPORE", "FOB SINGAPORE CHANGI AIRPORT")?.estado).toBe("OK");
  });

  /*
   * Y los frenos: sin término en uno de los dos no hay nada que comparar —eso lo mira `isbp-c8` o una
   * persona— y la regla no opina sobre si el término es el **apropiado** para el medio de transporte,
   * que es lo que la Opinión dice que no se examina.
   */
  it("si la factura no nombra término, no se emite", () => {
    expect(con("400 CASES OF COMPUTER CHIPS, FOB SINGAPORE", "")).toBeUndefined();
  });

  it("y si el crédito no lo nombra, tampoco", () => {
    expect(con("400 CASES OF COMPUTER CHIPS", "FCA SINGAPORE")).toBeUndefined();
  });

  it("un FOB aéreo no se discute: el término es el del crédito y nada más", () => {
    expect(con("COMPUTER CHIPS, FOB SINGAPORE", "FOB SINGAPORE")?.estado).toBe("OK");
  });

  /*
   * El tercer estado: quien examina afirma que la factura no trae ningún término de entrega. Es el
   * hecho de la Opinión TA 873rev —«The presented invoice did not include this trade term […]
   * Accordingly, this constitutes a discrepancy»— y el párrafo C8 (a) no depende de que el crédito
   * nombre la versión: alcanza con que el término sea parte de la descripción del 45A.
   */
  describe("el término marcado «no figura en el papel»", () => {
    const AUSENTE = { valor: "", confianza: 0, ausente: true };
    const correr = (enElCredito: string, campos: Parameters<typeof doc>[0]) =>
      reglasUCP({
        lc: LC,
        credito: { ...CTX, mercaderia: enElCredito, mercaderiaCompleta: enElCredito },
        docs: [{ tipo: "FACTURA", campos: doc(campos) }],
        hoy: HOY,
      });
    const termino = (enElCredito: string, campos: Parameters<typeof doc>[0]) =>
      correr(enElCredito, campos).find((x) => x.id === "ucp-18c-incoterm");

    it("es discrepancia aunque el crédito no nombre la versión", () => {
      const r = termino("PIPEBURSTER PULLING UNIT, DAP PLACE B", { incoterm: AUSENTE });
      expect(r?.estado).toBe("DISCREPANCIA");
      expect(r?.evidencia).toContain("DAP");
      expect(r?.evidencia).toContain("TA 873rev");
      expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), r?.evidencia).toBeNull();
    });

    it("y con la versión nombrada sale una sola vez: la regla de la versión se calla", () => {
      const rs = correr("PIPEBURSTER PULLING UNIT, DAP PLACE B INCOTERMS 2010", {
        incoterm: AUSENTE,
        mercaderia: campo("T247 PIPEBURSTER PULLING UNIT"),
      });
      expect(rs.find((x) => x.id === "ucp-18c-incoterm")?.estado).toBe("DISCREPANCIA");
      expect(rs.find((x) => x.id === "isbp-c8")).toBeUndefined();
    });

    it("lo leído manda sobre la marca: el término escrito en la descripción se compara", () => {
      const r = termino("PIPEBURSTER PULLING UNIT, DAP PLACE B", {
        incoterm: AUSENTE,
        mercaderia: campo("PIPEBURSTER PULLING UNIT DAP PLACE B"),
      });
      expect(r?.estado).toBe("OK");
    });

    it("sin la marca, el campo vacío sigue sin rechazar", () => {
      expect(termino("PIPEBURSTER PULLING UNIT, DAP PLACE B", { incoterm: campo("") })).toBeUndefined();
      const rs = correr("PIPEBURSTER PULLING UNIT, DAP PLACE B INCOTERMS 2010", { incoterm: campo("") });
      expect(rs.find((x) => x.id === "isbp-c8")?.estado).toBe("ATENCION");
    });

    it("si el crédito no nombra término, la marca no cambia nada", () => {
      const con = correr("PIPEBURSTER PULLING UNIT", { incoterm: AUSENTE });
      const sin = correr("PIPEBURSTER PULLING UNIT", { incoterm: campo("") });
      expect(con.map((x) => `${x.id}:${x.estado}`)).toEqual(sin.map((x) => `${x.id}:${x.estado}`));
    });

    it("la pantalla la ofrece solo si el crédito pone un término en la descripción", () => {
      expect(ofreceAusencia("FACTURA", "incoterm", doc({}), { mercaderia: "FISH MEAL CFR COLOMBO" })).toBe(true);
      expect(ofreceAusencia("FACTURA", "incoterm", doc({}), { mercaderia: "FISH MEAL" })).toBe(false);
      expect(ofreceAusencia("FACTURA", "incoterm", doc({}))).toBe(false);
      expect(ofreceAusencia("PACKING", "incoterm", doc({}), { mercaderia: "FISH MEAL CFR COLOMBO" })).toBe(false);
    });
  });
});
/**
 * El coaseguro del artículo 28 (a), que es la Opinión **TA 759**.
 *
 * `ucp-28a` miraba una sola cosa —que el nombre del emisor pareciera el de una aseguradora— así que una
 * póliza que nombra dos y firma una salía OK. La ICC dice lo contrario, y de paso explica por qué el
 * caso llegó: el párrafo 174 de la ISBP resuelve el coaseguro **en varios documentos** y no dice nada
 * del coaseguro en uno solo.
 */
/**
 * El seguro firmado por un corredor (Opinión R 765 / TA 673rev)
 *
 *   «An insurance document may be issued and/or signed by a broker provided it indicates that it is
 *   acting in the capacity of agent or proxy for an insurance company or underwriter.»
 *
 * `ucp-28a` miraba que el nombre pareciera el de una aseguradora, y «INSURANCE BROKERS» lo parece: un
 * corredor a secas salía OK. Y `ucp-28a-coaseguro` contaba la palabra «insurance» del nombre del corredor
 * como un asegurador más, así que el papel que la Opinión admite salía rechazado por coaseguro.
 */
describe("el seguro firmado por un corredor (R 765)", () => {
  const con = (emisorSeguro: string) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [],
      seguro: { campos: doc({ emisorSeguro: campo(emisorSeguro), montoAsegurado: campo("110000") }) },
      hoy: HOY,
    });
  const r28a = (e: string) => con(e).find((x) => x.id === "ucp-28a");
  const coaseguro = (e: string) => con(e).find((x) => x.id === "ucp-28a-coaseguro");

  it("un corredor a secas no pasa por aseguradora aunque se llame «Insurance Brokers»: va a verificar", () => {
    const r = r28a("MERIDIAN INSURANCE BROKERS LTD");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("R 765");
  });

  it("un corredor que firma como agente de una aseguradora nombrada cumple", () => {
    for (const e of [
      "MERIDIAN INSURANCE BROKERS LTD AS AGENT FOR NORTHERN ASSURANCE CO LTD",
      "MERIDIAN BROKERS LTD AS AGENTS OF NORTHERN INSURANCE COMPANY",
      "MERIDIAN BROKERS LTD FOR AND ON BEHALF OF LLOYD'S UNDERWRITERS",
      "MERIDIAN INSURANCE BROKERS LTD AS PROXY FOR NORTHERN INSURANCE COMPANY",
    ]) {
      const r = r28a(e);
      expect(r?.estado, e).toBe("OK");
      expect(r?.evidencia, e).toContain("R 765");
    }
  });

  it("«as agent» sin nombrar a ninguna aseguradora no alcanza", () => {
    expect(r28a("MERIDIAN INSURANCE BROKERS LTD AS AGENT")?.estado).toBe("ATENCION");
  });

  it("y el corredor con una aseguradora atrás no es un coaseguro", () => {
    expect(coaseguro("MERIDIAN INSURANCE BROKERS LTD AS AGENT FOR NORTHERN INSURANCE COMPANY")).toBeUndefined();
  });

  it("una aseguradora sigue saliendo como antes", () => {
    const r = r28a("NORTHERN INSURANCE COMPANY LTD");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toBe('emisor "NORTHERN INSURANCE COMPANY LTD"');
  });

  it("y los dos avisos se traducen enteros", () => {
    for (const e of ["MERIDIAN INSURANCE BROKERS LTD", "MERIDIAN BROKERS LTD AS AGENT FOR NORTHERN INSURANCE CO"]) {
      const en = textoEnIngles(r28a(e)?.evidencia ?? "");
      expect(en, e).not.toMatch(/[áéíóúñ¿¡]|\bcorredor\b|\baseguradora\b|\bverificar/i);
      expect(en, e).toContain("R 765");
    }
  });
});

describe("el coaseguro del artículo 28 (a) (TA 759)", () => {
  const con = (emisorSeguro: string) =>
    reglasUCP({
      lc: LC,
      credito: CTX,
      docs: [],
      seguro: { campos: doc({ emisorSeguro: campo(emisorSeguro), montoAsegurado: campo("110000") }) },
      hoy: HOY,
    }).find((x) => x.id === "ucp-28a-coaseguro");

  it("dos aseguradores y una sola firma es discrepancia, y nombra la Opinión", () => {
    const r = con("ABC INSURANCE LTD AND XYZ INSURANCE LTD — SIGNED BY ABC INSURANCE LTD");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("TA 759");
  });

  it("y «as leading insurer» solo tampoco alcanza, que es la segunda pregunta de la Opinión", () => {
    expect(con("ABC INSURANCE LTD AS LEADING INSURER AND XYZ INSURANCE LTD")?.estado).toBe("DISCREPANCIA");
  });

  it("firmar por cuenta del otro cumple", () => {
    expect(
      con("ABC INSURANCE LTD AS LEADING INSURER AND FOR AND ON BEHALF OF THE CO-INSURER XYZ INSURANCE LTD")?.estado,
    ).toBe("OK");
  });

  /* Y con un solo asegurador la regla no aparece: no hay pregunta que contestar. */
  it("con un asegurador no se emite nada", () => {
    expect(con("ABC INSURANCE LTD")).toBeUndefined();
  });
});
/**
 * El nombre del emisor que el motor **no puede leer** (Opinión **TA 886rev**).
 *
 * `normISBP` se queda con letras y números, así que un sello en chino se normaliza a la cadena vacía y
 * `comparaISBP` devuelve DISTINTO: el motor rechazaba por no poder leer, que no es lo mismo que por no
 * coincidir. Y el párrafo A21 (e) de la ISBP dice que el nombre de una entidad y los sellos **pueden ir
 * en otro idioma** que el del crédito.
 *
 * Lo que decide es la cláusula del crédito: *«The wording in the credit modified the practice as
 * described in ISBP 745 paragraph A21 (e).»*
 */
describe("el emisor de la factura en otro alfabeto (TA 886rev)", () => {
  const SELLO = "上海进出口有限公司";
  const con = (emisor: string, condiciones: string[] = []) =>
    reglasUCP({
      lc: { ...LC, condicionesAdicionales: condiciones },
      credito: { ...CTX, beneficiario: "SHANGHAI IMPORT EXPORT CO LTD" },
      docs: [{ tipo: "FACTURA", campos: doc({ exportador: campo(emisor) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-18a-i");

  it("con la cláusula del idioma en el crédito es discrepancia, y nombra la Opinión", () => {
    const r = con(SELLO, [
      "UNLESS OTHERWISE STATED IN THIS DOCUMENTARY CREDIT, ALL DOCUMENTS MUST BE ISSUED IN ENGLISH.",
    ]);
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("TA 886rev");
  });

  /*
   * Y **sin** esa cláusula no es discrepancia: ahí rige A21 (e) y el sello en otro idioma vale. Es el
   * falso positivo que el caso destapó — el motor rechazaba igual, por no poder leer.
   */
  it("sin la cláusula, va a verificar y cita A21 (e)", () => {
    const r = con(SELLO);
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("A21");
  });

  it("y un nombre en caracteres latinos se sigue comparando como nombre", () => {
    expect(con("SHANGHAI IMPORT EXPORT CO LTD")?.estado).toBe("OK");
    expect(con("OTRA EMPRESA SA")?.estado).toBe("DISCREPANCIA");
  });
});

/**
 * El punto que puede ser de miles o decimal (caso R 218)
 *
 * `parseNumero` lee «994.781» como 994781, y hace bien: en este negocio un punto con tres dígitos detrás
 * es separador de miles, y la primera cosa que este repositorio aprendió fue que «630.000 Kos» son
 * 630.000 kilos y no 630. Pero el caso R 218 es de pulpa de celulosa y ahí «994.781 ADMT» son 994
 * toneladas con tres decimales — el tercer decimal es de lo que trata ese caso.
 *
 * Las dos lecturas son legítimas y el string no alcanza para elegir. Lo que no se puede hacer es rechazar
 * por un desvío de 99.000 %: eso no es una discrepancia, es un artefacto de lectura, y un banco que lo
 * vea deja de mirar el examen.
 */
describe("el punto de miles o decimal en la cantidad (R 218)", () => {
  const conCantidad = (enElCredito: string, enLaFactura: string, unidad: string) =>
    reglasUCP({
      lc: LC,
      credito: { ...CTX, mercaderia: enElCredito, mercaderiaCompleta: enElCredito },
      docs: [{ tipo: "FACTURA", campos: doc({ cantidad: campo(enLaFactura), unidad: campo(unidad) }) }],
      hoy: HOY,
    }).find((x) => x.id === "ucp-30b-cantidad");

  it("con la otra lectura dentro de la tolerancia, avisa en vez de rechazar", () => {
    const r = conCantidad("1000 ADMT OF BLEACHED SOFTWOOD KRAFT PULP", "994.781", "ADMT");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("puede ser de miles o decimal");
  });

  /*
   * Y los dos frenos. Si la otra lectura **tampoco** entra, la discrepancia es real y se mantiene: no se
   * usa la ambigüedad como excusa para no concluir nunca.
   *
   * **Y el freno tuvo que mudarse de ejemplo, que es lo que el laudo DOCDEX 224 dejó a la vista.** Este
   * test afirmaba DISCREPANCIA sobre «500.000 ADMT» contra 1000 ADMT, y la otra lectura de eso —500— es un
   * **parcial corto del 50 %** que el 43P admite: con la cantidad escrita sin ambigüedad el motor sale en
   * ATENCION por la rama de los parciales, así que exigir DISCREPANCIA acá hacía que **la ambigüedad
   * volviera al motor más duro que la claridad**. El test pasaba y lo que afirmaba era inconsistente con su
   * rama hermana.
   *
   * El freno sigue en pie y ahora está escrito donde vale: cuando la otra lectura es un **exceso**, que no
   * es ninguna de las dos cosas que el 43P y la tolerancia cubren.
   */
  it("si la otra lectura es un exceso, sigue siendo discrepancia", () => {
    expect(conCantidad("1000 ADMT OF PULP", "2000.000", "ADMT")?.estado).toBe("DISCREPANCIA");
  });

  it("y si la otra lectura es un parcial corto, avisa: el 43P lo admite (laudo DOCDEX 224)", () => {
    const r = conCantidad("1000 ADMT OF PULP", "500.000", "ADMT");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("puede ser de miles o decimal");
  });

  it("y una cantidad sin ambigüedad se compara como siempre", () => {
    expect(conCantidad("1000 MT OF PULP", "1200", "MT")?.estado).toBe("DISCREPANCIA");
    expect(conCantidad("1000 MT OF PULP", "1020", "MT")?.estado).toBe("OK");
  });
});
/**
 * El crédito que prohíbe costos adicionales al flete (laudo DOCDEX 384, ISBP 745 E27)
 *
 * El artículo 26 (c) dice que un documento de transporte **puede** llevar una referencia a costos
 * adicionales al flete, así que la prohibición la pone el crédito. El laudo rinde el párrafo E27 en dos
 * mitades —palabras del panel, no texto de la ISBP, que no está comprada— y la segunda da la lista:
 * *«Free In (FI), Free Out (FO), Free In and Out (FIO) and Free In and Out Stowed (FIOS)»*.
 *
 * **Y el límite es lo que el laudo decide**, unánimemente: «LINER IN – LINER OUT» **no** es una de esas
 * indicaciones, porque *«Neither the UCP 600 nor the Incoterms® 2020 contain a definition of the terms
 * "liner terms", "Liner In" or "Liner Out"»*. La lista dice «such as, but not limited to» y aun así esto no
 * se extiende: el panel tenía esa misma lista delante y resolvió que LI/LO no entra.
 */
describe("costos adicionales al flete (laudo DOCDEX 384)", () => {
  const PROHIBE =
    "3. FULL SET OF BILLS OF LADING MARKED LINER TERMS AND FREIGHT PREPAID. CHARGES ADDITIONAL TO FREIGHT ARE NOT ACCEPTABLE.";
  const con = (flete: string, exigencia = PROHIBE) =>
    reglasUCP({
      lc: { ...LC, documentosExigidos: ["1. SIGNED COMMERCIAL INVOICE.", exigencia] },
      credito: CTX,
      docs: [{ tipo: "BL", campos: doc({ flete: campo(flete) }) }],
      hoy: HOY,
    }).find((r) => r.id === "isbp-e27");

  /*
   * **Y nunca rechaza, porque hay una Opinión más nueva que decide exactamente eso.** La primera versión de
   * la regla daba DISCREPANCIA sobre un «FREE OUT» y el banco de pruebas la frenó en la primera corrida: la
   * Opinión TA 957rev —octubre de 2025, posterior a este laudo— es un conocimiento con «Free out»
   * **preimpreso** bajo un crédito que prohibía cargos adicionales al flete, y la Banking Commission dijo
   * que no es discrepancia porque esas palabras son parte de las **condiciones de transporte**, que no se
   * examinan. Lo que separa los dos casos es si la marca viene preimpresa o es de este embarque, y eso el
   * motor no lo puede ver: dice las dos cosas y no decide.
   */
  it.each(["FREIGHT PREPAID FIOS", "FREIGHT PREPAID, FREE IN AND OUT", "FREIGHT PREPAID FO"])(
    "«%s» es una de las palabras de E27 (b) y sale a verificar, nunca a rechazar",
    (fl) => {
      const r = con(fl);
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("E27 (b)");
      expect(r?.evidencia, "la Opinión que impide rechazarlo va en la evidencia").toContain("TA 957rev");
    },
  );

  it("«LINER IN - LINER OUT» no lo indica: es lo que el laudo decide", () => {
    expect(con("FREIGHT PREPAID / LINER IN - LINER OUT")?.estado).toBe("OK");
  });

  it("y una marca de flete corriente tampoco", () => {
    expect(con("FREIGHT PREPAID")?.estado).toBe("OK");
    expect(con("FREIGHT COLLECT")?.estado).toBe("OK");
  });

  /* Sin la prohibición en el crédito no hay nada que mirar: el artículo 26 (c) la admite. */
  it("y sin la prohibición la regla no se emite", () => {
    expect(con("FREIGHT PREPAID FIOS", "3. FULL SET OF BILLS OF LADING MARKED FREIGHT PREPAID.")).toBeUndefined();
  });

  it("y sin marca de flete leída se sale a verificar", () => {
    expect(con("")?.estado).toBe("ATENCION");
  });
});

/**
 * La dirección del ordenante en el consignatario o el notify (art. 14 (j), segunda oración)
 *
 * La **Opinión R 733 / TA 702rev** declara válidas dos discrepancias sobre un air waybill: el ordenante
 * como consignatario con la dirección de **otra ciudad**, y como notify con **otra calle** en la misma.
 * Y fija el criterio con el que hay que comparar: *«does not imply that it need be exactly the same,
 * merely that it not give a different location»*, más la conclusión 3 —agregar datos de contacto que el
 * crédito no da no es motivo de rechazo—.
 *
 * El motor no sabe geografía y no conviene que la sepa (`coincideLugar` da false entre «WIEN» y
 * «VIENNA»), así que la línea es mecánica: **solo rechaza cuando hasta los números de la dirección
 * difieren**. Una dirección contenida en la otra cumple; lo demás va a verificar.
 */
describe("ucp-14j: la dirección del ordenante en el documento de transporte (Opinión R 733)", () => {
  const ctx: ContextoCredito = {
    ...CTX,
    aplicante: "COMPANY X",
    aplicanteDireccion: "HEAD OFFICE, 14 NARODNI, PRAHA, CZECH REPUBLIC",
  };
  const con = (
    over: Partial<Record<keyof CamposDoc, { valor: string; confianza: number }>>,
    credito: ContextoCredito = ctx,
  ) => reglasUCP({ lc: LC, credito, docs: [{ tipo: "BL", campos: doc(over) }], hoy: HOY });
  const notify = (direccion: string, credito: ContextoCredito = ctx) =>
    con({ notify: campo("COMPANY X"), direccionNotify: campo(direccion) }, credito).find(
      (r) => r.id === "ucp-14j-notify",
    );

  it("otra calle y otro número en la misma ciudad: la discrepancia vale", () => {
    const r = notify("LOGISTICS DEPARTMENT, 8 OLSANSKA, PRAHA, CZECH REPUBLIC");
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.fuente).toBe("UCP 600 14j");
    expect(r?.evidencia).toContain("R 733");
  });

  it("otra ciudad en el consignatario: la discrepancia vale", () => {
    const r = con({
      consignatario: campo("COMPANY X"),
      direccionConsignatario: campo("BRNO BRANCH, 3 LIDICKA, BRNO, CZECH REPUBLIC"),
    }).find((x) => x.id === "ucp-14j-consignatario");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("la misma dirección, cumple", () => {
    expect(notify("HEAD OFFICE, 14 NARODNI, PRAHA, CZECH REPUBLIC")?.estado).toBe("OK");
  });

  /* «does not imply that it need be exactly the same» */
  it("la dirección abreviada del crédito cumple: no tiene que ser idéntica", () => {
    expect(notify("14 NARODNI, PRAHA")?.estado).toBe("OK");
    expect(notify("NO.14, NARODNI ST., PRAHA, CZECH REPUBLIC")?.estado).toBe("OK");
  });

  /* Conclusión 3: «The addition of contact details not given in the credit would not be a reason for refusal». */
  it("datos agregados que el crédito no da no rechazan", () => {
    const r = notify("HEAD OFFICE, 14 NARODNI, PRAHA 1, 110 00, CZECH REPUBLIC, TEL 420 224 951 111, ATTN MR NOVAK");
    expect(r?.estado).toBe("OK");
  });

  /* El motor no sabe que Prague es Praha, y por eso no decide: comparten el número de la calle. */
  it("la misma dirección en otro idioma va a verificar, no a discrepancia", () => {
    const r = notify("14 NARODNI STREET, PRAGUE, CZECHIA");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("otra ubicación");
  });

  it("si el crédito no da números, una dirección distinta va a verificar: no hay con qué rechazar", () => {
    const sinNumeros = { ...ctx, aplicanteDireccion: "OFF HARBOUR ROAD, NEGOMBO, GAMPAHA, SRI LANKA" };
    expect(notify("45 MAIN STREET, COLOMBO, SRI LANKA", sinNumeros)?.estado).toBe("ATENCION");
    expect(notify("OFF HARBOUR ROAD, NEGOMBO, SRI LANKA", sinNumeros)?.estado).toBe("OK");
  });

  it("el cero a la izquierda de un código no hace otra dirección", () => {
    const c = { ...ctx, aplicanteDireccion: "NO,12 HARBOUR ROAD, COLOMBO 03, SRI LANKA" };
    expect(notify("12 HARBOUR RD, COLOMBO 3, SRI LANKA", c)?.estado).toBe("OK");
  });

  /* La segunda oración del 14 (j) habla del ordenante: la dirección de otra parte no es asunto suyo. */
  it("si el casillero no nombra al ordenante, no hay regla", () => {
    const r = con({
      notify: campo("OTRA EMPRESA LTD"),
      direccionNotify: campo("8 OLSANSKA, PRAHA, CZECH REPUBLIC"),
    }).find((x) => x.id === "ucp-14j-notify");
    expect(r).toBeUndefined();
  });

  it("«to the order of» el ordenante también lo nombra", () => {
    const r = con({
      consignatario: campo("TO THE ORDER OF COMPANY X"),
      direccionConsignatario: campo("3 LIDICKA, BRNO, CZECH REPUBLIC"),
    }).find((x) => x.id === "ucp-14j-consignatario");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /* «when the address … appear»: sin dirección en el casillero el artículo no se dispara. */
  it("sin dirección en el casillero no hay regla, y sin dirección en el crédito tampoco", () => {
    expect(con({ notify: campo("COMPANY X") }).find((x) => x.id === "ucp-14j-notify")).toBeUndefined();
    expect(notify("8 OLSANSKA, PRAHA", { ...ctx, aplicanteDireccion: null })).toBeUndefined();
    expect(notify("8 OLSANSKA, PRAHA", { ...ctx, aplicante: null })).toBeUndefined();
  });

  it("una dirección leída con poca confianza va a verificar y no decide", () => {
    const r = con({
      notify: campo("COMPANY X"),
      direccionNotify: campo("8 OLSANSKA, PRAHA, CZECH REPUBLIC", 0.3),
    }).find((x) => x.id === "ucp-14j-notify");
    expect(r?.estado).toBe("ATENCION");
  });

  /* La dirección dentro del propio casillero, como la carga una persona a mano. */
  it("si la dirección viene pegada al nombre en el casillero, se lee de ahí", () => {
    const r = con({ notify: campo("COMPANY X, LOGISTICS DEPARTMENT, 8 OLSANSKA, PRAHA, CZECH REPUBLIC") }).find(
      (x) => x.id === "ucp-14j-notify",
    );
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  it("ninguna salida deja castellano en el aviso en inglés", () => {
    const salidas = [
      notify("LOGISTICS DEPARTMENT, 8 OLSANSKA, PRAHA, CZECH REPUBLIC"),
      notify("HEAD OFFICE, 14 NARODNI, PRAHA, CZECH REPUBLIC"),
      notify("14 NARODNI STREET, PRAGUE, CZECHIA"),
      con({ notify: campo("COMPANY X"), direccionNotify: campo("8 OLSANSKA", 0.3) }).find(
        (x) => x.id === "ucp-14j-notify",
      ),
      con({ consignatario: campo("COMPANY X"), direccionConsignatario: campo("3 LIDICKA, BRNO") }).find(
        (x) => x.id === "ucp-14j-consignatario",
      ),
    ];
    for (const r of salidas) {
      expect(r).toBeDefined();
      for (const texto of [r?.regla ?? "", r?.evidencia ?? ""]) {
        expect(quedaEspanol(textoEnIngles(texto)), texto).toBeNull();
      }
    }
  });
});
