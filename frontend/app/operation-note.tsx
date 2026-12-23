export function OperationNote({ note, preview = false }: { note?: string | null; preview?: boolean }) {
  if (!note?.trim()) return null;
  if (preview) {
    const summary = note.replace(/\s+/g, ' ').trim();
    return <small className="operation-note-preview">Комментарий: {summary.length > 140 ? `${summary.slice(0, 140)}…` : summary}</small>;
  }
  return <section className="operation-note"><h3>Комментарий к документу</h3><p>{note}</p></section>;
}
