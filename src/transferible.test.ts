import { describe, expect, it } from "vitest";
import { SWIFT_CSU2025099, SWIFT_TRANSFERIBLE_DERIVADO } from "./fixtures";
import { quedaEspanol, textoEnIngles } from "./ingles";
import { parseMT700 } from "./swift-lc";
import { revisarTransferencia, sePuedeTransferir } from "./transferible";
import type { LcInfo } from "./types";

/**
 * El crédito transferido contra el original (UCP 600 art. 38).
 *
 * El artículo 38 (g) es una lista cerrada: el crédito transferido tiene que reflejar con exactitud
 * los términos del original —incluida la confirmación— salvo cinco cosas, que **solo pueden
 * reducirse o acortarse**. Cualquier otra diferencia, y cualquiera de esas cinco moviéndose para
 * arriba, deja al banco transferente emitiendo un crédito que no cumple el artículo.
 *
 * Quien necesita esto es el banco que transfiere, y el trader que pide la transferencia: el primer
 * beneficiario compra a un proveedor y le transfiere el crédito por menos, que es de donde sale su
 * margen.
 */

const ORIGINAL = parseMT700(SWIFT_CSU2025099)!.lc;

/** El transferido del caso: mismo crédito, importe y vencimiento recortados. */
const TRANSFERIDO: LcInfo = {
  ...ORIGINAL,
  monto: 41040, // lo que Cerealsur le paga a Molsur
  vencimiento: "15-jun-25",
  limiteEmbarque: "20-abr-25",
};

describe("qué se puede transferir y qué no", () => {
  it("un crédito que no se declara transferible no se transfiere", () => {
    // El artículo 38 (b) lo define así: transferible es el que **dice** serlo. El del expediente no
    // lo dice, y suponerlo sería habilitar una operación que el emisor no autorizó.
    expect(sePuedeTransferir("IRREVOCABLE\nWITHOUT OUR CONFIRMATION").puede).toBe(false);
    expect(sePuedeTransferir("IRREVOCABLE TRANSFERABLE").puede).toBe(true);
    expect(sePuedeTransferir("IRREVOCABLE\nTRANSFERIBLE").puede).toBe(true);
  });

  it("y se dice por qué, con el artículo", () => {
    expect(sePuedeTransferir("IRREVOCABLE").porQue).toMatch(/38 ?\(?b\)?/);
  });
});

describe("las cinco cosas que pueden reducirse (38 g)", () => {
  const revisar = (t: Partial<LcInfo>) => revisarTransferencia(ORIGINAL, { ...TRANSFERIDO, ...t });

  it("el transferido del caso, con importe y fechas recortados, pasa", () => {
    expect(revisar({}).filter((x) => x.gravedad === "IMPIDE")).toHaveLength(0);
  });

  it.each([
    ["el importe", { monto: 60000 }, /importe|monto/i],
    ["el vencimiento", { vencimiento: "30-jul-25" }, /vencimiento/i],
    ["el último embarque", { limiteEmbarque: "30-may-25" }, /embarque/i],
    // El parser escribe el plazo así, y `diasPresentacion` necesita la palabra para leerlo.
    ["el plazo de presentación", { plazoPresentacion: "30 días desde la fecha de embarque (campo 48)" }, /presentaci/i],
  ])("%s no puede agrandarse", (_nombre, cambio, esperado) => {
    const o = revisar(cambio).find((x) => esperado.test(x.que));
    expect(o?.gravedad).toBe("IMPIDE");
    expect(o?.fuente).toContain("38");
  });

  it("reducirlos sí, y no se informa como problema", () => {
    const r = revisar({ monto: 30000, vencimiento: "01-jun-25" });
    expect(r.filter((x) => x.gravedad === "IMPIDE")).toHaveLength(0);
  });
});

describe("lo que tiene que quedar igual", () => {
  const revisar = (t: Partial<LcInfo>) => revisarTransferencia(ORIGINAL, { ...TRANSFERIDO, ...t });

  it("el banco emisor no cambia: el transferido es el mismo crédito", () => {
    expect(revisar({ bancoEmisor: "OTRO BANCO" }).some((x) => x.gravedad === "IMPIDE")).toBe(true);
  });

  it("los documentos exigidos tampoco", () => {
    const o = revisar({ documentosExigidos: ["COMMERCIAL INVOICE"] }).find((x) => /documento/i.test(x.que));
    expect(o?.gravedad).toBe("IMPIDE");
  });

  it("y si alguno se agrega, también se dice", () => {
    const o = revisar({
      documentosExigidos: [...(ORIGINAL.documentosExigidos ?? []), "INSPECTION CERTIFICATE"],
    }).find((x) => /documento/i.test(x.que));
    expect(o?.gravedad).toBe("IMPIDE");
  });

  it("la tolerancia no está entre las cinco: cambiarla no se puede", () => {
    // Es la trampa de la lista cerrada. La tolerancia parece «una cifra más» pero el 38 (g) no la
    // nombra, así que tiene que reflejarse tal cual.
    const o = revisar({ tolerancia: 0.05 }).find((x) => /tolerancia/i.test(x.que));
    expect(o?.gravedad).toBe("IMPIDE");
  });
});

describe("el seguro y el ordenante, que son las dos excepciones al revés", () => {
  it("la cobertura del seguro puede AUMENTARSE, no reducirse", () => {
    const sube = revisarTransferencia(ORIGINAL, TRANSFERIDO, { seguroOriginal: 110, seguroTransferido: 120 });
    expect(sube.filter((x) => x.gravedad === "IMPIDE")).toHaveLength(0);
    const baja = revisarTransferencia(ORIGINAL, TRANSFERIDO, { seguroOriginal: 110, seguroTransferido: 100 });
    expect(baja.find((x) => /seguro/i.test(x.que))?.gravedad).toBe("IMPIDE");
  });

  it("el nombre del primer beneficiario puede sustituir al del ordenante", () => {
    const r = revisarTransferencia(ORIGINAL, TRANSFERIDO, { ordenanteSustituido: true });
    expect(r.filter((x) => x.gravedad === "IMPIDE")).toHaveLength(0);
  });

  it("pero si el crédito exige el nombre del ordenante en un documento que no es la factura, eso se mantiene", () => {
    /*
     * Es el último párrafo del 38 (g) y es fácil de pasar por alto: sustituir el nombre del
     * ordenante está permitido, salvo donde el crédito pide expresamente que aparezca en otro
     * documento. Si eso no se refleja, el segundo beneficiario emite un certificado con el nombre
     * equivocado y la presentación se cae.
     */
    const conExigencia: LcInfo = {
      ...ORIGINAL,
      condicionesAdicionales: ["CERTIFICATE OF ORIGIN MUST SHOW THE NAME OF THE APPLICANT"],
    };
    const r = revisarTransferencia(
      conExigencia,
      { ...TRANSFERIDO, condicionesAdicionales: [] },
      {
        ordenanteSustituido: true,
      },
    );
    expect(r.find((x) => /ordenante/i.test(x.que))?.gravedad).toBe("IMPIDE");
  });
});

describe("las transferencias que el artículo no permite", () => {
  it("38 d: a más de un segundo beneficiario hace falta que los parciales estén permitidos", () => {
    const r = revisarTransferencia(ORIGINAL, TRANSFERIDO, { segundosBeneficiarios: 2, parciales: "NOT ALLOWED" });
    expect(r.find((x) => /parcial/i.test(x.que))?.gravedad).toBe("IMPIDE");
  });

  it("y con parciales permitidos, se puede", () => {
    const r = revisarTransferencia(ORIGINAL, TRANSFERIDO, { segundosBeneficiarios: 2, parciales: "ALLOWED" });
    expect(r.filter((x) => x.gravedad === "IMPIDE")).toHaveLength(0);
  });

  it("38 d: un crédito ya transferido no se vuelve a transferir", () => {
    const r = revisarTransferencia(ORIGINAL, TRANSFERIDO, { yaEsTransferido: true });
    const o = r.find((x) => /transferid/i.test(x.que));
    expect(o?.gravedad).toBe("IMPIDE");
    expect(o?.porQue).toMatch(/primer beneficiario/i);
  });
});

describe("el ejemplo derivado que usa la pantalla", () => {
  it("se lee y sale transferible: si no, la pantalla no tendría nada que mostrar", () => {
    const p = parseMT700(SWIFT_TRANSFERIBLE_DERIVADO);
    expect(p).not.toBeNull();
    expect(sePuedeTransferir(p!.extra.formaCredito).puede).toBe(true);
  });

  it("y sigue siendo el mismo crédito en todo lo demás", () => {
    // Si el reemplazo rompiera otra cosa, el ejemplo dejaría de servir para probar el artículo 38.
    const p = parseMT700(SWIFT_TRANSFERIBLE_DERIVADO)!;
    expect(p.lc.numero).toBe(ORIGINAL.numero);
    expect(p.lc.monto).toBe(ORIGINAL.monto);
    expect(p.lc.documentosExigidos).toEqual(ORIGINAL.documentosExigidos);
  });
});

describe("lo que no se pudo leer no cuenta como reducido", () => {
  /*
   * Salió de recorrer la pantalla, no de leer el artículo. Las cuatro comparaciones del 38 (g) corren
   * solo cuando **los dos** lados se leen, así que un transferido con el vencimiento escrito
   * «250731» —que es como lo trae el propio mensaje SWIFT—, con el plazo «30» a secas o con el
   * importe en blanco salía con «se puede emitir así: sí». Es el invariante de `saber-menos`
   * aplicado a esta revisión: lo que no se lee puede hacer perder un hallazgo, nunca ganar un sí.
   */
  const revisar = (t: Partial<LcInfo>) => revisarTransferencia(ORIGINAL, { ...TRANSFERIDO, ...t });

  it.each([
    ["el importe", { monto: null }, "38g-importe-sin-leer"],
    ["el vencimiento", { vencimiento: "250731" }, "38g-vencimiento-sin-leer"],
    ["el vencimiento en blanco", { vencimiento: "" }, "38g-vencimiento-sin-leer"],
    ["el último embarque", { limiteEmbarque: "cuando se pueda" }, "38g-embarque-sin-leer"],
    ["el plazo de presentación", { plazoPresentacion: "30" }, "38g-presentacion-sin-leer"],
  ])("%s que no se lee impide, y dice que no se leyó", (_nombre, cambio, id) => {
    const o = revisar(cambio).find((x) => x.id === id);
    expect(o?.gravedad).toBe("IMPIDE");
    expect(o?.que).toMatch(/no se pudo leer/i);
    expect(o?.fuente).toContain("38");
  });

  it("y no se dice dos veces: lo que no se leyó no sale además como agrandado", () => {
    expect(revisar({ vencimiento: "250731" }).map((x) => x.id)).toEqual(["38g-vencimiento-sin-leer"]);
  });

  it("lo que el original tampoco trae no es un dato sin leer", () => {
    // Un crédito sin 44C no fija último embarque: el transferido tampoco tiene por qué.
    const sinEmbarque = { ...ORIGINAL, limiteEmbarque: "", plazoPresentacion: "" };
    const r = revisarTransferencia(sinEmbarque, { ...sinEmbarque, monto: 41040 });
    expect(r.filter((x) => x.id.endsWith("-sin-leer"))).toEqual([]);
  });
});

describe("y en inglés no queda nada en castellano", () => {
  /*
   * Esta revisión no pasa por ningún escenario de `ingles.test.ts` y sus frases de «no se pudo
   * leer» se arman con plantilla, que es justo lo que `ingles-cobertura` saltea. Sin este control
   * quedaban sin red por los dos lados, y la pantalla de transferencia es de las que mira un banco
   * de afuera.
   */
  it("ninguna observación de la revisión, las de «sin leer» incluidas", () => {
    const todo = revisarTransferencia(
      ORIGINAL,
      {
        ...ORIGINAL,
        monto: null,
        vencimiento: "250731",
        limiteEmbarque: "cuando se pueda",
        plazoPresentacion: "30",
      },
      { yaEsTransferido: true },
    );
    expect(todo.filter((x) => x.id.endsWith("-sin-leer"))).toHaveLength(4);
    for (const o of todo) {
      for (const texto of [textoEnIngles(o.que), textoEnIngles(o.porQue)]) {
        expect(quedaEspanol(texto), `${o.id}: ${texto}`).toBeNull();
      }
      expect(textoEnIngles(o.que)).not.toBe(o.que);
    }
  });
});
