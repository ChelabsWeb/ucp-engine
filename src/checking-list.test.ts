import { describe, expect, it } from "vitest";
import {
  avisoDeRechazo,
  checkingList,
  motivoDeRechazo,
  motivosDeRechazo,
  plazoDeAviso,
  reglasInvocables,
} from "./checking-list";
import type { ResultadoExamen } from "./examen";
import { quedaEspanol } from "./ingles";
import { mt734 } from "./mt734";
import type { ReglaPresentacion } from "./presentacion";
import type { LcInfo } from "./types";

/**
 * Los dos papeles que salen del escritorio.
 *
 * El aviso del artículo 16 no es un resumen: es el documento del que depende que el banco
 * conserve el derecho a alegar el incumplimiento (art. 16f). Por eso lo que se prueba acá es
 * sobre todo qué NO puede decir.
 */

const lc = {
  numero: "LCMRDN25000471",
  moneda: "USD",
  monto: 54150,
  bancoEmisor: "MERIDIAN BANK PLC",
} as LcInfo;

/**
 * Los exámenes de prueba traen los campos completos y no un objeto a medias: `checkingList`
 * recorre los avisos de lectura y lo que queda a mano, y un fixture recortado probaría una hoja
 * que en producción nunca se arma.
 */
const conDiscrepancias = {
  discrepancias: 1,
  faltan: 1,
  atencion: 0,
  diasParaPresentar: 7,
  feePorJuego: 80,
  avisosDeLectura: [
    'FACTURA: Cantidad "53,960" leída como 53.960: 51.262,00 dividido 0,95 da 53.960: la cantidad es 53.960',
  ],
  manuales: [
    {
      que: "Que los ejemplares presentados sean originales: firma, sello o papel membretado del emisor",
      fuente: "UCP 600 17",
      porQue: "un archivo escaneado no permite distinguir un original de una fotocopia",
    },
  ],
  reglas: [
    {
      id: "bl-originales",
      fuente: "46A+2",
      regla: "Full set of 3/3 original bills of lading",
      estado: "FALTA",
      evidencia: "only 2 originals presented",
    },
    {
      id: "flete",
      fuente: "46A+2",
      regla: "Bill of lading marked FREIGHT PREPAID",
      estado: "DISCREPANCIA",
      evidencia: "the bill of lading reads FREIGHT COLLECT",
    },
    { id: "ok", fuente: "32B", regla: "Amount within the credit", estado: "OK", evidencia: "" },
  ],
} as unknown as ResultadoExamen;

const limpio = {
  discrepancias: 0,
  faltan: 0,
  atencion: 0,
  diasParaPresentar: 7,
  feePorJuego: null,
  avisosDeLectura: [],
  manuales: [],
  reglas: [{ id: "ok", fuente: "32B", regla: "Amount within the credit", estado: "OK", evidencia: "" }],
} as unknown as ResultadoExamen;

/** Una fecha de calendario sin la trampa de la zona horaria. */
const dia = (a: number, m: number, d: number) => new Date(a, m - 1, d);

describe("el aviso del artículo 16", () => {
  const base = { fechaPresentacion: dia(2025, 4, 10), destino: "DEVUELVE" as const };

  it("sin discrepancias no existe: un aviso de rechazo sin motivos no se emite", () => {
    expect(avisoDeRechazo(lc, limpio, { ...base, hoy: dia(2025, 4, 11) })).toBeNull();
  });

  it("el plazo es el quinto día hábil siguiente al de la presentación (art. 16d)", () => {
    // jueves 10 de abril de 2025 → viernes 11 (1), lunes 14 (2), martes 15 (3), miércoles 16 (4),
    // jueves 17 (5). El fin de semana no cuenta.
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 11) })!;
    expect(a.limite.getFullYear()).toBe(2025);
    expect(a.limite.getMonth()).toBe(3);
    expect(a.limite.getDate()).toBe(17);
  });

  it("el último día del plazo todavía está en plazo: el 16d dice «al cierre» del quinto día", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 17) })!;
    expect(a.fueraDePlazo).toBe(false);
  });

  it("**un aviso fuera de plazo no puede afirmar que está en plazo**", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 18) })!;
    expect(a.fueraDePlazo).toBe(true);
    expect(a.texto).not.toMatch(/within the time limit/i);
    // Y lo dice, con la fecha que era el límite y con la consecuencia del 16(f): el documento
    // tiene que servirle a quien lo firma para saber en qué situación está.
    expect(a.texto).toMatch(/after the time limit|out of time/i);
    expect(a.texto).toContain("16(f)");
  });

  it("un aviso en plazo sí lo afirma, y nombra el artículo", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    expect(a.fueraDePlazo).toBe(false);
    expect(a.texto).toMatch(/within the time limit/i);
    expect(a.texto).toContain("16(d)");
  });

  it("dice las tres cosas que el 16(c) exige, y en ese orden", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, {
      ...base,
      hoy: dia(2025, 4, 14),
      presentador: "MERIDIAN BANK PLC",
    })!;
    const t = a.texto;
    // i) que rechaza
    const iRefusa = t.search(/refus/i);
    // ii) cada discrepancia
    const iiDisc = t.indexOf("FREIGHT COLLECT");
    // iii) qué hace con los documentos
    const iiiDocs = t.search(/returning the documents/i);
    expect(iRefusa).toBeGreaterThan(-1);
    expect(iiDisc).toBeGreaterThan(iRefusa);
    expect(iiiDocs).toBeGreaterThan(iiDisc);
  });

  it("invoca cada discrepancia con su evidencia y el campo que la funda", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    expect(a.discrepancias).toBe(2);
    expect(a.texto).toContain("only 2 originals presented");
    expect(a.texto).toContain("46A+2");
    // Lo conforme no va: el aviso invoca los motivos del rechazo, no el examen entero.
    expect(a.texto).not.toContain("Amount within the credit");
  });

  it("advierte que es un aviso único: lo que no se invoque acá no se puede invocar después", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    expect(a.texto).toMatch(/single notice/i);
  });

  it("dice que el plazo no considera feriados bancarios, porque el motor no los conoce", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    expect(a.texto).toMatch(/bank holidays|banking holidays/i);
  });

  it("va en inglés: se transmite a un banco que puede estar en cualquier parte", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    expect(a.texto).toContain("NOTICE OF REFUSAL");
    expect(a.texto).not.toMatch(/RECHAZAMOS|discrepancias/);
  });

  it("las fechas también van en inglés y con el año entero", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    // Un aviso en inglés fechado «14-abr-25» obliga al que lo recibe a adivinar el mes.
    expect(a.texto).toContain("14-Apr-2025");
    expect(a.texto).toContain("10-Apr-2025");
    expect(a.texto).toContain("17-Apr-2025");
    expect(a.texto).not.toMatch(/-abr-|-ene-|-ago-|-dic-/);
  });

  it("ninguna línea se pasa de 96 columnas: se pega en un correo o se transmite tal cual", () => {
    for (const destino of ["RETIENE_ESPERANDO_DISPENSA", "DEVUELVE"] as const) {
      const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14), destino })!;
      const largas = a.texto.split("\n").filter((l) => l.length > 96);
      expect(largas).toEqual([]);
    }
  });

  it("no queda español en el aviso: se transmite a un banco que no lo lee", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14) })!;
    // Línea por línea, para que el fallo diga cuál. Lo entrecomillado es cita y no cuenta.
    const conEspanol = a.texto.split("\n").filter((l) => quedaEspanol(l) !== null);
    expect(conEspanol).toEqual([]);
  });

  it("cada destino del 16(c)(iii) tiene su texto y ninguno se queda sin decir", () => {
    const destinos = [
      "RETIENE_ESPERANDO_INSTRUCCIONES",
      "RETIENE_ESPERANDO_DISPENSA",
      "DEVUELVE",
      "SEGUN_INSTRUCCIONES_PREVIAS",
    ] as const;
    for (const destino of destinos) {
      const a = avisoDeRechazo(lc, conDiscrepancias, { ...base, hoy: dia(2025, 4, 14), destino })!;
      expect(a.texto.length).toBeGreaterThan(200);
      expect(a.texto).toContain("16(c)(iii)");
    }
  });
});

describe("la hoja de revisión", () => {
  const enc = { fechaPresentacion: dia(2025, 4, 10), examinador: "Ana Rodríguez", presentador: "MERIDIAN BANK PLC" };

  it("agrupa los renglones y trae todos los estados, no solo los hallazgos", () => {
    const h = checkingList(lc, conDiscrepancias, enc);
    expect(h).toContain("Amount within the credit");
    expect(h).toContain("FREIGHT COLLECT");
    expect(h).toContain("LCMRDN25000471");
  });

  it("nunca dice que la presentación está conforme", () => {
    const h = checkingList(lc, limpio, enc);
    expect(h).not.toMatch(/\bcomplying presentation\b|\bis compliant\b|\bconforme\b/i);
  });

  it("va en inglés y nombra a quien examinó: es el papel que se firma", () => {
    const h = checkingList(lc, conDiscrepancias, enc);
    expect(h).toContain("Ana Rodríguez");
    expect(h).toMatch(/DOCUMENT EXAMINATION|CHECKING/i);
  });

  it("tampoco en la hoja de revisión, ni en lo que queda a la persona", () => {
    const conEspanol = checkingList(lc, conDiscrepancias, enc)
      .split("\n")
      .filter((l) => quedaEspanol(l) !== null);
    expect(conEspanol).toEqual([]);
  });

  it("fecha en inglés, como el resto de la hoja", () => {
    const h = checkingList(lc, conDiscrepancias, enc);
    expect(h).toContain("10-Apr-2025");
    expect(h).not.toMatch(/-abr-/);
  });
});

describe("el reloj del artículo 16(d)", () => {
  const dia = (a: number, m: number, d: number) => new Date(a, m - 1, d);
  // jueves 10-abr-2025 → el quinto día hábil siguiente es el jueves 17
  const presentado = dia(2025, 4, 10);

  it("el día de la presentación quedan los cinco días", () => {
    const p = plazoDeAviso(presentado, presentado);
    expect(p.habilesRestantes).toBe(5);
    expect(p.vencido).toBe(false);
  });

  it("el fin de semana no descuenta", () => {
    // viernes 11: quedan lunes, martes, miércoles, jueves → 4
    expect(plazoDeAviso(presentado, dia(2025, 4, 11)).habilesRestantes).toBe(4);
    // sábado 12 y domingo 13: siguen quedando los mismos 4
    expect(plazoDeAviso(presentado, dia(2025, 4, 12)).habilesRestantes).toBe(4);
    expect(plazoDeAviso(presentado, dia(2025, 4, 13)).habilesRestantes).toBe(4);
    expect(plazoDeAviso(presentado, dia(2025, 4, 14)).habilesRestantes).toBe(3);
  });

  it("el último día devuelve cero, no uno: hoy se vence", () => {
    const p = plazoDeAviso(presentado, dia(2025, 4, 17));
    expect(p.habilesRestantes).toBe(0);
    expect(p.vencido).toBe(false);
  });

  it("pasado el límite cuenta en negativo cuántos hábiles se pasó", () => {
    expect(plazoDeAviso(presentado, dia(2025, 4, 18)).habilesRestantes).toBe(-1);
    expect(plazoDeAviso(presentado, dia(2025, 4, 18)).vencido).toBe(true);
    // 19 y 20 son sábado y domingo: el lunes 21 son dos hábiles pasados
    expect(plazoDeAviso(presentado, dia(2025, 4, 21)).habilesRestantes).toBe(-2);
  });

  it("el límite coincide con el del aviso: una sola cuenta, no dos", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, {
      fechaPresentacion: presentado,
      hoy: dia(2025, 4, 14),
      destino: "DEVUELVE",
    })!;
    expect(plazoDeAviso(presentado, dia(2025, 4, 14)).limite.getTime()).toBe(a.limite.getTime());
  });
});

/**
 * **El motivo de rechazo, redactado como motivo y no como exigencia.**
 *
 * El título de una regla dice lo que el crédito o las UCP **piden** —«Presentada dentro de 21 días del BL y
 * antes del vencimiento», «El total girado no excede el crédito»— y es lo que conviene leer en la mesa, al
 * lado de su estado. Pero el MT734, el MT750 y el MT752 llevaban ese título solo, y en el campo 77J de un
 * aviso de rechazo «2. Presented within 21 days of the bill of lading date and before expiry» **afirma que
 * cumple**. Lo encontró leer los borradores que la mesa baja (2-dic-2026): ningún test miraba qué decía el
 * 77J, solo que entrara.
 */
describe("el motivo de rechazo dice la discrepancia, no la exigencia", () => {
  const r = (id: string, regla: string, evidencia: string, estado = "DISCREPANCIA", fuente = "48") =>
    ({ id, fuente, regla, estado, evidencia }) as ReglaPresentacion;

  it("la presentación tardía se llama así y dice las fechas", () => {
    const m = motivoDeRechazo(
      r(
        "plazo",
        "Presentada dentro de 21 días del BL y antes del vencimiento",
        "BL 08-nov-2026 → límite 30/11/2026 · presentada 2/12/2026 — el límite caía en un día en que el banco está cerrado y se corre al primer día hábil siguiente (art. 29 a)",
      ),
    );
    expect(m).toBe("Late presentation: B/L 08-Nov-2026 → limit 30/11/2026 · presented 2/12/2026");
  });

  it.each([
    ["giro-vencimiento", "Presentada antes del vencimiento (15-jun-2098)", "Presented after the expiry of the credit"],
    ["ultimo-embarque", "A bordo a más tardar el 30-abr-2022", "Late shipment"],
    ["giro-saldo", "El total girado no excede el crédito", "Credit overdrawn"],
    ["fac-monto", "Factura dentro del importe del crédito (USD 8.000)", "Credit overdrawn"],
  ])("«%s» lleva el nombre que un banco le da", (id, titulo, nombre) => {
    const m = motivoDeRechazo(r(id, titulo, ""));
    expect(m).toBe(nombre);
    // y nunca el título solo, que es lo que afirmaba que cumple
    expect(m).not.toMatch(/^(Presented (within|before)|On board|The total drawn|Invoice within)/);
  });

  it("el documento que no está en el paquete: «Not presented», con la línea del 46A", () => {
    expect(
      motivoDeRechazo(
        r(
          "46A+3",
          "CERTIFICATE OF URUGUAY ORIGIN IN 02 FOLD",
          "No está en el paquete · 2 ejemplares",
          "FALTA",
          "46A+3",
        ),
      ),
    ).toBe("Not presented: CERTIFICATE OF URUGUAY ORIGIN IN 02 FOLD");
  });

  it("el cruce entre documentos ya dice el hecho en el título, y va tal cual", () => {
    const titulo =
      'Package type: commercial invoice says "BAGS", packing list says "Bags", bill of lading says "CARTONS"';
    expect(
      motivoDeRechazo(r("cruce-tipo-de-bulto", titulo, "Los documentos del mismo embarque no deben contradecirse")),
    ).toBe(`Conflicting data: ${titulo}`);
  });

  it("el resto: «Not complied with» delante de la exigencia, y lo que el documento dice si es breve", () => {
    expect(
      motivoDeRechazo(r("flete", "Bill of lading marked FREIGHT PREPAID", "the bill of lading reads FREIGHT COLLECT")),
    ).toBe("Not complied with: Bill of lading marked FREIGHT PREPAID - the bill of lading reads FREIGHT COLLECT");
    const larga = "x".repeat(200);
    expect(motivoDeRechazo(r("flete", "Bill of lading marked FREIGHT PREPAID", larga))).toBe(
      "Not complied with: Bill of lading marked FREIGHT PREPAID",
    );
  });

  it("sin los hechos, para el aviso en texto que los pone en su propio renglón", () => {
    expect(
      motivoDeRechazo(r("flete", "Bill of lading marked FREIGHT PREPAID", "the bill of lading reads FREIGHT COLLECT"), {
        conHechos: false,
      }),
    ).toBe("Not complied with: Bill of lading marked FREIGHT PREPAID");
  });

  /*
   * Lo que encontró sondear los 243 casos del banco de pruebas con `motivoDeRechazo` (3-dic-2026): cuatro
   * formas que salían mal y que ningún test miraba, porque los tests se habían escrito con cuatro reglas.
   */
  it("el cruce se reconoce por su id: un título con «states» no es un conflicto entre documentos", () => {
    const m = motivoDeRechazo(
      r(
        "cert-origen-ORIGEN-1",
        "CERTIFICATE OF AUSTRALIAN ORIGIN OF…: indica origen AUSTRALIAN",
        "quien examinó indicó que el documento no indica el origen",
        "DISCREPANCIA",
        "46A",
      ),
    );
    expect(m).not.toMatch(/^Conflicting data/);
    expect(m).toMatch(/^Not complied with: CERTIFICATE OF AUSTRALIAN ORIGIN/);
  });

  it("una raya dentro de una cita es del papel: no corta los hechos por la mitad", () => {
    const m = motivoDeRechazo(
      r(
        "ucp-28a-coaseguro",
        "Bill of lading marked FREIGHT PREPAID",
        'says "ABC LTD — SIGNED BY ABC" — the signature does not state on whose behalf it is given',
      ),
    );
    expect(m).toBe('Not complied with: Bill of lading marked FREIGHT PREPAID - says "ABC LTD — SIGNED BY ABC"');
  });

  it("una palabra suelta antes de la raya no es un hecho, y el motivo va sin ella", () => {
    const m = motivoDeRechazo(
      r(
        "46A+1-ejemplares",
        "Bill of lading marked FREIGHT PREPAID",
        "presented — originals: 3, copies: 1 · required — originals: 3, copies: 3",
        "DISCREPANCIA",
        "46A+1",
      ),
    );
    expect(m).toBe("Number of originals and copies not as required");
    expect(m).not.toMatch(/- presented$/);
  });

  it.each([
    ["giro-parciales", "Partial drawing not allowed"],
    ["ucp-18a-i", "Invoice not issued by the beneficiary"],
    ["fac-emisor", "Invoice not issued by the beneficiary"],
    ["ucp-18a-ii", "Invoice not made out in the name of the applicant"],
    ["ucp-18a-iii", "Invoice not in the currency of the credit"],
    ["ucp-18c", "Description of goods not as per credit"],
    ["ucp-18c-incoterm", "Trade term not as per credit"],
    ["ucp-firma-transporte", "Transport document not signed as required"],
    ["ucp-20a-iv", "Full set of originals not presented"],
    ["ucp-20a-vi", "Transport document subject to a charter party"],
    ["ucp-23a-iii", "Air transport document without a date of issuance"],
    ["ucp-26a", "Goods loaded on deck"],
    ["ucp-27", "Transport document not clean"],
    ["ucp-28e", "Insurance document dated later than the date of shipment"],
    ["ucp-28f-i", "Insurance not in the currency of the credit"],
    ["ucp-28f-ii", "Insufficient insurance cover"],
  ])("%s lleva el nombre que un banco le da: «%s»", (id, nombre) => {
    expect(motivoDeRechazo(r(id, "Bill of lading marked FREIGHT PREPAID", ""))).toBe(nombre);
    expect(motivoDeRechazo(r(id, "Bill of lading marked FREIGHT PREPAID", 'the document reads "X"'))).toBe(
      `${nombre}: the document reads "X"`,
    );
  });

  describe("el plazo vencido del 16 (d) es del banco, no una discrepancia de los documentos", () => {
    const precluido = r(
      "aviso-16d",
      "El plazo para cursar el aviso venció: el banco quedó precluido de alegar discrepancias",
      "pasaron 10 días hábiles del cierre del quinto: por el artículo 16 (f) hay que honrar",
      "DISCREPANCIA",
      "UCP 600 16d y 16f",
    );
    const flete = r("flete", "Bill of lading marked FREIGHT PREPAID", "the bill of lading reads FREIGHT COLLECT");

    it("no se invoca ni se redacta como motivo", () => {
      const examen = { reglas: [precluido, flete] };
      expect(reglasInvocables(examen).map((x) => x.id)).toEqual(["flete"]);
      expect(motivosDeRechazo(examen)).toEqual([
        "Not complied with: Bill of lading marked FREIGHT PREPAID - the bill of lading reads FREIGHT COLLECT",
      ]);
    });

    it("el aviso no la numera entre los motivos, y sigue diciendo que el plazo venció", () => {
      const a = avisoDeRechazo(lc, { ...conDiscrepancias, reglas: [precluido, flete] } as unknown as ResultadoExamen, {
        fechaPresentacion: dia(2025, 4, 10),
        destino: "DEVUELVE",
        hoy: dia(2025, 5, 14),
      })!;
      expect(a.discrepancias).toBe(1);
      expect(a.texto).not.toMatch(/precluded from claiming discrepancies/);
      expect(a.texto).toContain(" 1. Not complied with: Bill of lading marked FREIGHT PREPAID");
      expect(a.fueraDePlazo).toBe(true);
      expect(a.texto).toContain("WARNING — The time limit under UCP 600 art. 16(d) expired");
    });

    it("y sola no arma un aviso de rechazo: un juego conforme examinado tarde no tiene qué rechazar", () => {
      const a = avisoDeRechazo(lc, { ...conDiscrepancias, reglas: [precluido] } as unknown as ResultadoExamen, {
        fechaPresentacion: dia(2025, 4, 10),
        destino: "DEVUELVE",
        hoy: dia(2025, 5, 14),
      });
      expect(a).toBeNull();
    });
  });

  it("el aviso del artículo 16 numera el motivo y no el título de la regla", () => {
    const a = avisoDeRechazo(lc, conDiscrepancias, {
      fechaPresentacion: dia(2025, 4, 10),
      destino: "DEVUELVE",
      hoy: dia(2025, 4, 14),
    })!;
    expect(a.texto).toContain(" 2. Not complied with: Bill of lading marked FREIGHT PREPAID");
    expect(a.texto).toContain("    the bill of lading reads FREIGHT COLLECT");
    expect(a.texto).not.toMatch(/^\s*\d+\. Bill of lading marked FREIGHT PREPAID$/m);
  });

  it("el aviso no le da consejos al beneficiario: el cruce entre documentos va sin su evidencia", () => {
    const conCruce = {
      ...conDiscrepancias,
      reglas: [
        r(
          "cruce-tipo-de-bulto",
          'Package type: commercial invoice says "BAGS", bill of lading says "CARTONS"',
          "Los documentos del mismo embarque no deben contradecirse (UCP 600 art. 14(d)). Unificar el tipo de bulto antes de presentar.",
          "DISCREPANCIA",
          "UCP 600 14d",
        ),
      ],
    } as unknown as ResultadoExamen;
    const a = avisoDeRechazo(lc, conCruce, {
      fechaPresentacion: dia(2025, 4, 10),
      destino: "DEVUELVE",
      hoy: dia(2025, 4, 14),
    })!;
    expect(a.texto).toContain(' 1. Conflicting data: Package type: commercial invoice says "BAGS"');
    expect(a.texto).not.toMatch(/before presenting|antes de presentar/);
    expect(a.texto).toContain("(UCP 600 14d)");
  });

  it("y el 77J de un MT734 armado con los motivos no afirma que la presentación cumple", () => {
    const motivos = [
      r(
        "plazo",
        "Presentada dentro de 21 días del BL y antes del vencimiento",
        "BL 08-nov-2026 → límite 30/11/2026 · presentada 2/12/2026",
      ),
      r(
        "giro-saldo",
        "El total girado no excede el crédito (±10 %)",
        "USD 0,00 girados + USD 8.800,00 de esta presentación = USD 8.800,00 · tope USD 8.000,00",
      ),
    ].map((x) => motivoDeRechazo(x));
    const m = mt734({
      referenciaPropia: "RFS-1",
      referenciaPresentador: "LC-1",
      fechaUtilizacion: dia(2026, 12, 2),
      moneda: "USD",
      monto: 8800,
      discrepancias: motivos,
      destino: "RETIENE_ESPERANDO_INSTRUCCIONES",
    });
    // el campo corta a cincuenta columnas: se compara sin los saltos
    const corrido = m.texto.replace(/\n/g, " ");
    expect(corrido).toContain("1. Late presentation: B/L 08-Nov-2026 - limit 30/11/2026 - presented 2/12/2026");
    expect(corrido).toContain(
      "2. Credit overdrawn: USD 0.00 drawn + USD 8,800.00 of this presentation EQUALS USD 8,800.00 - cap USD 8,000.00",
    );
    expect(corrido).not.toMatch(/Presented within|does not exceed/);
  });
});
