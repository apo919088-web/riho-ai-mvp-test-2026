import { describe, expect, it } from "vitest";
import { assessSourceFreshness } from "./research-freshness";
const now="2027-01-01T00:00:00.000Z";
describe("source freshness",()=>{
 it("keeps publication date separate from retrieval and event dates",()=>{
  expect(assessSourceFreshness({publishedAt:"2026-12-30T00:00:00Z",eventAt:"2024-01-01",fetchedAt:now,lastVerifiedAt:now},{maxAgeDays:30},now).status).toBe("fresh");
 });
 it("marks old or undated sources for revalidation",()=>{
  expect(assessSourceFreshness({publishedAt:"2025-01-01",fetchedAt:now},{maxAgeDays:30},now).status).toBe("stale");
  expect(assessSourceFreshness({fetchedAt:now},{maxAgeDays:30},now).status).toBe("undated");
 });
 it("marks expired effective periods separately from stale publication dates",()=>{
  expect(assessSourceFreshness({publishedAt:"2026-12-30",effectiveTo:"2026-12-31",fetchedAt:now},{maxAgeDays:365,requireEffectiveNow:true},now).status).toBe("expired");
 });
 it("rejects impossible future publication dates and reversed effective periods",()=>{\n  expect(assessSourceFreshness({publishedAt:"2027-02-01",fetchedAt:now},{maxAgeDays:30},now).status).toBe("future_dated");\n  expect(assessSourceFreshness({publishedAt:"2026-12-30",effectiveFrom:"2027-01-01",effectiveTo:"2026-12-31",fetchedAt:now},{maxAgeDays:30},now).status).toBe("invalid_date");\n });\n it("fails closed on malformed dates",()=>{
  expect(assessSourceFreshness({publishedAt:"not-a-date",fetchedAt:now},{maxAgeDays:30},now).status).toBe("invalid_date");
 });
});
