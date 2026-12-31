/**
 * Browser PDF.js text is supplied by the client and can be altered before
 * reaching the Worker. An official-looking URL does not authenticate its text.
 * Preserve the text for context, but keep it out of verified evidence gates.
 */
export function clientSuppliedPdfTrustStatus(partial: boolean): {
  extraction_status: "attempted_failed";
  extraction_error: "client_supplied_pdf_text_not_server_verified" | "client_supplied_pdf_text_not_server_verified_and_partial";
} {
  return {
    extraction_status: "attempted_failed",
    extraction_error: partial
      ? "client_supplied_pdf_text_not_server_verified_and_partial"
      : "client_supplied_pdf_text_not_server_verified",
  };
}
