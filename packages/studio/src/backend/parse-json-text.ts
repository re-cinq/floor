// Parses JSON text, answering null when the text is not JSON.
export function parseJsonText<Shape>(raw: string): Shape | null {
  try {
    return JSON.parse(raw) as Shape;
  } catch {
    return null;
  }
}
