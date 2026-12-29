/**
 * Detects a known YEKDEM producer-tariff unit conversion error.
 *
 * The official EIGM schedule labels the figures as TL-kuruş/kWh. Treating
 * these numeric figures as TL/kWh inflates them by 100x. The YEKDEM heading
 * may be separate from the price line, so retain section context.
 */
export function hasYekdemPriceUnitMismatch(answer: string): boolean {
  const lines = answer.toLocaleLowerCase("tr-TR").split(/\r?\n/);
  const knownKurusFigures = "(?:185[,.]52|252[,.]02|236[,.]27|302[,.]78|403[,.]58|378[,.]35|297[,.]02|484[,.]85|378[,.]02|350[,.]33|566[,.]08)";
  const tlPerKwh = "(?:tl|₺)\\s*\\/\\s*kwh";
  const figureBeforeUnit = new RegExp(knownKurusFigures + "\\s*" + tlPerKwh, "u");
  const unitBeforeFigure = new RegExp(tlPerKwh + "\\s*" + knownKurusFigures, "u");
  let inYekdemSection = false;

  for (const line of lines) {
    const isHeading = /^\s*(?:#{1,6}\s|\d+[.)]\s)/u.test(line);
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


/** Require every category actually present in an extracted EPİAŞ tariff table. */
export function hasIncompleteYekdemTariffCoverage(
  answer: string,
  sources: Array<{ url: string; title?: string; extracted_content?: string | null; extraction_status?: string }>,
): boolean {
  const normalize = (value: string) => value.toLocaleLowerCase("tr-TR")
    .normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");
  const report = normalize(answer);
  const tariffSources = sources.filter((source) =>
    /epias\.com\.tr/i.test(source.url) && source.extraction_status === "extracted" &&
    /yekdem|uretici fiyat|fiyatlar/i.test((source.title || "") + " " + (source.extracted_content || "")),
  );
  const categories: Array<{ source: RegExp; report: RegExp }> = [
    { source: /rezervuarl[ıi] hidroelektrik|reservoir hydro/i, report: /rezervuarl[ıi] hidroelektrik|reservoir hydro/i },
    { source: /nehir tipi hidroelektrik|nehir tipi hes|run.of.river/i, report: /nehir tipi hidroelektrik|nehir tipi hes|run.of.river/i },
    { source: /karasal r[uü]zg[aâ]r|onshore wind/i, report: /karasal r[uü]zg[aâ]r|onshore wind/i },
    { source: /deniz [uü]st[uü] r[uü]zg[aâ]r|offshore wind/i, report: /deniz [uü]st[uü] r[uü]zg[aâ]r|offshore wind/i },
    { source: /biyometanizasyon|biyometan|biomethanization/i, report: /biyometanizasyon|biyometan|biomethanization/i },
    { source: /[çc][oö]p gaz[ıi]|at[ıi]k.*lastik|used tire|garbage gas/i, report: /[çc][oö]p gaz[ıi]|at[ıi]k.*lastik|used tire|garbage gas/i },
    { source: /termal bertaraf|termal at[ıi]k|thermal waste/i, report: /termal bertaraf|termal at[ıi]k|thermal waste/i },
    { source: /g[uü]ne[sş]|fotovoltaik|solar/i, report: /g[uü]ne[sş]|fotovoltaik|solar/i },
    { source: /b[uü]t[uü]nle[sş]ik depolama|entegre depolama|integrated storage/i, report: /b[uü]t[uü]nle[sş]ik depolama|entegre depolama|integrated storage/i },
    { source: /pompaj depolamal[ıi]|pumped.storage/i, report: /pompaj depolamal[ıi]|pumped.storage/i },
    { source: /dalga|akıntı|akinti|wave.*current/i, report: /dalga|akıntı|akinti|wave.*current/i },
  ];
  for (const source of tariffSources) {
    const sourceText = normalize((source.title || "") + " " + (source.extracted_content || ""));
    for (const category of categories) {
      if (category.source.test(sourceText) && !category.report.test(report)) return true;
    }

    // Geothermal must not be invented as an EPİAŞ tariff row. Require the
    // extracted tariff evidence itself to contain a priced geothermal row.
    const sourceHasGeothermalTariffRow = sourceText.split(/\\r?\\n/u).some((line) =>
      /jeotermal|geothermal/u.test(line) &&
      /(?:\\d+[,.]\\d{2})\\s*(?:tl\\s*)?(?:kr|kuru[sş])/u.test(line),
    );
    if (!sourceHasGeothermalTariffRow && /jeotermal|geothermal/u.test(report)) return true;
  }
  return false;
}
