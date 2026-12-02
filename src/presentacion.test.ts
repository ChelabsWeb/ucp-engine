import { describe, expect, it } from "vitest";
import { generarChecklist } from "./checklist";
import type { CamposDoc } from "./consistencia";
import { SWIFT_CSU2025099 as MT710_CSU2025099 } from "./fixtures";
import { quedaEspanol, textoEnIngles } from "./ingles";
import { ablandarPorISBP } from "./isbp";
import {
  admiteCopiaDelTransporte,
  type DocAnalizado,
  dondeSePideElNumeroLC,
  ejemplaresDe,
  feeDiscrepancia,
  pideSoloCopiaDelTransporte,
  precheckPresentacion,
} from "./presentacion";
import { parseMT700 } from "./swift-lc";
import type { OperationDetail } from "./types";

const lc = parseMT700(MT710_CSU2025099)!.lc;
const campo = (valor: string, confianza = 0.95) => ({ valor, confianza });
const vacio = { valor: "", confianza: 0 };
const base: CamposDoc = {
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
};

/* los tres documentos del expediente del caso, con lo que el banco mira */
const FACTURA: CamposDoc = {
  ...base,
  exportador: campo("CEREALSUR S.A"),
  importador: campo("ORIENT FEED (PVT) LTD"),
  montoTotal: campo("51.262,00"),
  moneda: campo("USD"),
  cantidad: campo("53.96"),
  unidad: campo("MTS"),
  fechaEmbarque: campo("08/04/25"),
  fechaDocumento: campo("08/04/25"),
  incoterm: campo("CFR COLOMBO, SRI LANKA"),
  numeroDoc: campo("A 4401"),
  bultos: campo("1360"),
  tipoBulto: campo("BAGS"),
  pesoBruto: campo("54.040 KGS"),
  numeroLC: campo("LCMRDN25000471"),
  referenciaProforma: campo("GOODS ARE SHIPPED AS PER THE PROFORMA INVOICE NO. 2025099 DTD 04.03.2025"),
  flete: campo("FREIGHT PREPAID 53.960 × 150,00 = 8.094,00"),
};
const PACKING: CamposDoc = {
  ...base,
  exportador: campo("MOLSUR S.A."),
  importador: campo("ORIENT FEED (PVT) LTD."),
  cantidad: campo("53,96"),
  unidad: campo("MT"),
  fechaEmbarque: campo("08/04/2025"),
  fechaDocumento: campo("April 08th, 2025"),
  bultos: campo("1.360"),
  tipoBulto: campo("Bags"),
  pesoBruto: campo("54.040,00 Kgs"),
  numeroLC: campo("LCMRDN25000471"),
};
const BL: CamposDoc = {
  ...base,
  exportador: campo("MOLSUR SA"),
  importador: campo("ORIENT FEED (PVT) LTD"),
  notify: campo("ORIENT FEED (PVT) LTD"),
  consignatario: campo("TO THE ORDER OF MERIDIAN BANK PLC"),
  cantidad: campo("53.96"),
  unidad: campo("MTS"),
  fechaEmbarque: campo("08-APR-2025"),
  fechaDocumento: campo("08 APR 2025"),
  numeroDoc: campo("MVD0990117"),
  bultos: campo("1360"),
  tipoBulto: campo("CARTONS"),
  pesoBruto: campo("54040.000 KGS"),
  numeroLC: campo("LCMRDN25000471"),
  flete: campo("FREIGHT PREPAID"),
};

const OP: OperationDetail = {
  codigo: "CSU2025099",
  mercaderia: "FISH MEAL · 57 TON",
  cliente: "ORIENT FEED (PVT) LTD",
  clientePais: "LK",
  incoterm: "CFR",
  estado: "EMBARCADA",
  alertas: 0,
  fechaEmbarque: "31-mar-25",
  montoVenta: 54150,
  tieneDetalle: true,
  descripcionLarga: "FISH MEAL",
  ruta: "CFR Montevideo → Colombo",
  moneda: "USD",
  medioPago: "LC",
  legs: [
    {
      tipo: "COMPRA",
      contraparte: "MOLSUR S.A.",
      lugar: "UY",
      condicionesPago: "TT",
      precioUnit: 720,
      montoTotal: 41040,
      incoterm: "FOB",
    },
    {
      tipo: "VENTA",
      contraparte: "ORIENT FEED (PVT) LTD",
      lugar: "LK",
      condicionesPago: "LC",
      precioUnit: 950,
      montoTotal: 54150,
      incoterm: "CFR",
    },
  ],
  items: [{ descripcion: "FISH MEAL", cantidad: "57 TON", embalaje: "bags" }],
  lc,
  blReal: "08-abr-25",
  resumenEjecutivo: "",
  resumenGeneradoEn: "",
  hitos: [],
  documentos: [],
  matriz: [],
  matrizCorridaEn: "",
  discrepancias: [],
  checklist: generarChecklist({ mercaderia: "OTRO", incoterm: "CFR", medioPago: "LC", destinoPais: "LK" }),
};
const HOY = new Date(2025, 3, 15); // 15-abr-25: BL 08-abr + 21 = 29-abr

describe("ejemplaresDe / feeDiscrepancia", () => {
  /*
   * **Los ejemplares múltiples se satisfacen con un original y el resto en copias** (art. 17 e), y las
   * dos aserciones de abajo decían lo contrario: «IN 03 FOLD» daba «3 originales» y «IN DUPLICATE» daba
   * dos. Se reescriben **al revés con la autoridad** en vez de borrarse, que es lo que corresponde a un
   * test que codificaba una decisión ya contestada.
   *
   * Opinión **R 338**, que transcribe el inciso y concluye: *«Where a credit requires … 3 commercial
   * invoices and 3 packing lists, **this is satisfied by the presentation of one of each of the documents
   * being marked original and two copies** either marked copy or not marked as an original»*. Su
   * expediente es un emisor que concluyó lo que esta función decía y pidió el reembolso a dos bancos
   * negociadores.
   */
  it("los ejemplares múltiples se satisfacen con un original y el resto en copias (art. 17 e)", () => {
    for (const l of [
      "SIGNED COMMERCIAL INVOICES IN 03 FOLD",
      "PACKING LIST IN TRIPLICATE",
      /* la redacción de R 338: el número suelto al principio de la exigencia */
      "3 COMMERCIAL INVOICES",
      "THREE COMMERCIAL INVOICES AND PACKING LISTS",
      /* y «en N copias» es la misma pregunta: el inciso nombra «two copies» entre sus ejemplos */
      "CERTIFICATE OF ORIGIN IN 3 COPIES ISSUED BY AUTHORIZED ORGANISATION",
    ])
      expect(ejemplaresDe(l), l).toMatchObject({
        originales: 1,
        copias: 2,
        texto: "3 ejemplares: alcanza 1 original + 2 copias (art. 17 e)",
      });
    expect(ejemplaresDe("CERTIFICATE OF ORIGIN IN DUPLICATE")).toMatchObject({ originales: 1, copias: 1 });
  });

  /*
   * El freno: el **juego completo** del artículo 20 (a) (iv) sí son n originales, y las copias que el
   * crédito pide **además** del juego no son un total de ejemplares.
   */
  it("el juego completo sigue siendo n originales, y las copias de más son adicionales", () => {
    expect(ejemplaresDe("FULL SET (3/3) OF ORIGINAL SHIPPED ON BOARD BILLS OF LADING")).toMatchObject({
      originales: 3,
      texto: "3 originales",
    });
    expect(
      ejemplaresDe("FULL SET OF (3/3) SHIPPED ON BOARD ORIGINAL BILLS OF LADING PLUS 02 NON NEGOTIABLE COPIES"),
    ).toMatchObject({ originales: 3, copias: 2, texto: "3 originales + 2 copias" });
  });

  /* y cuando el crédito dice «originales» con todas las letras, son originales */
  it("los números en palabras se leen de los dos lados", () => {
    expect(ejemplaresDe("SIGNED COMMERCIAL INVOICE IN THREE ORIGINALS")).toMatchObject({
      originales: 3,
      texto: "3 originales",
    });
    expect(
      ejemplaresDe("FUMIGATION CERTIFICATE IN ONE ORIGINAL PLUS ONE COPY ISSUED BY COMPETENT AUTHORITY"),
    ).toMatchObject({ originales: 1, copias: 1, texto: "1 original + 1 copia" });
  });

  /*
   * «DUPLICATE OF …» es **el nombre del documento** y no un conteo: el artículo 24 (b) dice que un
   * ferroviario marcado «duplicate» es un original, y el 46A del caso de la Opinión R 690 lo pide así.
   * La función decía «2 originales» sobre **un** documento.
   */
  it("«DUPLICATE OF RAIL WAYBILL» es el nombre del papel y no dos ejemplares", () => {
    expect(ejemplaresDe("DUPLICATE OF RAIL WAYBILL DULY STAMPED AND SIGNED AT THE STATION OF DEPARTURE")).toMatchObject(
      { originales: null, copias: null, texto: "sin cantidad indicada" },
    );
  });

  /*
   * Y el conteo que está dentro de lo que el papel **declara de otros** no es suyo. Hacen falta las dos
   * condiciones —la cláusula del «that» y el «of» que nombra otro documento—: ver el comentario de la
   * función, donde está medido qué pierde cada una por separado.
   */
  it("el conteo de los papeles que un certificado dice haber mandado no es el suyo", () => {
    expect(
      ejemplaresDe("BENEFICIARYS CERTIFICATE CERTIFYING THAT 2 COPIES OF EACH SHIPPING DOCUMENT HAVE BEEN SENT"),
    ).toMatchObject({ texto: "sin cantidad indicada" });
    /* pero un conteo propio detrás de un «confirming that» se conserva */
    expect(
      ejemplaresDe("BENEFICIARYS DULY SIGNED STATEMENT CONFIRMING THAT THE APPLICANT FAILED TO PAY - 1 ORIGINAL"),
    ).toMatchObject({ originales: 1, texto: "1 original" });
    /* y un «of» que nombra a este mismo papel tampoco descalifica el conteo */
    expect(ejemplaresDe("ORIGINAL AND 3 COPIES OF PACKING LIST")).toMatchObject({ copias: 3 });
  });

  it("sin cantidad escrita no se inventa ninguna", () => {
    expect(ejemplaresDe("FUMIGATION CERTIFICATE.")).toMatchObject({ originales: null, texto: "sin cantidad indicada" });
  });
  it("el fee del 47A", () => {
    expect(feeDiscrepancia(lc.condicionesAdicionales)).toBe(80);
    expect(feeDiscrepancia(["THIRD PARTY DOCUMENTS ACCEPTABLE"])).toBeNull();
  });
});

describe("precheckPresentacion — el paquete real del caso CSU2025099", () => {
  const docs = [
    { tipo: "FACTURA" as const, campos: FACTURA, nombreArchivo: "A4401.jpg" },
    { tipo: "PACKING" as const, campos: PACKING, nombreArchivo: "PL.pdf" },
    { tipo: "BL" as const, campos: BL, nombreArchivo: "BL.jpg" },
  ];
  const r = precheckPresentacion({ lc, docs, op: OP, empresaRazonSocial: "CEREALSUR S.A.", hoy: HOY });
  const por = (id: string) => r.reglas.find((x) => x.id === id);

  it("no está listo: faltan los documentos que el paquete no trajo y hay una discrepancia real", () => {
    expect(r.listo).toBe(false);
    expect(r.feePorJuego).toBe(80);
    expect(r.diasParaPresentar).toBe(14);
  });
  it("46A: factura, packing y BL analizados → OK con sus ejemplares; los demás FALTAN", () => {
    /*
     * La línea de la factura del expediente real pide «IN 03 FOLD», y eso **no son tres originales**:
     * el artículo 17 (e) lo satisface un original y el resto en copias. La aserción decía «3 originales»
     * y se reescribe con la Opinión R 338, que es la que lo resuelve.
     */
    expect(por("46A+1")).toMatchObject({
      estado: "OK",
      evidencia: expect.stringContaining("3 ejemplares: alcanza 1 original + 2 copias"),
    });
    expect(por("46A+2")).toMatchObject({ estado: "OK", evidencia: expect.stringContaining("3 originales + 2 copias") });
    expect(por("46A+4")?.estado).toBe("OK"); // packing
    const faltan = r.reglas.filter((x) => x.estado === "FALTA").map((x) => x.regla);
    expect(faltan.some((f) => /ORIGIN/.test(f))).toBe(true);
    expect(faltan.some((f) => /WEIGHT NOTE/.test(f))).toBe(true);
    expect(faltan.some((f) => /VETERINARY/.test(f))).toBe(true);
    expect(faltan.some((f) => /FUMIGATION/.test(f))).toBe(true);
    expect(faltan.some((f) => /ANALYSIS/.test(f))).toBe(true);
    expect(faltan.filter((f) => /BENEFICIARY/.test(f))).toHaveLength(2);
    expect(r.faltan).toBe(7);
  });
  it("47A: los tres citan la LC y están fechados después de la emisión (20-mar)", () => {
    for (const t of ["FACTURA", "PACKING", "BL"]) {
      expect(por(`lc-num-${t}`)?.estado).toBe("OK");
      expect(por(`fecha-${t}`)?.estado).toBe("OK");
    }
  });
  it("BL: consignee a la orden del Meridian, freight prepaid, notify el applicant, a bordo antes del 30-abr", () => {
    expect(por("bl-consignee")?.estado).toBe("OK");
    expect(por("bl-freight")).toMatchObject({ estado: "OK", regla: 'BL marcado "FREIGHT PREPAID"' });
    expect(por("bl-notify")?.estado).toBe("OK");
    expect(por("ultimo-embarque")?.estado).toBe("OK");
  });
  it("factura: cita la proforma 2025099, desglosa el flete, entra en el monto de la LC, la emite el beneficiario", () => {
    expect(por("fac-proforma")?.estado).toBe("OK");
    expect(por("fac-flete")?.estado).toBe("OK");
    expect(por("fac-monto")).toMatchObject({ estado: "OK", regla: expect.stringContaining("54.150") });
    expect(por("fac-emisor")?.estado).toBe("OK");
  });
  it("la única discrepancia es cartons vs bags (art. 14d); plazo OK con 14 días", () => {
    const disc = r.reglas.filter((x) => x.estado === "DISCREPANCIA");
    expect(disc).toHaveLength(1);
    expect(disc[0].id).toBe("cruce-tipo-de-bulto");
    expect(por("plazo")?.estado).toBe("OK");
  });
  it("con los documentos que faltan generados y aprobados, y el packing corregido, queda LISTO", () => {
    const aprobados: OperationDetail["documentos"] = ["Weight note", "Certificado del beneficiario"].map((nombre) => ({
      nombre,
      origen: "GENERADO" as const,
      estado: "APROBADO" as const,
      version: "v1",
      fecha: "10-abr-25",
      accion: "ver" as const,
    }));
    const checklistOk = OP.checklist.map((c) =>
      /origen|sanitario|fumig|análisis|analisis/i.test(c.label) ? { ...c, estado: "COMPLETO" as const } : c,
    );
    const conFalt = [
      ...checklistOk,
      { label: "Certificado de fumigación", estado: "COMPLETO" as const },
      { label: "Certificado de análisis", estado: "COMPLETO" as const },
      { label: "Certificado veterinario internacional", estado: "COMPLETO" as const },
    ];
    const blBags = { ...BL, tipoBulto: campo("BAGS") };
    const r2 = precheckPresentacion({
      lc,
      docs: [docs[0], docs[1], { tipo: "BL", campos: blBags }],
      op: { ...OP, documentos: aprobados, checklist: conFalt },
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    });
    expect(r2.discrepancias).toBe(0);
    expect(r2.faltan).toBe(0);
    // lo marcado completo pero no analizado queda en ATENCIÓN (subirlo para verificarlo), no bloquea
    expect(r2.atencion).toBeGreaterThan(0);
    expect(r2.listo).toBe(true);
  });
  it("el mismo paquete presentado el 2-may está fuera de plazo y la factura que supera el monto + 10 % es discrepancia", () => {
    const tarde = precheckPresentacion({
      lc,
      docs,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: new Date(2025, 4, 2),
    });
    expect(tarde.reglas.find((x) => x.id === "plazo")?.estado).toBe("DISCREPANCIA");
    const cara = precheckPresentacion({
      lc,
      docs: [{ tipo: "FACTURA", campos: { ...FACTURA, montoTotal: campo("60.000,00") } }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    });
    expect(cara.reglas.find((x) => x.id === "fac-monto")?.estado).toBe("DISCREPANCIA");
  });
  /*
   * Y el plazo del 48 sobre un juego **que ya se presentó**: se mide contra el día que llegó.
   *
   * Son dos preguntas distintas con la misma cuenta, y confundirlas rechazaba lo conforme. Antes se
   * usaba `hoy` siempre, así que una presentación en plazo examinada después del límite salía
   * DISCREPANCIA por tardía — y eso pasa en cuanto el examen no es el mismo día, que es lo normal:
   * el artículo 14 (b) le da al banco cinco días hábiles. El caso TA 956rev tiene esa forma exacta,
   * con una presentación en plazo y un examen diecisiete días después.
   *
   * El BL es del 08-abr-25 y el 48 son 21 días: el límite es el 29-abr.
   */
  describe("el plazo del 48 sobre una presentación que ya ocurrió", () => {
    const conFechas = (presentadaEl: Date, hoy: Date) =>
      precheckPresentacion({
        lc,
        docs,
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        presentadaEl,
        hoy,
      }).reglas.find((x) => x.id === "plazo");

    it("presentada el 25-abr y examinada el 10-may: en plazo, aunque el examen sea posterior al límite", () => {
      const r = conFechas(new Date(2025, 3, 25), new Date(2025, 4, 10));
      expect(r?.estado, "el examen no es la presentación: el banco tiene cinco días hábiles").toBe("OK");
      expect(r?.evidencia).toMatch(/presentada/);
    });

    /*
     * **La fecha de embarque cargada contra la que el conocimiento trae en su anotación (R 832 y R 572).**
     *
     * El plazo cuenta desde `op.blReal`, que escribe una persona. La Opinión R 832 es un banco que contó
     * desde la fecha de emisión —anterior— y rechazó por tardía una presentación que desde la casilla de a
     * bordo estaba en plazo; y al revés, una fecha cargada anterior a la anotación da por buena una
     * presentación tardía. El motor no decía nada en ninguna de las dos.
     *
     * El 48 son 21 días. Con la anotación del 08-abr el límite es el 29-abr; con el 01-abr, el 22-abr.
     */
    describe("la fecha cargada contra la anotación de a bordo (R 832 y R 572)", () => {
      const con = (blReal: string, onBoard: string, presentadaEl: Date) =>
        precheckPresentacion({
          lc,
          docs: docs.map((d) =>
            d.tipo === "BL" ? { ...d, campos: { ...d.campos, onBoard: { valor: onBoard, confianza: 1 } } } : d,
          ),
          op: { ...OP, blReal },
          empresaRazonSocial: "CEREALSUR S.A.",
          presentadaEl,
          hoy: presentadaEl,
        }).reglas.filter((x) => x.id === "plazo");
      const enIngles = (t: string) => quedaEspanol(textoEnIngles(t));

      it("se cargó la de emisión y por ella sale tardía, pero desde la anotación está en plazo: a verificar", () => {
        const [r, ...resto] = con("01-abr-25", "SHIPPED ON BOARD DATE: 08-APR-2025", new Date(2025, 3, 25));
        expect(resto).toEqual([]);
        expect(r?.estado).toBe("ATENCION");
        expect(r?.evidencia).toContain("contada desde la anotación, la presentación está en plazo");
        expect(r?.evidencia).toContain("R 572 y R 832");
        expect(enIngles(r?.evidencia ?? ""), textoEnIngles(r?.evidencia ?? "")).toBeNull();
        expect(enIngles(r?.regla ?? ""), textoEnIngles(r?.regla ?? "")).toBeNull();
      });

      it("y al revés: la cargada la da por buena y desde la anotación queda fuera", () => {
        const [r] = con("08-abr-25", "SHIPPED ON BOARD 01-APR-2025", new Date(2025, 3, 25));
        expect(r?.estado).toBe("ATENCION");
        expect(r?.evidencia).toContain("contada desde la anotación, la presentación queda fuera de plazo");
        expect(enIngles(r?.evidencia ?? ""), textoEnIngles(r?.evidencia ?? "")).toBeNull();
      });

      it("dos fechas distintas que no cambian el veredicto no son un aviso", () => {
        expect(con("06-abr-25", "SHIPPED ON BOARD 08-APR-2025", new Date(2025, 3, 20))[0]?.estado).toBe("OK");
        expect(con("06-abr-25", "SHIPPED ON BOARD 08-APR-2025", new Date(2025, 4, 10))[0]?.estado).toBe("DISCREPANCIA");
      });

      it("con dos fechas en la anotación no se elige una: cuál manda es lo que no se sabe (R 459, R 350)", () => {
        const [r] = con(
          "01-abr-25",
          "SHIPPED ON BOARD FEEDER 01-APR-2025 · SHIPPED ON BOARD OCEAN VESSEL 08-APR-2025",
          new Date(2025, 3, 25),
        );
        expect(r?.estado).toBe("DISCREPANCIA");
      });

      it("y la anotación sin fecha no dice nada", () => {
        expect(con("01-abr-25", "SHIPPED ON BOARD", new Date(2025, 3, 25))[0]?.estado).toBe("DISCREPANCIA");
      });
    });

    it("presentada el 2-may: ahí sí llegó tarde", () => {
      expect(conFechas(new Date(2025, 4, 2), new Date(2025, 4, 2))?.estado).toBe("DISCREPANCIA");
      /* y sigue siendo tarde aunque se examine el mismo día del límite */
      expect(conFechas(new Date(2025, 4, 2), new Date(2025, 3, 29))?.estado).toBe("DISCREPANCIA");
    });

    it("sin la fecha de presentación la regla sigue siendo la cuenta de romai, que mira hoy", () => {
      /* Allá nadie presentó nada todavía y la pregunta es cuántos días quedan. No se toca. */
      const r = precheckPresentacion({
        lc,
        docs,
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((x) => x.id === "plazo");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toMatch(/quedan \d+ días/);
    });
  });

  it("sin 46A en la LC no puede decir 'listo' y lo dice", () => {
    const sin = precheckPresentacion({
      lc: { ...lc, documentosExigidos: null },
      docs,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    });
    expect(sin.listo).toBe(false);
    expect(sin.reglas.find((x) => x.id === "46A")?.estado).toBe("SIN_DATO");
  });
});

describe("D3: la dirección del beneficiario es la de la LC", () => {
  it("Ajustes con otra dirección (Colón 1498) → ATENCIÓN; con la misma calle → OK; sin dato → sin regla", () => {
    const docs = [{ tipo: "FACTURA" as const, campos: FACTURA }];
    const otra = precheckPresentacion({
      lc,
      docs,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      empresaDireccion: "Colón 1498 of. 201",
      hoy: HOY,
    });
    expect(otra.reglas.find((x) => x.id === "beneficiario-direccion")).toMatchObject({
      estado: "ATENCION",
      fuente: "UCP 600 14j",
    });
    const misma = precheckPresentacion({
      lc,
      docs,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      empresaDireccion: "Cerrito 820, Montevideo",
      hoy: HOY,
    });
    expect(misma.reglas.find((x) => x.id === "beneficiario-direccion")?.estado).toBe("OK");
    const sin = precheckPresentacion({ lc, docs, op: OP, empresaRazonSocial: "CEREALSUR S.A.", hoy: HOY });
    expect(sin.reglas.find((x) => x.id === "beneficiario-direccion")).toBeUndefined();
  });
});

describe("lo que el crédito NO exige, no se dictamina", () => {
  /*
   * Dos reglas inventaban una exigencia cuando el 46A callaba, y dictaminaban contra ella.
   *
   * El consignatario: si el crédito no decía a nombre de quién, se exigía «a la orden del banco
   * emisor». Un crédito que consigna al ordenante —o uno aéreo, donde el consignatario siempre va
   * nominado— daba discrepancia sobre un documento que cumplía exactamente lo pedido.
   *
   * El flete: si el crédito no lo mencionaba, se deducía del incoterm de la operación, y sin
   * incoterm se asumía PREPAID. Un BL marcado FREIGHT COLLECT contra un crédito que no habla del
   * flete salía discrepante por una marca que nadie pidió.
   *
   * El artículo 14 (a) es claro: el examen es contra los documentos y el crédito. Donde el crédito
   * calla no hay discrepancia — hay, a lo sumo, algo que mirar.
   */
  const sinMencion = (quitar: RegExp) => ({
    ...lc,
    documentosExigidos: (lc.documentosExigidos ?? []).map((d) => d.replace(quitar, "")),
  });
  const correr = (lcUsada: typeof lc, campos: CamposDoc) =>
    precheckPresentacion({
      lc: lcUsada,
      docs: [{ tipo: "BL" as const, campos, nombreArchivo: "BL.jpg" }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    });

  it("sin marca de flete en el crédito, un BL FREIGHT COLLECT no es discrepancia", () => {
    const r = correr(sinMencion(/MARKED 'FREIGHT PREPAID'/i), { ...BL, flete: campo("FREIGHT COLLECT") });
    const x = r.reglas.find((y) => y.id === "bl-freight");
    expect(x?.estado).not.toBe("DISCREPANCIA");
    expect(x?.evidencia).toMatch(/FREIGHT COLLECT/);
  });

  it("pero si el crédito la pide, sigue mandando", () => {
    const x = correr(lc, { ...BL, flete: campo("FREIGHT COLLECT") }).reglas.find((y) => y.id === "bl-freight");
    expect(x?.estado).toBe("DISCREPANCIA");
  });

  /* Opinión R 467: «franco de port» es flete pagado, y rechazarlo volvería discrepante a casi
     todo ferroviario europeo. Lo que no se reconoce sale a verificar, no se rechaza. */
  it("una marca de flete pagado en otro idioma cumple la exigencia de FREIGHT PREPAID", () => {
    for (const fl of ["FRANCO DE PORT", "PORT PAYÉ", "FRACHTFREI", "CARRIAGE PAID", "FREIGHT PAID"]) {
      const x = correr(lc, { ...BL, flete: campo(fl) }).reglas.find((y) => y.id === "bl-freight");
      expect(x?.estado, fl).toBe("OK");
    }
  });

  it("y la marca contraria en otro idioma sigue siendo discrepancia", () => {
    for (const fl of ["PORT DÛ", "PORTO ASSEGNATO", "FREIGHT PAYABLE AT DESTINATION"]) {
      const x = correr(lc, { ...BL, flete: campo(fl) }).reglas.find((y) => y.id === "bl-freight");
      expect(x?.estado, fl).toBe("DISCREPANCIA");
    }
  });

  it("una marca que el motor no reconoce se verifica a mano en vez de rechazarse", () => {
    const x = correr(lc, { ...BL, flete: campo("FREIGHT PAYABLE AS PER CHARTER PARTY") }).reglas.find(
      (y) => y.id === "bl-freight",
    );
    expect(x?.estado).toBe("ATENCION");
    /* lo que no se puede es rechazar: no hay disposición de las UCP 600 que exija el inglés */
    expect(x?.evidencia).toMatch(/ninguna disposición de las UCP 600 exige que la marca de flete esté en inglés/);
    expect(x?.evidencia).toMatch(/R 467/);
  });

  /* el prepago se prueba primero, así que la mención de un lugar de pago no da vuelta la marca */
  it("«FREIGHT PREPAID - PAYABLE AT BASEL» es flete pagado", () => {
    const x = correr(lc, { ...BL, flete: campo("FREIGHT PREPAID - PAYABLE AT BASEL") }).reglas.find(
      (y) => y.id === "bl-freight",
    );
    expect(x?.estado).toBe("OK");
  });

  /* la otra mitad del defecto: el 46A del caso de la Opinión R 354 dice «MARKED FREIGHT PAID»,
     y con el patrón viejo el motor contestaba «el crédito no pide una marca de flete» */
  it("un crédito que pide «FREIGHT PAID» pide una marca de flete", () => {
    const pide = { ...lc, documentos: ["FULL SET OF BILLS OF LADING MARKED FREIGHT PAID"] };
    const x = correr(pide, { ...BL, flete: campo("FREIGHT COLLECT") }).reglas.find((y) => y.id === "bl-freight");
    expect(x?.estado).toBe("DISCREPANCIA");
    expect(x?.regla).toMatch(/FREIGHT PREPAID/);
  });

  it("sin destinatario en el crédito, el consignatario del BL no se compara contra el emisor", () => {
    const r = correr(sinMencion(/ISSUED TO THE ORDER OF\s+MERIDIAN BANK PLC/i), {
      ...BL,
      consignatario: campo("ORIENT FEED (PVT) LTD"),
    });
    const x = r.reglas.find((y) => y.id === "bl-consignee");
    expect(x?.estado).not.toBe("DISCREPANCIA");
    expect(x?.evidencia).toMatch(/ORIENT FEED/);
  });

  it("y si el crédito dice a la orden de quién, se compara como siempre", () => {
    const x = correr(lc, { ...BL, consignatario: campo("ORIENT FEED (PVT) LTD") }).reglas.find(
      (y) => y.id === "bl-consignee",
    );
    expect(x?.estado).toBe("DISCREPANCIA");
  });

  /*
   * «BLANK ENDORSED» dice a nombre de quién, aunque no lo parezca.
   *
   * Un crédito que exige el conocimiento endosado en blanco está exigiendo que vaya **a la orden**:
   * un documento consignado derecho a una parte nominada no se puede endosar. Lo dice la Opinión
   * TA 814rev4 —*«A bill of lading that is straight consigned to the applicant cannot be
   * endorsed»*— y el rechazo que el banco cursó, «CONSIGNED TO (applicant) INSTEAD OF 'TO THE
   * ORDER', NOT ENDORSED», era válido.
   *
   * Sin esto el motor leía «el crédito no dice a nombre de quién» y salía a verificar: perdía una
   * discrepancia que el crédito sí sostiene, y de las que dejan al emisor sin control sobre la
   * mercadería.
   */
  describe("el endoso en blanco que el crédito exige", () => {
    const conExigencia = (exigencia: string, consignatario?: string) =>
      precheckPresentacion({
        lc: { ...lc, documentosExigidos: [exigencia] },
        docs: [
          {
            tipo: "BL" as const,
            campos: { ...BL, ...(consignatario === undefined ? {} : { consignatario: campo(consignatario) }) },
          },
        ],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((x) => x.id === "bl-consignee");

    const PIDE_ENDOSO = "FULL SET 3/3 ORIGINAL NEGOTIABLE CLEAN ON BOARD OCEAN BILL OF LADING, BLANK ENDORSED";

    it("un conocimiento consignado derecho al ordenante es discrepancia", () => {
      const x = conExigencia(PIDE_ENDOSO, "ORIENT FEED (PVT) LTD");
      expect(x?.estado).toBe("DISCREPANCIA");
      expect(x?.evidencia).toMatch(/no se puede endosar/);
    });

    it("y uno a la orden cumple", () => {
      expect(conExigencia(PIDE_ENDOSO, "TO ORDER")?.estado).toBe("OK");
      expect(conExigencia(PIDE_ENDOSO, "TO THE ORDER OF SHIPPER")?.estado).toBe("OK");
    });

    it("sin consignatario leído se sale a verificar: el silencio no gana una discrepancia", () => {
      const x = conExigencia(PIDE_ENDOSO, "");
      expect(x?.estado).toBe("ATENCION");
      expect(x?.evidencia).toMatch(/no se leyó el consignatario/);
    });

    it("si el crédito además nombra a quién consignar, manda lo que nombra", () => {
      /*
       * «CONSIGNED TO APPLICANT, BLANK ENDORSED» es un crédito mal redactado —son dos cosas que no
       * se pueden cumplir a la vez— y el documento que obedece al crédito no puede salir discrepante
       * por eso. Esta rama no opina ahí.
       */
      const x = conExigencia("FULL SET BILL OF LADING CONSIGNED TO APPLICANT, BLANK ENDORSED", "ORIENT FEED (PVT) LTD");
      expect(x?.estado).not.toBe("DISCREPANCIA");
    });

    it("y un crédito que no pide endoso ni nombra destinatario sigue saliendo a verificar", () => {
      const x = conExigencia("FULL SET OF CLEAN ON BOARD BILLS OF LADING", "ORIENT FEED (PVT) LTD");
      expect(x?.estado).toBe("ATENCION");
      expect(x?.evidencia).toMatch(/no dice a nombre de quién/);
    });
  });
});

describe("la dirección del beneficiario (UCP 600 art. 14 j)", () => {
  /*
   * El artículo dice lo contrario de lo que el aviso sugería: «cuando las direcciones del
   * beneficiario y del ordenante aparecen en cualquier documento exigido, NO necesitan ser las
   * mismas que las del crédito… pero deben estar dentro del mismo país».
   *
   * El aviso terminaba en «usar la de la LC en factura y certificados», que suena a exigencia y no
   * lo es. Usarla evita preguntas y es un buen consejo; presentarla distinta no es discrepancia, y
   * la herramienta no puede dar a entender que sí.
   */
  const conDireccion = (direccion: string) =>
    precheckPresentacion({
      lc,
      docs: [{ tipo: "FACTURA" as const, campos: FACTURA, nombreArchivo: "A4401.jpg" }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      empresaDireccion: direccion,
      hoy: HOY,
    }).reglas.find((x) => x.id === "beneficiario-direccion");

  it("una dirección distinta no se presenta como algo que haya que corregir", () => {
    const x = conDireccion("Colón 1498, 4to piso, Montevideo");
    expect(x?.estado).toBe("ATENCION");
    expect(x?.evidencia).not.toMatch(/usar la de la LC en factura/i);
    expect(x?.evidencia).toMatch(/no necesitan ser las mismas/i);
    expect(x?.evidencia).toMatch(/14 ?\(?j\)?/);
  });

  it("y se nombra la única exigencia que el artículo sí pone: el país", () => {
    expect(conDireccion("Colón 1498, Montevideo")?.evidencia).toMatch(/pa[ií]s/i);
  });

  it("con la misma dirección, sigue estando bien", () => {
    expect(conDireccion(lc.beneficiarioDireccion ?? "")?.estado).toBe("OK");
  });
});

/** El mismo paquete real, variando solo quién es el ordenante de la venta. */
const conOrdenante = (contraparte: string | null) =>
  precheckPresentacion({
    lc,
    docs: [
      { tipo: "FACTURA" as const, campos: FACTURA },
      { tipo: "BL" as const, campos: BL },
    ],
    op: {
      ...OP,
      legs: OP.legs.map((l) => (l.tipo === "VENTA" ? { ...l, contraparte: contraparte ?? "" } : l)),
    },
    empresaRazonSocial: "CEREALSUR S.A.",
    hoy: HOY,
  }).reglas;

describe("el notify del conocimiento cuando falta el ordenante", () => {
  /*
   * El crédito pide «NOTIFY APPLICANT AS PER FIELD 50» y el conocimiento real dice «NOTIFY SUPER
   * FEED (PVT) LTD», que es el ordenante: cumple. Pero si el campo 50 no se pudo leer, el motor
   * comparaba contra una cadena vacía y daba DISCREPANCIA, con la evidencia terminando en
   * «· ordenante » y nada después — el propio hallazgo delataba que el dato faltaba de este lado.
   *
   * Rechazar una presentación conforme por un dato que el motor no tiene es el error más caro que
   * puede cometer. Falta la mitad del control: eso se dice, no se resuelve en contra.
   */
  it("no discrepa: avisa que falta el ordenante", () => {
    const r = conOrdenante(null).find((x) => x.id === "bl-notify");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/no se leyó el ordenante/);
  });

  it("con el ordenante, el conocimiento real cumple", () => {
    const r = conOrdenante("ORIENT FEED (PVT) LTD").find((x) => x.id === "bl-notify");
    expect(r?.estado).toBe("OK");
  });

  it("y un notify que no es el ordenante sigue siendo discrepancia", () => {
    const r = conOrdenante("OTRA EMPRESA S.A").find((x) => x.id === "bl-notify");
    expect(r?.estado).toBe("DISCREPANCIA");
  });
});

describe("el número del crédito citado en el documento, y quién lo pide", () => {
  /*
   * La regla se activaba con «hay documentos exigidos» y la fuente decía «47A», así que el motor le
   * atribuía al crédito una condición que el crédito no escribió — y la falta del número salía como
   * DISCREPANCIA apoyada en ella. El repo tiene una sola regla que no se negocia: cada hallazgo
   * tiene que poder ir a buscarse al texto que lo sostiene.
   */
  const sinLaCondicion = {
    ...lc,
    condicionesAdicionales: (lc.condicionesAdicionales ?? []).filter((x) => !/CREDIT NUMBER/i.test(x)),
  };
  const correr = (credito: typeof lc, numeroEnDoc: string) =>
    precheckPresentacion({
      lc: credito,
      docs: [{ tipo: "FACTURA" as const, campos: { ...FACTURA, numeroLC: campo(numeroEnDoc) } }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((x) => x.id === "lc-num-FACTURA");

  it("si el crédito lo pide, omitirlo es discrepancia y la fuente es el 47A", () => {
    const r = correr(lc, "");
    expect(r?.estado, "el crédito lo exige y el documento no lo trae").toBe("ATENCION");
    expect(r?.fuente, "la obligación de citarlo sale del 47A").toBe("47A");
  });

  it("y citar OTRO número también, pero la fuente es el 14 (d): es conflicto, no omisión", () => {
    const r = correr(lc, "OTRO-NUMERO-123");
    expect(r?.estado).toBe("DISCREPANCIA");
    /* El 47A sostiene que hay que citarlo; que lo citado no contradiga al crédito lo sostiene el
       14 (d), que es el artículo más preciso para este caso y el que se podrá discutir con el
       banco. */
    expect(r?.fuente).toBe("UCP 600 14d");
  });

  it("si el crédito no lo pide, la fuente no lo inventa", () => {
    expect(correr(sinLaCondicion, lc.numero)?.fuente).not.toBe("47A");
  });

  /*
   * OMITIR el número y CITAR OTRO no son la misma falta.
   *
   * Que falte, cuando el crédito no lo pidió, no es discrepancia: lo dice la ISBP 2023 y es lo que
   * este bloque venía cuidando. Pero un documento que dice «LC 779101LC26000047» contra un crédito
   * 722101LC26000047 no omitió nada: afirma pertenecer a OTRO crédito, y eso es el artículo 14 (d)
   * —los datos no pueden entrar en conflicto con el crédito— sin importar quién pidió qué.
   *
   * El caso es real y caro: el banco devolvió un paquete por esto. Un dígito cambiado al tipear el
   * asunto de un mail.
   */
  it("un número DISTINTO es discrepancia por el 14 (d), aunque el crédito no pida citarlo", () => {
    const r = correr(sinLaCondicion, "779101LC26000047");
    expect(r?.estado, "no es una omisión: el documento dice pertenecer a otro crédito").toBe("DISCREPANCIA");
    expect(r?.fuente, "el 14 (d) es lo que lo sostiene, no el 47A que nadie escribió").toContain("14");
    expect(r?.evidencia, "tiene que mostrar los dos números para que se pueda discutir").toMatch(/779101/);
    expect(r?.evidencia).toMatch(/722101|LCMRDN/);
  });

  /*
   * Hay créditos que piden citar el número DENTRO del documento exigido, no en las condiciones
   * adicionales: «COMMERCIAL INVOICE … INDICATING CONTRACT NUMBER AMS2026164, NUMBER OF LETTER OF
   * CREDIT». Mirar solo el 47A lo daba por no pedido, y además la fuente tiene que decir dónde
   * está escrito: mandar al banco al 47A por algo que dice el 46A es mandarlo al lugar
   * equivocado.
   */
  it("el 46A también cuenta: si lo pide ahí, la fuente lo dice", () => {
    const enEl46A = {
      ...sinLaCondicion,
      documentosExigidos: [
        "COMMERCIAL INVOICE ISSUED BY BENEFICIARY IN 3 ORIGINALS, INDICATING CONTRACT NUMBER AMS2026164, NUMBER OF LETTER OF CREDIT, AND SHIPMENT NUMBER.",
      ],
    };
    const r = correr(enEl46A, "");
    expect(r?.fuente, "lo pide el 46A, no el 47A").toBe("46A");
  });

  /*
   * Y el verbo era uno solo: «SHOWING THE LETTER OF CREDIT NUMBER» daba el número por no pedido.
   *
   * El crédito del laudo DOCDEX 207 pide que el conocimiento *«must show the "L/C number"»*, y con el
   * patrón viejo eso no se reconocía: la fuente decía «Práctica bancaria» y la omisión dejaba de ser
   * discrepancia sobre un crédito que sí la pedía. Es la misma forma que el término de entrega escrito en
   * palabras (laudo 208) y la unidad «METRIC TONS» (laudo 206) — el motor reconocía una redacción y no la
   * otra.
   */
  it("y el verbo no es uno solo: «showing», «evidencing» y «bearing» también lo piden", () => {
    for (const linea of [
      "FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING SHOWING THE LETTER OF CREDIT NUMBER",
      "COMMERCIAL INVOICE EVIDENCING THE L/C NUMBER",
      "PACKING LIST BEARING THE CREDIT NUMBER",
      "CERTIFICATE OF ORIGIN QUOTING LETTER OF CREDIT NO",
    ])
      expect(dondeSePideElNumeroLC({ ...sinLaCondicion, documentosExigidos: [linea] } as never), linea).toBe("46A");
  });

  it("y una línea que no lo pide sigue sin pedirlo", () => {
    for (const linea of [
      "COMMERCIAL INVOICE INDICATING CONTRACT NUMBER AMS2026164",
      "FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING MARKED FREIGHT PREPAID",
      "BENEFICIARY'S CERTIFICATE STATING THAT ONE SET OF COPY DOCUMENTS WAS SENT TO THE APPLICANT",
    ])
      expect(dondeSePideElNumeroLC({ ...sinLaCondicion, documentosExigidos: [linea] } as never), linea).toBe(null);
  });

  /**
   * Y si lo pide **en la línea de otro documento**, a éste no se lo pidió (laudo DOCDEX 207)
   *
   * `dondeSePideElNumeroLC` miraba el 46A **entero**, así que un crédito que pide el número en el
   * conocimiento se lo atribuía también al packing list y a los certificados. La regla no rechaza por
   * omisión —sale en ATENCION— pero la **fuente** sí cambiaba, y la fuente es lo que viaja en el aviso
   * del artículo 16: atribuirle «46A» a un papel al que el 46A no se lo pidió es mandar al banco
   * presentador al lugar equivocado. Es el mismo borde que la familia de los puertos, donde el hallazgo
   * invocaba el artículo 20 sobre un fletamento.
   *
   * El laudo lo resuelve: *«the credit did not stipulate that all documents should evidence the L/C
   * number. Therefore the issuing bank had no reason for refusing the documents on the grounds of a
   * missing L/C number on the shipping company certificate»*. Y la regla general del alcance, del mismo
   * laudo: *«If the issuing bank meant that every document should evidence the data, it should have
   * stated "all" instead of "all relevant"»*.
   */
  it("y si el 46A lo pide en otro documento, la fuente no se lo atribuye a éste", () => {
    const soloEnElBL = {
      ...sinLaCondicion,
      documentosExigidos: [
        "COMMERCIAL INVOICE IN 3 ORIGINALS",
        "FULL SET OF BILLS OF LADING INDICATING THE LETTER OF CREDIT NUMBER",
      ],
    };
    const reglas = precheckPresentacion({
      lc: soloEnElBL,
      docs: [
        { tipo: "FACTURA" as const, campos: { ...FACTURA, numeroLC: { valor: "", confianza: 0 } } },
        { tipo: "BL" as const, campos: { ...BL, numeroLC: { valor: "", confianza: 0 } } },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas;
    expect(reglas.find((r) => r.id === "lc-num-BL")?.fuente, "el 46A se lo pide al conocimiento").toBe("46A");
    expect(
      reglas.find((r) => r.id === "lc-num-FACTURA")?.fuente,
      "a la factura no se lo pidió: la fuente no puede decir 46A",
    ).toBe("Práctica bancaria");
  });

  it("y con la condición general del 47A, la fuente es 47A para todos", () => {
    const reglas = precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["COMMERCIAL INVOICE", "BILL OF LADING"] },
      docs: [
        { tipo: "FACTURA" as const, campos: { ...FACTURA, numeroLC: { valor: "", confianza: 0 } } },
        { tipo: "BL" as const, campos: { ...BL, numeroLC: { valor: "", confianza: 0 } } },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas;
    for (const id of ["lc-num-BL", "lc-num-FACTURA"]) expect(reglas.find((r) => r.id === id)?.fuente, id).toBe("47A");
  });

  /*
   * Y lo que pasa DESPUÉS, que es lo que el banco ve.
   *
   * El examen base marca la discrepancia; `ablandarPorISBP` la baja a ATENCION citando la
   * consideración preliminar viii de la ISBP 821 (2023), que dice que ni la ausencia del número
   * del crédito ni un error tipográfico en él justifican por sí solos un rechazo. Las dos cosas
   * son correctas y van juntas: el motor DICE lo que encontró y después aplica la práctica
   * bancaria que lo perdona, dejando el rastro de las dos.
   *
   * Importa fijarlo porque el banco de este caso SÍ lo devolvió por eso. Si mañana alguien sube
   * el veredicto final a discrepancia, que sea una decisión y no un descuido.
   */
  it("en el examen completo la ISBP lo ablanda a atención, y deja dicho por qué", () => {
    const base = precheckPresentacion({
      lc,
      docs: [{ tipo: "FACTURA" as const, campos: { ...FACTURA, numeroLC: campo("779101LC26000047") } }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas;
    const antes = base.find((x) => x.id === "lc-num-FACTURA");
    expect(antes?.estado, "el examen base lo marca").toBe("DISCREPANCIA");

    const despues = ablandarPorISBP(base).find((x) => x.id === "lc-num-FACTURA");
    expect(despues?.estado, "la ISBP 2023 no lo deja justificar un rechazo por sí solo").toBe("ATENCION");
    expect(despues?.evidencia, "y la evidencia conserva los dos números").toMatch(/779101/);
    expect(despues?.evidencia).toMatch(/no justifica rechazo/i);
  });

  it("pero omitirlo, cuando el crédito no lo pide, sigue sin ser discrepancia", () => {
    const r = correr(sinLaCondicion, "");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toMatch(/no se leyó|verificar/i);
  });

  it("el crédito real sí lo pide, así que ahí sigue siendo el 47A", () => {
    // La condición +2 del expediente: «ALL DOCUMENTS SHOUD INDICATE THE LETTER OF CREDIT NUMBER».
    expect(correr(lc, lc.numero)?.fuente).toBe("47A");
  });
});

describe("«listo» no es «verificado»", () => {
  /*
   * La distinción que vino del ERP y vale igual acá.
   *
   * El 46A del crédito real exige diez documentos y el producto sabe leer tres: los otros siete se
   * tildan a mano. Un resultado que dijera «conforme» sobre eso manda a alguien al banco confiado,
   * y el rechazo —con su cargo por juego— aparece allá.
   *
   * `listo` dice «nada de lo que miré está mal». `verificado` dice «además, lo miré todo». Con una
   * sola regla en ATENCION, lo primero sigue siendo cierto y lo segundo no.
   */
  it("con algo a verificar, está listo pero no verificado", () => {
    const r = precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["COMMERCIAL INVOICE", "CERTIFICATE OF ORIGIN IN 02 FOLD"] },
      docs: [{ tipo: "FACTURA" as const, campos: {} as CamposDoc, nombreArchivo: "f.pdf" }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    });
    const atencion = r.reglas.filter((x) => x.estado === "ATENCION").length;
    expect(atencion, "el caso no dejó nada a verificar: el test no mira lo que dice").toBeGreaterThan(0);
    expect(r.sinVerificar).toBe(atencion);
    expect(r.verificado, "se dio por verificado con cosas sin mirar").toBe(false);
  });
});

/**
 * El crédito que pide una copia del documento de transporte, y los dos plazos que no se miden.
 *
 * Lo dice el párrafo A6 (c) de la ISBP 821 y la Opinión TA 767rev: una copia de un documento de
 * transporte **no está sujeta** al plazo de veintiún días del artículo 14 (c) ni al del campo 48,
 * salvo que el crédito fije la base; y la fecha que muestra una copia **no determina** si el embarque
 * fue tardío.
 *
 * El motor los aplicaba igual que con un original, así que un crédito que pide «COPY OF AIR WAYBILL
 * EVIDENCING TELEX RELEASE» salía con **presentación tardía y embarque fuera del 44C** sobre una
 * presentación que la ICC dice que no se mide así. Dos falsos positivos, y uno en `plazo`, que es la
 * discrepancia más corriente del negocio.
 */
describe("la copia del documento de transporte y los plazos", () => {
  it.each([
    ["COPY OF AIR WAYBILL EVIDENCING TELEX RELEASE", true],
    ["PHOTOCOPY OF BILL OF LADING", true],
    ["NON-NEGOTIABLE COPY OF SEA WAYBILL", true],
    /* Y lo que NO es «solo una copia»: si pide originales, se examina como siempre. */
    ["FULL SET OF 3/3 ORIGINAL B/LS PLUS 2 NON NEGOTIABLE COPIES", false],
    ["FULL SET OF ORIGINAL AIR WAYBILLS", false],
    ["ORIGINAL HOUSE AIR WAYBILL CONSIGNED TO ISSUING BANK", false],
    /* Y una línea que no es de transporte no la activa. */
    ["COPY OF CERTIFICATE OF ORIGIN", false],
    /*
     * Y una línea que **menciona** el conocimiento sin ser la del conocimiento, tampoco.
     *
     * Buscar el nombre del transporte en cualquier parte de cualquier línea es la forma que este motor ya
     * pagó siete veces, y acá la consecuencia es la peor: no cambia un FALTA, **silencia el plazo de
     * presentación**. Lo encontró el laudo DOCDEX 319, cuyo 46A pide «COPY OF AN UNPAID COMMERCIAL INVOICE
     * STATING B/L DATE» y no pide documento de transporte en absoluto.
     */
    ["COPY OF AN UNPAID COMMERCIAL INVOICE STATING B/L DATE", false],
    ["COPY OF INVOICE SHOWING B/L NUMBER AND DATE", false],
    /*
     * Y **N ejemplares no son una copia en lugar del original**, que es lo que encontró la auditoría de
     * las observaciones `NO_VERIFICABLE`.
     *
     * El 46A de la Opinión TA 961rev pide «CMR ROAD CONSIGNMENT NOTE **IN 2 COPIES**» —un CMR se emite en
     * varias hojas por diseño— y el motor lo tomaba por una sustitución: ese caso tenía **el plazo de
     * presentación silenciado** desde que esta función existe, y con la rama del laudo DOCDEX 330 perdió
     * además el capítulo entero de los artículos 19 a 25, en silencio. El corte es la posición: en una
     * sustitución la palabra encabeza la exigencia; en un conteo va detrás del nombre.
     */
    ["CMR ROAD CONSIGNMENT NOTE IN 2 COPIES", false],
    ["AIR WAYBILL IN 3 COPIES", false],
    ["BILL OF LADING, 2 COPIES", false],
    /* Y las sustituciones de los tres laudos que la rama cita siguen reconociéndose. */
    ["PHOTOCOPY OF CMR ISSUED TO PORT L AS CONSIGNEE", true],
    ["COPY OF THE AIR WAYBILL", true],
    ["PHOTO COPY B/L (TELEX/TELEFAX ACCEPTABLE)", true],
    /*
     * Y la carretera por su nombre, que es la Opinión R 465. La lista de nombres de esta función va
     * alineada con la del apareo y se quedó atrás **en el mismo arreglo que le enseñó «ROADWAYBILL» al
     * apareo**: la línea ya apareaba y el plazo del 14 (c) seguía corriendo sobre una copia.
     */
    ["COPY OF ROADWAYBILL, ISSUED TO THE ORDER OF MAKEDONIA TRADING SA", true],
    ["ROAD WAYBILL IN 2 COPIES", false],
  ])("«%s» → solo copia: %s", (linea, esperado) => {
    expect(pideSoloCopiaDelTransporte(["SIGNED COMMERCIAL INVOICE", linea])).toBe(esperado);
  });
});

/*
 * El tercer estado: el crédito que **admite** original **o** copia (Opinión R 455).
 *
 * `pideSoloCopiaDelTransporte` contesta «únicamente una copia» y esto contesta la alternativa, que no
 * la contestaba nadie. El panel decide que admitir alcanza: *«Requesting **or allowing** a copy
 * overrides the sub-Article 23(a)(iv) requirement regarding the presentation of a sole original or a
 * full set thereof»*.
 */
describe("admiteCopiaDelTransporte — original o copia, a elección (Opinión R 455)", () => {
  it.each([
    ["BILL OF LADING - ORIGINAL OR COPY", true],
    ["BILL OF LADING, COPY OR ORIGINAL", true],
    ["FULL SET OF ORIGINAL BILLS OF LADING OR COPIES THEREOF", true],
    /* Y lo que NO es una alternativa: el juego completo a secas, la copia sola, y un conteo. */
    ["FULL SET OF 3/3 ORIGINAL BILLS OF LADING", false],
    ["COPY OF THE AIR WAYBILL", false],
    ["CMR ROAD CONSIGNMENT NOTE IN 2 COPIES", false],
    /* Ni una línea que no sea la del transporte. */
    ["COPY OF AN UNPAID COMMERCIAL INVOICE OR ORIGINAL THEREOF", false],
  ])("«%s» → admite copia: %s", (linea, esperado) => {
    expect(admiteCopiaDelTransporte(["SIGNED COMMERCIAL INVOICE", linea])).toBe(esperado);
  });
});

/**
 * Y el caso en que el artículo 14 (c) no impone ningún plazo, que es textual.
 *
 * El inciso habla de «**a presentation including one or more original transport documents**»: sin uno no
 * hay plazo que correr, y el único límite es el vencimiento. El motor sacaba **SIN_DATO** —«sin fecha real
 * de BL: la cuenta no arranca»—, que dice «no pude» cuando la verdad es «no aplica». Es la distinción que
 * este repositorio persigue del otro lado, invertida.
 *
 * Lo encontró el laudo DOCDEX 319, un standby sujeto a las UCP 600: *«Because no transport document is
 * required for presentation, the transport articles of UCP 600 do not apply»*.
 */
describe("el plazo del 14 (c) cuando la presentación no trae documento de transporte", () => {
  const sinTransporte = (exigidos: string[], docs: DocAnalizado[]) =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: exigidos, plazoPresentacion: "" },
      docs,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === "plazo");

  it("sin documento de transporte exigido ni presentado, el inciso no impone plazo", () => {
    const r = sinTransporte(
      ["COPY OF AN UNPAID COMMERCIAL INVOICE STATING B/L DATE", "BENEFICIARY'S SIGNED STATEMENT"],
      [{ tipo: "FACTURA", campos: FACTURA }],
    );
    expect(r?.estado, "no es «no pude»: es «no aplica»").toBe("OK");
    expect(r?.fuente).toBe("UCP 600 14c");
    expect(r?.evidencia).toContain("DOCDEX 319");
  });

  /*
   * **Y la condición es una sola: lo que decide es la presentación.**
   *
   * Este test afirmaba lo contrario —que si el crédito lo pide, el plazo rige aunque el papel no esté— y el
   * laudo **DOCDEX 238** contesta esa mitad sobre un crédito que **sí** exige el juego de conocimientos y
   * una presentación que trajo una carta de indemnidad en su lugar: *«The Article is only relevant **when
   * transport documents are presented**»*. Con la condición vieja el motor producía una tardía de tres meses
   * sobre ese expediente.
   *
   * Lo que sigue abierto es la otra celda —el crédito no lo pide y el beneficiario presenta uno igual— y eso
   * lo fija el test de abajo.
   */
  /*
   * Y la aserción va sobre la **evidencia** y no sobre la fuente, que es lo que corrigió el primer intento:
   * «UCP 600 14c» es también la fuente del camino normal cuando el crédito no fija plazo en el campo 48, así
   * que un test que mirara la fuente fallaría por un motivo que no tiene nada que ver con lo que mide.
   */
  it("y si el crédito lo exige pero el papel no está, la rama corre igual (laudo DOCDEX 238)", () => {
    const r = sinTransporte(["FULL SET OF ORIGINAL BILLS OF LADING"], [{ tipo: "FACTURA", campos: FACTURA }]);
    expect(r?.estado, "no es «no pude»: es «no aplica»").toBe("OK");
    expect(r?.evidencia ?? "").toContain("y el 238");
  });

  it("y si se presenta un documento de transporte, tampoco", () => {
    const r = sinTransporte(
      ["COPY OF AN UNPAID COMMERCIAL INVOICE STATING B/L DATE"],
      [
        { tipo: "FACTURA", campos: FACTURA },
        { tipo: "BL", campos: BL },
      ],
    );
    expect(r?.evidencia ?? "").not.toContain("DOCDEX 319");
  });
});

/**
 * El nombre del notify, y la línea que los tribunales no trazan igual.
 *
 * Antes alcanzaba con que el notify **contuviera la primera palabra** del ordenante. Con eso el caso
 * *Beyene v Irving Trust* (2d Cir. 1985) salía **OK**: el conocimiento decía «Mohammed Soran» donde el
 * crédito decía «Mohammed Sofan», y el tribunal resolvió que la discrepancia **era válida**, porque
 * Sofan era la persona a la que había que avisarle que llegó la mercadería.
 *
 * Es el mismo defecto que las once contrapartes del ERP que coincidían con las listas de sanciones por
 * la palabra «LLC»: una palabra compartida no identifica a nadie.
 *
 * Pero el otro lado también tiene sentencia —*Hing Yip Hing Fat v Daiwa*, Hong Kong 1991: «Cheergoal
 * Industrial» por «Cheergoal Industries» no era discrepancia, «an obvious typographical error»— y el
 * propio tribunal de Beyene da el contraejemplo del «Smith» escrito «Smithh». Así que el motor usa
 * **tres bandas**: igual u contenido → OK, error de tipeo → ATENCION con las dos sentencias nombradas,
 * nombres distintos → DISCREPANCIA.
 */
describe("el nombre del notify contra el del ordenante", () => {
  /** El mismo paquete real, variando el notify del conocimiento y el ordenante de la venta. */
  const notify = (enElBL: string, ordenante: string) =>
    precheckPresentacion({
      lc,
      docs: [
        { tipo: "FACTURA" as const, campos: FACTURA },
        { tipo: "BL" as const, campos: { ...BL, notify: { valor: enElBL, confianza: 1 } } },
      ],
      op: { ...OP, legs: OP.legs.map((l) => (l.tipo === "VENTA" ? { ...l, contraparte: ordenante } : l)) },
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === "bl-notify");

  it("el mismo nombre cumple", () => {
    expect(notify("ORIENT FEED (PVT) LTD", "ORIENT FEED (PVT) LTD")?.estado).toBe("OK");
  });

  it("Beyene: «Soran» por «Sofan» ya no pasa en silencio", () => {
    const r = notify("MOHAMMED SORAN", "MOHAMMED SOFAN");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("Beyene");
    expect(r?.evidencia).toContain("Hing Yip");
  });

  it("y un nombre que no se parece sigue siendo discrepancia", () => {
    expect(notify("OTRA EMPRESA S.A.", "ORIENT FEED (PVT) LTD")?.estado).toBe("DISCREPANCIA");
  });

  /*
   * Y el freno que ya estaba: sin el ordenante del crédito no se puede decir que el notify esté mal.
   * Es el invariante de `saber-menos` — saber menos no puede hacer que el motor concluya más.
   */
  it("sin el ordenante leído no se dictamina", () => {
    expect(notify("MOHAMMED SORAN", "")?.estado).toBe("ATENCION");
  });

  /**
   * Cómo pide un crédito que se notifique al ordenante (laudo DOCDEX 205)
   *
   * La regla se activaba con `/NOTIFY\s+APPLICANT/` y nada más, así que un 46A que dice **«NOTIFY
   * ACCOUNTEE»** —vocabulario estándar de estos créditos, y el del laudo— dejaba la exigencia **sin
   * examinar**. Desde el tablero eso se ve igual que un crédito que no pide notify.
   */
  /**
   * Dos anotaciones de a bordo, y la fecha que decide el embarque tardío (Opinión R 459)
   *
   * El crédito admitía embarcar desde «Any European Port» hasta el 30 de abril. El conocimiento traía
   * dos anotaciones —«Shipped on board Vessel A ex Dublin on 26.04.01 arrived Antwerp 30/04/01» y
   * «Shipped on board per ocean vessel F123 at Antwerp on 02 May 2001»— y el emisor rechazó por
   * embarque tardío tomando la segunda. La ICC: *«The date, 26.04.01, would be taken as the date of
   * shipment. Under the terms of this credit, late shipment would not have occurred. The second on
   * board notation … would be considered additional information»*.
   *
   * El motor recibe **una** fecha de embarque, la que alguien cargó, y si es la segunda rechazaba igual
   * que el emisor. Cuál de las dos manda depende de si el puerto de la primera es el que el crédito
   * admite —acá sí; en R 350 era un pre-acarreo y manda el buque oceánico—, y eso el motor no lo sabe.
   * Lo que sí ve es que la anotación trae **otra fecha dentro del plazo**, y entonces no rechaza: lo
   * pone delante de una persona con las dos Opiniones.
   */
  describe("dos anotaciones de a bordo y el último embarque (R 459)", () => {
    const con = (fechaEmbarque: string, onBoard: string) =>
      precheckPresentacion({
        lc,
        docs: [
          {
            tipo: "BL" as const,
            campos: {
              ...BL,
              fechaEmbarque: { valor: fechaEmbarque, confianza: 1 },
              onBoard: { valor: onBoard, confianza: 1 },
            },
          },
        ],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((r) => r.id === "ultimo-embarque");
    const DOS =
      "SHIPPED ON BOARD VESSEL A EX DUBLIN ON 26.04.25 ARRIVED ANTWERP 30/04/25 · SHIPPED ON BOARD PER OCEAN VESSEL F123 AT ANTWERP ON 02 MAY 2025";

    it("cargada la segunda fecha, la primera está en plazo: va a verificar, nombrando la Opinión", () => {
      const r = con("02-may-2025", DOS);
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("R 459");
      expect(r?.evidencia).toContain("R 350");
    });

    it("cargada la primera, cumple", () => {
      expect(con("26-abr-2025", DOS)?.estado).toBe("OK");
    });

    it("y el aviso se traduce entero", () => {
      const en = textoEnIngles(con("02-may-2025", DOS)?.evidencia ?? "");
      expect(en).not.toMatch(/[áéíóúñ¿¡]|\bfuera de plazo\b|\banotación\b|\bverificar\b/i);
      expect(en).toContain("R 459");
    });

    it("y con una sola anotación fuera de plazo sigue siendo discrepancia", () => {
      expect(con("02-may-2025", "SHIPPED ON BOARD PER OCEAN VESSEL F123 AT ANTWERP ON 02 MAY 2025")?.estado).toBe(
        "DISCREPANCIA",
      );
      expect(con("02-may-2025", "")?.estado).toBe("DISCREPANCIA");
    });

    it("dos anotaciones, las dos fuera de plazo: discrepancia", () => {
      expect(
        con("05-may-2025", "SHIPPED ON BOARD VESSEL A 02.05.25 · SHIPPED ON BOARD VESSEL B 05 MAY 2025")?.estado,
      ).toBe("DISCREPANCIA");
    });
  });

  /**
   * El preimpreso «shipped on board» que además trae una anotación con otra fecha (Opinión R 572 / TA 465)
   *
   * *«the date of the on board notation must be used as the date of shipment for the purposes of
   * establishing compliance under the credit terms. The fact that the document would show two "shipped
   * on board" dates, will not be a reason for rejection»*. La regla lee una fecha del campo, y con la de
   * emisión ahí daba el embarque por bueno con la anotación tardía a la vista.
   */
  describe("la anotación de a bordo con fecha posterior al límite (R 572)", () => {
    const con = (fechaEmbarque: string, onBoard: string) =>
      precheckPresentacion({
        lc,
        docs: [
          {
            tipo: "BL" as const,
            campos: {
              ...BL,
              fechaEmbarque: { valor: fechaEmbarque, confianza: 1 },
              onBoard: { valor: onBoard, confianza: 1 },
            },
          },
        ],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((r) => r.id === "ultimo-embarque");
    const PRE = "SHIPPED ON BOARD IN APPARENT GOOD ORDER AND CONDITION";

    it("el campo en plazo y la única fecha de la anotación fuera: no afirma que cumple, y no rechaza", () => {
      const r = con("26-abr-2025", `${PRE} · CLEAN ON BOARD VESSEL F123 02 MAY 2025`);
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("R 572");
      expect(r?.evidencia).toContain("no es motivo de rechazo");
    });

    it("las dos fechas en plazo: cumple, que dos fechas no son motivo de rechazo", () => {
      expect(con("24-abr-2025", `${PRE} · CLEAN ON BOARD VESSEL F123 28 APR 2025`)?.estado).toBe("OK");
    });

    it("sin fecha en la anotación no cambia nada", () => {
      expect(con("26-abr-2025", PRE)?.estado).toBe("OK");
    });

    it("y el aviso se traduce entero", () => {
      const en = textoEnIngles(con("26-abr-2025", `${PRE} · CLEAN ON BOARD VESSEL F123 02 MAY 2025`)?.evidencia ?? "");
      expect(en).not.toMatch(/[áéíóúñ¿¡]|\bdentro del plazo\b|\banotación\b|\bverificar\b/i);
      expect(en).toContain("R 572");
    });
  });

  /**
   * «Stale documents acceptable», que es la condición adicional más corriente sobre el plazo
   *
   * El artículo 14 (c) da veintiún días desde el embarque **por omisión**, y un crédito lo modifica con
   * esa frase —o con su forma larga, «documents presented later than 21 days after shipment date but
   * within the validity of the credit are acceptable»—: lo que queda como límite es el vencimiento. La
   * regla del plazo no leía el 47A y rechazaba la presentación que el crédito admite.
   */
  describe("«stale documents acceptable» (art. 14 c, modificado por el crédito)", () => {
    const con = (condiciones: string[], presentada: string) =>
      precheckPresentacion({
        lc: { ...lc, condicionesAdicionales: condiciones },
        docs: [{ tipo: "BL" as const, campos: BL }],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: new Date(`${presentada}T12:00:00`),
        presentadaEl: new Date(`${presentada}T12:00:00`),
      }).reglas.find((r) => r.id === "plazo");

    it("sin la condición, pasados los 21 días es discrepancia", () => {
      expect(con([], "2025-05-20")?.estado).toBe("DISCREPANCIA");
    });

    it.each([
      "STALE DOCUMENTS ACCEPTABLE",
      "STALE B/L ACCEPTABLE.",
      "DOCUMENTS PRESENTED LATER THAN 21 DAYS AFTER SHIPMENT DATE BUT WITHIN THE VALIDITY OF THE CREDIT ARE ACCEPTABLE",
    ])("«%s»: pasados los 21 días y antes del vencimiento, cumple", (condicion) => {
      const r = con([condicion], "2025-05-20");
      expect(r?.estado).toBe("OK");
      expect(r?.evidencia).toContain("47A");
      expect(textoEnIngles(r?.evidencia ?? "")).not.toMatch(/[áéíóúñ¿¡]|\bcrédito\b|\bvencimiento\b/i);
    });

    it("pero no pasado el vencimiento", () => {
      expect(con(["STALE DOCUMENTS ACCEPTABLE"], "2025-07-15")?.estado).toBe("DISCREPANCIA");
    });

    it("y «STALE DOCUMENTS NOT ACCEPTABLE» no es un permiso", () => {
      expect(con(["STALE DOCUMENTS NOT ACCEPTABLE"], "2025-05-20")?.estado).toBe("DISCREPANCIA");
    });
  });

  /**
   * El notify que el crédito pide en el 47A y no en la línea del conocimiento
   *
   * `bl-notify` buscaba la exigencia solo en la línea del 46A. Un crédito puede escribirla aparte —«BILL
   * OF LADING MUST SHOW NOTIFY PARTY: APPLICANT»—, y entonces la regla no corría y un conocimiento que
   * notifica a otro pasaba sin que nadie lo mirara.
   */
  describe("el notify exigido en las condiciones adicionales", () => {
    const con = (condiciones: string[], enElBL: string) =>
      precheckPresentacion({
        lc: {
          ...lc,
          documentosExigidos: ["FULL SET OF BILLS OF LADING MADE OUT TO ORDER"],
          condicionesAdicionales: condiciones,
        },
        docs: [{ tipo: "BL" as const, campos: { ...BL, notify: { valor: enElBL, confianza: 1 } } }],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((r) => r.id === "bl-notify");
    const ORDENANTE = OP.legs.find((l) => l.tipo === "VENTA")?.contraparte ?? "";

    it.each([
      "BILL OF LADING MUST SHOW NOTIFY PARTY: APPLICANT",
      "B/L TO BE MARKED NOTIFY APPLICANT",
      "TRANSPORT DOCUMENT NOTIFYING THE APPLICANT",
    ])("«%s» activa la regla", (condicion) => {
      expect(con([condicion], ORDENANTE)?.estado).toBe("OK");
      expect(con([condicion], "OTRA EMPRESA DISTINTA S.A.")?.estado).toBe("DISCREPANCIA");
    });

    it("una condición que habla de notificar otra cosa no la activa", () => {
      expect(
        con(["BENEFICIARY MUST NOTIFY APPLICANT OF SHIPMENT DETAILS BY FAX"], "OTRA EMPRESA DISTINTA S.A."),
      ).toBeUndefined();
    });
  });

  /**
   * «Documents dated prior to L/C date are ACCEPTABLE» es un permiso, y activaba la exigencia contraria
   *
   * La regla que pide los documentos fechados el día del crédito o después buscaba «DATED PRIOR … L/C»
   * en el 47A, y esas palabras están igual en la prohibición y en el permiso. Con el permiso escrito, un
   * documento anterior al crédito salía en discrepancia: el motor rechazaba lo que la condición admite.
   */
  describe("los documentos fechados antes del crédito: el permiso no es la prohibición", () => {
    const con = (condiciones: string[]) =>
      precheckPresentacion({
        lc: { ...lc, condicionesAdicionales: condiciones },
        docs: [{ tipo: "BL" as const, campos: { ...BL, fechaDocumento: { valor: "01-mar-2025", confianza: 1 } } }],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((r) => r.id === "fecha-BL");

    it.each([
      "DOCUMENTS DATED PRIOR TO L/C DATE ARE ACCEPTABLE",
      "DOCUMENTS DATED PRIOR TO THE LETTER OF CREDIT ISSUANCE DATE ACCEPTABLE.",
    ])("«%s» no exige nada", (condicion) => {
      expect(con([condicion])).toBeUndefined();
    });

    it.each([
      "ALL DOCUMENTS SHOULD BEAR A DATE ON OR AFTER THE LETTER OF CREDIT DATE.",
      "DOCUMENTS DATED PRIOR TO L/C DATE ARE NOT ACCEPTABLE",
      "DOCUMENTS DATED PRIOR TO THE DATE OF THIS CREDIT ARE NOT ACCEPTABLE",
      "DOCUMENTS DATED BEFORE THE L/C ISSUING DATE WILL NOT BE ACCEPTED",
    ])("«%s» sí exige, y un documento anterior es discrepancia", (condicion) => {
      expect(con([condicion])?.estado).toBe("DISCREPANCIA");
    });
  });

  describe("las formas de pedir el notify (DOCDEX 205)", () => {
    const conExigencia = (exigencia: string, enElBL: string) =>
      precheckPresentacion({
        lc: { ...lc, documentosExigidos: [exigencia] },
        docs: [{ tipo: "BL" as const, campos: { ...BL, notify: { valor: enElBL, confianza: 1 } } }],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((r) => r.id === "bl-notify");

    const ORDENANTE = OP.legs.find((l) => l.tipo === "VENTA")?.contraparte ?? "";

    /*
     * **Y las formas que faltaban, que son las del expediente real.**
     *
     * Midiendo el disparador contra los 46A del banco de pruebas: de 102 créditos que piden un notify en
     * la línea del transporte, **16 no activaban la regla**, y diez de ellos nombran al ordenante por su
     * rol con otra redacción —«NOTIFYING APPLICANT», que es como lo escribe el crédito del expediente de
     * referencia y el de la Opinión R 444; «NOTIFY APPLICANTS»; «NOTIFYING THE APPLICANT»; «NOTIFY THE
     * ABOVENAMED APPLICANT»—. Es la decimosexta de «el motor reconocía una redacción y no la otra».
     */
    it.each([
      "FULL SET 3/3 CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER NOTIFYING APPLICANT INDICATING FREIGHT AMOUNT",
      "FULL SET OF BILLS OF LADING MADE OUT TO ORDER, NOTIFYING THE APPLICANT",
      "FULL SET OF BILLS OF LADING MADE OUT TO ORDER AND NOTIFY APPLICANTS",
      "FULL SET OF BILLS OF LADING NOTIFY THE ABOVENAMED APPLICANT AND MARKED FREIGHT PREPAID",
      "FULL SET OF BILLS OF LADING NOTIFY THE ABOVE-NAMED APPLICANT",
    ])("«%s» activa la regla", (exigencia) => {
      expect(conExigencia(exigencia, ORDENANTE)?.estado).toBe("OK");
      expect(conExigencia(exigencia, "OTRA EMPRESA DISTINTA S.A.")?.estado).toBe("DISCREPANCIA");
    });

    /* Y el freno de siempre: un tercero nombrado no se compara contra el ordenante. */
    it.each([
      "FULL SET OF BILLS OF LADING NOTIFY PACIFIC MACHINERY TRADING LTD",
      "FULL SET OF BILLS OF LADING NOTIFY BUYERS",
      "CERTIFICATE NOTIFYING THE SHIPPING AGENT OF THE APPLICANT",
    ])("«%s» no la activa", (exigencia) => {
      expect(conExigencia(exigencia, "OTRA EMPRESA DISTINTA S.A.")).toBeUndefined();
    });

    it("«NOTIFY ACCOUNTEE» activa la regla, que es el caso del laudo", () => {
      const r = conExigencia("AIR WAYBILL CONSIGNED TO APPLICANT MARKED NOTIFY ACCOUNTEE", ORDENANTE);
      expect(r?.estado).toBe("OK");
    });

    it("y el nombre agregado al rol también cumple, que es lo que el laudo decide", () => {
      // «AWB actually states "Notify Accountee: Company S"» — el nombre de más mejora el dato.
      expect(conExigencia("AIR WAYBILL MARKED NOTIFY ACCOUNTEE", `NOTIFY ACCOUNTEE: ${ORDENANTE}`)?.estado).toBe("OK");
    });

    it("«NOTIFY PARTY: APPLICANT» y «NOTIFY OPENER» también", () => {
      for (const e of ["BILL OF LADING SHOWING NOTIFY PARTY: APPLICANT", "BILL OF LADING NOTIFY OPENER"])
        expect(conExigencia(e, ORDENANTE)?.estado).toBe("OK");
    });

    /*
     * El freno, y es el que impide que esto invente discrepancias: un notify a nombre de un **tercero**
     * no activa la comparación contra el ordenante. Si lo hiciera, un crédito que manda notificar a un
     * agente despachante saldría discrepante por no nombrar al ordenante.
     */
    it("un notify a nombre de un tercero no activa la comparación", () => {
      expect(
        conExigencia("BILL OF LADING NOTIFY PARTY: XYZ CUSTOMS AGENT LTD", "XYZ CUSTOMS AGENT LTD"),
      ).toBeUndefined();
    });
  });
});
/**
 * El nombre del emisor de la factura, que es la sentencia *Bulgrains v Shinhan Bank*.
 *
 * `fac-emisor` comparaba con `norm(emisor).includes(primera palabra del beneficiario)`: con eso
 * «Bulgrains & Co Ltd» contra «Bulgrains Co Ltd» salía OK, que es la discrepancia que el High Court
 * declaró material. Ahora las dos reglas del 18 (a) (i) pasan por `veredictoDeNombre`.
 */
describe("fac-emisor compara el nombre como un nombre", () => {
  const con = (emisor: string, beneficiario: string) =>
    precheckPresentacion({
      lc,
      docs: [{ tipo: "FACTURA" as const, campos: { ...FACTURA, exportador: campo(emisor) } }],
      op: OP,
      empresaRazonSocial: beneficiario,
      hoy: HOY,
    }).reglas.find((r) => r.id === "fac-emisor");

  it("el mismo nombre cumple", () => {
    expect(con("CEREALSUR S.A.", "CEREALSUR SA")?.estado).toBe("OK");
  });

  it("y un ampersand que falta es discrepancia (Bulgrains v Shinhan)", () => {
    expect(con("BULGRAINS & CO LTD", "BULGRAINS CO LTD")?.estado).toBe("DISCREPANCIA");
  });

  it("una empresa distinta que comparte una palabra también", () => {
    expect(con("SMITH LOGISTICS LTD", "SMITH TRADING SA")?.estado).toBe("DISCREPANCIA");
  });

  it("un tipeo va a verificar con las dos sentencias nombradas", () => {
    const r = con("CEREALSOR SA", "CEREALSUR SA");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("Beyene");
    expect(r?.evidencia).toContain("Hing Yip");
  });

  /* Y sin el nombre del beneficiario no se concluye: vaciar un dato no puede inventar discrepancias. */
  it("sin el beneficiario del crédito no dictamina", () => {
    expect(con("CEREALSUR SA", "")?.estado).toBe("ATENCION");
  });
});
/**
 * «A la orden del banco emisor» es un rol, no un nombre (Opinión **TA 765rev**).
 *
 * Es la redacción más corriente que hay en un 46A y el motor la comparaba literalmente: con el
 * conocimiento consignado al banco que el crédito nombra en el 52A, la regla daba DISCREPANCIA sobre un
 * documento que cumple exactamente lo pedido. Y de paso el extractor se llevaba el «AND» de la frase
 * siguiente adentro del nombre.
 */
describe("bl-consignee resuelve el rol del banco emisor (TA 765rev)", () => {
  const con = (exigencia: string, consignatario: string, bancoEmisor = "TEST BANK") =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["1. SIGNED COMMERCIAL INVOICE.", exigencia], bancoEmisor },
      docs: [{ tipo: "BL" as const, campos: { ...BL, consignatario: campo(consignatario) } }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === "bl-consignee");

  const EXIGENCIA = "2. FULL SET BILL OF LADING CONSIGNED TO THE ORDER OF THE ISSUING BANK AND MARKED FREIGHT COLLECT.";

  it("el conocimiento a la orden del banco que el crédito nombra cumple", () => {
    expect(con(EXIGENCIA, "TO THE ORDER OF TEST BANK")?.estado).toBe("OK");
  });

  it("y a la orden de otro banco es discrepancia", () => {
    expect(con(EXIGENCIA, "TO THE ORDER OF OTRO BANCO SA")?.estado).toBe("DISCREPANCIA");
  });

  /* Sin el nombre del emisor el rol no se puede resolver: ahí se avisa, no se rechaza. */
  it("si no se leyó el banco emisor, va a verificar", () => {
    const r = con(EXIGENCIA, "TO THE ORDER OF TEST BANK", "—");
    expect(r?.estado).toBe("ATENCION");
  });

  it("y «opening bank» es el mismo rol", () => {
    const r = con("2. BILL OF LADING CONSIGNED TO THE ORDER OF THE OPENING BANK.", "TO THE ORDER OF TEST BANK");
    expect(r?.estado).toBe("OK");
  });

  /*
   * **Y el posesivo, que es la forma de la Opinión R 358 y era un falso positivo ancho.**
   *
   * Su 46A pide el conocimiento «made out to **our order** quoting our L/C number», que es como un banco
   * emisor pide el documento a su propio nombre. Medido antes de arreglarlo: `A_LA_ORDEN_DE` no capturaba
   * nada y `CONSIGNADO_A` se llevaba **«OUR ORDER QUOTING OUR L»** como si fuera el nombre de una parte
   * —arrastrando media frase siguiente adentro— así que la regla **rechazaba un conocimiento que cumple
   * exactamente lo pedido**. Es la misma forma que esta Opinión arregló por la otra puerta: ahí el rol va
   * con todas las letras y acá en posesivo.
   */
  it.each([
    "2. FULL SET OF CLEAN ON BOARD MARINE BILLS OF LADING MADE OUT TO OUR ORDER QUOTING OUR L/C NUMBER, MARKED FREIGHT PREPAID.",
    "2. BILL OF LADING TO OUR ORDER BLANK ENDORSED.",
    "2. BILL OF LADING MADE OUT TO ORDER OF OURSELVES.",
  ])("«%s» es el rol del emisor", (exigencia) => {
    expect(con(exigencia, "TO THE ORDER OF TEST BANK")?.estado).toBe("OK");
  });

  it("y a nuestra orden con el conocimiento a nombre de otro banco sigue siendo discrepancia", () => {
    const r = con("2. BILL OF LADING MADE OUT TO OUR ORDER.", "TO THE ORDER OF OTRO BANCO SA");
    expect(r?.estado).toBe("DISCREPANCIA");
  });

  /* Y un nombre propio en el 46A se sigue comparando como nombre. */
  it("un banco nombrado en el 46A se compara como nombre", () => {
    const r = con(
      "2. BILL OF LADING CONSIGNED TO THE ORDER OF MERIDIAN BANK PLC.",
      "TO THE ORDER OF MERIDIAN BANK PLC",
    );
    expect(r?.estado).toBe("OK");
  });

  /*
   * Y **«endorsed to the order of X» no es «consigned to the order of X»**, que es lo que rechazaba el
   * documento pedido.
   *
   * Ahí el nombre pertenece al **endoso**: el conocimiento va «TO ORDER» —lo único que permite
   * endosarlo, y lo dice la Opinión TA 814rev4— y el endoso va al dorso, que el motor no lee (el hueco
   * que declaró el laudo DOCDEX 363). Lo encontró el laudo DOCDEX 262, cuyo 46A lo escribe así y donde
   * el emisor levantó cuatro motivos y ninguno fue éste.
   */
  const POR_ENDOSO = "2. FULL SET OF CLEAN ON BOARD OCEAN BILL OF LADING ENDORSED TO THE ORDER OF THE ISSUING BANK.";

  /*
   * Hasta el 25-nov-2026 esto salía en ATENCION diciendo «el endoso va al dorso y el motor no tiene
   * campo para leerlo». El campo existe (`endoso`) y lo juzga `bl-endoso`, así que el casillero ya no
   * carga con una duda que no es suya: «TO ORDER» es exactamente lo que este crédito necesita.
   */
  it("el conocimiento a la orden, bajo un crédito que pide el endoso, cumple en el casillero", () => {
    const r = con(POR_ENDOSO, "TO ORDER");
    expect(r?.estado).toBe("OK");
    expect(r?.evidencia).toContain("el endoso se examina aparte");
    expect(r?.evidencia).not.toContain("no tiene campo");
  });

  it("y si el papel ya nombra al banco, cumple igual", () => {
    expect(con(POR_ENDOSO, "TO THE ORDER OF TEST BANK")?.estado).toBe("OK");
  });

  /* El freno: con «CONSIGNED» el casillero sí es lo que se compara, y un «TO ORDER» pelado no alcanza. */
  it("pero con «consigned to the order of» el casillero sigue decidiendo", () => {
    expect(con(EXIGENCIA, "TO ORDER")?.estado).toBe("DISCREPANCIA");
  });
});

/**
 * El endoso del documento de transporte (`bl-endoso`)
 *
 * El campo `endoso` entró el 25-nov-2026, cuando la lectura dejó de ser una sola llamada y el tope de la
 * gramática dejó de decidir qué examina el motor. Era el hueco que el laudo **DOCDEX 363** dejó declarado
 * y el que hacía salir a `bl-consignee` diciendo «el motor no tiene campo para leerlo».
 *
 * Tres decisiones, y las tres son frenos:
 *
 * - **Un endoso que no se leyó no rechaza.** El endoso va casi siempre al dorso, y un campo vacío no
 *   distingue «no está endosado» de «no se cargó esa hoja». La Opinión TA 814rev4 declara válida la
 *   discrepancia «NOT ENDORSED», y el motor igual no la puede afirmar: sale a verificar diciendo qué mirar.
 * - **La regla señala y no concluye.** El mismo laudo 363 declara **inválida** la discrepancia por una
 *   palabra omitida en el endoso, así que comparar el texto contra el 46A y rechazar es justo lo que no
 *   hay que hacer. Lo más que hace una diferencia es mandar el papel a una persona.
 * - **Quién tiene que endosar sale del propio documento**: el embarcador cuando va «to order» o a su
 *   orden —TA 814rev4: «issued 'to order' or 'to order of the shipper' and blank endorsed by the
 *   shipper»— y la parte nombrada cuando va a la orden de alguien.
 */
describe("bl-endoso: el endoso que el crédito pide (TA 814rev4 y laudo DOCDEX 363)", () => {
  const EN_BLANCO = "2. FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER AND BLANK ENDORSED.";
  const A_LA_ORDEN = "2. FULL SET OF CLEAN ON BOARD OCEAN BILL OF LADING ENDORSED TO THE ORDER OF THE ISSUING BANK.";
  const con = (exigencia: string, endoso: string | null, consignatario = "TO ORDER", bancoEmisor = "TEST BANK") =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["1. SIGNED COMMERCIAL INVOICE.", exigencia], bancoEmisor },
      docs: [
        {
          tipo: "BL" as const,
          campos: {
            ...BL,
            consignatario: campo(consignatario),
            ...(endoso === null ? {} : { endoso: campo(endoso) }),
          },
        },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === "bl-endoso");

  it("un crédito que no pide endoso no tiene regla de endoso", () => {
    expect(
      con("2. FULL SET OF BILLS OF LADING CONSIGNED TO THE ORDER OF THE ISSUING BANK.", "MOLSUR SA"),
    ).toBeUndefined();
  });

  it("endosado en blanco por el embarcador, cumple", () => {
    const r = con(EN_BLANCO, "FOR MOLSUR SA (SIGNATURE) AUTHORISED SIGNATORY");
    expect(r?.estado).toBe("OK");
    expect(r?.fuente).toBe("46A");
    expect(r?.evidencia).toContain("MOLSUR SA");
  });

  it("sin endoso leído va a verificar y nunca a discrepancia: el dorso puede no haberse cargado", () => {
    const r = con(EN_BLANCO, null);
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("dorso");
  });

  it("un endoso que nombra a quién se endosa, bajo un crédito que lo pide en blanco, va a verificar", () => {
    const r = con(EN_BLANCO, "DELIVER TO THE ORDER OF OTRO BANCO SA · MOLSUR SA");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("en blanco");
  });

  it("si en el endoso no se reconoce al embarcador, va a verificar nombrando a quién le toca", () => {
    const r = con(EN_BLANCO, "(SIGNATURE)");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("MOLSUR SA");
    expect(r?.evidencia).toContain("TA 814rev4");
  });

  /* El laudo DOCDEX 363: una palabra de menos en el endoso **no** es discrepancia. */
  it("una palabra de menos en el nombre de quien endosa no rechaza", () => {
    const r = con(EN_BLANCO, "FOR MOLSUR (SIGNATURE)");
    expect(r?.estado).not.toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("DOCDEX 363");
  });

  it("a la orden de una parte nombrada, endosa esa parte y no el embarcador", () => {
    expect(con(EN_BLANCO, "MERIDIAN BANK PLC (SIGNATURE)", "TO THE ORDER OF MERIDIAN BANK PLC")?.estado).toBe("OK");
    expect(con(EN_BLANCO, "MOLSUR SA (SIGNATURE)", "TO THE ORDER OF MERIDIAN BANK PLC")?.estado).toBe("ATENCION");
  });

  it("«to order of shipper» lo endosa el embarcador", () => {
    expect(con(EN_BLANCO, "MOLSUR SA (SIGNATURE)", "TO ORDER OF SHIPPER")?.estado).toBe("OK");
  });

  it("endosado a la orden del banco que el crédito nombra por su rol, cumple", () => {
    const r = con(A_LA_ORDEN, "DELIVER TO THE ORDER OF TEST BANK · MOLSUR SA (SIGNATURE)");
    expect(r?.estado).toBe("OK");
  });

  it("endosado a la orden de otro, va a verificar con los dos nombres a la vista y no rechaza", () => {
    const r = con(A_LA_ORDEN, "DELIVER TO THE ORDER OF OTRO BANCO SA · MOLSUR SA");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("OTRO BANCO SA");
    expect(r?.evidencia).toContain("TEST BANK");
  });

  it("si el crédito lo pide a la orden del emisor y el emisor no se leyó, va a verificar", () => {
    expect(con(A_LA_ORDEN, "DELIVER TO THE ORDER OF TEST BANK", "TO ORDER", "—")?.estado).toBe("ATENCION");
  });

  it("y sin endoso leído, el pedido a la orden también va a verificar", () => {
    expect(con(A_LA_ORDEN, null)?.estado).toBe("ATENCION");
  });

  /*
   * El tercer estado: «no figura en el papel», marcado por quien examina. Ahí la falta deja de ser
   * silencio y la Opinión TA 814rev4 dice qué vale.
   */
  const sinEndoso = (exigencia: string, consignatario = "TO ORDER") =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["1. SIGNED COMMERCIAL INVOICE.", exigencia], bancoEmisor: "TEST BANK" },
      docs: [
        {
          tipo: "BL" as const,
          campos: {
            ...BL,
            consignatario: campo(consignatario),
            endoso: { valor: "", confianza: 0, ausente: true },
          },
        },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.filter((r) => r.id === "bl-endoso");

  it("marcado «no figura en el papel», el endoso que falta es discrepancia", () => {
    for (const exigencia of [EN_BLANCO, A_LA_ORDEN]) {
      const rs = sinEndoso(exigencia);
      expect(rs).toHaveLength(1);
      expect(rs[0].estado).toBe("DISCREPANCIA");
      expect(rs[0].evidencia).toContain("TA 814rev4");
      expect(quedaEspanol(textoEnIngles(rs[0].evidencia)), rs[0].evidencia).toBeNull();
      expect(quedaEspanol(textoEnIngles(rs[0].regla)), rs[0].regla).toBeNull();
    }
  });

  /* Laudo DOCDEX 288: a la orden del banco solo el banco puede endosarlo, y ese rechazo se anuló. */
  it("pero si va a la orden de una parte nombrada, la falta no rechaza", () => {
    const rs = sinEndoso(EN_BLANCO, "TO THE ORDER OF MERIDIAN BANK PLC");
    expect(rs[0].estado).toBe("ATENCION");
    expect(rs[0].evidencia).toContain("DOCDEX 288");
    expect(quedaEspanol(textoEnIngles(rs[0].evidencia)), rs[0].evidencia).toBeNull();
  });

  it("y la marca no pesa si el endoso se leyó: lo leído manda", () => {
    const r = precheckPresentacion({
      lc: { ...lc, documentosExigidos: [EN_BLANCO], bancoEmisor: "TEST BANK" },
      docs: [
        {
          tipo: "BL" as const,
          campos: {
            ...BL,
            consignatario: campo("TO ORDER"),
            endoso: { valor: "FOR MOLSUR SA (SIGNATURE)", confianza: 1, ausente: true },
          },
        },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((x) => x.id === "bl-endoso");
    expect(r?.estado).toBe("OK");
  });

  it("ninguna de sus salidas queda con castellano en el aviso en inglés", () => {
    const salidas = [
      con(EN_BLANCO, "FOR MOLSUR SA (SIGNATURE)"),
      con(EN_BLANCO, null),
      con(EN_BLANCO, "DELIVER TO THE ORDER OF OTRO BANCO SA"),
      con(EN_BLANCO, "(SIGNATURE)"),
      con(EN_BLANCO, "X", "TO ORDER"),
      con(A_LA_ORDEN, "DELIVER TO THE ORDER OF TEST BANK"),
      con(A_LA_ORDEN, "DELIVER TO THE ORDER OF OTRO BANCO SA"),
      con(A_LA_ORDEN, "DELIVER TO THE ORDER OF TEST BANK", "TO ORDER", "—"),
      con(A_LA_ORDEN, null),
    ];
    for (const r of salidas) {
      for (const texto of [r?.regla ?? "", r?.evidencia ?? ""]) {
        expect(quedaEspanol(textoEnIngles(texto)), texto).toBeNull();
      }
    }
  });
});

/**
 * Contar ejemplares (laudo DOCDEX 250 e ISBP ¶71)
 *
 * El 46A pedía «SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS AND 2 COPIES», el 47A agregaba «ONE ADDITIONAL
 * COPY OF COMMERCIAL INVOICE AND TRANSPORT DOCUMENT … FOR OUR FILE», se presentaron cuatro facturas y el
 * panel declaró **válido** el rechazo por unanimidad: *«The required number of originals and copies must
 * be presented»*. El motor no lo veía porque no había dónde escribir cuántos papeles llegaron.
 *
 * `originalesPresentados` y `copiasPresentadas` los carga **una persona**: un escaneo es un ejemplar y
 * no dice cuántos hay sobre la mesa, así que no se le piden al modelo. Sin ninguno de los dos cargados
 * no hay regla, igual que antes.
 */
describe("ejemplares: cuántos originales y copias llegaron (laudo DOCDEX 250)", () => {
  const FACTURA_250 = "1. SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS AND 2 COPIES INDICATING THE L/C NO.";
  const ADICIONAL = "ONE ADDITIONAL COPY OF COMMERCIAL INVOICE AND TRANSPORT DOCUMENT SHOULD BE PROVIDED FOR OUR FILE";
  const con = (
    o: {
      exigidos?: string[];
      condiciones?: string[];
      originales?: string;
      copias?: string;
      tipo?: "FACTURA" | "BL" | "PACKING";
      extra?: Partial<CamposDoc>;
    },
    idLinea = "46A+1",
  ) =>
    precheckPresentacion({
      lc: {
        ...lc,
        documentosExigidos: o.exigidos ?? [FACTURA_250],
        condicionesAdicionales: o.condiciones ?? [ADICIONAL],
      },
      docs: [
        {
          tipo: o.tipo ?? ("FACTURA" as const),
          campos: {
            ...(o.tipo === "BL" ? BL : o.tipo === "PACKING" ? PACKING : FACTURA),
            ...(o.originales === undefined ? {} : { originalesPresentados: campo(o.originales, 1) }),
            ...(o.copias === undefined ? {} : { copiasPresentadas: campo(o.copias, 1) }),
            ...o.extra,
          },
        },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === `${idLinea}-ejemplares`);

  it("sin cargar ningún conteo no hay regla: el conteo sigue siendo de una persona", () => {
    expect(con({})).toBeUndefined();
  });

  /*
   * **«IN ORIGINAL AND DUPLICATE» (Opinión R 841 / TA 784rev).**
   *
   * La línea nombra un original y no trae número, así que se leía «sin cantidad indicada» y la regla pedía
   * un ejemplar: presentar un solo original pasaba. La Opinión dice que son dos, y que el segundo puede
   * ser una copia — *«The presentation may consist of two original insurance policies or one original and
   * one copy (duplicate)»*.
   */
  describe("«in original and duplicate» son dos ejemplares (Opinión R 841)", () => {
    const LINEA = "1. SIGNED COMMERCIAL INVOICE IN ORIGINAL AND DUPLICATE";
    const cuenta = (originales: string, copias: string) =>
      con({ exigidos: [LINEA], condiciones: [], originales, copias })?.estado;

    it("la línea se lee como un original y una copia", () => {
      for (const l of [
        "INSURANCE POLICY IN ORIGINAL AND DUPLICATE",
        "INSURANCE POLICY FOR 110 PCT OF INVOICE VALUE IN ORIGINAL AND\nDUPLICATE".replace("\n", " "),
        "INSURANCE POLICY IN ONE ORIGINAL AND ONE DUPLICATE",
        "ORIGINAL PLUS DUPLICATE OF THE INSURANCE POLICY",
      ]) {
        expect(ejemplaresDe(l), l).toMatchObject({ originales: 1, copias: 1 });
      }
    });
    it("un original y una copia cumplen", () => expect(cuenta("1", "1")).toBe("OK"));
    it("dos originales cumplen", () => expect(cuenta("2", "0")).toBe("OK"));
    it("un original solo no alcanza", () => expect(cuenta("1", "0")).toBe("DISCREPANCIA"));
    it("y «in 2 originals» sigue pidiendo dos originales: una copia no los reemplaza", () => {
      const dos = "1. SIGNED COMMERCIAL INVOICE IN 2 ORIGINALS";
      expect(con({ exigidos: [dos], condiciones: [], originales: "1", copias: "1" })?.estado).toBe("DISCREPANCIA");
      expect(con({ exigidos: [dos], condiciones: [], originales: "2", copias: "0" })?.estado).toBe("OK");
    });
    /*
     * Escenario E de la misma Opinión: el «juego completo» de un seguro no se cuenta como el de un
     * conocimiento. El motor no tiene campo para lo que la póliza declara, así que sigue a verificar —
     * pero la evidencia dice qué se verifica, y eso es lo que esta aserción mide.
     */
    it("el juego completo de un seguro va a verificar diciendo qué: el papel no tiene que declarar cuántos", () => {
      const r = precheckPresentacion({
        lc: { ...lc, documentosExigidos: ["1. FULL SET INSURANCE POLICY FOR 110 PCT OF INVOICE VALUE"] },
        docs: [],
        otros: [{ exigencia: "INSURANCE", campos: { ...PACKING, originalesPresentados: campo("2", 1) } }],
        op: OP,
        empresaRazonSocial: "CEREALSUR S.A.",
        hoy: HOY,
      }).reglas.find((x) => x.id === "46A+1-ejemplares");
      expect(r?.estado).toBe("ATENCION");
      expect(r?.evidencia).toContain("los presentados son el juego completo (Opinión R 841 de la ICC)");
      expect(quedaEspanol(textoEnIngles(r?.evidencia ?? "")), textoEnIngles(r?.evidencia ?? "")).toBeNull();
    });
    it("y el de un conocimiento sigue diciendo lo suyo", () => {
      const r = con({
        exigidos: ["1. FULL SET OF BILLS OF LADING"],
        condiciones: [],
        originales: "2",
        tipo: "BL",
        extra: { juegoOriginales: campo("", 0) },
      });
      expect(r?.evidencia).toContain("no se leyó cuántos originales se emitieron");
      expect(r?.evidencia).not.toContain("R 841");
    });
    it("los frenos de siempre no cambian: el juego completo y el duplicado ferroviario", () => {
      expect(ejemplaresDe("FULL SET OF (3/3) ORIGINAL BILLS OF LADING").originales).toBe(3);
      expect(ejemplaresDe("DUPLICATE OF RAIL WAYBILL DULY STAMPED").copias).toBeNull();
      expect(ejemplaresDe("INVOICE IN 3 ORIGINALS AND DUPLICATE").originales).toBe(3);
    });
  });

  it("el caso del laudo: tres originales y una copia donde el crédito pide seis ejemplares", () => {
    const r = con({ originales: "3", copias: "1" });
    expect(r?.estado).toBe("DISCREPANCIA");
    expect(r?.fuente).toBe("46A+1 · 47A");
    expect(r?.evidencia).toContain("DOCDEX 250");
    expect(r?.evidencia).toContain("47A");
  });

  /* La copia del 47A es la que decide: cinco alcanzarían sin ella y con ella no. */
  it("cinco ejemplares no alcanzan cuando el 47A agrega el sexto", () => {
    expect(con({ originales: "3", copias: "2" })?.estado).toBe("DISCREPANCIA");
  });

  it("con los seis, cumple", () => {
    expect(con({ originales: "3", copias: "3" })?.estado).toBe("OK");
  });

  it("sin la condición del 47A alcanzan cinco, y la fuente es solo la línea del 46A", () => {
    const r = con({ condiciones: [], originales: "3", copias: "2" });
    expect(r?.estado).toBe("OK");
    expect(r?.fuente).toBe("46A+1");
  });

  /* 17 (d): donde el crédito pide copias, un original también sirve. */
  it("originales de más en lugar de copias cumplen", () => {
    expect(con({ originales: "6", copias: "0" })?.estado).toBe("OK");
  });

  it("menos originales de los que el crédito nombra es discrepancia aunque el total alcance", () => {
    expect(con({ originales: "2", copias: "4" })?.estado).toBe("DISCREPANCIA");
  });

  /* 17 (e) y Opinión R 338: «IN 3 FOLD» se cumple con un original y dos copias. */
  it("«IN 03 FOLD»: un original y dos copias cumplen, y dos ejemplares no", () => {
    const pl = ["1. PACKING LIST IN 03 FOLD"];
    expect(con({ exigidos: pl, condiciones: [], tipo: "PACKING", originales: "1", copias: "2" })?.estado).toBe("OK");
    expect(con({ exigidos: pl, condiciones: [], tipo: "PACKING", originales: "1", copias: "1" })?.estado).toBe(
      "DISCREPANCIA",
    );
  });

  it("una línea sin cantidad pide un original, y cero originales es discrepancia", () => {
    const pl = ["1. PACKING LIST"];
    expect(con({ exigidos: pl, condiciones: [], tipo: "PACKING", originales: "1" })?.estado).toBe("OK");
    expect(con({ exigidos: pl, condiciones: [], tipo: "PACKING", originales: "0", copias: "2" })?.estado).toBe(
      "DISCREPANCIA",
    );
  });

  it("si falta cargar una de las dos cifras y la otra no alcanza, va a verificar", () => {
    const r = con({ originales: "3" });
    expect(r?.estado).toBe("ATENCION");
    expect(con({ copias: "3" })?.estado).toBe("ATENCION");
  });

  it("un valor que no es un número no decide", () => {
    expect(con({ originales: "tres", copias: "1" })?.estado).toBe("ATENCION");
  });

  it("el juego completo con su número: dos de tres conocimientos es discrepancia", () => {
    const blLinea = ["1. FULL SET OF 3/3 ORIGINAL BILLS OF LADING MADE OUT TO ORDER"];
    expect(con({ exigidos: blLinea, condiciones: [], tipo: "BL", originales: "2", copias: "0" })?.estado).toBe(
      "DISCREPANCIA",
    );
    expect(con({ exigidos: blLinea, condiciones: [], tipo: "BL", originales: "3", copias: "0" })?.estado).toBe("OK");
  });

  it("y el transporte también recibe la copia adicional del 47A", () => {
    const blLinea = ["1. FULL SET OF 3/3 ORIGINAL BILLS OF LADING MADE OUT TO ORDER"];
    expect(con({ exigidos: blLinea, tipo: "BL", originales: "3", copias: "0" })?.estado).toBe("DISCREPANCIA");
    expect(con({ exigidos: blLinea, tipo: "BL", originales: "3", copias: "1" })?.estado).toBe("OK");
  });

  /* «FULL SET» sin número: cuántos son lo dice el propio conocimiento, y si no lo dice no se decide. */
  it("el juego completo sin número se cuenta contra los originales que el documento dice que se emitieron", () => {
    const blLinea = ["1. FULL SET OF CLEAN ON BOARD BILLS OF LADING MADE OUT TO ORDER"];
    const juego = (v: string) => ({ juegoOriginales: campo(v) });
    expect(
      con({ exigidos: blLinea, condiciones: [], tipo: "BL", originales: "2", copias: "0", extra: juego("3/3") })
        ?.estado,
    ).toBe("DISCREPANCIA");
    expect(
      con({ exigidos: blLinea, condiciones: [], tipo: "BL", originales: "3", copias: "0", extra: juego("THREE (3)") })
        ?.estado,
    ).toBe("OK");
    expect(con({ exigidos: blLinea, condiciones: [], tipo: "BL", originales: "2", copias: "0" })?.estado).toBe(
      "ATENCION",
    );
  });

  it("una línea que pide solo una copia no exige original", () => {
    const linea = ["1. COPY OF PACKING LIST"];
    expect(con({ exigidos: linea, condiciones: [], tipo: "PACKING", originales: "0", copias: "1" })?.estado).toBe("OK");
  });

  it("ninguna salida deja castellano en el aviso en inglés", () => {
    const salidas = [
      con({ originales: "3", copias: "1" }),
      con({ originales: "3", copias: "3" }),
      con({ originales: "3" }),
      con({ originales: "tres", copias: "1" }),
      con({ condiciones: [], originales: "2", copias: "4" }),
      con({
        exigidos: ["1. FULL SET OF CLEAN ON BOARD BILLS OF LADING"],
        condiciones: [],
        tipo: "BL",
        originales: "2",
        copias: "0",
      }),
    ];
    for (const r of salidas) {
      expect(r).toBeDefined();
      for (const texto of [r?.regla ?? "", r?.evidencia ?? ""]) {
        expect(quedaEspanol(textoEnIngles(texto)), texto).toBeNull();
      }
    }
  });
});

/**
 * El crédito que consigna **derecho a una parte nombrada** (laudo DOCDEX 204)
 *
 * `ordenDe` solo entendía «TO THE ORDER OF», así que un 46A que dice «SHOWING GOODS CONSIGNED TO COMPANY
 * B» —o «CONSIGNED TO APPLICANT», que es la redacción de cualquier crédito aéreo— salía con «el crédito no
 * dice a nombre de quién». Eso es **falso** y pierde la discrepancia: es el mismo falso negativo que ya
 * había costado el endoso en blanco de TA 814rev4, del lado que paga de más.
 *
 * El laudo DOCDEX 204 es el caso: de seis motivos de rechazo, el único válido es que el campo 2 del CMR
 * mostraba al ordenante mientras el crédito pedía consignar a Company B — *«By adding another consignee,
 * Company B, in the field for additional text the documents become contradictory. The contradiction is a
 * discrepancy»*.
 */
describe("bl-consignee compara el consignatario que el crédito nombra (laudo DOCDEX 204)", () => {
  /* El ordenante sale de la operación, igual que para `bl-notify`: el 50 no está en `LcInfo`. */
  const conOrdenante = (quien: string): OperationDetail => ({
    ...OP,
    legs: OP.legs.map((l) => (l.tipo === "VENTA" ? { ...l, contraparte: quien } : l)),
  });

  const con = (exigencia: string, consignatario: string, ordenante = "ORIENT FEED (PVT) LTD") =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["1. SIGNED COMMERCIAL INVOICE.", exigencia] },
      docs: [{ tipo: "BL" as const, campos: { ...BL, consignatario: campo(consignatario) } }],
      op: conOrdenante(ordenante),
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((r) => r.id === "bl-consignee");

  const CMR = "4. ORIGINAL COPY FOR CONSIGNOR/SHIPPER OF ROAD WAYBILL CMR, SHOWING GOODS CONSIGNED TO COMPANY B";

  it("consignado a quien el crédito nombra: cumple", () => {
    expect(con(CMR, "COMPANY B")?.estado).toBe("OK");
  });

  it("consignado a otro: discrepancia, y la evidencia muestra los dos nombres", () => {
    const r = con(CMR, "COMPANY C HANDELSGESELLSCHAFT MBH");
    expect(r?.estado, "el crédito lo dice y el documento dice otra cosa").toBe("DISCREPANCIA");
    expect(r?.evidencia).toContain("COMPANY C");
    expect(r?.evidencia).toContain("COMPANY B");
  });

  it("y sin consignatario leído se avisa, no se rechaza", () => {
    expect(con(CMR, "")?.estado).toBe("ATENCION");
  });

  /* El rol se resuelve con el nombre, igual que el del banco emisor: un papel no dice «el ordenante». */
  it("«consigned to applicant» es un rol: se compara contra el ordenante del crédito", () => {
    const linea = "2. AIR WAYBILL CONSIGNED TO APPLICANT";
    expect(con(linea, "ORIENT FEED (PVT) LTD")?.estado, "cumple lo que el crédito pidió").toBe("OK");
    expect(con(linea, "OTRA EMPRESA SA")?.estado).toBe("DISCREPANCIA");
    expect(con(linea, "ORIENT FEED (PVT) LTD", "—")?.estado, "sin ordenante legible no se dictamina").toBe("ATENCION");
  });

  /* Y «to order» a secas no es un nombre: eso lo decide la rama del endoso en blanco. */
  it("«made out to order and blank endorsed» no se compara como nombre", () => {
    const r = con("2. FULL SET BILLS OF LADING MADE OUT TO ORDER AND BLANK ENDORSED", "TO ORDER");
    expect(r?.estado).toBe("OK");
    expect(r?.regla, "es la rama del endoso en blanco").toContain("endoso en blanco");
  });

  /* Y un crédito que no dice nada sigue sin opinar: donde el crédito calla no hay discrepancia. */
  it("y un 46A que no dice a nombre de quién sigue saliendo a verificar", () => {
    const r = con("2. FULL SET OF CLEAN ON BOARD BILLS OF LADING", "COMPANY C");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.evidencia).toContain("no dice a nombre de quién");
  });
});

/**
 * Dos líneas del 46A que aparean al mismo papel (Opinión TA 893rev)
 *
 * `presentado()` marca la entrada como usada y `doc()` no, así que una línea del 46A que **menciona**
 * un documento sin exigir otro se llevaba el mismo papel y salía en OK diciendo «Analizado (PACKING)»:
 * el motor afirmaba haber mirado una línea que nunca leyó.
 *
 * El 46A de la Opinión es exactamente así — su punto 10 describe qué tiene que decir el packing list
 * («the packing list should indicate the dimensions of the bale to which the packing list is
 * pertained»), de modo que nombra ese documento sin pedir uno nuevo.
 *
 * Nunca rechaza: una línea de más en el 46A no es un defecto del beneficiario, y cuál de las dos
 * lecturas vale —el crédito pide dos papeles, o esto es una condición sobre el que ya pidió— el motor
 * no lo puede decidir.
 */
describe("dos líneas del 46A que aparean al mismo papel (TA 893rev)", () => {
  const LA_CONDICION =
    "THE MATERIAL SHOULD BE SECURELY PACKED IN SEAWORTHY EXPORT PACKING TO AVOID ANY DAMAGE IN TRANSIT. AMONG OTHER PARTICULARS, THE PACKING LIST SHOULD INDICATE THE DIMENSIONS OF THE BALE TO WHICH THE PACKING LIST IS PERTAINED.";

  const conExigencias = (exigencias: string[]) =>
    precheckPresentacion({
      lc: { ...lc, documentosExigidos: exigencias },
      docs: [{ tipo: "PACKING" as const, campos: PACKING }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.filter((x) => /^46A\+/.test(x.id));

  it("la primera línea la cumple el papel y la segunda sale a verificar", () => {
    const r = conExigencias(["PACKING LIST IN THREE ORIGINALS AND THREE COPIES", LA_CONDICION]);
    expect(r.map((x) => x.estado)).toEqual(["OK", "ATENCION"]);
    expect(r[1]?.evidencia).toContain("la línea 46A+1 ya exige este documento");
    expect(r[1]?.evidencia).toContain("TA 893rev");
  });

  it("y nunca rechaza: una línea de más en el 46A no es discrepancia del beneficiario", () => {
    const r = conExigencias(["PACKING LIST IN THREE ORIGINALS AND THREE COPIES", LA_CONDICION]);
    expect(r.some((x) => x.estado === "DISCREPANCIA")).toBe(false);
  });

  /**
   * Y una línea que nombra **dos** documentos (laudo DOCDEX 211)
   *
   * `claveDoc` devuelve una clave por línea, así que «COMMERCIAL INVOICE AND PACKING LIST EACH IN
   * TRIPLICATE» se la lleva la factura y **la exigencia del packing list no existe para el examen**: el
   * crédito queda pidiendo un documento menos y eso no se ve en ninguna parte. El panel es explícito en
   * que esa línea estipula dos documentos y que el «each» prohíbe combinarlos.
   */
  it("una línea que nombra dos documentos avisa por el segundo", () => {
    const r = conExigencias(["COMMERCIAL INVOICE AND PACKING LIST EACH IN TRIPLICATE MADE OUT TO APPLICANT"]);
    const nota = r.find((x) => x.id.endsWith("-segundo"));
    expect(nota?.estado).toBe("ATENCION");
    expect(nota?.evidencia).toContain("DOCDEX 211");
    expect(nota?.evidencia).toMatch(/packing/i);
  });

  /*
   * Y los dos frenos, que salieron de dos falsos positivos en el propio banco de pruebas: un documento
   * con dos calificativos unidos por «and», y un documento con su conteo de ejemplares. Un aviso que
   * grita sobre dos casos buenos enseña a ignorarlo.
   */
  it("pero un documento con dos calificativos no dispara el aviso", () => {
    for (const e of [
      "SURVEY REPORT OF QUANTITY AND QUALITY ISSUED BY AN INDEPENDENT SURVEYOR",
      "BENEFICIARY'S SIGNED COMMERCIAL INVOICE IN 1 ORIGINAL AND 2 COPIES",
    ])
      expect(conExigencias([e]).some((x) => x.id.endsWith("-segundo"))).toBe(false);
  });

  it("una sola línea sigue saliendo en OK, sin la nota", () => {
    const r = conExigencias(["PACKING LIST IN THREE ORIGINALS AND THREE COPIES"]);
    expect(r.map((x) => x.estado)).toEqual(["OK"]);
    expect(r[0]?.evidencia).toContain("Analizado");
  });

  /**
   * Y la línea repetida cuando **no queda otro papel de ese tipo** (laudo DOCDEX 211)
   *
   * Antes la nota pedía que esta línea también apareara un papel, y eso dependía de un accidente: los
   * cuatro tipos con extracción propia se buscan con `doc()`, que no consume, así que la segunda línea
   * volvía a encontrar el mismo papel; los demás se buscan con `presentado()`, que sí consume, y
   * entonces la segunda línea salía **FALTA**. El mismo hecho daba dos respuestas según el tipo.
   *
   * El laudo lo resuelve: tres líneas piden declaraciones del embarcador, el beneficiario presentó una
   * que contiene las tres, y eso cumple porque *«the number of required documents (disregarding any
   * copies) cannot be ascertained»*. Dos FALTA habrían afirmado «nadie los presentó», que es falso.
   */
  it("la línea repetida sin papel que quede sale a verificar y nombra el laudo", () => {
    const r = precheckPresentacion({
      lc: {
        ...lc,
        documentosExigidos: [
          "STATEMENT OF SHIPPER STATING THAT ALL MERCHANDISE ARE SHIPPED IN ACCORDANCE WITH AGREEMENT",
          "STATEMENT OF SHIPPER STATING THAT ALL UNITS ARE MARKED ACCORDING TO THE AGREEMENT",
        ],
      },
      docs: [],
      otros: [
        { exigencia: "STATEMENT OF SHIPPER STATING THAT ALL MERCHANDISE ARE SHIPPED IN ACCORDANCE WITH AGREEMENT" },
      ],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.filter((x) => /^46A\+/.test(x.id));
    expect(r.map((x) => x.estado)).toEqual(["OK", "ATENCION"]);
    expect(r[1]?.evidencia).toContain("DOCDEX 211");
  });

  /*
   * Y el freno que sigue en pie, que es el que importa: si **la primera** línea tampoco encontró papel,
   * las dos salen FALTA.
   *
   * Si la nota se emitiera también ahí, el examen diría «verificar a mano» sobre un documento que el
   * crédito pide y nadie presentó, que es la peor confusión posible — y es la que ya costó caro con
   * los siete certificados que se veían como siete FALTA.
   */
  it("sin ningún papel, la línea repetida sigue faltando", () => {
    const r = precheckPresentacion({
      lc: { ...lc, documentosExigidos: ["PACKING LIST IN THREE ORIGINALS AND THREE COPIES", LA_CONDICION] },
      docs: [],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.filter((x) => /^46A\+/.test(x.id));
    expect(r.some((x) => x.estado === "ATENCION" && /ya exige este documento/.test(x.evidencia ?? ""))).toBe(false);
  });
});
/**
 * El documento que el crédito admite reemplazar (laudo DOCDEX 372)
 *
 * Un crédito de graneles lo escribe cuando los papeles no llegan a tiempo: «commercial invoice and
 * beneficiary's letter of indemnity are acceptable in lieu of the full set of bills of lading». Si el
 * beneficiario usa esa puerta, las líneas que la cláusula desplaza **no están**, y el examen las sacaba en
 * **FALTA** — que afirma «nadie presentó este documento» y es falso: el crédito dijo que no hacía falta.
 *
 * El laudo lo decide: *«Since a presentation solely comprising an invoice and an LOI was allowed under this
 * specific credit, the documents were seen to represent a complying presentation»* — y el emisor, que no
 * cursó un aviso válido, quedó obligado a honrar.
 *
 * Octavo «no se veía como una falla, se veía como un FALTA» de este repositorio, y de los caros: un crédito
 * de crudo con LOI deja tres o cuatro líneas en FALTA siempre, así que `listo` no puede ser `true` nunca.
 */
describe("el documento que el crédito admite reemplazar (laudo DOCDEX 372)", () => {
  const SUSTITUCION =
    "COMMERCIAL INVOICE AND BENEFICIARY'S LETTER OF INDEMNITY ARE ACCEPTABLE IN LIEU OF THE FULL SET OF BILLS OF LADING AND CERTIFICATE OF ORIGIN.";
  const con = (condiciones: string[]) =>
    precheckPresentacion({
      lc: {
        ...lc,
        documentosExigidos: [
          "1. SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS",
          "2. FULL SET OF CLEAN ON BOARD OCEAN BILLS OF LADING",
          "3. CERTIFICATE OF ORIGIN ISSUED BY CHAMBER OF COMMERCE",
        ],
        condicionesAdicionales: condiciones,
      },
      docs: [{ tipo: "FACTURA" as const, campos: FACTURA }],
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas;

  it("las dos líneas desplazadas salen a verificar y no en FALTA", () => {
    const r = con([SUSTITUCION]);
    for (const id of ["46A+2", "46A+3"]) {
      const x = r.find((y) => y.id === id);
      expect(x?.estado, id).toBe("ATENCION");
      expect(x?.evidencia, id).toContain("DOCDEX 372");
    }
  });

  it("y sin la cláusula siguen en FALTA, que es lo que corresponde", () => {
    const r = con([]);
    for (const id of ["46A+2", "46A+3"]) expect(r.find((y) => y.id === id)?.estado, id).toBe("FALTA");
  });

  /*
   * Y el freno: lo que la cláusula **no** desplaza sigue en FALTA. Acá la sustitución nombra solo el juego
   * de conocimientos, así que el certificado de origen sigue siendo una ausencia afirmada.
   */
  it("solo se afloja lo que la cláusula nombra", () => {
    const r = con(["COMMERCIAL INVOICE AND LETTER OF INDEMNITY ARE ACCEPTABLE IN LIEU OF THE BILLS OF LADING."]);
    expect(r.find((y) => y.id === "46A+2")?.estado, "el conocimiento está desplazado").toBe("ATENCION");
    expect(r.find((y) => y.id === "46A+3")?.estado, "el certificado de origen no").toBe("FALTA");
  });
});

/*
 * `fac-proforma` — las tres redacciones y el número entero (Opinión R 339)
 *
 * El panel: *«If the credit provided details of a specific pro-forma invoice number and this was
 * either **mis-quoted or completely different** from the commercial invoice that was presented, this
 * would be considered to be a discrepancy»*. Lo que la regla no podía ver, medido antes de tocarla:
 * la grafía con guion, el crédito que nombra la proforma en el **45A** —que es donde la nombran los
 * dos créditos reales del banco de pruebas— y el número cortado en la primera barra.
 */
describe("fac-proforma: la proforma que el crédito nombra", () => {
  const facturaQueCita = (texto: string): CamposDoc => ({
    ...base,
    exportador: campo("CEREALSUR S.A"),
    referenciaProforma: campo(texto),
  });
  const correr = (args: { reglaFac?: string; mercaderia45A?: string; fac: CamposDoc }) =>
    precheckPresentacion({
      lc: {
        ...lc,
        documentosExigidos: [args.reglaFac ?? "SIGNED COMMERCIAL INVOICE IN TRIPLICATE"],
      },
      docs: [{ tipo: "FACTURA" as const, campos: args.fac }],
      mercaderia45A: args.mercaderia45A,
      op: OP,
      empresaRazonSocial: "CEREALSUR S.A.",
      hoy: HOY,
    }).reglas.find((x) => x.id === "fac-proforma");

  it("«PRO-FORMA» con guion dispara la regla, que es la grafía de la Opinión R 339", () => {
    const r = correr({
      reglaFac: "SIGNED COMMERCIAL INVOICE ISSUED AS PER PRO-FORMA INVOICE NO. PF-2199/98",
      fac: facturaQueCita("GOODS AS PER PRO-FORMA INVOICE NO. PF-2200/98"),
    });
    expect(r).toMatchObject({ estado: "DISCREPANCIA", regla: expect.stringContaining("PF-2199/98") });
  });

  it("y con la grafía pegada y con espacio también", () => {
    for (const forma of ["PROFORMA", "PRO FORMA"]) {
      const r = correr({
        reglaFac: `SIGNED COMMERCIAL INVOICE AS PER ${forma} INVOICE NO. PF-2199`,
        fac: facturaQueCita(`GOODS AS PER ${forma} INVOICE NO. PF-2199`),
      });
      expect(r?.estado).toBe("OK");
    }
  });

  it("el crédito que la nombra en el 45A llega a la regla, y la fuente lo dice", () => {
    const r = correr({
      mercaderia45A: "MACHINE PARTS AND SPARE PARTS AS PER PROFORMA INVOICE NO. ZM/2009/118",
      fac: facturaQueCita("MACHINE PARTS AS PER PROFORMA INVOICE NO. ZM/2009/118"),
    });
    expect(r).toMatchObject({ estado: "OK", fuente: "45A" });
  });

  it("el número se lee entero: otro de la misma serie es discrepancia y no pasa por contención", () => {
    const r = correr({
      mercaderia45A: "MACHINE PARTS AS PER PROFORMA INVOICE NO. ZM/2009/118",
      fac: facturaQueCita("MACHINE PARTS AS PER PROFORMA INVOICE NO. ZM/2009/999"),
    });
    expect(r).toMatchObject({ estado: "DISCREPANCIA", regla: expect.stringContaining("ZM/2009/118") });
  });

  it("la cita se lee de la descripción de la factura, que es donde el papel la imprime", () => {
    const r = correr({
      mercaderia45A: "ABC SPRAY 100ML AS PER PROFORMA INVOICE NO. 123",
      fac: {
        ...base,
        exportador: campo("CEREALSUR S.A"),
        mercaderia: campo("ABC SPRAY 100ML AS PER PROFORMA INVOICE NO. 123"),
      },
    });
    expect(r?.estado).toBe("OK");
  });

  /*
   * El límite de la Opinión TA 862: un campo vacío significa a la vez que el papel no la trae y que
   * nadie la cargó. Antes esta rama daba DISCREPANCIA, y con la regla llegando ahora a los créditos
   * que nombran la proforma en el 45A habría rechazado las dos facturas conformes del propio banco.
   */
  it("sin cita legible avisa y NO rechaza", () => {
    const r = correr({
      mercaderia45A: "ABC SPRAY 100ML AS PER PROFORMA INVOICE NO. 123",
      fac: { ...base, exportador: campo("CEREALSUR S.A"), mercaderia: campo("ABC SPRAY 100ML") },
    });
    expect(r).toMatchObject({ estado: "ATENCION", evidencia: expect.stringContaining("verificar a mano") });
  });

  it("la «pro-forma export invoice» de la Opinión R 339: el calificativo del medio no pierde el número", () => {
    const r = correr({
      mercaderia45A: "HOT ROLLED STEEL COILS AS PER PRO-FORMA EXPORT INVOICE NO. PF-2199/98",
      fac: facturaQueCita("GOODS SUPPLIED AS PER PRO-FORMA EXPORT INVOICE NO. PF-2187/98"),
    });
    expect(r).toMatchObject({ estado: "DISCREPANCIA", regla: expect.stringContaining("PF-2199/98") });
  });

  /*
   * El freno del calificativo es que sea **una** palabra: con un hueco de dos, el patrón no matchea y
   * el número de la otra factura no entra como si fuera el de la proforma. Verificado con un mutante
   * que ensancha el hueco — el que primero escribí, un freno de conectores, resultó decorativo porque
   * este límite ya lo cubría.
   */
  it("un hueco de dos palabras no entrega el número de la otra factura", () => {
    const r = correr({
      mercaderia45A: "STEEL COILS AS PER PROFORMA AND COMMERCIAL INVOICE NO. CI-900",
      fac: facturaQueCita("GOODS AS PER PROFORMA INVOICE NO. PF-1"),
    });
    expect(r).toMatchObject({ estado: "OK", regla: expect.not.stringContaining("CI-900") });
  });

  it("un crédito que no la nombra no emite la regla", () => {
    expect(correr({ fac: facturaQueCita("GOODS AS PER PROFORMA INVOICE NO. PF-1") })).toBeUndefined();
  });
});
