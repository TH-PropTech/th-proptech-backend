/** Dòng điều khoản bọc trong `**...**` được in đậm; bỏ dấu khi hiển thị. */
export function parseClauseLine(line: string): {
  text: string
  emphasis: boolean
} {
  const trimmed = line.trim()
  const emphasis =
    trimmed.length > 4 && trimmed.startsWith('**') && trimmed.endsWith('**')
  return { text: emphasis ? trimmed.slice(2, -2).trim() : trimmed, emphasis }
}
