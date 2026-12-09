import { describe, expect, it } from "vitest";
import { SWIFT_CSU2025099, SWIFT_TRANSFERIBLE_DERIVADO } from "./fixtures";
import { type DatosMT720, mt720 } from "./mt720";
import { parseMT700 } from "./swift-lc";

/**
 * El crédito transferido, como mensaje SWIFT (MT720).
 *
 * La pantalla de transferencia ya revisaba el artículo 38 —qué términos se pueden reducir y cuáles
 * no— y lo que faltaba era el papel que sale del escritorio: el mensaje con el que el banco
 * transferente avisa el crédito al segundo beneficiario.
 *
 * **La decisión que gobierna este archivo: el mensaje no se emite si la transferencia no se puede
 * hacer.** No es una validación de formulario. Un MT720 lleva el nombre del banco transferente en
 * un crédito que el artículo 38 no permite transferir así, y lo que llega al segundo beneficiario es
 * un compromiso que su emisor no tenía por qué asumir. Igual que el MT734 no se arma sin
 * discrepancias que avisar, este no se arma sobre una transferencia inválida: devuelve vacío y dice
 * por qué.
 */

const LEIDO = parseMT700(SWIFT_CSU2025099)!;
const ORIGINAL = LEIDO.lc;

const BASE: DatosMT720 = {
  referenciaPropia: "TRF-2025-0417",
  original: ORIGINAL,
  // lo que el 38 (g) no deja tocar y viaja tal cual: sale del mismo mensaje del emisor
  terminos: LEIDO.extra,
  // el 40B del original: es lo único que hace transferible a un crédito (38 b)
  formaDelCredito: "IRREVOCABLE TRANSFERABLE",
  // lo que el 38 (g) permite reducir: menos plata, menos tiempo
  transferido: { ...ORIGINAL, monto: 41040, vencimiento: "10-jun-25", limiteEmbarque: "15-abr-25" },
  primerBeneficiario: ["CEREALSUR S.A", "CERRITO 820 OF.006", "MONTEVIDEO, URUGUAY"],
  segundoBeneficiario: ["MOLSUR S.A.", "RUTA 1 KM 23", "MONTEVIDEO, URUGUAY"],
  // con quién queda disponible lo decide el transferente: no sale del original
  disponibleCon: "BANCO LITORAL (URUGUAY) S.A. BY NEGOTIATION",
  fecha: new Date(2025, 3, 17),
};

describe("el mensaje que se emite", () => {
  const m = mt720(BASE);

  it("sale con los campos obligatorios del 720", () => {
    for (const tag of [":20:", ":21:", ":31D:", ":50:", ":59:", ":32B:"]) {
      expect(m.texto, `falta el campo ${tag}`).toContain(tag);
    }
  });

  it("el 21 es el número del crédito original: es el crédito que se transfiere", () => {
    expect(m.texto).toContain(`:21:${ORIGINAL.numero}`);
  });

  it("el 50 es el primer beneficiario y el 59 el segundo, no el ordenante", () => {
    /*
     * En un MT700 el 50 es el ordenante; en un 720 es el **primer beneficiario**, que es quien pide
     * la transferencia. Confundirlos pondría al importador como quien transfiere.
     */
    const l = m.texto.split("\n");
    const i50 = l.findIndex((x) => x.startsWith(":50:"));
    const i59 = l.findIndex((x) => x.startsWith(":59:"));
    expect(l[i50]).toContain("CEREALSUR");
    expect(l[i59]).toContain("MOLSUR");
  });

  it("lleva el importe y el vencimiento del transferido, no los del original", () => {
    expect(m.texto).toContain("41040,");
    expect(m.texto).toContain(":31D:250610");
    expect(m.texto).not.toContain("54150,");
  });

  it("y los documentos exigidos viajan: el segundo beneficiario presenta contra esto", () => {
    expect(m.texto).toContain(":46A:");
  });

  it("no inventa campos que no se pudieron verificar contra fuente pública", () => {
    // El repo tiene una regla: nunca afirmar una abreviatura de SWIFT que no se pudo comprobar.
    expect(m.avisos.join(" ")).not.toMatch(/no verificad/i);
  });
});

describe("cuando la transferencia no se puede hacer, no se emite", () => {
  it("un crédito que no se declara transferible (38 b)", () => {
    const m = mt720({ ...BASE, formaDelCredito: "IRREVOCABLE" });
    expect(m.texto).toBe("");
    expect(m.avisos.join(" ")).toMatch(/38 ?\(?b\)?/);
  });

  it("un transferido por más plata que el original (38 g)", () => {
    const m = mt720({ ...BASE, transferido: { ...BASE.transferido, monto: 60000 } });
    expect(m.texto).toBe("");
    expect(m.avisos.join(" ")).toMatch(/38 ?\(?g\)?/);
  });

  it("un transferido que vence después del original (38 g)", () => {
    const m = mt720({ ...BASE, transferido: { ...BASE.transferido, vencimiento: "31-jul-25" } });
    expect(m.texto).toBe("");
    expect(m.avisos.join(" ")).toMatch(/38 ?\(?g\)?/);
  });

  it("y el aviso dice qué habría que corregir, no solo que está mal", () => {
    /*
     * En inglés, como el mensaje: lo que sale de acá se cursa a otro banco, y el aviso acompaña a la
     * decisión de cursarlo o no. Y dice el número de los dos lados —el transferido y el original—
     * porque «está mal» no se puede corregir y «41.040 no puede ser más que 54.150» sí.
     */
    const m = mt720({ ...BASE, transferido: { ...BASE.transferido, monto: 60000 } });
    const aviso = m.avisos.join(" ");
    expect(aviso).toMatch(/only be reduced/i);
    expect(aviso).toMatch(/60000/);
    expect(aviso).toMatch(/54150/);
  });
});

describe("lo que no se pudo leer tampoco se emite", () => {
  /*
   * Un vencimiento que no se entiende dejaba el 31D **fuera del mensaje** sin decir nada —`campo()`
   * descarta lo vacío—, y un importe en blanco, el 32B. El mensaje salía igual, sin su fecha de
   * vencimiento o sin su importe, que son dos campos obligatorios y las dos cosas que el segundo
   * beneficiario mira primero.
   */
  it.each([
    ["el vencimiento", { vencimiento: "250731" }, /expiry date/i],
    ["el importe", { monto: null }, /amount/i],
    ["el último embarque", { limiteEmbarque: "cuando se pueda" }, /latest shipment/i],
    ["el plazo de presentación", { plazoPresentacion: "30" }, /presentation period/i],
  ])("%s", (_nombre, cambio, esperado) => {
    const m = mt720({ ...BASE, transferido: { ...BASE.transferido, ...cambio } });
    expect(m.texto).toBe("");
    expect(m.avisos.join(" ")).toMatch(esperado);
    expect(m.avisos.join(" ")).toMatch(/could not be read/i);
  });
});

describe("el 59, que es a quién se le avisa", () => {
  it("sin segundo beneficiario el borrador sale, pero avisando que falta el campo", () => {
    const m = mt720({ ...BASE, segundoBeneficiario: [] });
    expect(m.texto).not.toContain(":59:");
    expect(m.avisos.join(" ")).toMatch(/59/);
    expect(m.avisos.join(" ")).toMatch(/second beneficiary/i);
  });

  it("y con él no se avisa nada de eso", () => {
    expect(mt720(BASE).avisos.join(" ")).not.toMatch(/59/);
  });
});

describe("el 41 y el 42, que es fácil confundir", () => {
  /*
   * El 41D es «disponible con… por…» y el 42D es el librado. La primera versión de este archivo
   * metía el librado en el 41D, así que el mensaje decía «disponible con MERIDIAN BANK PLC» cuando el
   * original dice «ANY BANK IN URUGUAY BY NEGOTIATION». Lo encontré mirando el mensaje armado.
   */
  it("el 41 lleva con quién queda disponible el transferido", () => {
    expect(mt720(BASE).texto).toContain(":41D:BANCO LITORAL");
  });

  it("y el librado va en el 42D, no en el 41", () => {
    const l = mt720(BASE).texto.split("\n");
    expect(l.some((x) => x.startsWith(":42D:"))).toBe(true);
    expect(l.find((x) => x.startsWith(":41D:"))).not.toMatch(/MERIDIAN/);
  });

  it("sin el 41 el mensaje sale igual, pero avisando: el segundo beneficiario no sabría dónde presentar", () => {
    const m = mt720({ ...BASE, disponibleCon: null });
    expect(m.texto).not.toContain(":41D:");
    expect(m.avisos.join(" ")).toMatch(/41/);
    expect(m.avisos.join(" ")).toMatch(/where to present/i);
  });
});

describe("el juego de caracteres de la red", () => {
  it("una eñe o una tilde en un nombre se reemplaza y se avisa", () => {
    const m = mt720({ ...BASE, segundoBeneficiario: ["PEÑAROL GRANOS S.A.", "MONTEVIDEO"] });
    expect(m.texto).toContain("PENAROL");
    expect(m.avisos.join(" ")).toMatch(/character|caracter/i);
  });

  it("la referencia que no entra en 16 caracteres se recorta y se dice", () => {
    const m = mt720({ ...BASE, referenciaPropia: "TRANSFERENCIA-DEMASIADO-LARGA-2025" });
    expect(m.avisos.join(" ")).toMatch(/16/);
  });
});

describe("lo que el 38 (g) no deja cambiar viaja tal cual", () => {
  /*
   * «El crédito transferido debe reflejar con exactitud los términos y condiciones del crédito», y lo
   * único que se puede reducir es el importe, el precio unitario, el vencimiento, el plazo de
   * presentación y el último embarque. El mensaje salía sin las reglas, sin la mercadería, sin los
   * puertos y sin decir si se admiten parciales: el segundo beneficiario recibía un crédito que no
   * decía qué embarcar, ni desde dónde, ni a dónde. Se vio leyendo el mensaje bajado contra el MT del
   * emisor, campo por campo.
   */
  const l = mt720(BASE).texto.split("\n");
  const linea = (tag: string) => l.find((x) => x.startsWith(`:${tag}:`));

  it.each([
    ["40E", "UCP LATEST VERSION", "las reglas a las que se sujeta"],
    ["39A", "10/10", "la tolerancia del importe"],
    ["43P", "ALLOWED", "los embarques parciales"],
    ["43T", "ALLOWED", "el transbordo"],
    ["44E", "MONTEVIDEO PORT IN URUGUAY", "el puerto de carga"],
    ["44F", "COLOMBO,SRI LANKA", "el puerto de descarga"],
    ["71D", "OUTSIDE SRI LANKA ARE FOR", "los gastos"],
    ["49", "WITHOUT", "las instrucciones de confirmación"],
  ])("el %s dice «%s»: %s", (tag, valor) => {
    expect(linea(tag), `falta el campo ${tag}`).toBe(`:${tag}:${valor}`);
  });

  it("los gastos siguen en su segundo renglón", () => {
    expect(l[l.findIndex((x) => x.startsWith(":71D:")) + 1]).toBe("BENEFICIARY'S ACCOUNT.");
  });

  it("el 45A lleva la mercadería entera, con la cantidad, el incoterm y la posición arancelaria", () => {
    const i = l.findIndex((x) => x.startsWith(":45A:"));
    const j = l.findIndex((x, k) => k > i && x.startsWith(":"));
    const bienes = l.slice(i, j).join(" ");
    expect(bienes).toContain("57 MTS OF FISH MEAL 54PCT MIN");
    expect(bienes).toContain("CFR COLOMBO,SRI LANKA INCOTERMS 2020");
    expect(bienes).toContain("2301.20.00");
  });

  it("el 31D dice dónde vence, además de cuándo", () => {
    // la fecha es la del transferido; el lugar, el del original
    expect(linea("31D")).toBe(":31D:250610 URUGUAY");
  });

  it("y van en el orden del mensaje del emisor", () => {
    const orden = l.filter((x) => /^:\d{2}[A-Z]?:/.test(x)).map((x) => x.slice(1, x.indexOf(":", 1)));
    expect(orden).toEqual(
      "27 40B 20 21 31C 40E 31D 52D 50 59 32B 39A 41D 42C 42D 43P 43T 44E 44F 44C 45A 46A 47A 71D 48 49".split(" "),
    );
  });

  it("ningún renglón pasa del ancho de su campo", () => {
    const ANCHOS: Record<string, number> = { "45A": 65, "46A": 65, "47A": 65 };
    let tag = "";
    for (const x of l) {
      const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(x);
      if (m) tag = m[1]!;
      const cuerpo = m ? m[2]! : x;
      expect(cuerpo.length, `${tag}: «${cuerpo}»`).toBeLessThanOrEqual(ANCHOS[tag] ?? 35);
    }
  });

  it("un 39A que no tiene la forma del campo no se copia", () => {
    const m = mt720({ ...BASE, terminos: { ...BASE.terminos, toleranciaImporte: "ABOUT TEN" } });
    expect(m.texto).not.toContain(":39A:");
  });

  it("el lugar de recepción y el de destino final viajan cuando el crédito los nombra", () => {
    const m = mt720({
      ...BASE,
      terminos: { ...BASE.terminos, lugarRecepcion: "PAYSANDU, URUGUAY", lugarDestinoFinal: "KANDY, SRI LANKA" },
    });
    expect(m.texto).toContain(":44A:PAYSANDU, URUGUAY");
    expect(m.texto).toContain(":44B:KANDY, SRI LANKA");
  });

  it("no avisa de que falte ningún campo cuando no falta ninguno", () => {
    expect(mt720(BASE).avisos.join(" ")).not.toMatch(/left out/i);
  });

  it("el 40B va en sus dos renglones: la forma, y la confirmación de quien avisa", () => {
    const m = mt720({ ...BASE, formaDelCredito: parseMT700(SWIFT_TRANSFERIBLE_DERIVADO)!.extra.formaCredito });
    const r = m.texto.split("\n");
    const i = r.findIndex((x) => x.startsWith(":40B:"));
    expect(r[i]).toBe(":40B:IRREVOCABLE TRANSFERABLE");
    expect(r[i + 1]).toBe("WITHOUT OUR CONFIRMATION");
  });

  it("los ítems numerados del 45A arrancan cada uno en su renglón", () => {
    const m = mt720({
      ...BASE,
      terminos: { ...BASE.terminos, bienes: "+1) 30 MTS OF FISH MEAL +2) 27 MTS OF FISH OIL" },
    });
    const r = m.texto.split("\n");
    const i = r.findIndex((x) => x.startsWith(":45A:"));
    expect(r.slice(i, i + 2)).toEqual([":45A:+1) 30 MTS OF FISH MEAL", "+2) 27 MTS OF FISH OIL"]);
  });
});

describe("la mercadería cuando el importe se redujo", () => {
  /*
   * El 38 (g) deja reducir el importe **y el precio unitario**, y el precio —y la cantidad— suelen
   * estar escritos en el 45A. El campo se copia tal cual, que es lo que el artículo pide, pero quien
   * cursa el mensaje tiene que mirar que «57 MTS» siga siendo cierto por menos plata.
   */
  it("avisa que el 45A se copió y hay que mirarlo", () => {
    const aviso = mt720(BASE).avisos.join(" ");
    expect(aviso).toMatch(/45A/);
    expect(aviso).toMatch(/unit price/i);
  });

  it("y por el importe entero no avisa", () => {
    const m = mt720({ ...BASE, transferido: { ...BASE.transferido, monto: ORIGINAL.monto } });
    expect(m.avisos.join(" ")).not.toMatch(/45A/);
  });
});

describe("los obligatorios que el original no trajo", () => {
  it.each([
    ["reglas", "40E", /applicable rules/i],
    ["confirmacion", "49", /confirmation instructions/i],
  ] as const)("sin %s el borrador sale, y avisa que falta el %s", (clave, tag, esperado) => {
    const m = mt720({ ...BASE, terminos: { ...BASE.terminos, [clave]: null } });
    expect(m.texto).not.toBe("");
    expect(m.texto).not.toContain(`:${tag}:`);
    expect(m.avisos.join(" ")).toMatch(esperado);
  });
});

describe("lo que el parser guarda para que viaje", () => {
  it("el 39A como vino, el 44E y el 44A por separado", () => {
    expect(LEIDO.extra.toleranciaImporte).toBe("10/10");
    expect(LEIDO.extra.puertoCarga).toBe("MONTEVIDEO PORT IN URUGUAY");
    expect(LEIDO.extra.lugarRecepcion).toBeNull();
  });

  it("un lugar de recepción no pasa por puerto de carga", () => {
    // el mismo crédito, con el origen escrito en el 44A en vez del 44E
    const otro = parseMT700(
      SWIFT_CSU2025099.replace("44E: Port of Loading/Airport of Dep.", "44A: Place of Taking in Charge/Dispatch"),
    )!;
    expect(otro.extra.lugarRecepcion).toBe("MONTEVIDEO PORT IN URUGUAY");
    expect(otro.extra.puertoCarga).toBeNull();
    expect(mt720({ ...BASE, terminos: otro.extra }).texto).toContain(":44A:MONTEVIDEO PORT IN URUGUAY");
  });
});

describe("el ordenante, que en un 720 no tiene campo", () => {
  /*
   * El crédito pide el conocimiento con «NOTIFY APPLICANT AS PER FIELD 50». En el mensaje del emisor
   * el 50 es el ordenante; en el 720 es el **primer beneficiario**, y el ordenante no figura en
   * ningún campo. Copiado tal cual, el transferido manda notificar a quien transfiere. El 38 (g)
   * exige reflejar el nombre del ordenante cuando el crédito lo pide fuera de la factura.
   */
  it("avisa cuando los documentos lo nombran", () => {
    const aviso = mt720(BASE).avisos.join(" ");
    expect(aviso).toMatch(/applicant/i);
    expect(aviso).toMatch(/first beneficiary/i);
    expect(aviso).toMatch(/38 ?\(?g\)?/);
  });

  it("por una condición adicional también", () => {
    const m = mt720({
      ...BASE,
      transferido: {
        ...BASE.transferido,
        documentosExigidos: ["PACKING LIST"],
        condicionesAdicionales: ["ALL DOCUMENTS MUST SHOW THE APPLICANT'S NAME"],
      },
    });
    expect(m.avisos.join(" ")).toMatch(/applicant/i);
  });

  it("y si nada lo nombra, no avisa", () => {
    const m = mt720({
      ...BASE,
      transferido: { ...BASE.transferido, documentosExigidos: ["PACKING LIST"], condicionesAdicionales: null },
    });
    expect(m.avisos.join(" ")).not.toMatch(/applicant/i);
  });
});
