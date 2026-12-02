import { describe, expect, it } from "vitest";
import type { CamposDoc, TipoDocExterno } from "./consistencia";
import { examinarPresentacion } from "./examen";
import { contextoDesdeSwift, DOCUMENTOS_CSU2025099, parseMT700, SWIFT_CSU2025099 } from "./index";
import { fuenteEnIngles, manualEnIngles, quedaEspanol, reglaEnIngles, textoEnIngles } from "./ingles";
import { ejemplaresDe } from "./presentacion";

/**
 * La prueba que importa es de **cobertura**: sobre el expediente de referencia, ningún hallazgo puede
 * quedar con español afuera de las comillas. Si alguien agrega una regla nueva al motor y no la
 * traduce, este test falla antes de que el texto llegue a un aviso de rechazo.
 */

/**
 * El expediente de referencia examinado en una fecha dada.
 *
 * La fecha es un parámetro y no una constante porque **las reglas de plazo solo existen cuando una
 * fecha pasó**. Con un solo escenario al día, «Presentar dentro de 21 días del BL» y «presentada
 * N días después del vencimiento» no se generan, y el test de cobertura los dejaba pasar: se
 * descubrieron mirando un aviso de rechazo de verdad, ya en inglés salvo esas cuatro líneas.
 */
const examenEn = (
  hoy: Date,
  anteriores: { referencia: string; fecha: Date; importe: number | null; fechaEmbarque: string | null }[] = [],
) => {
  const credito = parseMT700(SWIFT_CSU2025099)!;
  return examinarPresentacion({
    lc: credito.lc,
    credito: contextoDesdeSwift(credito),
    docs: (Object.entries(DOCUMENTOS_CSU2025099) as [TipoDocExterno, CamposDoc][]).map(([tipo, campos]) => ({
      tipo,
      exigencia: null,
      campos,
    })),
    presentacion: { referencia: `${anteriores.length + 1}`, fecha: hoy, importe: 51262, fechaEmbarque: "08-APR-2025" },
    anteriores,
    empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
    hoy,
  });
};

/**
 * Los escenarios que hay que cubrir. Cada uno hace aparecer reglas que los otros no.
 */
const UN_GIRO_ANTERIOR = [
  { referencia: "1", fecha: new Date(2025, 3, 15), importe: 20000, fechaEmbarque: "08-APR-2025" },
];

const ESCENARIOS: [string, Date, typeof UN_GIRO_ANTERIOR][] = [
  ["dentro de todos los plazos", new Date(2025, 3, 20), []],
  ["pasado el plazo de presentación del 48", new Date(2025, 4, 15), []],
  ["pasado el vencimiento del crédito", new Date(2026, 8, 23), []],
  // El segundo giro trae las reglas del artículo 31 (parciales) y la cuenta del saldo con lo ya
  // girado. Faltaban en la cobertura y se descubrieron mirando una hoja de revisión de verdad.
  ["un segundo giro contra el mismo crédito", new Date(2025, 3, 20), UN_GIRO_ANTERIOR],
];

/**
 * El mismo expediente, pero con un documento de transporte aéreo.
 *
 * Hace falta porque las reglas del artículo 23 solo existen cuando el documento es aéreo, y con el
 * conocimiento marítimo del caso no se generaban: quedaban en español sin que nadie se enterara. Es
 * la misma lección que las reglas de plazo — un escenario único deja artículos enteros sin cubrir.
 */
const examenConTransporte = (over: Record<string, { valor: string; confianza: number }>) => {
  const credito = parseMT700(SWIFT_CSU2025099)!;
  const c = (valor: string) => ({ valor, confianza: 0.9 });
  const awb: CamposDoc = {
    ...DOCUMENTOS_CSU2025099.BL!,
    buque: c(""),
    charterParty: c(""),
    ...over,
  };
  return examinarPresentacion({
    lc: credito.lc,
    credito: { ...contextoDesdeSwift(credito), transbordo: "NOT ALLOWED" },
    docs: [
      { tipo: "FACTURA", campos: DOCUMENTOS_CSU2025099.FACTURA! },
      { tipo: "BL", campos: awb },
    ],
    empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
    hoy: new Date(2025, 3, 20),
  });
};

const examenReal = () => ({ r: examenEn(new Date(2025, 3, 20)) });

function sinTraducirEn(r: { reglas: { regla: string; evidencia?: string | null }[] }) {
  return r.reglas
    .map((x) => reglaEnIngles(x as never))
    .flatMap((x) => [
      { donde: `regla «${x.regla}»`, palabra: quedaEspanol(x.regla) },
      { donde: `evidencia «${x.evidencia}»`, palabra: quedaEspanol(x.evidencia ?? "") },
    ])
    .filter((x) => x.palabra !== null);
}

describe("cobertura sobre el expediente de referencia", () => {
  /*
   * Un documento de transporte de cada clase.
   *
   * Las UCP dedican siete artículos al transporte y cada uno genera reglas propias que los otros
   * no: con el conocimiento marítimo del caso, los artículos 19, 23, 24 y 25 no se producían nunca
   * y sus textos quedaban en español sin que nadie se enterara. Es la misma lección que las reglas
   * de plazo — un escenario único deja artículos enteros fuera de la cobertura.
   */
  const CLASES: [string, Record<string, { valor: string; confianza: number }>][] = [
    [
      "aéreo",
      {
        tipoTransporte: { valor: "AIR WAYBILL", confianza: 0.9 },
        numeroDoc: { valor: "020-12345678", confianza: 0.9 },
        onBoard: { valor: "FLIGHT UX042 DATED 10 APR 2025", confianza: 0.9 },
        puertoEmbarque: { valor: "MONTEVIDEO AIRPORT, URUGUAY", confianza: 0.9 },
        puertoDestino: { valor: "COLOMBO AIRPORT, SRI LANKA", confianza: 0.9 },
      },
    ],
    [
      "multimodal",
      {
        tipoTransporte: { valor: "MULTIMODAL TRANSPORT DOCUMENT", confianza: 0.9 },
        onBoard: { valor: "TAKEN IN CHARGE 08-APR-2025", confianza: 0.9 },
      },
    ],
    [
      "terrestre",
      {
        tipoTransporte: { valor: "CMR CONSIGNMENT NOTE", confianza: 0.9 },
        onBoard: { valor: "", confianza: 0 },
        juegoOriginales: { valor: "DUPLICATE", confianza: 0.9 },
      },
    ],
    [
      "ferroviario marcado duplicate",
      {
        tipoTransporte: { valor: "RAIL WAYBILL", confianza: 0.9 },
        onBoard: { valor: "", confianza: 0 },
        juegoOriginales: { valor: "DUPLICATE", confianza: 0.9 },
      },
    ],
    [
      "courier",
      {
        tipoTransporte: { valor: "COURIER RECEIPT", confianza: 0.9 },
        onBoard: { valor: "", confianza: 0 },
      },
    ],
    ["sujeto a fletamento", { charterParty: { valor: "SUBJECT TO CHARTER PARTY DATED 01-MAR-25", confianza: 0.9 } }],
    ["de clase no determinada", { numeroDoc: { valor: "X-1", confianza: 0.9 } }],
  ];

  /*
   * Un crédito que indica una zona en vez de un puerto.
   *
   * Aparece en cualquier crédito de graneles —«EUROPEAN MAIN PORTS»— y genera una nota que ningún
   * otro escenario produce: la que dice que el motor no puede decidir si el puerto está dentro.
   */
  it("ningún hallazgo queda con español: el crédito exige un contrato de fletamento", () => {
    const credito = parseMT700(SWIFT_CSU2025099)!;
    const r = examinarPresentacion({
      lc: { ...credito.lc, documentosExigidos: [...(credito.lc.documentosExigidos ?? []), "CHARTER PARTY CONTRACT"] },
      credito: contextoDesdeSwift(credito),
      docs: [{ tipo: "BL", campos: DOCUMENTOS_CSU2025099.BL! }],
      empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
      hoy: new Date(2025, 3, 20),
    });
    expect(sinTraducirEn(r).map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  /*
   * Los certificados del 46A y la calidad que el crédito exige.
   *
   * Este escenario no existía porque **no se podía escribir**: hasta que el producto pasó los
   * certificados a `examinarPresentacion`, ninguna de estas reglas se generaba. Y como los textos
   * de `especificaciones.ts` son plantillas, el test de piezas los saltea a propósito, así que
   * estaban sin traducir del todo: el aviso salía «the credit pide al menos 54 % y el certificado
   * declara 61,1 %». Justo el hallazgo que un banco corresponsal tiene que poder leer.
   */
  it.each([
    ["el análisis cumple con el mínimo", "PROTEIN 61,1 PCT"],
    ["el análisis no llega al mínimo", "PROTEIN 47,2 PCT"],
    ["el certificado solo repite la exigencia", "FISH MEAL 54 PCT MIN"],
    ["el certificado no declara nada comparable", "SAMPLE RECEIVED IN GOOD ORDER"],
    // la lista entera, que es como vienen los análisis de verdad y el 45A no dice cuál mirar
    ["el análisis declara varios parámetros", "MOISTURE 9,5 % - PROTEIN 61,1 % - FAT 8,2 % - ASH 16,0 %"],
    ["el análisis abrevia el operador con punto", "PROTEIN MIN. 54 %"],
  ])("ningún hallazgo queda con español: %s", (_nombre, analisis) => {
    const credito = parseMT700(SWIFT_CSU2025099)!;
    const c = (valor: string) => ({ valor, confianza: 0.9 });
    const campos = (mercaderia: string) =>
      ({
        exportador: c("CEREALSUR S.A"),
        emisorSeguro: c("SGS URUGUAY"),
        fechaDocumento: c("08-abr-25"),
        mercaderia: c(mercaderia),
        numeroDoc: c("LCMRDN25000471"),
        puertoEmbarque: c("MONTEVIDEO"),
      }) as unknown as CamposDoc;
    const r = examinarPresentacion({
      lc: credito.lc,
      credito: contextoDesdeSwift(credito),
      docs: [{ tipo: "FACTURA", campos: DOCUMENTOS_CSU2025099.FACTURA! }],
      // uno por cada línea del 46A que no es de los tipos con extracción propia
      certificados: (credito.lc.documentosExigidos ?? [])
        .filter((e) => !/invoice|packing|bills? of lading/i.test(e))
        .map((exigencia) => ({
          exigencia,
          campos: campos(/analysis/i.test(exigencia) ? analisis : "FISH MEAL (FOR ANIMAL FEED USE)"),
        })),
      empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
      hoy: new Date(2025, 3, 20),
    });
    expect(sinTraducirEn(r).map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  it.each([
    ["sin decir cuándo fue la inspección", ""],
    ["declarando cuándo fue", "INSPECTION CARRIED OUT AT MONTEVIDEO ON 07-abr-25 PRIOR TO LOADING"],
  ])("ningún hallazgo queda con español: certificado previo al embarque, %s", (_n, queCertifica) => {
    // El crédito real no pide ningún certificado previo al embarque, así que estas reglas no
    // aparecían en ningún escenario y sus textos quedaban sin traducir.
    const credito = parseMT700(SWIFT_CSU2025099)!;
    const c = (valor: string) => ({ valor, confianza: 0.9 });
    const r = examinarPresentacion({
      lc: credito.lc,
      credito: contextoDesdeSwift(credito),
      docs: [{ tipo: "BL", campos: DOCUMENTOS_CSU2025099.BL! }],
      certificados: [
        {
          exigencia: "+11)PRE-SHIPMENT INSPECTION CERTIFICATE ISSUED BY SGS",
          campos: {
            fechaDocumento: c("15-abr-25"),
            mercaderia: queCertifica ? c(queCertifica) : c(""),
          } as unknown as CamposDoc,
        },
      ],
      empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
      hoy: new Date(2025, 3, 20),
    });
    expect(sinTraducirEn(r).map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  it("ningún hallazgo queda con español: el crédito indica una zona de puertos", () => {
    const credito = parseMT700(SWIFT_CSU2025099)!;
    const r = examinarPresentacion({
      lc: credito.lc,
      credito: { ...contextoDesdeSwift(credito), puertoDestino: "EUROPEAN MAIN PORTS" },
      docs: [
        {
          tipo: "BL",
          campos: { ...DOCUMENTOS_CSU2025099.BL!, puertoDestino: { valor: "ROTTERDAM", confianza: 0.9 } },
        },
      ],
      empresaRazonSocial: credito.extra.beneficiario[0] ?? "",
      hoy: new Date(2025, 3, 20),
    });
    expect(sinTraducirEn(r).map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  it.each(CLASES)("ningún hallazgo queda con español: documento de transporte %s", (_nombre, campos) => {
    const sinTraducir = sinTraducirEn(examenConTransporte(campos));
    expect(sinTraducir.map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  it.each(ESCENARIOS)("ningún hallazgo queda con español: %s", (_nombre, hoy, anteriores) => {
    const r = examenEn(hoy, anteriores);
    const sinTraducir = r.reglas
      .map(reglaEnIngles)
      .flatMap((x) => [
        { donde: `regla «${x.regla}»`, palabra: quedaEspanol(x.regla) },
        { donde: `evidencia «${x.evidencia}»`, palabra: quedaEspanol(x.evidencia ?? "") },
      ])
      .filter((x) => x.palabra !== null);

    // El mensaje del fallo dice exactamente qué falta, para que arreglarlo no sea una búsqueda.
    expect(sinTraducir.map((x) => `${x.palabra} en ${x.donde}`)).toEqual([]);
  });

  it("los escenarios no son el mismo examen: cada uno trae reglas que los otros no", () => {
    // Si los tres dieran los mismos hallazgos, cubrir tres no valdría más que cubrir uno.
    const idsDe = (hoy: Date, ant: typeof UN_GIRO_ANTERIOR) =>
      new Set(examenEn(hoy, ant).reglas.map((x) => `${x.id}|${x.estado}`));
    const [a, b, c, d] = ESCENARIOS.map(([, hoy, ant]) => idsDe(hoy, ant));
    expect([...b!].some((x) => !a!.has(x))).toBe(true);
    expect([...c!].some((x) => !b!.has(x))).toBe(true);
    expect([...d!].some((x) => !a!.has(x))).toBe(true);
  });

  it("lo que queda a la persona tampoco", () => {
    const { r } = examenReal();
    const sinTraducir = r.manuales
      .map(manualEnIngles)
      .flatMap((m) => [quedaEspanol(m.que), quedaEspanol(m.porQue)])
      .filter((x) => x !== null);
    expect(sinTraducir).toEqual([]);
  });

  /*
   * **Y la fuente también.** `manualEnIngles` traducía el qué y el porqué y dejaba la fuente como venía, y
   * `quedaEspanol` no ve un «y» suelto: en la mesa en inglés se leía «UCP 600 3 y 17b», «ISBP, principios
   * generales» y «47A · laudo DOCDEX 249». Se encontró mirando la pantalla, no leyendo el código.
   */
  it("ni la fuente de lo que queda a la persona", () => {
    const { r } = examenReal();
    const fuentes = [...r.manuales.map(manualEnIngles).map((m) => m.fuente), textoEnIngles("47A · laudo DOCDEX 249")];
    expect(fuentes.filter((f) => /\by\b|laudo|principios|pr[aá]ctica/i.test(f))).toEqual([]);
  });

  it("y el detector de español no es un colador: reconoce lo que no está traducido", () => {
    // Si `quedaEspanol` devolviera siempre null, los dos tests de arriba pasarían sin hacer nada.
    expect(quedaEspanol("No está en el paquete · 2 originales")).not.toBeNull();
    expect(quedaEspanol("la descripción de la mercadería")).not.toBeNull();
    expect(quedaEspanol("Not in the set · 2 originals")).toBeNull();
    expect(quedaEspanol("Clean transport document")).toBeNull();
  });

  it("los ejemplares del artículo 17 (e) salen enteros en inglés, con una copia y con varias", () => {
    /* La frase sale de `ejemplaresDe` y no escrita acá: el día que cambie otra vez, este test
       tiene que ponerse rojo en vez de seguir traduciendo una frase que el motor ya no emite. */
    const dos = ejemplaresDe("CERTIFICATE OF URUGUAY ORIGIN IN 02 FOLD").texto;
    const tres = ejemplaresDe("WEIGHT NOTE IN 03 FOLD.").texto;
    expect(quedaEspanol(dos)).not.toBeNull();
    expect(textoEnIngles(dos)).toBe("2 required: 1 original + 1 copy is enough (art. 17 e)");
    expect(textoEnIngles(tres)).toBe("3 required: 1 original + 2 copies are enough (art. 17 e)");
    expect(textoEnIngles(`No está en el paquete · ${dos}`)).toBe(
      "Not in the set · 2 required: 1 original + 1 copy is enough (art. 17 e)",
    );
    expect(quedaEspanol(textoEnIngles(`No está en el paquete · ${tres}`))).toBeNull();
    /* Y el singular suelto, que encontró el banco de pruebas de cotejo en seis hallazgos. */
    expect(textoEnIngles("No está en el paquete · 1 original + 1 copia")).toBe("Not in the set · 1 original + 1 copy");
    expect(textoEnIngles("Analizado (FACTURA) · 1 copia")).toBe("Examined (INVOICE) · 1 copy");
  });
});

describe("las citas no se traducen", () => {
  it("lo entrecomillado queda letra por letra", () => {
    // Un aviso de rechazo que reescribiera lo que dice el papel sería inservible: el banco
    // presentador tiene que poder buscar esa frase exacta en su propio juego.
    expect(textoEnIngles('dice "FREIGHT COLLECT"')).toBe('says "FREIGHT COLLECT"');
    expect(textoEnIngles('dice "la mercadería no está a bordo"')).toBe('says "la mercadería no está a bordo"');
  });

  it("varias citas en el mismo texto vuelven cada una a su lugar", () => {
    const t = textoEnIngles('Tipo de bulto: factura comercial dice "BAGS", packing list dice "Bags"');
    expect(t).toBe('Package type: commercial invoice says "BAGS", packing list says "Bags"');
  });

  it("no quedan marcadores de sustitución en el texto", () => {
    const { r } = examenReal();
    const marcador = String.fromCharCode(0);
    for (const x of r.reglas.map(reglaEnIngles)) {
      expect(x.regla).not.toContain(marcador);
      expect(x.evidencia).not.toContain(marcador);
    }
  });
});

describe("el orden de los reemplazos no depende de cómo estén escritos", () => {
  it("una frase entera gana contra las palabras que la componen", () => {
    // Este texto contiene «beneficiario» y «dice», que por separado también se traducen. Si
    // ganaran las palabras, quedaría «Documentos propios con la dirección del beneficiary que
    // says la LC», que es peor que no tocarlo.
    expect(textoEnIngles("Documentos propios con la dirección del beneficiario que dice la LC")).toBe(
      "The beneficiary's own documents show the address stated in the credit",
    );
  });

  it("y las palabras siguen funcionando donde no hay frase que las cubra", () => {
    expect(textoEnIngles('emisor "CEREALSUR S.A" · beneficiario CEREALSUR S.A')).toBe(
      'issuer "CEREALSUR S.A" · beneficiary CEREALSUR S.A',
    );
  });
});

describe("lo que no se toca", () => {
  it("la fuente y el estado son claves, no texto para leer", () => {
    const { r } = examenReal();
    for (const [i, x] of r.reglas.entries()) {
      const t = reglaEnIngles(x);
      expect(t.fuente).toBe(x.fuente);
      expect(t.estado).toBe(x.estado);
      expect(t.id).toBe(r.reglas[i]!.id);
    }
  });

  it("los ítems del 46A ya vienen del crédito en inglés y salen igual", () => {
    expect(textoEnIngles("CERTIFICATE OF URUGUAY ORIGIN IN 02 FOLD")).toBe("CERTIFICATE OF URUGUAY ORIGIN IN 02 FOLD");
    expect(textoEnIngles("PACKING LIST IN 03 FOLD")).toBe("PACKING LIST IN 03 FOLD");
  });

  it("un texto vacío no se rompe", () => {
    expect(textoEnIngles("")).toBe("");
  });
});

describe("los números y las fechas del hallazgo, en inglés", () => {
  /*
   * El diccionario traducía las palabras y dejaba el formato de es-UY: con la interfaz en inglés,
   * un hallazgo decía «the operative credit is for less: 100.000 → 90.000» y «31-dic-25». Un punto
   * de miles donde el lector espera un punto decimal no es una molestia de estilo: «54.150» se lee
   * cincuenta y cuatro con ciento cincuenta milésimas, y el número está en un papel que se cursa a
   * otro banco.
   *
   * Lo que **no** se toca es lo que va entre comillas: ahí está lo que el documento dice, y
   * reformatearlo sería cambiar la cita.
   */
  it("el separador de miles y el decimal se dan vuelta", () => {
    expect(textoEnIngles("el crédito es por 54.150,00 y la factura por 51.262,00")).toContain("54,150.00");
    expect(textoEnIngles("el crédito es por 54.150,00 y la factura por 51.262,00")).toContain("51,262.00");
  });

  it("un decimal con coma pegado a su unidad también", () => {
    expect(textoEnIngles("el certificado declara 61,1 %")).toContain("61.1 %");
  });

  it("los meses de una fecha se escriben en inglés", () => {
    // el año se completa: eso ya lo hacía el diccionario, y conviene que el test lo diga
    expect(textoEnIngles("vence el 31-dic-25")).toContain("31-Dec-2025");
    expect(textoEnIngles("embarque 08-abr-2025")).toContain("08-Apr-2025");
  });

  it("**y lo que está entre comillas queda como está: es lo que dice el papel**", () => {
    const t = textoEnIngles('la factura dice "TOTAL USD 54.150,00 DATED 31-dic-25"');
    expect(t).toContain('"TOTAL USD 54.150,00 DATED 31-dic-25"');
  });

  it("y un número que no es una cifra no se toca", () => {
    // un número de documento o un código no tiene separadores: nada que dar vuelta
    expect(textoEnIngles("el conocimiento número 2301.20.00")).toContain("2301.20.00");
  });

  /*
   * La rama de la Opinión R 320 —el país nombrado sin referencia expresa al origen— **no la dispara
   * ningún caso del banco de pruebas**: el crédito de esa Opinión no nombra ningún origen, así que la
   * regla no corre, y el control de literales saltea las plantillas por su límite declarado. Por eso la
   * frase lleva su test acá, que es la compensación que corresponde cuando el corpus no llega.
   */
  it("la evidencia de R 320 se traduce entera, aunque ningún caso la dispare", () => {
    const es =
      'el documento nombra SUDAN pero sin referencia expresa al origen: dice "200 BALES SUDAN RAW COTTON". La Opinión R 320 dice que eso no alcanza —«could, indeed, be a brand or trade name for a particular product. Banks are not expected to have any prior or present knowledge to that effect»—: verificar a mano';
    const en = textoEnIngles(es);
    expect(en).toContain("without specific reference to the origin");
    expect(en).not.toContain("el documento nombra");
    expect(en).not.toContain("verificar a mano");
  });

  /*
   * Y la misma forma, por la Opinión R 467: **todas las marcas de flete del banco de pruebas están en
   * inglés**, así que la rama de lo no reconocido no la dispara ningún caso y el control de literales la
   * saltea por ser plantilla. La compensación es este test.
   */
  it("la evidencia de R 467 se traduce entera, aunque ningún caso la dispare", () => {
    const es =
      'dice "FRANCO DE PORT - ZARAGOZA", que no está entre las formas que el motor reconoce: ninguna disposición de las UCP 600 exige que la marca de flete esté en inglés, y la Opinión R 467 acepta "franco de port" como flete pagado, así que esto se verifica a mano en vez de rechazarse';
    const en = textoEnIngles(es);
    expect(en).toContain("no provision of UCP 600 requires the freight marking to be in English");
    expect(en).toContain("rather than refused");
    /* y la cita del papel queda intacta, que es lo que el banco presentador tiene que poder buscar */
    expect(en).toContain('"FRANCO DE PORT - ZARAGOZA"');
    expect(en).not.toContain("que no está entre las formas");
    expect(en).not.toContain("verifica a mano");
  });
});

describe("«presentada» y «Presentado», que quedaban en castellano (recorrida de pantalla del 2-dic-2026)", () => {
  /*
   * La evidencia del plazo con fecha de recibida —la regla que más se ve— terminaba «· presentada
   * 2/12/2026» en la mesa en inglés, y la de una línea del 46A con su documento en el paquete empezaba
   * «Presentado (…)». Ningún control las veía porque `quedaEspanol` no tenía la palabra.
   */
  const PLAZO = [
    "BL 08-nov-2026 → límite 30/11/2026 · presentada 2/12/2026",
    "BL 08-nov-2026 → límite 30/11/2026 · presentada 2/12/2026 — el límite caía en un día en que el banco está cerrado y se corre al primer día hábil siguiente (art. 29 a)",
    "BL 08-nov-2026 → el campo 48 fija el plazo hasta el vencimiento, 30/11/2026 · presentada 2/12/2026 — un campo 48 así desplaza los 21 días del artículo 14 (c) (Deutsche Bank v CIMB, Commercial Court de Inglaterra); la ICC nunca contestó este punto",
    "el campo 48 cuenta desde la fecha del conocimiento, 1/11/2026, y no desde el a bordo → límite 30/11/2026 · presentada 2/12/2026 — así lo resolvió Fortis Bank v Indian Overseas Bank (Court of Appeal de Inglaterra)",
  ];

  it("las cuatro evidencias del plazo con fecha de recibida salen enteras", () => {
    for (const texto of PLAZO) {
      const en = textoEnIngles(texto);
      expect(en, texto).toContain(" · presented 2/12/2026");
      expect(quedaEspanol(en), en).toBeNull();
    }
    expect(textoEnIngles(PLAZO[2] ?? "")).toMatch(/^B\/L 08-Nov-2026 → field 48 stipulates/);
  });

  it("el documento del 46A que está en el paquete", () => {
    expect(textoEnIngles("Presentado (FUMIGATION CERTIFICATE.) · sin indicación de cantidad")).toMatch(
      /^Presented \(FUMIGATION CERTIFICATE\.\) · /,
    );
  });

  it("y el control ve la palabra, que es lo que faltaba", () => {
    expect(quedaEspanol("B/L 08-Nov-2026 → limit 30/11/2026 · presentada 2/12/2026")).not.toBeNull();
    expect(quedaEspanol("Presentado (WEIGHT NOTE) · 3 required")).not.toBeNull();
  });
});

describe("las fuentes de los hallazgos, en inglés", () => {
  it("«Opinión», «Laudo DOCDEX» y «consideración preliminar» no quedan en castellano", () => {
    const pares: [string, string][] = [
      ["UCP 600 28f-iii · Opinión R 679", "UCP 600 28f-iii · ICC Opinion R 679"],
      ["46A · Opinión R 531", "46A · ICC Opinion R 531"],
      ["ISBP 745 A6 · Laudo DOCDEX 330", "ISBP 745 A6 · DOCDEX Decision 330"],
      [
        "ISBP 821, consideración preliminar viii · Laudo DOCDEX 329",
        "ISBP 821, preliminary consideration viii · DOCDEX Decision 329",
      ],
      ["ISBP 821 E27 · Opinión TA 957rev", "ISBP 821 E27 · ICC Opinion TA 957rev"],
      ["UCP 600 3 y 17b", "UCP 600 3 and 17b"],
      ["ISBP, principios generales", "ISBP, general principles"],
    ];
    for (const [es, en] of pares) expect(fuenteEnIngles(es), es).toBe(en);
  });

  it("un hallazgo entero lleva la fuente traducida, que es lo que muestran el registro y el checking list", () => {
    const r = reglaEnIngles({
      id: "ucp-transporte-copia",
      fuente: "ISBP 745 A6 · Laudo DOCDEX 330",
      regla: "x",
      estado: "OK",
      evidencia: "",
    });
    expect(r.fuente).toBe("ISBP 745 A6 · DOCDEX Decision 330");
  });

  it("y una fuente que ya es una clave queda como está", () => {
    for (const f of ["UCP 600 14d", "48", "46A+3", "ISBP 821 C8"]) expect(fuenteEnIngles(f)).toBe(f);
  });
});

describe("tres evidencias que salían a medias y el control no veía (2-dic-2026)", () => {
  it.each([
    ["factura en USD", "invoice in USD"],
    ["factura en $", "invoice in $"],
    ["seguro en EUR", "insurance in EUR"],
    [
      "asegurado 110.000 · mínimo exigible 110.000 (110 % de 100.000)",
      "insured 110,000 · minimum required 110,000 (110 % of 100,000)",
    ],
    [
      "el crédito pide 1200 KGS y la factura no declara una cantidad total: verificar a mano. La ausencia de un total no es discrepancia por sí misma (Opinión TA 962rev), pero sin él no hay con qué comparar",
      "the credit calls for 1200 KGS and the invoice states no total quantity: check by hand. The absence of a total is not in itself a discrepancy (ICC Opinion TA 962rev), but without it there is nothing to compare against",
    ],
  ])("«%s»", (es, en) => {
    expect(textoEnIngles(es)).toBe(en);
  });
});
