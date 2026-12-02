import { describe, expect, it } from "vitest";
import { SWIFT_CSU2025099 } from "./fixtures";
import { quedaEspanol, textoEnIngles } from "./ingles";
import { papelDelBanco, reglasDelPapel } from "./papel";
import { parseMT700 } from "./swift-lc";

/**
 * Qué papel juega el banco que examina, y qué le exigen las UCP por eso.
 *
 * El motor examinaba igual para todos, y las UCP no: sobre el **mismo** juego de papeles conforme,
 * el banco emisor **tiene que honrar** (art. 7 a y 15 a), un banco designado que no agregó su
 * confirmación **no está obligado a nada** (art. 12 a) y un banco avisador que no está designado
 * **no examina para honrar** — lo suyo es la autenticidad aparente y que el aviso refleje los
 * términos (art. 9). Son conclusiones distintas, no matices.
 *
 * Y no hace falta preguntárselo al examinador en cada crédito: el crédito lo dice. El 52A nombra al
 * emisor, el 41A/41D con quién está disponible, el 57A a través de quién se avisa, y el encabezado
 * a quién se mandó. Lo único que el banco declara una vez es su propio BIC.
 */

const swift = parseMT700(SWIFT_CSU2025099)!;
const DEL_CREDITO = {
  bicEmisor: swift.extra.bicEmisor,
  bicAvisador: swift.extra.bicAvisador,
  bicDisponibleCon: swift.extra.bicDisponibleCon,
  bicReceptor: swift.extra.bicReceptor,
  disponibleCon: swift.extra.disponibleCon,
  confirmacion: swift.extra.confirmacion,
};

describe("el papel sale del crédito", () => {
  it("el banco del 52A es el emisor", () => {
    const r = papelDelBanco({ ...DEL_CREDITO, bicPropio: "MRDNLKLX" });
    expect(r?.papel).toBe("EMISOR");
    expect(r?.porQue).toMatch(/52A/);
  });

  it("el del 57A es el avisador, y el BIC de ocho casa con el de once", () => {
    // El crédito real escribe «BLITUYMM» en el 57A y «BLITUYMMXXX» en el encabezado: el mismo banco.
    const r = papelDelBanco({ ...DEL_CREDITO, bicPropio: "BLITUYMMXXX" });
    expect(r?.papel).toBe("AVISADOR");
  });

  it("un banco que el crédito no menciona no tiene papel en él", () => {
    const r = papelDelBanco({ ...DEL_CREDITO, bicPropio: "BSCHESMMXXX" });
    expect(r?.papel).toBe("NO_NOMBRADO");
  });

  it("sin el BIC propio no se adivina nada", () => {
    expect(papelDelBanco({ ...DEL_CREDITO, bicPropio: null })).toBeNull();
  });

  it("el nombrado por BIC en el 41A es el designado", () => {
    const r = papelDelBanco({
      ...DEL_CREDITO,
      bicDisponibleCon: "BROUUYMM",
      disponibleCon: "BROUUYMM BY NEGOTIATION",
      bicPropio: "BROUUYMMXXX",
    });
    expect(r?.papel).toBe("DESIGNADO");
    expect(r?.porQue).toMatch(/41/);
  });
});

describe("la designación abierta, que el crédito real usa", () => {
  /*
   * «ANY BANK IN URUGUAY BY NEGOTIATION» designa por país y no por BIC. El motor **no** resuelve si
   * este banco está incluido: haría falta una tabla de nombres de país que se queda vieja, y
   * equivocarse acá cambia si el banco está obligado o no. Se dice y lo mira una persona.
   */
  it("el avisador del crédito real queda avisador, con la duda dicha", () => {
    const r = papelDelBanco({ ...DEL_CREDITO, bicPropio: "BLITUYMM" });
    expect(r?.papel).toBe("AVISADOR");
    expect(r?.designacionAbierta).toBe("ANY BANK IN URUGUAY BY NEGOTIATION");
  });

  it("y eso sale como regla a verificar, porque cambia si el banco está obligado", () => {
    const r = papelDelBanco({ ...DEL_CREDITO, bicPropio: "BLITUYMM" })!;
    const reglas = reglasDelPapel(r, { conforme: true });
    const abierta = reglas.find((x) => x.id === "papel-designacion-abierta");
    expect(abierta?.estado).toBe("ATENCION");
    expect(abierta?.evidencia).toMatch(/ANY BANK IN URUGUAY/);
  });
});

describe("qué le exigen las UCP a cada uno, sobre el mismo juego conforme", () => {
  const con = (bicPropio: string, over: Partial<typeof DEL_CREDITO> = {}) =>
    reglasDelPapel(papelDelBanco({ ...DEL_CREDITO, ...over, bicPropio })!, { conforme: true });

  it("al emisor: tiene que honrar (art. 7 a y 15 a)", () => {
    const r = con("MRDNLKLX").find((x) => x.id === "papel-obligacion");
    expect(r?.fuente).toMatch(/7|15/);
    expect(r?.regla).toMatch(/honrar/i);
    expect(r?.estado).toBe("OK");
  });

  it("al designado que no confirmó: no está obligado (art. 12 a)", () => {
    const r = con("BROUUYMMXXX", {
      bicDisponibleCon: "BROUUYMM",
      disponibleCon: "BROUUYMM BY NEGOTIATION",
      confirmacion: "WITHOUT",
    }).find((x) => x.id === "papel-obligacion");
    expect(r?.fuente).toMatch(/12/);
    expect(r?.regla).toMatch(/no (está|esta) obligado|puede/i);
    // no es un problema: es la situación en la que está
    expect(r?.estado).toBe("ATENCION");
  });

  it("al avisador no designado: lo suyo no es honrar (art. 9)", () => {
    const r = con("BLITUYMM").find((x) => x.id === "papel-obligacion");
    expect(r?.fuente).toMatch(/9/);
    expect(r?.regla).toMatch(/aviso|autenticidad|no asume/i);
  });

  it("y si el crédito le pide confirmar, se dice: la obligación cambia (art. 8)", () => {
    const r = con("BLITUYMM", { confirmacion: "CONFIRM" }).find((x) => x.id === "papel-confirmacion-pedida");
    expect(r?.estado).toBe("ATENCION");
    expect(r?.fuente).toMatch(/49|8/);
    expect(r?.evidencia).toMatch(/confirm/i);
  });

  it("y si no se la pide, no se inventa la pregunta", () => {
    expect(con("BLITUYMM").find((x) => x.id === "papel-confirmacion-pedida")).toBeUndefined();
  });

  /*
   * Y lo que **examinar no hace** (art. 12 c, laudo DOCDEX 363)
   *
   * Es el artículo que un beneficiario invoca al revés: que el banco haya recibido los documentos, los
   * haya examinado y los haya remitido no lo obliga a nada ni cuenta como honrar. Y el laudo agrega la
   * pieza que a este producto le toca de cerca: un **pre-check** es un servicio **fuera** de las UCP —
   * *«any agreement between the Claimant and Respondent 1 to pre-check documents prior to formal
   * presentation falls outside the scope of the UCP 600»*.
   */
  it("al designado y al avisador se les dice que examinar y remitir no obliga (art. 12 c)", () => {
    for (const quien of ["BROUUYMMXXX", "BLITUYMM"]) {
      const r = con(quien, {
        bicDisponibleCon: quien === "BROUUYMMXXX" ? "BROUUYMM" : DEL_CREDITO.bicDisponibleCon,
        disponibleCon: quien === "BROUUYMMXXX" ? "BROUUYMM BY NEGOTIATION" : DEL_CREDITO.disponibleCon,
      }).find((x) => x.id === "papel-12c");
      expect(r?.fuente, quien).toContain("12c");
      expect(r?.fuente, quien).toContain("DOCDEX 363");
      expect(r?.evidencia, quien).toContain("pre-check");
    }
  });

  /* Al emisor y al confirmador no les sirve: ellos sí tienen que honrar. */
  it("y al emisor no se le dice, porque a él sí lo obliga", () => {
    expect(con("MRDNLKLX").find((x) => x.id === "papel-12c")).toBeUndefined();
  });
});

describe("con una presentación que no cumple, la obligación no se afirma", () => {
  it("el emisor no tiene que honrar un juego discrepante", () => {
    const papel = papelDelBanco({ ...DEL_CREDITO, bicPropio: "MRDNLKLX" })!;
    const r = reglasDelPapel(papel, { conforme: false }).find((x) => x.id === "papel-obligacion");
    // sigue diciéndose quién es y qué artículo lo rige, pero no que deba honrar
    expect(r?.regla).not.toMatch(/tiene que honrar/i);
    expect(r?.evidencia).toMatch(/discrepanc|no cumple/i);
  });
});

describe("el artículo 35: los documentos que se pierden en el camino", () => {
  /*
   * «Si un banco designado determina que una presentación es conforme y remite los documentos al
   * banco emisor o al confirmador, haya honrado o negociado o no, el banco emisor o el confirmador
   * tiene que honrar o negociar, o reembolsar a ese banco designado, **aun cuando los documentos se
   * hayan perdido en el tránsito** entre el designado y el emisor o el confirmador.»
   *
   * Es de las pocas reglas de las UCP que protegen al banco que examina, y lo que la activa es
   * justamente **su propia determinación de conformidad**. O sea: el examen asentado es lo que lo
   * cubre si el juego se pierde en el courier. Eso un banco designado tiene que saberlo, y no lo
   * dice ningún otro artículo del examen.
   *
   * Por eso sale solo para un designado o un confirmador, y solo con una presentación conforme: a
   * un emisor no le protege nada —él es el que tiene que honrar— y con discrepancias no hay
   * determinación de conformidad que valga.
   */
  const conPapel = (bicPropio: string, conforme: boolean, over: Partial<typeof DEL_CREDITO> = {}) =>
    reglasDelPapel(papelDelBanco({ ...DEL_CREDITO, ...over, bicPropio })!, { conforme });

  const DESIGNADO = {
    bicDisponibleCon: "BROUUYMM",
    disponibleCon: "BROUUYMM BY NEGOTIATION",
  };

  it("al designado con un juego conforme, se le dice que su examen lo cubre", () => {
    const r = conPapel("BROUUYMMXXX", true, DESIGNADO).find((x) => x.id === "papel-35");
    expect(r?.fuente).toMatch(/35/);
    expect(r?.regla).toMatch(/pierd/i);
    expect(r?.evidencia).toMatch(/remit|reembols/i);
  });

  it("con discrepancias no se dice: no hay determinación de conformidad que lo active", () => {
    expect(conPapel("BROUUYMMXXX", false, DESIGNADO).find((x) => x.id === "papel-35")).toBeUndefined();
  });

  it("al emisor no se le dice: a él no lo protege, él es el que tiene que honrar", () => {
    expect(conPapel("MRDNLKLX", true).find((x) => x.id === "papel-35")).toBeUndefined();
  });

  it("ni al avisador que no está designado: no remite documentos contra el crédito", () => {
    expect(conPapel("BLITUYMM", true).find((x) => x.id === "papel-35")).toBeUndefined();
  });
});

describe("el designado que el crédito nombra por el 41D", () => {
  /*
   * El 41A trae el BIC; el 41D trae un nombre. Hasta acá un banco designado por nombre quedaba como
   * avisador o como «no nombrado», y el examen no le decía ni que si honra le reembolsan (12 a) ni que su
   * examen lo cubre si el juego se pierde (35). Salió del caso TA 945rev, que tuvo que reconstruirse con 41A
   * para que la regla del artículo 35 corriera.
   *
   * Se resuelve solo con lo que el mismo mensaje dice. El nombre del banco que examina no se usa: declara
   * su BIC y no su nombre, y un parecido de nombres no alcanza para decirle que el artículo 35 lo cubre.
   */
  const mensaje = (o: { header?: string; campo57A?: string; campo41: string }) =>
    parseMT700(
      [
        "Swift Output : FIN 700 Issue of a Documentary Credit",
        o.header ?? "",
        "27: Sequence of Total",
        "    1/1",
        "40A: Form of Documentary Credit",
        "    IRREVOCABLE",
        "20: Documentary Credit Number",
        "    LC41D01",
        "31C: Date of Issue",
        "    260301",
        "31D: Date and Place of Expiry",
        "    260930MONTEVIDEO",
        "52A: Issuing Bank - FI BIC",
        "    TESTSGSG",
        "    TEST BANK",
        "    SINGAPORE SG",
        "50: Applicant",
        "    IMPORTADORA DEL ESTE S.A.",
        "59: Beneficiary - Name & Address",
        "    EXPORTADORA DEL OESTE S.A.",
        "32B: Currency Code, Amount",
        "    USD160000,00",
        o.campo41,
        o.campo57A ?? "",
        "45A: Description of Goods and/or Services",
        "    800 MTS OF FISH MEAL",
        "46A: Documents Required",
        "    1. SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS.",
        "49: Confirmation Instructions",
        "    WITHOUT",
      ]
        .filter(Boolean)
        .join("\n"),
    )!;

  const HEADER = [
    "      Sender   : TESTSGSG",
    "               TEST BANK",
    "               SINGAPORE SG",
    "      Receiver : BLITUYMMXXX",
    "               BANCO LITORAL (URUGUAY) S.A.",
    "               MONTEVIDEO UY",
  ].join("\n");
  const EL_41D = (...lineas: string[]) =>
    ["41D: Available With...By... - Name&Addr", ...lineas.map((l) => `    ${l}`)].join("\n");
  const EL_57A = ["57A: Advise Through Bank - FI BIC", "    BROUUYMM", "    BANCO ORIENTAL", "    MONTEVIDEO UY"].join(
    "\n",
  );

  const papelDe = (m: ReturnType<typeof mensaje>, bicPropio: string) =>
    papelDelBanco({
      bicPropio,
      bicEmisor: m.extra.bicEmisor,
      bicAvisador: m.extra.bicAvisador,
      bicDisponibleCon: m.extra.bicDisponibleCon,
      bicReceptor: m.extra.bicReceptor,
      disponibleCon: m.extra.disponibleCon,
      confirmacion: m.extra.confirmacion,
    })!;

  it("el nombre del 41D es el del destinatario del mensaje: ese es el designado", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("BANCO LITORAL URUGUAY SA", "MONTEVIDEO", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBe("BLITUYMM");
    const p = papelDe(m, "BLITUYMM");
    expect(p.papel).toBe("DESIGNADO");
    expect(p.porQue).toBe(
      '41D: el crédito está disponible con este banco, que nombra como "BANCO LITORAL URUGUAY SA MONTEVIDEO"',
    );
    expect(reglasDelPapel(p, { conforme: true }).map((r) => r.id)).toContain("papel-35");
  });

  it("el nombre del 41D es el del 57A: el designado es ese y no el destinatario", () => {
    const m = mensaje({ header: HEADER, campo57A: EL_57A, campo41: EL_41D("BANCO ORIENTAL", "BY PAYMENT") });
    expect(m.extra.bicDisponibleCon).toBe("BROUUYMM");
    expect(papelDe(m, "BROUUYMM").papel).toBe("DESIGNADO");
    expect(papelDe(m, "BLITUYMM").papel).toBe("AVISADOR");
  });

  it("«ADVISING BANK» es el destinatario del mensaje", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("ADVISING BANK", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBe("BLITUYMM");
    expect(papelDe(m, "BLITUYMM").papel).toBe("DESIGNADO");
  });

  it("«ADVISING BANK» con dos avisadores distintos no se resuelve, y se dice", () => {
    const m = mensaje({ header: HEADER, campo57A: EL_57A, campo41: EL_41D("ADVISING BANK", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBeNull();
    const p = papelDe(m, "BLITUYMM");
    expect(p.papel).toBe("AVISADOR");
    const r = reglasDelPapel(p, { conforme: true });
    expect(r.find((x) => x.id === "papel-designacion-por-nombre")?.evidencia).toMatch(/"ADVISING BANK"/);
    expect(r.map((x) => x.id)).not.toContain("papel-35");
  });

  it("un nombre que el mensaje no nombra en otro campo no se adivina: queda a verificar", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("BANCO DEL PLATA S.A.", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBeNull();
    const p = papelDe(m, "BLITUYMM");
    expect(p.papel).toBe("AVISADOR");
    const regla = reglasDelPapel(p, { conforme: true }).find((x) => x.id === "papel-designacion-por-nombre");
    expect(regla?.estado).toBe("ATENCION");
    expect(regla?.evidencia).toMatch(/"BANCO DEL PLATA S\.A\."/);
  });

  it("un nombre parecido no casa: una palabra distinta es otro banco", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("BANCO LITORAL", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBeNull();
  });

  it("una palabra de ocho letras en el 41D no se toma por un BIC", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("CITIBANK", "BY NEGOTIATION") });
    expect(m.extra.bicDisponibleCon).toBeNull();
  });

  it("«ISSUING BANK» no es una designación de otro banco: ni se resuelve ni se pregunta", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("ISSUING BANK", "BY PAYMENT") });
    expect(m.extra.bicDisponibleCon).toBeNull();
    const p = papelDe(m, "BLITUYMM");
    expect(p.designacionPorNombre).toBeNull();
    expect(reglasDelPapel(p, { conforme: true }).map((x) => x.id)).not.toContain("papel-designacion-por-nombre");
  });

  it("la designación abierta sigue siendo la abierta, y no sale dos veces", () => {
    const m = mensaje({ header: HEADER, campo41: EL_41D("ANY BANK IN URUGUAY", "BY NEGOTIATION") });
    const p = papelDe(m, "BLITUYMM");
    expect(p.designacionAbierta).toBe("ANY BANK IN URUGUAY BY NEGOTIATION");
    expect(p.designacionPorNombre).toBeNull();
  });

  it("el 41A sigue citando el 41A", () => {
    const m = mensaje({
      campo41: [
        "41A: Available With...By... - BIC",
        "    BLITUYMM",
        "    BANCO LITORAL (URUGUAY) S.A.",
        "    BY NEGOTIATION",
      ].join("\n"),
    });
    expect(papelDe(m, "BLITUYMM").porQue).toBe("41A: el crédito está disponible con este banco");
  });

  it("todo lo nuevo sale en inglés, con el juego conforme y con el discrepante", () => {
    const nombrado = papelDe(
      mensaje({ header: HEADER, campo41: EL_41D("BANCO LITORAL URUGUAY SA", "BY NEGOTIATION") }),
      "BLITUYMM",
    );
    const dudoso = papelDe(
      mensaje({ header: HEADER, campo41: EL_41D("BANCO DEL PLATA S.A.", "BY NEGOTIATION") }),
      "BLITUYMM",
    );
    for (const p of [nombrado, dudoso]) {
      for (const conforme of [true, false]) {
        for (const r of reglasDelPapel(p, { conforme })) {
          for (const texto of [r.regla, r.evidencia ?? ""]) {
            expect(quedaEspanol(textoEnIngles(texto)), texto).toBeNull();
          }
        }
      }
    }
    expect(textoEnIngles(reglasDelPapel(nombrado, { conforme: false })[0].evidencia ?? "")).toBe(
      '41D: the credit is available with this bank, which it names as "BANCO LITORAL URUGUAY SA" — an authorisation to honour or negotiate imposes no obligation on it to do so; if it honours, the issuing bank must reimburse it (7 (c)). In addition, the presentation has discrepancies or missing documents, so there is no obligation to honour: what follows is the notice under article 16',
    );
  });
});
