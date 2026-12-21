import { describe, it, expect } from "vitest";
import path from "path";
import { parseSafeBriefingNodes } from "./safeHtml";
import { hasValidFileSignature, resolveSafeChildPath } from "./fileValidation";

describe("safeHtml (anti-XSS)", () => {
  it("preserva etiquetas de formato permitidas (b, i, code, br)", () => {
    const nodes = parseSafeBriefingNodes("<b>Hola</b> <i>mundo</i><br/><code>OK</code>");
    expect(nodes).toEqual([
      { type: "b", children: [{ type: "text", value: "Hola" }] },
      { type: "text", value: " " },
      { type: "i", children: [{ type: "text", value: "mundo" }] },
      { type: "br" },
      { type: "code", children: [{ type: "text", value: "OK" }] },
    ]);
  });

  it("elimina etiquetas y atributos peligrosos (<script>, <img>, <a>)", () => {
    const nodes = parseSafeBriefingNodes(
      `Hola<script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">clic</a>`,
    );
    const serialized = JSON.stringify(nodes);
    expect(serialized).not.toContain("script");
    expect(serialized).not.toContain("alert(1)");
    expect(serialized).not.toContain("onerror");
    expect(serialized).not.toContain("javascript:");
    expect(serialized).toContain("Hola");
    expect(serialized).toContain("clic");
  });
});

describe("fileValidation (magic bytes & path traversal)", () => {
  it("acepta firmas válidas de PDF, JPEG, PNG y WEBP", () => {
    expect(hasValidFileSignature(Buffer.from("%PDF-1.7\n..."), ".pdf")).toBe(true);
    expect(hasValidFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), ".jpg")).toBe(true);
    expect(
      hasValidFileSignature(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        ".png",
      ),
    ).toBe(true);
    expect(hasValidFileSignature(Buffer.from("RIFF1234WEBP"), ".webp")).toBe(true);
  });

  it("rechaza HTML/texto disfrazado de imagen o PDF", () => {
    expect(hasValidFileSignature(Buffer.from("<html><script>alert(1)</script></html>"), ".jpg")).toBe(false);
    expect(hasValidFileSignature(Buffer.from("not a real pdf"), ".pdf")).toBe(false);
    expect(hasValidFileSignature(Buffer.from("abc"), ".png")).toBe(false);
  });

  it("resolveSafeChildPath bloquea path traversal fuera del directorio base", () => {
    const base = path.resolve("public", "photos");
    expect(resolveSafeChildPath(base, "123_foto.jpg")).toBe(path.join(base, "123_foto.jpg"));
    expect(() => resolveSafeChildPath(base, "../secrets.txt")).toThrow();
    expect(() => resolveSafeChildPath(base, "..\\..\\windows\\win.ini")).toThrow();
  });
});
