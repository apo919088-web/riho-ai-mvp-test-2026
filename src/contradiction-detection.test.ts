import { describe, expect, it } from "vitest";
import { detectClaimContradictions, type NormalizedClaim } from "./contradiction-detection";
const claim=(id:string,overrides:Partial<NormalizedClaim>={}):NormalizedClaim=>({id,entity:"YEKA GES",predicate:"awarded capacity",period:"2027",geography:"Türkiye",unit:"MW",value:500,polarity:"positive",passageId:"p"+id,...overrides});
describe("claim contradiction detection",()=>{
 it("finds opposite polarity for matching scope and preserves passage IDs",()=>{
  expect(detectClaimContradictions([claim("a"),claim("b",{polarity:"negative",value:null})])).toEqual([{leftClaimId:"a",rightClaimId:"b",kind:"opposite_polarity",passageIds:["pa","pb"]}]);
 });
 it("finds conflicting values only for matching entity, period, geography and unit",()=>{
  expect(detectClaimContradictions([claim("a"),claim("b",{value:650})])[0].kind).toBe("different_value");
  expect(detectClaimContradictions([claim("a"),claim("b",{period:"2026",value:650})])).toHaveLength(0);
  expect(detectClaimContradictions([claim("a"),claim("b",{unit:"kg",value:650})])).toHaveLength(0);
 });
 it("does not flag numerically equal values with different numeric formatting",()=>{
  expect(detectClaimContradictions([claim("a",{value:500}),claim("b",{value:500.0})])).toHaveLength(0);
 });
 it("treats numeric strings and numbers with equivalent formatting as the same value",()=>{
  expect(detectClaimContradictions([claim("a",{value:500}),claim("b",{value:"500.0"})])).toHaveLength(0);
 });
 it("converts compatible power units before comparing values",()=>{
  expect(detectClaimContradictions([claim("a",{value:500,unit:"MW"}),claim("b",{value:500000,unit:"kW"})])).toHaveLength(0);
  expect(detectClaimContradictions([claim("a",{value:500,unit:"MW"}),claim("b",{value:650000,unit:"kW"})])[0].kind).toBe("different_value");
 });
 it("does not call neutral and positive polarity a contradiction",()=>{
  expect(detectClaimContradictions([claim("a",{polarity:"neutral"}),claim("b",{polarity:"positive"})])).toHaveLength(0);
 });
 it("does not compare different entities or predicates",()=>{
  expect(detectClaimContradictions([claim("a"),claim("b",{entity:"YEKA RES"})])).toHaveLength(0);
 });
});
