// Conserve les cartes inchangées dans le DOM (images décodées, focus, détails ouverts).
export function updateGrid(grid, nodes) {
  const keep = new Set(nodes);
  for (const child of Array.from(grid.children)) {
    if (!keep.has(child)) child.remove();
  }
  let cursor = grid.firstElementChild;
  for (const node of keep) {
    if (node === cursor) cursor = cursor.nextElementSibling;
    else grid.insertBefore(node, cursor);
  }
}
