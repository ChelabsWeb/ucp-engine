import { describe, expect, it } from "vitest";
import { DOCUMENTOS_CSU2025099, SWIFT_CSU2025099 } from "./fixtures";
import { quedaEspanol, textoEnIngles } from "./ingles";
import type { DocAnalizado } from "./presentacion";
import { parseMT700 } from "./swift-lc";
import { verificacionesManuales } from "./verificaciones-manuales";

const LC = parseMT700(SWIFT_CSU2025099)!.lc;
const DOCS: DocAnalizado[] = [
  { tipo: "FACTURA", campos: DOCUMENTOS_CSU2025099.FACTURA!, nombreArchivo: "Commercial invoice A 4401" },
  { tipo: "BL", campos: DOCUMENTOS_CSU2025099.BL!, nombreArchivo: "BL MVD0990117" },
];

describe("lo que queda del lado humano", () => {
  it("sin documentos presentados no hay nada que verificar a mano", () => {
    expect(verificacionesManuales({ lc: LC, docs: [] })).toEqual([]);
  });

  it("nombra siempre las cuatro que no dependen del tipo de documento", () => {
    const ids = verificacionesManuales({ lc: LC, docs: DOCS }).map((v) => v.id);
    expect(ids).toEqual(
      expect.arrayContaining(["firma-autenticidad", "original-vs-copia", "correcciones", "legibilidad"]),
    );
  });

  /*
   * El criterio de las correcciones, que es lo que la persona lee y por lo tanto lo que hace.
   *
   * Opinión **R 337**: *«Only the original bill of lading is required to be signed and/or initialled by
   * the carrier or his agent. **Any alterations made to the non-negotiable copy(ies) need not be signed
   * or initialled**»*, que es la Opinión que el ¶167 de la ISBP 681 codifica —el que transcribe el laudo
   * DOCDEX 304—. Y *«a chop constitutes a signature»*, el artículo 3 de hoy.
   *
   * El renglón decía «toda corrección … autenticada» sobre todos los papeles y que la marca «suele ser
   * manuscrita»: las dos mitades empujaban a un examinador hacia el rechazo exacto que esta Opinión
   * declara inválido.
   */
  it("la corrección se exige en el original y no en una copia no negociable, y un sello vale como firma", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS }).find((x) => x.id === "correcciones");
    expect(v?.que).toContain("del original");
    expect(v?.que).toContain("copia no negociable no hace falta");
    expect(v?.porQue).toContain("chop");
    /* y sigue mirándose en todos los papeles: lo que cambió es el criterio, no el alcance */
    expect(v?.documentos).toEqual(["Commercial invoice A 4401", "BL MVD0990117"]);
  });

  /*
   * Y las tres prácticas según quién emitió el papel (Opinión **R 533 / TA 103**): el transporte lo
   * autentica el transportista o su agente, el de un tercero su emisor, y **el del beneficiario no se
   * autentica** — salvo la letra, que es el párrafo 55 de la ISBP que el laudo DOCDEX 293 transcribe. El
   * renglón decía «autenticada por quien emitió el documento» para todos, que sobre la factura del
   * beneficiario es el rechazo que R 455 declara inválido.
   */
  it("la corrección se mira según quién emitió el papel, y la del beneficiario no se autentica", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS }).find((x) => x.id === "correcciones");
    expect(v?.que).toContain("por el transportista o su agente");
    expect(v?.que).toContain("por su emisor o por quien declare en qué calidad actúa por él");
    expect(v?.que).toContain("Las de un documento del propio beneficiario no se autentican, salvo en la letra");
    /* los dos frenos que la Opinión agrega, y que evitan un rechazo cada uno */
    expect(v?.porQue).toContain("El sello de flete pagado y la anotación de a bordo no son correcciones");
    expect(v?.porQue).toContain("no comprueba si quien corrigió por el emisor estaba autorizado");
    expect(v?.porQue).toContain("R 533");
    for (const t of [v?.que ?? "", v?.porQue ?? ""]) {
      expect(quedaEspanol(textoEnIngles(t)), textoEnIngles(t)).toBeNull();
    }
  });

  /*
   * El crédito que prohíbe los errores de tipeo (laudo **DOCDEX 249**): el rechazo por «avarage», «ninty» y
   * «discharing» fue válido porque el crédito lo había pactado, y las cinco palabras estaban en texto libre
   * que ningún campo lleva. El motor no las ve; lo que tiene que hacer es decir que hay que mirarlas.
   */
  describe("el crédito que prohíbe los errores de tipeo (DOCDEX 249)", () => {
    const CLAUSULA =
      "TYPOGRAPHICAL AND/OR SPELLING ERRORS, NOT BE CONSIDERED AS DISCREPANCIES EXCEPT IN VALUE, UNIT PRICE, GOODS DESCRIPTION AND QUANTITY. BUT FOR BILLS OF LADING, CERTIFICATE OF ORIGIN AND ALL CERTIFICATES IS PROHIBITED SHOWING ANY TYPING ERROR";
    const con = (condiciones: string[]) =>
      verificacionesManuales({ lc: { ...LC, condicionesAdicionales: condiciones }, docs: DOCS }).find(
        (x) => x.id === "tipeo-prohibido",
      );

    it("con la cláusula, pide revisar la ortografía y cita la frase que prohíbe — no la mitad benévola", () => {
      const v = con(["ALL DOCUMENTS IN ENGLISH", CLAUSULA]);
      expect(v?.fuente).toBe("47A · laudo DOCDEX 249");
      expect(v?.porQue).toContain(
        '"BUT FOR BILLS OF LADING, CERTIFICATE OF ORIGIN AND ALL CERTIFICATES IS PROHIBITED SHOWING ANY TYPING ERROR"',
      );
      expect(v?.porQue).not.toContain("NOT BE CONSIDERED AS DISCREPANCIES");
      for (const t of [v?.que ?? "", v?.porQue ?? ""]) {
        expect(quedaEspanol(textoEnIngles(t)), textoEnIngles(t)).toBeNull();
      }
    });

    it("la mitad benévola sola no pide nada: es lo que la práctica ya dice", () => {
      expect(con(["TYPOGRAPHICAL ERRORS ARE NOT TO BE CONSIDERED AS DISCREPANCIES"])).toBeUndefined();
      expect(con([])).toBeUndefined();
    });
  });

  it("con un documento de transporte agrega contar los originales que llegaron", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS }).find((x) => x.id === "juego-fisico");
    expect(v?.documentos).toEqual(["BL MVD0990117"]);
  });

  /*
   * El conteo del documento de seguro sale del **28 (b)** y no del 20 (a) (iv), y su disparador es lo que
   * **el papel dice de sí mismo**: *«When the insurance document indicates that it has been issued in more
   * than one original, all originals must be presented»*.
   *
   * Opinión **R 359**: el 46A pedía el certificado «in one original and one copy» y el papel venía
   * preimpreso «in two originals to the same effect». Presentar **uno**, que es lo que el crédito pedía,
   * **es discrepante**. Un examinador que cuente contra el 46A y no contra lo que el papel declara se lo
   * pierde, y hasta acá no había nada que se lo dijera.
   */
  it("con un documento de seguro presentado, hay que contar los originales que el papel declara", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS, haySeguro: true }).find((x) => x.id === "juego-seguro");
    expect(v?.fuente).toBe("UCP 600 28b");
    expect(v?.que).toContain("declara");
    expect(v?.porQue).toContain("aunque el crédito haya pedido menos");
    /*
     * Y la otra mitad (Opinión R 841): el papel no tiene que declarar cuántos se emitieron. Sin ella el
     * renglón empuja a exigirle un dato que el artículo 28 no pide.
     */
    expect(v?.porQue).toContain("si no dice en cuántos se emitió no hay nada que exigirle");
    expect(v?.porQue).toContain("R 841");
    expect(quedaEspanol(textoEnIngles(v?.porQue ?? "")), textoEnIngles(v?.porQue ?? "")).toBeNull();
    expect(v?.documentos).toEqual(["documento de seguro"]);
  });

  it("sin documento de seguro, ese conteo no aparece", () => {
    const ids = verificacionesManuales({ lc: LC, docs: DOCS }).map((x) => x.id);
    expect(ids).not.toContain("juego-seguro");
  });

  it("sin transporte presentado, esa verificación no aparece", () => {
    const soloFactura = [DOCS[0]!];
    expect(verificacionesManuales({ lc: LC, docs: soloFactura }).some((v) => v.id === "juego-fisico")).toBe(false);
  });

  it("el crédito real exige certificados de organismos: hay que verificar quién los emite", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS }).find((x) => x.id === "emisor-autorizado");
    expect(v).toBeDefined();
    expect(v!.documentos.join(" ")).toMatch(/VETERINARY|ORIGIN/i);
  });

  it("el seguro entra en la lista cuando se presentó", () => {
    const v = verificacionesManuales({ lc: LC, docs: DOCS, haySeguro: true });
    expect(v[0]!.documentos).toContain("documento de seguro");
  });

  it("cada verificación explica por qué el motor no puede hacerla", () => {
    for (const v of verificacionesManuales({ lc: LC, docs: DOCS })) {
      expect(v.porQue.length).toBeGreaterThan(20);
      expect(v.fuente).toBeTruthy();
    }
  });
});

describe("de dónde sale cada verificación", () => {
  it("el emisor que el crédito nombra se exige por el 46A, no por el artículo 14 (f)", () => {
    /*
     * El 14 (f) dice lo contrario de lo que esta verificación hace: regula el caso en que el
     * crédito no dice quién emite, y ahí el banco acepta el documento como se presenta. Citarlo
     * para exigir un emisor determinado es mandar a quien lea el hallazgo a un texto que lo
     * contradice.
     */
    const v = verificacionesManuales({
      lc: { ...LC, documentosExigidos: ["CERTIFICATE OF ORIGIN ISSUED BY THE CHAMBER OF COMMERCE"] },
      docs: DOCS,
      haySeguro: false,
    }).find((x) => x.id === "emisor-autorizado");
    expect(v).toBeDefined();
    expect(v?.fuente).toBe("46A");
    expect(v?.fuente).not.toMatch(/14f/);
  });
});

describe("las condiciones del 47A que el examen no verifica", () => {
  /*
   * El motor lee cuatro cosas del 47A —la fecha de los documentos, el número del crédito, el fee de
   * discrepancia y la tolerancia— y el resto desaparecía: ni una regla ni una nota. Una condición
   * del crédito que nadie mira es exactamente lo que después se discute.
   *
   * Este test es además lo que ata las dos listas. Los patrones de «lo que el examen sí mira» están
   * escritos en `verificaciones-manuales.ts` y las reglas viven en `presentacion.ts`: si alguien
   * cambia uno y no el otro, la condición del crédito real empieza a aparecer como «sin verificar» y
   * el caso de abajo falla nombrándola.
   */
  const LC = parseMT700(SWIFT_CSU2025099)!.lc;
  const DOCS: DocAnalizado[] = [{ tipo: "FACTURA", campos: {} as never }];
  const sinVerificar = (lc = LC) =>
    verificacionesManuales({ lc, docs: DOCS }).filter((v) => v.id.startsWith("47a-sin-verificar"));

  it("el crédito real no deja ninguna condición sin mirar", () => {
    // Sus cinco condiciones: fecha y número del crédito las verifica el examen, el fee sale como
    // importe, la tolerancia es un parámetro y los documentos de terceros son una autorización.
    expect(sinVerificar().map((v) => v.que)).toEqual([]);
  });

  it("pero una condición documentaria que el motor no sabe verificar, sí", () => {
    const con = {
      ...LC,
      condicionesAdicionales: [
        ...(LC.condicionesAdicionales ?? []),
        "SHIPMENT ADVICE TO BE SENT TO THE INSURERS WITHIN 05 DAYS AND A CERTIFICATE TO THIS EFFECT MUST ACCOMPANY THE ORIGINAL DOCUMENTS",
      ],
    };
    const r = sinVerificar(con);
    expect(r).toHaveLength(1);
    expect(r[0]?.fuente).toBe("47A");
    expect(r[0]?.que).toMatch(/INSURERS/);
    expect(r[0]?.porQue).toMatch(/no sabe verificar|no está examinada/);
  });

  it.each([
    ["A TOLERANCE OF 5 PCT MORE OR LESS IN QUANTITY ALLOWED", "una tolerancia"],
    ["PARTIAL SHIPMENTS ARE NOT ALLOWED", "un permiso de embarque"],
    ["TRANSHIPMENT IS ALLOWED", "una autorización de transbordo"],
  ])("y un parámetro del crédito no genera ruido: «%s»", (condicion) => {
    // Configuran el crédito, igual que el monto: no hay documento que las acredite (arts. 30, 31, 20c).
    expect(sinVerificar({ ...LC, condicionesAdicionales: [condicion] })).toEqual([]);
  });

  it("ni una condición que no menciona ningún documento", () => {
    // Sin documento que la acredite, el artículo 14 (h) la tiene por no puesta, y de eso se ocupa
    // la revisión del crédito, no el examen de la presentación.
    expect(sinVerificar({ ...LC, condicionesAdicionales: ["GOODS MUST BE OF URUGUAYAN ORIGIN"] })).toEqual([]);
  });
});

describe("el aviso a la aseguradora del 47A", () => {
  /*
   * `avisoAseguradora` parseaba el plazo, la póliza y el correo de esa cláusula —está escrita para el
   * crédito real del expediente— y **nadie la llamaba**. Con el plazo a la vista la nota sirve: dice
   * en cuántos días hay que haber avisado, en vez de pedirle al examinador que lo lea del párrafo.
   */
  const LC = parseMT700(SWIFT_CSU2025099)!.lc;
  const DOCS: DocAnalizado[] = [{ tipo: "FACTURA", campos: {} as never }];
  const CONDICION =
    "BENEFICIARY SHOULD ADVISE FULL DETAILS OF SHIPMENT WITHIN 05 DAYS AFTER SHIPMENT DATE QUOTING POLICY NO IN0099IP000001 TO LANKASEGUROS GENERAL INSURANCE LTD ON EMAIL POLIZAS(AT)LANKASEGUROS.EXAMPLE. A CERTIFICATE TO THIS EFFECT MUST ACCOMPANY THE ORIGINAL DOCUMENTS.";

  const correr = (condiciones: string[]) =>
    verificacionesManuales({ lc: { ...LC, condicionesAdicionales: condiciones }, docs: DOCS });

  it("sale con el plazo y la póliza adentro", () => {
    const v = correr([CONDICION]).find((x) => x.id === "47a-aviso-aseguradora");
    expect(v?.que).toMatch(/5 días/);
    expect(v?.porQue).toMatch(/IN0099IP000001/);
  });

  it("y no se repite como «condición sin verificar»", () => {
    // Está dicha una vez, con más detalle; dos veces sería ruido.
    const r = correr([CONDICION]);
    expect(r.filter((x) => x.fuente === "47A")).toHaveLength(1);
  });

  it("un crédito sin esa cláusula no la inventa", () => {
    expect(
      correr(["A TOLERANCE OF 10 PCT MORE OR LESS ALLOWED"]).find((x) => x.id === "47a-aviso-aseguradora"),
    ).toBeUndefined();
  });
});
