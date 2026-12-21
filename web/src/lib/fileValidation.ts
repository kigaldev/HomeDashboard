import path from "path";

/**
 * Comprueba los magic bytes reales del archivo para impedir que se suban
 * binarios o HTML/SVG disfrazados con una extensión permitida.
 */
export function hasValidFileSignature(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return false;
  const e = ext.toLowerCase();

  if (e === ".pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (e === ".jpg" || e === ".jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (e === ".png") {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (e === ".webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (e === ".heic") {
    if (buffer.length < 12) return false;
    const box = buffer.subarray(4, 8).toString("ascii");
    return box === "ftyp";
  }
  return false;
}

/**
 * Resuelve un nombre de archivo asegurando que nunca escape de baseDir (anti path traversal).
 */
export function resolveSafeChildPath(baseDir: string, filename: string): string {
  const safeBase = path.resolve(baseDir);
  const resolved = path.resolve(safeBase, filename);
  if (!resolved.startsWith(safeBase + path.sep)) {
    throw new Error("Ruta de archivo fuera del directorio permitido");
  }
  return resolved;
}
