import { describe, expect, it } from "vitest";
import { validateCapturedPng, browserDocumentSource } from "../src/codraw/output.js";
import { sourceDigest } from "../src/codraw/source.js";
import { FRAMER_DOCUMENT_HEADERS, framerDocumentHtml, framerDocumentUrl } from "../web/src/routes/framer.js";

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

describe("Codraw standalone browser document",()=>{
  const source='<!doctype html><canvas></canvas><script>window.renderFrame=()=>{};</script>';
  const preview={version:1,execution:"browser-only",rendered:false,frame:0,entry:"index.html",
    dependencies:[],assets:[],files:[{path:"index.html",content:source,bytes:Buffer.byteLength(source),digest:sourceDigest(source)}]};
  it("passes intact self-contained stills and reuses existing hooks",()=>{
    expect(browserDocumentSource(preview)).toBe(source);
    const document=framerDocumentHtml(source);
    expect(document.startsWith("<!doctype html><script>")).toBe(true);
    expect(document).toContain("window.renderFrame(0)");
    expect(document).toContain(source.slice("<!doctype html>".length));
    expect(framerDocumentHtml("<canvas/>")).toMatch(/^<!doctype html>/);
  });
  it("does not advertise unsupported source delivery or mismatched bytes",()=>{
    for(const change of [{frame:1},{timeline:{durationSeconds:1,fps:24}},
      {parameterState:{mode:"transient",values:{a:1}}},{dependencies:[{}]},{assets:["r:1"]},
      {files:[...preview.files,preview.files[0]]},{files:[{...preview.files[0],digest:"bad"}]},
      {entry:"other.html"},{rendered:true}])
      expect(browserDocumentSource({...preview,...change})).toBeUndefined();
  });
  it("uses an opaque HTTP sandbox and an encoded revision-specific route",()=>{
    const csp=FRAMER_DOCUMENT_HEADERS["content-security-policy"];
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(FRAMER_DOCUMENT_HEADERS["cache-control"]).toContain("no-store");
    const url=new URL(framerDocumentUrl("one","one:web:console","r:1","a".repeat(64)),"https://example.test");
    expect(url.pathname).toBe("/amb/api/framer/document");
    expect(url.searchParams.get("conversationId")).toBe("one:web:console");
  });
});
