import { describe, expect, it } from "vitest";
import { validateCapturedPng } from "../src/codraw/output.js";

// A real 1x1 PNG; this test checks container structure, not pixel decoding.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9uoAAAAASUVORK5CYII=","base64");
describe("Codraw output validation",()=>{
  it("accepts the PNG container with the expected dimensions",()=>{
    expect(()=>validateCapturedPng(png,1,1)).not.toThrow();
  });
  it("rejects truncated, mismatched and trailing data",()=>{
    for(const bytes of [png.subarray(0,33),png.subarray(0,png.length-1),Buffer.concat([png,Buffer.from([0])])])
      expect(()=>validateCapturedPng(bytes,1,1)).toThrow(/PNG/);
    expect(()=>validateCapturedPng(png,2,1)).toThrow(/PNG/);
  });
});
