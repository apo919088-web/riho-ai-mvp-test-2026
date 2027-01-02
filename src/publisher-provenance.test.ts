import { describe, expect, it } from "vitest";
import { assessPublisherIndependence, sourceCompetence, summarizePublisherIndependence } from "./publisher-provenance";
describe("publisher provenance", () => {
  it("does not count same publisher domains as independent", () => {
    expect(assessPublisherIndependence({url:"https://news.example.com/a"},{url:"https://www.example.com/b"})).toBe("dependent");
  });
  it("detects shared parent, syndication and exact copied fingerprints", () => {
    expect(assessPublisherIndependence({url:"https://a.example/a",parentPublisherId:"group"},{url:"https://b.example/b",parentPublisherId:"group"})).toBe("dependent");
    expect(assessPublisherIndependence({url:"https://a.example/a",syndicationId:"wire-1"},{url:"https://b.example/b",syndicationId:"wire-1"})).toBe("dependent");
    expect(assessPublisherIndependence({url:"https://a.example/a",contentFingerprint:"hash"},{url:"https://b.example/b",contentFingerprint:"hash"})).toBe("dependent");
  });
  it("keeps unknown lineage unknown rather than assuming independence", () => {
    expect(assessPublisherIndependence({url:"https://a.example/a"},{url:"https://b.example/b"})).toBe("unknown");
  });
  it("does not infer independence from distinct IDs until a server-side lineage review is recorded", () => {
    const a={url:"https://a.example/a",publisherId:"a",parentPublisherId:"pa"};
    const b={url:"https://b.example/b",publisherId:"b",parentPublisherId:"pb"};
    expect(assessPublisherIndependence(a,b)).toBe("unknown");
    expect(assessPublisherIndependence({...a,independenceVerified:true},{...b,independenceVerified:true})).toBe("independent");
  });
  it("assesses source competence by claim domain, not by popularity", () => {
    expect(sourceCompetence("primary_authority","law")).toBe("high");
    expect(sourceCompetence("commentary","law")).toBe("low");
    expect(sourceCompetence("unknown","general")).toBe("unknown");
  });
});
