/**
 * Detects a known YEKDEM producer-tariff unit conversion error.
 *
 * The official price schedule expresses these source-specific figures in
 * kuruş/kWh. Treating the same numeric values as TL/kWh inflates them by 100x.
 */
export function hasYekdemPriceUnitMismatch(answer: string): boolean {
  const lines = answer.toLocaleLowerCase("tr-TR").split(/\r?\n/);
  const knownKurusFigures = "(?:185[,.]52|252[,.]02|236[,.]27|302[,.]78)";
  const tlPerKwh = "(?:tl|₺)\\s*\\/\\s*kwh";
  const figureBeforeUnit = new RegExp(knownKurusFigures + "\\s*" + tlPerKwh, "u");
  const unitBeforeFigure = new RegExp(tlPerKwh + "\\s*" + knownKurusFigures, "u");
  return lines.some((line) => /yekdem/u.test(line) &&
    (figureBeforeUnit.test(line) || unitBeforeFigure.test(line)));
}
