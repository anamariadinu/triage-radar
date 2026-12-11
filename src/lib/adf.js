// Flatten an Atlassian Document Format body to plain text.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join(' ');
  const parts = [];
  if (node.type === 'text' && node.text) parts.push(node.text);
  if (node.type === 'mention' && node.attrs && node.attrs.text) parts.push(node.attrs.text);
  if (node.type === 'hardBreak') parts.push(' ');
  if (node.content) parts.push(adfToText(node.content));
  return parts.join(' ');
}
