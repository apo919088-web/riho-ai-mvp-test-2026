import { describe, expect, it } from "vitest";
import { compareSourceVersion } from "./source-versioning";
const a="a".repeat(64), b="b".repeat(64);
describe("source version comparison",()=>{
 it("distinguishes first seen, unchanged and changed content",()=>{
  expect(compareSourceVersion(null,a)).toBe("first_seen");
  expect(compareSourceVersion(a,a)).toBe("unchanged");
  expect(compareSourceVersion(a,b)).toBe("changed");
 });
 it("rejects malformed content fingerprints",()=>{
  expect(()=>compareSourceVersion(null,"not-a-hash")).toThrow("INVALID_CONTENT_HASH");
  expect(()=>compareSourceVersion("bad",a)).toThrow("INVALID_PREVIOUS_HASH");
 });
});
