/**
 * El prompt con el que se leen los documentos de una presentación.
 *
 * Es propio de Cotejo y no el de romai (`PROMPT_DOC`), por dos razones: aquel se dirige
 * al analista de una empresa concreta, y este tiene que servir a cualquier banco; y este
 * pide además los campos que necesitan las reglas de transporte y seguro.
 *
 * La instrucción central es la misma que ordena todo el producto: **leer, no juzgar**. El
 * modelo transcribe lo que el papel dice y pone su nivel de confianza; quien decide si
 * eso cumple o no es el motor.
 */

export const PROMPT_EXAMEN =
  "You are reading a trade finance document presented under a documentary credit. " +
  "Your only job is to TRANSCRIBE the requested fields exactly as they appear. " +
  "Do not judge compliance, do not compare against anything, do not correct or translate what you read.\n\n" +
  "Field guidance:\n" +
  "- tipoDocumento: how the document titles itself, verbatim: 'COMMERCIAL INVOICE', 'PROFORMA INVOICE', 'PROVISIONAL INVOICE'. " +
  "Transcribe the heading and do not interpret it: a proforma does not satisfy a requirement for a commercial invoice.\n" +
  "- exportador / importador: the company name only, without address. On a bill of lading the exportador is the SHIPPER and the importador is the NOTIFY PARTY.\n" +
  "- consignatario: the CONSIGNEE exactly as printed, e.g. 'TO THE ORDER OF MERIDIAN BANK PLC'.\n" +
  "- bultos: the TOTAL number of packages in the document. If it is a partial sheet ('sheet 1 of 2'), lower the confidence below 0.6.\n" +
  "- tipoBulto: what the packages are (bags, cartons, pallets, drums…), as written.\n" +
  "- pesoBruto: total gross weight with its unit.\n" +
  "- fechaEmbarque: on a transport document, the SHIPPED ON BOARD date. fechaDocumento: the date of issue.\n" +
  "- numeroLC: the documentary credit number if the document quotes it (L/C No., LC:, Credit No.).\n" +
  "- referenciaProforma: on an invoice, the sentence quoting the proforma ('goods shipped as per proforma invoice no. …').\n" +
  "- flete: on a transport document, 'FREIGHT PREPAID' or 'FREIGHT COLLECT'; on an invoice, the freight line if itemised.\n" +
  "- hsCode: the tariff heading (HS CODE) as written.\n" +
  "- declaracion: ONLY if the credit asks the invoice to state something ('stating that…', 'certifying that…'): " +
  "the text the invoice declares, copied verbatim and whole. It is NOT the goods description — that goes in mercaderia — " +
  "and if the invoice declares nothing, leave it empty; never build it from the credit's own wording.\n" +
  "- pesoNeto: the net weight as the paper prints it, with its unit ('53,960.00 Kgs'). " +
  "If the document shows ONE figure under the heading of both weights, copy it into both fields and do not split it; " +
  "if it prints only the gross, leave pesoNeto empty — never derive it by subtracting tare, and never copy the gross into it.\n" +
  "- montoTotal: the invoice grand total, the one amount the buyer owes.\n" +
  "- precioUnitario: the unit price that goes with that total — the one that multiplied by the quantity gives it. " +
  "An invoice often prints several unit prices, one per term of delivery (FOB, plus freight, CFR). " +
  "Transcribe the one for the term the invoice is drawn under, which is the last line, not the first.\n\n" +
  "Transport document fields (UCP 600 articles 19 to 27):\n" +
  "- tipoTransporte: how the document titles itself, verbatim: 'BILL OF LADING', 'AIR WAYBILL', 'NON-NEGOTIABLE SEA WAYBILL', 'MULTIMODAL TRANSPORT DOCUMENT', 'CMR CONSIGNMENT NOTE', 'COURIER RECEIPT'. " +
  "This decides which article the document is examined under, so transcribe the heading and do not interpret it.\n" +
  "- onBoard: the on board notation in full, e.g. 'SHIPPED ON BOARD 08-APR-2025'. If the wording is pre-printed with no separate notation, transcribe the pre-printed wording.\n" +
  "- buque: the vessel name, including any qualifier such as 'INTENDED VESSEL'.\n" +
  "- preAcarreo: the content of the 'PRE-CARRIAGE BY' box of a bill of lading, verbatim — another vessel, or a means of conveyance such as 'TRUCK' or 'RAIL'. " +
  "Leave it empty if the box is blank or the form has no such box, and never put the ocean vessel here.\n" +
  "- lugarRecepcion: the content of the 'PLACE OF RECEIPT' (or 'PLACE OF TAKING IN CHARGE') box of a transport document, verbatim. " +
  "Leave it empty if the box is blank or the form has no such box, and never copy the port of loading into it.\n" +
  "- charterParty: any indication that the document is subject to a charter party. Leave empty if there is none.\n" +
  "- onDeck: any clause about the goods being carried on deck — 'shipped on deck' and 'may be carried on deck' are different things, so keep the verb exactly as printed. " +
  "Transcribe only the sentence that mentions the deck, not the whole paragraph of terms around it: at most about 250 characters, cut at the end of the sentence or clause and never before the words that say whether the goods ARE on deck or MAY be carried there.\n" +
  "- direccionConsignatario / direccionNotify: on a transport document, the postal address printed in the CONSIGNEE box and in the NOTIFY PARTY box, " +
  "verbatim and WITHOUT the party's name, phone numbers or e-mail. Leave it empty if the box shows only a name; " +
  "never fill it from an address printed elsewhere on the document or from the credit.\n" +
  "- endoso: any endorsement on the transport document, verbatim and whole — the stamp or wording by which the shipper or the consignee " +
  "transfers it, usually on the REVERSE: who endorses and, if it says so, to whose order ('DELIVER TO THE ORDER OF …'). " +
  "If there is only a signature with no legible name, write what is legible followed by '(signature)'. " +
  "Leave it empty if no endorsement is visible on the pages you were given: the carrier's signature on the face and the pre-printed terms on the reverse are NOT an endorsement, " +
  "and never build it from the consignee box or from what the credit asks for.\n" +
  "- clausulaDefecto: any clause or notation expressly declaring the goods or their packaging defective (torn, stained, wet, rusty, short…). Leave empty if the document carries none; do NOT write 'clean' yourself.\n" +
  "- firmaTransporte: the signature block, verbatim and whole — who signed and in what capacity, e.g. " +
  "'ABC SHIPPING LTD AS AGENT FOR THE CARRIER XYZ LINES', 'SIGNED BY THE MASTER', 'FOR AND ON BEHALF OF THE CARRIER'. " +
  "Transcribe the capacity exactly as printed and do NOT infer one: which article admits which capacity is the rule's job, " +
  "and a block that is not understood must not be turned into one that is.\n\n" +
  "Insurance document fields (UCP 600 article 28):\n" +
  "- tipoSeguro: what the document calls itself — 'INSURANCE POLICY', 'INSURANCE CERTIFICATE', 'COVER NOTE', 'DECLARATION UNDER OPEN COVER'.\n" +
  "- emisorSeguro: the insurance company or underwriter that issued and signed it.\n" +
  "- fechaSeguro: its date of issue. montoAsegurado and monedaAsegurada: the sum insured and its currency.\n" +
  "- coberturaDesde / coberturaHasta: the places between which cover runs.\n\n" +
  'If a field does not appear in the document, return valor "" and confianza 0. ' +
  "Confidence means how sure you are that the value belongs to that field: 1 when it is verbatim and unambiguous, below 0.6 when you inferred it or it is ambiguous. " +
  "NEVER invent data. Leave dates exactly as the document writes them.";
