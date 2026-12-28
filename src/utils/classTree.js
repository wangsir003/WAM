export function classDocument(entry, projectPath) {
  const { className: fullName, filePath, ...meta } = entry;
  const dot = fullName.lastIndexOf('.');
  return {
    ...meta, filePath, projectPath, fullName,
    id: filePath + '#' + fullName,
    simpleName: fullName.slice(dot + 1),
    packageName: dot < 0 ? '' : fullName.slice(0, dot),
    language: /\.kt$/i.test(filePath) ? 'Kotlin' : 'Java'
  };
}

function folder() {
  return { packages: new Map(), files: [] };
}

// Keep packages separate from files so duplicate types in different modules are preserved.
export function buildClassTree(documents, compact) {
  const root = folder();
  const counts = new Map();
  for (const doc of documents) {
    counts.set(doc.fullName, (counts.get(doc.fullName) || 0) + 1);
    let current = root;
    if (doc.packageName) {
      for (const part of doc.packageName.split('.')) {
        if (!current.packages.has(part)) current.packages.set(part, folder());
        current = current.packages.get(part);
      }
    }
    current.files.push(doc);
  }
  const packageKeys = new Set();
  function visit(node, prefix) {
    const children = [];
    for (const [name, branch] of node.packages) {
      let title = name;
      let next = branch;
      while (compact && !next.files.length && next.packages.size === 1) {
        const [segment, child] = next.packages.entries().next().value;
        title += '.' + segment;
        next = child;
      }
      if (compact && !next.packages.size && next.files.length === 1) {
        const doc = next.files[0];
        children.push({ id: doc.id, trail: title, doc });
      } else {
        const id = prefix + title;
        packageKeys.add(id);
        children.push({ id, title, children: visit(next, id + '.') });
      }
    }
    for (const doc of node.files) {
      children.push({ id: doc.id, doc, duplicate: counts.get(doc.fullName) > 1 });
    }
    return children;
  }
  return { nodes: visit(root, ''), packageKeys };
}

export function visibleClassRows(nodes, expanded, depth = 0, out = []) {
  for (const node of nodes) {
    out.push({ ...node, depth });
    if (node.children && expanded.has(node.id)) visibleClassRows(node.children, expanded, depth + 1, out);
  }
  return out;
}

export function highlightParts({ simpleName, highlights = [] }) {
  let cursor = 0;
  const parts = [];
  for (const [from, to] of highlights) {
    if (cursor < from) parts.push({ text: simpleName.slice(cursor, from) });
    parts.push({ text: simpleName.slice(from, to), match: true });
    cursor = to;
  }
  if (cursor < simpleName.length) parts.push({ text: simpleName.slice(cursor) });
  return parts;
}
