/**
 * Detects a known YEKDEM producer-tariff unit conversion error.
 *
 * The official EIGM schedule labels the figures as TL-kuruş/kWh. Treating
 * these numeric figures as TL/kWh inflates them by 100x. The YEKDEM heading
 * may be separate from the price line, so retain section context.
 */
export function hasYekdemPriceUnitMismatch(answer: string): boolean {
  const lines = answer.toLocaleLowerCase("tr-TR").split(/\r?\n/);
  const knownKurusFigures = "(?:185[,.]52|252[,.]02|236[,.]27|302[,.]78)";
  const tlPerKwh = "(?:tl|₺)\\s*\\/\\s*kwh";
  const figureBeforeUnit = new RegExp(knownKurusFigures + "\\s*" + tlPerKwh, "u");
  const unitBeforeFigure = new RegExp(tlPerKwh + "\\s*" + knownKurusFigures, "u");
  let inYekdemSection = false;

  for (const line of lines) {
    const isHeading = /^\\s*(?:#{1,6}\\s|\\d+[.)]\\s)/u.test(line);
    if (isHeading) {
      inYekdemSection = /yekdem/u.test(line);
    } else if (/yekdem/u.test(line)) {
      inYekdemSection = true;
    }

    if ((inYekdemSection || /yekdem/u.test(line)) &&
        (figureBeforeUnit.test(line) || unitBeforeFigure.test(line))) {
      return true;
    }
  }
  return false;
}
