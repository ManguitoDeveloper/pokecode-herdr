function newFolder(name, path) {
  return { name, path, folders: new Map(), files: [] };
}

function byName(a, b) {
  const left = a.name.toLowerCase();
  const right = b.name.toLowerCase();
  if (left !== right) return left < right ? -1 : 1;
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

function fileNode(file) {
  const at = file.path.lastIndexOf("/");
  return {
    kind: "file",
    name: file.path.slice(at + 1),
    path: file.path,
    key: `file:${file.group}:${file.path}`,
    file,
  };
}

function insert(root, file) {
  const segments = file.path.split("/").filter(Boolean);
  if (segments.length === 0) return;
  let folder = root;
  let path = "";
  for (const segment of segments.slice(0, -1)) {
    path = path === "" ? segment : `${path}/${segment}`;
    if (!folder.folders.has(segment)) folder.folders.set(segment, newFolder(segment, path));
    folder = folder.folders.get(segment);
  }
  folder.files.push({ ...file, path: segments.join("/") });
}

function countFiles(children) {
  return children.reduce((total, child) => total + (child.kind === "file" ? 1 : child.count), 0);
}

function childrenOf(folder) {
  const folders = [...folder.folders.values()].map(compactFolder).sort(byName);
  const files = folder.files.map(fileNode).sort(byName);
  return [...folders, ...files];
}

function compactFolder(folder) {
  let node = folder;
  let name = folder.name;
  while (node.files.length === 0 && node.folders.size === 1) {
    const [only] = node.folders.values();
    name = `${name}/${only.name}`;
    node = only;
  }
  const children = childrenOf(node);
  return {
    kind: "folder",
    name,
    path: node.path,
    key: `folder:${node.path}`,
    children,
    count: countFiles(children),
  };
}

export function buildTree(files) {
  const root = newFolder("", "");
  for (const file of files) insert(root, file);
  return childrenOf(root);
}

function dirOf(path) {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

function rowOf(node, depth) {
  if (node.kind === "folder")
    return {
      depth,
      kind: "folder",
      key: node.key,
      name: node.name,
      path: node.path,
      count: node.count,
      expanded: true,
    };
  return {
    depth,
    kind: "file",
    key: node.key,
    name: node.name,
    path: node.path,
    dir: dirOf(node.path),
    file: node.file,
  };
}

export function flattenTree(tree, collapsed = new Set()) {
  const closed = collapsed instanceof Set ? collapsed : new Set(collapsed);
  const rows = [];
  const walk = (nodes, depth) => {
    for (const node of nodes) {
      const row = rowOf(node, depth);
      rows.push(row);
      if (node.kind !== "folder") continue;
      row.expanded = !closed.has(node.key);
      if (row.expanded) walk(node.children, depth + 1);
    }
  };
  walk(tree, 0);
  return rows;
}

export function flattenList(files) {
  const sorted = [...files].sort((a, b) => byName({ name: a.path }, { name: b.path }));
  return sorted.map((file) => rowOf(fileNode(file), 0));
}
