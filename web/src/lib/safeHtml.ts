/**
 * Parser seguro de subconjunto mínimo HTML para briefings generados por el servidor.
 * Permite únicamente formato inocuo (b, strong, i, em, code, br) y elimina cualquier
 * otra etiqueta o atributo para evitar XSS almacenado sin usar dangerouslySetInnerHTML.
 */
export type SafeBriefingNode =
  | { type: "text"; value: string }
  | { type: "br" }
  | { type: "b" | "i" | "code"; children: SafeBriefingNode[] };

const TAG_MAP: Record<string, "b" | "i" | "code" | "br"> = {
  b: "b",
  strong: "b",
  i: "i",
  em: "i",
  code: "code",
  br: "br",
};

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

export function parseSafeBriefingNodes(input: string): SafeBriefingNode[] {
  if (!input) return [];

  // Eliminar bloques peligrosos completos (<script>, <style>, <iframe>, <svg>, <object>)
  const stripped = input.replace(
    /<\s*(script|style|iframe|svg|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );

  const root: SafeBriefingNode[] = [];
  const stack: Array<{ tag: "b" | "i" | "code"; children: SafeBriefingNode[] }> = [];

  const pushNode = (node: SafeBriefingNode) => {
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else root.push(node);
  };

  const tokenRe = /<\s*(\/?)\s*([a-zA-Z0-9]+)(?:\s[^>]*)?\/?>/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(stripped)) !== null) {
    if (match.index > lastIdx) {
      pushNode({ type: "text", value: decodeBasicEntities(stripped.slice(lastIdx, match.index)) });
    }
    lastIdx = tokenRe.lastIndex;

    const isClose = match[1] === "/";
    const mapped = TAG_MAP[match[2].toLowerCase()];
    if (!mapped) {
      // Etiqueta no permitida: se descarta silenciosamente
      continue;
    }

    if (mapped === "br") {
      if (!isClose) pushNode({ type: "br" });
      continue;
    }

    if (!isClose) {
      stack.push({ tag: mapped, children: [] });
    } else {
      // Cerrar la etiqueta coincidente más cercana en la pila
      let found = -1;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === mapped) {
          found = i;
          break;
        }
      }
      if (found >= 0) {
        while (stack.length > found) {
          const popped = stack.pop()!;
          pushNode({ type: popped.tag, children: popped.children });
        }
      }
    }
  }

  if (lastIdx < stripped.length) {
    pushNode({ type: "text", value: decodeBasicEntities(stripped.slice(lastIdx)) });
  }

  // Cerrar cualquier etiqueta que quedase abierta
  while (stack.length > 0) {
    const popped = stack.pop()!;
    pushNode({ type: popped.tag, children: popped.children });
  }

  return root;
}
