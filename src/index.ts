/**
 * @cotejo/ucp-engine — el examen documental de una carta de crédito, como motor puro.
 *
 * Todo lo que hay acá adentro es determinista y sin entrada/salida: la misma entrada
 * da siempre la misma salida, y por eso se puede testear sin IA y defender ante un
 * auditor. La inteligencia artificial vive afuera (en la app) y solo EXTRAE texto de
 * documentos escaneados; el veredicto de cada regla lo decide este paquete.
 *
 * Viene de romai, donde se construyó y se validó contra el expediente de referencia CSU2025099.
 */

/** Alertas por vencimiento, plazo de presentación y embarque. */
export { generarAlertasDeOperacion } from "./alertas";
export type { InsumoAML, SenalAML } from "./aml";
export { contenedorCierra, senalesAML } from "./aml";
/** Dónde se ofrece «no figura en el papel». */
export { ofreceAusencia } from "./ausencia";
export type { ContextoBackToBack, DescalceBackToBack, RiesgoBackToBack } from "./back-to-back";
/** Los dos créditos de un back-to-back: dónde queda descubierto el banco que emite el segundo. */
export { resumenBackToBack, revisarBackToBack } from "./back-to-back";
export type { Advertencia } from "./blindaje";
/** Blindaje: todo documento externo es DATO, nunca instrucción para el modelo. */
export {
  DELIM_ABRE,
  DELIM_CIERRA,
  desenvolverDato,
  detectarInyeccion,
  envolverDato,
  REGLA_DATO,
  sanearCampos,
} from "./blindaje";
export type { DocCertificado } from "./certificados";
/** Los demás documentos del 46A: origen, análisis, peso, certificados del beneficiario. */
export { aparearConExigencias, CAMPOS_CERTIFICADO, paisDeOrigenExigido, reglasCertificados } from "./certificados";
export type { AvisoRechazo, DestinoDocumentos, EncabezadoChecking, PlazoDeAviso } from "./checking-list";
/** La hoja que el examinador firma y el aviso de rechazo del artículo 16. */
export {
  avisoDeRechazo,
  checkingList,
  motivoDeRechazo,
  motivosDeRechazo,
  plazoDeAviso,
  reglasInvocables,
} from "./checking-list";
/** Checklist de documentos derivado del crédito y del incoterm. */
export { generarChecklist } from "./checklist";
export type {
  CampoDoc,
  CamposDoc,
  CruceDocumentos,
  DiferenciaLC,
  DocExternoGuardado,
  RequisitosLC,
  ResolucionDiscrepancia,
  TipoDocExterno,
} from "./consistencia";
/** Comparación campo a campo y entre documentos (UCP 600 art. 14d). */
export {
  aKg,
  CAMPOS_DE_CONTEO,
  CAMPOS_DE_ORIGEN,
  CAMPOS_POR_TIPO,
  CAMPOS_SEGURO,
  claveDoc,
  compararDocumento,
  compararEntreDocumentos,
  cotejarLC,
  cotejarLCconOperacion,
  /*
   * Los dos juegos de datos de demostración.
   *
   * Viven acá y no en un `fixtures` de tests porque los usa el producto: la ruta que lee documentos
   * los devuelve cuando no hay clave de API, para que la pantalla se pueda mostrar sin gastar una
   * llamada. Estaban en el módulo y no en el índice, así que desde afuera no existían.
   */
  DOC_DEMO,
  LC_DEMO,
  mismoPeso,
  normalizarCamposDoc,
  normalizarLC,
  normConfianza,
  PROMPT_DOC,
  PROMPT_LC,
  parseNumero,
  SCHEMA_DOC,
  SCHEMA_LC,
  schemaPara,
  TIPO_DOC_LABEL,
  TOPE_DE_CAMPOS_POR_LECTURA,
  tandasDeLectura,
} from "./consistencia";
export type { ContratoDeVenta, Desvio, DiferenciaContrato, ExtraCredito } from "./contrato";
/** El crédito que llegó contra el contrato que se firmó (UCP 600 art. 4 a: son cosas separadas). */
export { compararConContrato, describirDesvio, resumenDesvios } from "./contrato";
export type { Gravedad, Observacion } from "./emision";
/** La otra cara: ¿este crédito se puede cumplir? Revisión antes de emitirlo o al recibirlo. */
export { describirObservacion, resumenRevision, revisarCredito, revisarLcInfo } from "./emision";
export type { Conformidad, EstadoEnmienda, ObservacionEnmienda } from "./enmienda-vigencia";
/** Qué crédito rige mientras una enmienda no se contesta (UCP 600 art. 10). */
export { aceptacionTacita, creditoVigente, revisarEnmienda } from "./enmienda-vigencia";
export type { CambioLC, Enmienda } from "./enmiendas";
/** Enmiendas MT707: qué cambia contra el crédito vigente y cómo se aplica. */
export {
  aplicarEnmienda,
  creditoVigenteCon,
  diffEnmienda,
  esEnmienda,
  montoResultante,
  parseMT707,
} from "./enmiendas";
export type { CotejoSpec, Especificacion, Operador, VeredictoSpec } from "./especificaciones";
/** La calidad que el crédito exige contra la que el análisis certifica. */
export { cotejarEspecificaciones, especificacionesDe, pareceVariosDocumentos } from "./especificaciones";
export type { ResultadoExamen } from "./examen";
/** El examen completo: lo que exige el crédito más lo que exigen las UCP 600. */
export { contextoDesdeSwift, examinarConEnmienda, examinarPresentacion } from "./examen";
/** Fechas de comercio exterior: "08-APR-2025", "16 ABR 2025", "04.03.2025", ISO. */
export { diffDias, fmtFecha, fmtFechaEn, isoMontevideo, parseFecha } from "./fechas";
/** El expediente de referencia con el que se validó el motor, para tests y demostraciones. */
export { BL_REAL_CSU2025099, DOCUMENTOS_CSU2025099, SWIFT_CSU2025099, SWIFT_TRANSFERIBLE_DERIVADO } from "./fixtures";
export {
  cifrasEnIngles,
  desvioEnIngles,
  fuenteEnIngles,
  manualEnIngles,
  observacionEnIngles,
  quedaEspanol,
  reglaEnIngles,
  textoEnIngles,
} from "./ingles";
export type { EmisorAdmitido, VeredictoISBP } from "./isbp";
/** Práctica bancaria estándar (ISBP 821): compara como compara un examinador. */
export {
  ablandarPorISBP,
  comparaISBP,
  cotejarIncotermISBP,
  emisorAdmitido,
  esCertificadoDeOrigen,
  esErrorDeTipeo,
  esFacturaComercial,
  exigePrevioAlEmbarque,
  normISBP,
  versionIncoterm,
} from "./isbp";
export type { Alcance, AlertaJurisdiccion, Jurisdiccion } from "./jurisdicciones";
export {
  describirAlerta,
  esLugar,
  JURISDICCIONES,
  JURISDICCIONES_REVISADAS_EN,
  screenearJurisdicciones,
} from "./jurisdicciones";
export type { AvisoAseguradora, CobroEstimado, LimitePresentacion } from "./lc";
/** Reglas de las UCP 600 como código: plazos, tolerancias, tenor, cobro estimado. */
export {
  avisoAseguradora,
  cobroEstimado,
  diasParaPresentar,
  diasPresentacion,
  limitePresentacion,
  parseTolerancia,
  sumarHabiles,
  TOLERANCIA_DEFAULT,
  tenorDe,
  toleranciaDe,
  toleranciaDeCantidad,
  toleranciaDeImporte,
  UCP_DIAS_EXAMEN,
  UCP_DIAS_PRESENTACION,
} from "./lc";
export type { FallaDeLectura } from "./lectura-fallida";
export { motivoDeFallaDeLectura } from "./lectura-fallida";
export type { ValorCorrido } from "./maqueta";
/** Valores que no tienen la forma de su campo: la maqueta del documento se corrió. */
export { reglasDeMaqueta, valoresQueNoParecenSuCampo } from "./maqueta";
export type { DatosMT720, MensajeMT720 } from "./mt720";
/** El crédito transferido, como mensaje SWIFT (UCP 600 art. 38). */
export { mt720 } from "./mt720";
export type { DatosMT730, MensajeMT730 } from "./mt730";
/** El acuse, que es por donde viaja la aceptación de una enmienda (UCP 600 art. 10 c). */
export { mt730 } from "./mt730";
export type { DatosMT734, MensajeMT734 } from "./mt734";
/** El aviso del artículo 16 como mensaje SWIFT MT734, con los largos de campo del estándar. */
export { mt734 } from "./mt734";
export type { DatosMT740, DatosMT742, DatosMT747, MensajeReembolso } from "./mt740";
/** Los tres mensajes del reembolso entre bancos (UCP 600 art. 13). */
export { mt740, mt742, mt747 } from "./mt740";
export type { DatosMT750, DatosMT752, MensajeSwift, ModoDeHonrar } from "./mt750";
/** El otro camino cuando el examen da rojo: consultar la dispensa (MT750) y concederla (MT752). */
export { modoDeHonrar, mt750, mt752 } from "./mt750";
export type { CamposPreparados, CantidadResuelta, ComoSeResolvio } from "./numeros";
/** Números escritos de formas distintas sobre el mismo embarque: cantidades y contenedores. */
export {
  contenedoresEn,
  desambiguarCantidad,
  esAmbiguo,
  lecturasPosibles,
  mismoContenedor,
  normalizarContenedor,
  prepararCampos,
} from "./numeros";
export type { Papel, PapelDelBanco } from "./papel";
/** Qué papel juega el banco que examina, y qué le exigen las UCP por eso (arts. 7, 8, 9, 12, 35). */
export { papelDelBanco, reglasDelPapel } from "./papel";
export type { InconsistenciaPreaviso } from "./preaviso";
/** El pre-aviso contra el crédito operativo que llegó después (UCP 600 art. 11 b). */
export { cotejarPreaviso, resumenPreaviso, sonElMismoCredito } from "./preaviso";
export type { DocAnalizado, Ejemplares, EstadoRegla, ReglaPresentacion, ResultadoPresentacion } from "./presentacion";
/** El examen previo a presentar: regla por regla, con evidencia. */
export { ejemplaresDe, feeDiscrepancia, precheckPresentacion, tipoDeExigencia } from "./presentacion";
export type { Cuota, Presentacion, SaldoCredito, VencimientoEfectivo } from "./presentaciones";
/** El crédito como lo ve un banco: giros contra un compromiso, no una compraventa. */
export { operacionDesdeCredito, reglasDeGiro, saldoDelCredito, vencimientoEfectivo } from "./presentaciones";
/** El prompt de lectura propio de Cotejo: neutro y con los campos de transporte y seguro. */
export { PROMPT_EXAMEN } from "./prompt-extraccion";
export type { EjemploDeRegla, PropuestaDeRegla, Reparo } from "./propuestas";
export { revisarPropuesta } from "./propuestas";
export type { Propuesta } from "./redaccion";
export { describirPropuesta, proponerRedaccion, redaccionesPara } from "./redaccion";
export type { ContextoCredito, DocSeguro } from "./reglas-ucp";
/** Las reglas de las UCP 600 que el examen base no cubre (transporte, seguro, art. 14 y 18). */
export { reglasUCP } from "./reglas-ucp";
export type { CambioDeScreening, ListaConsultada, MotivoRevision, Revision } from "./revision-sanciones";
export { compararScreenings, revisionNecesaria } from "./revision-sanciones";
export type { Coincidencia, EntradaSancion, ListaSanciones, ParteScreenear, RolParte } from "./sanciones";
/** Screening de sanciones: partes a revisar y cotejo contra las listas descargadas. */
export { describirCoincidencia, MOMENTOS_DE_SCREENING, partesAScreenear, screenear } from "./sanciones";
/** Higiene: qué no se le manda nunca a un modelo. */
export { scrubForLLM } from "./scrub";
export type { LimiteStandby } from "./standby";
export { esStandby, limitesDelStandby, noAplicaAStandby, reglamentoAjeno } from "./standby";
export type { CampoSwift, LcSwift } from "./swift-lc";
/** Intérprete determinista de mensajes SWIFT MT700 y MT710. */
export {
  esMensajeSwift,
  fechaSwift,
  listaSwift,
  lugarDe,
  montoSwift,
  normalizarSwiftDePdf,
  parseMT700,
  tokenizarSwift,
} from "./swift-lc";
export { referenciaDelMensaje, type TipoDeMensaje } from "./swift-salida";
export type {
  ContextoTransferencia,
  GravedadTransferencia,
  ObservacionTransferencia,
} from "./transferible";
/** El crédito transferido contra el original: la lista cerrada del artículo 38 (g). */
export { resumenTransferencia, revisarTransferencia, sePuedeTransferir } from "./transferible";
/** Tipos del dominio (crédito, documentos, operación, matriz). */
export type * from "./types";
export type { VerificacionManual } from "./verificaciones-manuales";
/** Lo que el motor no puede verificar y queda del lado humano, dicho explícitamente. */
export { verificacionesManuales } from "./verificaciones-manuales";
export { VERSION_MOTOR } from "./version";
