// appendChild takes a node out of the page first, and a frame in it then loads again. moveBefore does
// not, but only works when both sides are on the page.
export function moveInto(target: Element & { moveBefore?: (node: Node, before: Node | null) => void }, node: Node): void {
  if (target.moveBefore && target.isConnected && node.isConnected) target.moveBefore(node, null);
  else target.appendChild(node);
}
