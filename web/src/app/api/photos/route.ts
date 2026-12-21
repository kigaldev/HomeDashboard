import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { hasValidFileSignature, resolveSafeChildPath } from "@/lib/fileValidation";

const PHOTOS_DIR = path.join(process.cwd(), "public", "photos");

// Asegurar que existe el directorio
async function ensureDir() {
  try {
    await fs.mkdir(PHOTOS_DIR, { recursive: true });
  } catch {}
}

export async function GET() {
  await ensureDir();
  try {
    const files = await fs.readdir(PHOTOS_DIR);
    const validExts = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".gif"];
    const photoFiles = files.filter((f) => {
      const ext = path.extname(f).toLowerCase();
      return validExts.includes(ext) && !f.startsWith(".");
    });

    // Colocar familia-feliz-gallego.jpg al principio si existe
    photoFiles.sort((a, b) => {
      if (a.includes("familia-feliz-gallego")) return -1;
      if (b.includes("familia-feliz-gallego")) return 1;
      return a.localeCompare(b);
    });

    const photos = photoFiles.map((file) => `/photos/${file}`);
    return NextResponse.json({ photos });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error listing photos";
    return NextResponse.json({ error: message, photos: ["/photos/familia-feliz-gallego.jpg"] }, { status: 500 });
  }
}

export async function POST(req: Request) {
  await ensureDir();
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No se proporcionó ningún archivo de imagen válido" }, { status: 400 });
    }

    const blob = file as Blob;
    // Validar tamaño máximo (10 MB) para prevenir ataques DoS por agotamiento de memoria
    if (blob.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "El archivo supera el tamaño máximo permitido de 10 MB" }, { status: 413 });
    }

    // Sanitizar y validar extensión de archivo estrictamente
    const rawName = (file as { name?: string }).name || "foto.jpg";
    const ext = path.extname(rawName).toLowerCase();
    const validExts = [".jpg", ".jpeg", ".png", ".webp", ".heic"];
    if (!validExts.includes(ext)) {
      return NextResponse.json(
        { error: "Formato no permitido. Solo se aceptan imágenes JPG, PNG, WEBP o HEIC" },
        { status: 400 }
      );
    }

    const arrayBuffer = await blob.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (!hasValidFileSignature(buffer, ext)) {
      return NextResponse.json(
        { error: "El contenido real del archivo no corresponde a una imagen válida." },
        { status: 400 },
      );
    }

    const timestamp = Date.now();
    const cleanBase = path.basename(rawName, ext).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 50);
    const filename = `${timestamp}_${cleanBase}${ext}`;
    const targetPath = resolveSafeChildPath(PHOTOS_DIR, filename);

    await fs.writeFile(targetPath, buffer);

    const publicUrl = `/photos/${filename}`;
    return NextResponse.json({
      success: true,
      url: publicUrl,
      filename,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error al guardar foto";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

