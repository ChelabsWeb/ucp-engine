import { describe, expect, it } from "vitest";
import { quedaEspanol, textoEnIngles } from "./ingles";

/**
 * Que ningún texto del motor se quede sin traducir, aunque ningún escenario lo genere.
 *
 * El test de cobertura por escenarios —`ingles.test.ts`— examina el expediente de referencia y comprueba que
 * los hallazgos salgan en inglés. Sirve, pero solo ve los textos que ese examen produce: cuatro
 * veces seguidas se agregaron reglas nuevas —los artículos 19, 23, 24, 25, la zona de puertos, el
 * contrato de fletamento— y el test calló, porque el expediente es un embarque marítimo y esas
 * reglas no se generaban nunca. Cada vez hubo que acordarse de agregar un escenario.
 *
 * Esto lo mira al revés: lee el código fuente de los módulos que le hablan al examinador, saca los
 * textos en castellano que contienen, y comprueba que el diccionario los traduzca. Un texto nuevo
 * sin traducción rompe el build el día que se escribe, sin depender de que alguien se acuerde de
 * inventar el escenario que lo hace aparecer.
 *
 * No reemplaza al otro: aquel prueba el texto **armado**, con sus valores adentro; este prueba las
 * piezas. Hacen falta los dos.
 */

/*
 * El fuente entra como texto, no leído del disco.
 *
 * `import.meta.glob` con `?raw` lo resuelve el mismo bundler que corre los tests, así que el motor
 * sigue sin importar nada de Node: es puro también en sus pruebas, y eso es lo que le permite
 * compilar para el navegador.
 */
/*
 * El tipo de `import.meta.glob` vive en `vite/client`, y traer los tipos de vite acá solo para esto
 * agregaría al paquete una dependencia que hoy no tiene. Se declara la firma que se usa y nada más.
 *
 * Y va escrito literal, no a través de una variable: el bundler lo sustituye durante la
 * transformación del archivo y no lo reconoce de otra forma.
 */
declare global {
  interface ImportMeta {
    glob(patron: string, opciones: { query: string; import: string; eager: boolean }): Record<string, string>;
  }
}

const FUENTES = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });

/**
 * Los módulos cuyo texto llega a una pantalla o a un aviso.
 *
 * `mt734.ts` y `mt750.ts` quedan afuera y conviene saber por qué: sus avisos nacen en inglés, como
 * los de `lectura-fallida.ts`, y los traduce el diccionario de la aplicación. Quien los cubre es
 * `textos.test.ts` en `apps/web`, que ata ese diccionario a los textos que el motor produce.
 */
/**
 * Los módulos que NO le hablan al examinador, y por eso no se revisan.
 *
 * ── Por qué la lista es de exclusiones y no de inclusiones ──────────────────────────────────────
 * Antes era al revés: una lista a mano de los quince módulos que sí se revisaban. Y una lista a mano
 * se queda vieja sin avisar — `papel.ts` y `preaviso.ts` se escribieron el mismo día que esto y
 * **ninguno de los dos estaba siendo revisado**, así que sus textos podían salir en castellano en la
 * pantalla inglesa sin que nada lo dijera. Es el defecto que este repo ya pagó varias veces: trabajo
 * conectado a medias, que desde afuera se ve igual que trabajo terminado.
 *
 * Así que ahora se revisan **todos** los módulos del motor y acá se nombran las excepciones, una por
 * una y con su motivo. Agregar un módulo nuevo lo pone bajo control sin que nadie se acuerde; sacarlo
 * de control obliga a escribir por qué.
 */
const NO_LE_HABLAN_AL_EXAMINADOR: Record<string, string> = {
  "ingles.ts": "es el diccionario: sus cadenas en castellano son las claves",
  "fixtures.ts": "es el expediente de muestra, no texto de la aplicación",
  "mock.ts": "datos de prueba",
  "propuestas.ts":
    "es una herramienta de autoría, no del examen: sus reparos los lee quien escribe una regla, no un examinador en un banco. Si algún día una propuesta llegara a una pantalla, hay que sacarlo de esta lista",
  "index.ts": "solo re-exporta",
  "types.ts": "solo tipos",
  "fechas.ts": "formatea fechas; el texto que produce no es un hallazgo",
  "numeros.ts": "desambigua cantidades; sus avisos pasan por `prepararCampos`",
  "lc.ts": "cálculos sobre el crédito, sin texto para el examinador",
  "isbp.ts": "compara y ablanda; el texto de los hallazgos es del módulo que los crea",
  "blindaje.ts": "los motivos de inyección acompañan al documento y se traducen en la pantalla",
  "sanciones.ts":
    "las coincidencias llevan el nombre de la lista, que no se traduce; el origen de cada parte se controla en sanciones.test.ts",
  "jurisdicciones.ts":
    "nombres de jurisdicciones y programas: su inglés se controla en jurisdicciones.test.ts, uno por uno",
  "revision-sanciones.ts": "motivos de revisión, que la pantalla arma",
  "enmiendas.ts": "parsea el 707; el texto del artículo 10 está en enmienda-vigencia.ts",
  "swift-lc.ts": "parsea el mensaje",
  "mt734.ts": "el aviso de rechazo va en inglés siempre, por el artículo 16 (c)",
  "mt750.ts": "los mensajes SWIFT van en inglés siempre",
  "lectura-fallida.ts": "sus textos nacen en inglés: la clave es el inglés",
  "redaccion.ts": "propone texto para el crédito, que va en inglés",
  "checklist.ts": "etiquetas del checklist de romai",
  "alertas.ts": "alertas de la operación de romai, no del examen",
  "identidad.ts": "normaliza nombres",
};

/** Todos los módulos del motor menos los que no le hablan al examinador. */
const MODULOS = Object.keys(FUENTES)
  .map((k) => k.replace("./", ""))
  .filter((m) => !m.endsWith(".test.ts"))
  .filter((m) => NO_LE_HABLAN_AL_EXAMINADOR[m] === undefined)
  .sort();

/**
 * Los literales de cadena de un archivo, sin los que están dentro de un comentario.
 *
 * Es un recorrido de caracteres y no una expresión regular porque hay que distinguir una comilla
 * dentro de un comentario —«el crédito dice "X"»— de una que abre una cadena de verdad.
 */
/**
 * Los tramos del archivo que no le hablan a nadie: los prompts y los esquemas.
 *
 * `consistencia.ts` lleva los prompts heredados de romai y las descripciones del esquema de
 * extracción. Están en castellano a propósito —se los lee un modelo, no una persona— y traducirlos
 * no tendría sentido. Se los salta por el nombre de la constante, que es un criterio que no se
 * rompe cuando alguien edita el texto de adentro.
 */
function sinPromptsNiEsquemas(fuente: string): string {
  return fuente.replace(
    /export\s+const\s+(PROMPT|SCHEMA|REGLA_DATO)[A-Z_]*[\s\S]*?\n(?=export|const|function|\/\*\*|$)/g,
    "",
  );
}

function literales(fuente: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = fuente.length;
  while (i < n) {
    const ch = fuente[i]!;
    const par = fuente.slice(i, i + 2);
    if (par === "//") {
      while (i < n && fuente[i] !== "\n") i++;
      continue;
    }
    if (par === "/*") {
      i = fuente.indexOf("*/", i);
      if (i === -1) break;
      i += 2;
      continue;
    }
    /*
     * Las expresiones regulares no son texto.
     *
     * `emision.ts` está lleno de ellas y traen comillas y barras adentro: leerlas como cadenas
     * parte el recorrido y devuelve fragmentos de patrón disfrazados de frase. Se reconocen por lo
     * que viene antes —una barra después de `(`, `=`, `,`, `:` o `[` abre un patrón, no divide— y
     * se saltan enteras, cuidando las clases de caracteres, donde una barra no cierra nada.
     */
    if (ch === "/" && /[(=,:[!&|?{;]\s*$/.test(fuente.slice(Math.max(0, i - 40), i))) {
      let j = i + 1;
      let enClase = false;
      while (j < n) {
        if (fuente[j] === "\\") {
          j += 2;
          continue;
        }
        if (fuente[j] === "[") enClase = true;
        else if (fuente[j] === "]") enClase = false;
        else if (fuente[j] === "/" && !enClase) break;
        j++;
      }
      i = j + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const cierre = ch;
      let j = i + 1;
      let texto = "";
      while (j < n) {
        if (fuente[j] === "\\") {
          texto += fuente[j + 1] ?? "";
          j += 2;
          continue;
        }
        if (fuente[j] === cierre) break;
        texto += fuente[j];
        j++;
      }
      out.push(texto);
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}

/** Nombres propios de los ejemplos, que la heurística confunde con castellano. */
const NOMBRES_DE_EJEMPLO = ["Al Rashid Trading LLC"];

/**
 * Un literal que le habla a una persona.
 *
 * Los identificadores, las claves y los patrones también son cadenas, así que se descartan: lo que
 * queda es lo que tiene forma de frase y contiene alguna palabra que solo existe en castellano.
 */
function esTextoDeUsuario(s: string): boolean {
  /*
   * Una palabra sola también es un texto, si es larga.
   *
   * El umbral era doce caracteres **y** tener un espacio, así que «Vencimiento» y «Beneficiario»
   * —los nombres de campo del cotejo del pre-aviso— no se miraban: la pantalla salía con la interfaz
   * en inglés y el nombre del campo en castellano, y se vio abriéndola en el navegador.
   *
   * Los doce se quedan para lo que tiene espacios, porque ahí abajo viven los fragmentos de
   * plantilla —«al menos», «como mucho», «el emisor»— que se traducen al armar la frase y no por
   * separado. Una palabra sola entra desde diez: por debajo están las claves y los códigos
   * («LECTOR», «CUMPLE», «46A»), que no son texto de nadie.
   */
  if (s.includes(" ") ? s.length < 12 : s.length < 10) return false;
  if (/^[a-z0-9-]+$/.test(s)) return false; // ids
  /*
   * Las claves en mayúsculas tampoco son texto.
   *
   * «BENEFICIARIO» es la clave con que `claveDoc` nombra un tipo de documento, y se compara con
   * `startsWith`. Traducirla rompería la comparación, que es la misma razón por la que está en
   * mayúsculas.
   */
  if (/^[A-Z][A-Z0-9_]*$/.test(s)) return false;
  /*
   * Las plantillas quedan afuera, y conviene saber por qué.
   *
   * El diccionario traduce frases enteras y ancladas, sobre el texto ya armado: «Aeropuerto de
   * salida el que indica el crédito (COLOMBO)». La plantilla de la que sale —con `${cual}` en el
   * medio— no es ninguna de sus variantes, así que probarla daría un fallo por algo que sí está
   * traducido. Esas siguen cubiertas por los escenarios de `ingles.test.ts`, que prueban el texto
   * armado.
   *
   * Lo que queda acá son los textos fijos, que son los nombres de las reglas: justamente donde
   * estuvieron los cuatro olvidos.
   */
  if (s.includes("${")) return false;
  /*
   * Un patrón escrito con `String.raw` sigue siendo un patrón.
   *
   * Las expresiones regulares largas se arman así para no escapar las barras dos veces, y el
   * extractor de literales las ve como cualquier cadena. Una lista de alternativas en dos idiomas
   * —`inspected|…|inspeccionado`— dispara la heurística del castellano por la misma razón por la
   * que está escrita: tiene palabras en castellano adentro. No es texto para nadie.
   */
  if (/\\b|\[\^|\{\d|\(\?:|\|/.test(s) && !/[.,;:]\s/.test(s)) return false;
  /*
   * Dos clases de cadena que parecen texto y no lo son.
   *
   * Las `description` del esquema de extracción se las lee el modelo, igual que los prompts. Y los
   * nombres propios de los ejemplos —una contraparte inventada— disparan la heurística por el
   * artículo: «Al Rashid Trading LLC» no es castellano, es un nombre.
   */
  if (/^(El valor tal cual|Confianza de 0 a 1)/.test(s)) return false;
  if (NOMBRES_DE_EJEMPLO.includes(s)) return false;
  return quedaEspanol(s) !== null;
}

describe("el diccionario cubre todo lo que el motor escribe", () => {
  it("encuentra el fuente de todos los módulos que dice mirar", () => {
    // Sin esto, un módulo mal escrito en la lista haría pasar el test sin mirar nada.
    for (const m of MODULOS) expect(FUENTES[`./${m}`], `no se pudo leer ${m}`).toBeTruthy();
  });

  it.each(MODULOS)("%s", (modulo) => {
    const fuente = sinPromptsNiEsquemas(FUENTES[`./${modulo}`] ?? "");
    const sinTraducir = literales(fuente)
      .filter(esTextoDeUsuario)
      .map((s) => ({ texto: s, palabra: quedaEspanol(textoEnIngles(s)) }))
      .filter((x) => x.palabra !== null);

    // El mensaje nombra la palabra y la frase, para que arreglarlo no sea una búsqueda.
    expect(sinTraducir.map((x) => `«${x.palabra}» en «${x.texto}»`)).toEqual([]);
  });

  /*
   * Y una entrada del diccionario que **no puede dispararse nunca**.
   *
   * `textoEnIngles` saca las citas antes de aplicar el diccionario y las repone al final: en el texto
   * que el diccionario ve, una cita entre comillas dobles es un hueco `\u0000N\u0000`. O sea que un
   * patrón que incluya una comilla doble no matchea nunca, y lo que traduce al final es algún patrón
   * más corto y más genérico — media frase en cada idioma, o una frase traducida por un patrón que no
   * era para ella.
   *
   * Había **cuatro** así, muertas desde que se escribieron. Lo encontró la Opinión R 638 / TA 629, que
   * hizo correr una regla que el expediente de referencia no disparaba, y entonces el control de
   * arriba mostró «el 46A pide "on board" y the document states …». Las cuatro estaban probadas por el
   * test de arriba sin que eso significara nada, porque la frase igual terminaba en inglés.
   *
   * El control se escribe sobre el **fuente** y no sobre el arreglo porque el diccionario no se
   * exporta, y es la misma técnica que el resto de este archivo. Si alguna vez hace falta una entrada
   * con comillas, lo que hay que cambiar es `textoEnIngles`, no esta lista.
   */
  it("ninguna entrada del diccionario lleva comillas dobles en el patrón: no podría dispararse", () => {
    const fuente = FUENTES["./ingles.ts"] ?? "";
    const desde = fuente.indexOf("const REEMPLAZOS");
    const hasta = fuente.indexOf("const POR_ESPECIFICIDAD");
    expect(desde, "no se encontró el diccionario en ingles.ts").toBeGreaterThan(-1);
    expect(hasta).toBeGreaterThan(desde);
    const cuerpo = fuente.slice(desde, hasta);
    /* El patrón de cada entrada: lo que va entre `[` y la primera barra de cierre. */
    const patrones = [...cuerpo.matchAll(/\[\s*(\/(?:\\.|\[[^\]]*\]|[^/\\\n])+\/[a-z]*)/g)].map((m) => m[1]);
    expect(patrones.length, "no se reconoció ningún patrón: el control dejó de mirar algo").toBeGreaterThan(400);
    expect(patrones.filter((p) => p.includes('"'))).toEqual([]);
  });
});

describe("todo módulo que le habla al examinador se puede alcanzar desde fuera", () => {
  /*
   * El defecto más repetido de este repo, cometido acá mismo: `papel.ts`, `preaviso.ts` y `mt720.ts`
   * quedaron escritos, probados y **sin exportar**. Los tests los importaban por su ruta y pasaban;
   * la aplicación no los podía alcanzar. Desde afuera eso se ve igual que trabajo que falta.
   *
   * La lista de módulos es la de arriba —la que ya se revisa por su texto— así que un módulo nuevo
   * entra solo también acá. Lo que se afirma es que `index.ts` lo nombre: cómo lo use el producto
   * es otro control (`examen-cableado.test.ts`, del lado de la aplicación).
   */
  const index = FUENTES["./index.ts"] ?? "";

  /**
   * Los módulos que le hablan al examinador y aun así **no** hacen falta afuera, con su motivo.
   *
   * Son los que el propio motor compone: lo que producen llega al producto dentro del resultado del
   * examen, no por su propia puerta. Forzar un export que nadie usa sería peor que no tenerlo —
   * ensucia la superficie pública y no prueba nada.
   */
  const NO_HACE_FALTA_EXPORTAR: Record<string, string> = {
    "swift-salida.ts": "el juego de caracteres y el largo de los campos: los usan los armadores de mensajes",
    "transporte.ts": "la clase del documento de transporte llega al producto como regla, desde reglas-ucp.ts",
  };

  it("encuentra el index: si no, este control no mira nada", () => {
    expect(index).toBeTruthy();
  });

  it.each(MODULOS.filter((m) => NO_HACE_FALTA_EXPORTAR[m] === undefined))("%s se exporta", (modulo) => {
    const sinExtension = modulo.replace(/\.ts$/, "");
    expect(index.includes(`"./${sinExtension}"`), `index.ts no nombra a ${modulo}`).toBe(true);
  });
});
