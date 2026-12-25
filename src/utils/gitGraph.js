// Git 的 --date-order 确保每个子提交都在父提交之前。
export function layoutCommits(commits) {
  const lanes = [];
  let nextColor = 0;
  function freeLane() {
    const index = lanes.indexOf(null);
    return index < 0 ? lanes.length : index;
  }

  const rows = commits.map((commit, index) => {
    let lane = lanes.findIndex(track => track?.hash === commit.hash);
    if (lane < 0) lane = freeLane();
    const color = lanes[lane]?.color ?? nextColor++;
    lanes[lane] = null;

    // 第一父提交沿用原轨道，合并提交的其他父提交从这里分叉。
    commit.parents.forEach((hash, parentIndex) => {
      const column = parentIndex === 0 ? lane : freeLane();
      lanes[column] = { hash, color: parentIndex === 0 ? color : nextColor++, from: lane };
    });

    // 同一个父提交可能有多条入线，只在即将到达它的那一行汇合。
    const nextHash = commits[index + 1]?.hash;
    const nextLane = lanes.findIndex(track => track && track.hash === nextHash);
    const edges = [];
    let width = lane + 1;
    lanes.forEach((track, column) => {
      if (!track) return;
      const to = track.hash === nextHash ? nextLane : column;
      width = Math.max(width, track.from + 1, to + 1);
      edges.push({ from: track.from, to, color: track.color });
      if (to === column) track.from = column;
      else lanes[column] = null;
    });
    return { commit, lane, color, edges, width };
  });

  return { rows, width: lanes.length };
}

export function groupCommitRefs(refs) {
  const byHash = new Map();
  for (const item of refs) {
    if (!byHash.has(item.hash)) byHash.set(item.hash, []);
    byHash.get(item.hash).push(item);
  }
  const labels = new Map();
  for (const [hash, items] of byHash) {
    const local = new Map(items.filter(item => item.kind === 'heads').map(item => [item.name, item]));
    const grouped = [];
    for (const item of items) {
      if (item.kind === 'heads') continue;
      const slash = item.name.indexOf('/');
      const name = item.name.slice(slash + 1);
      if (item.kind === 'remotes' && slash > 0 && local.has(name)) {
        const branch = local.get(name);
        grouped.push({ ...branch, name: `${item.name.slice(0, slash)} & ${name}`, paired: true });
        local.delete(name);
      } else {
        grouped.push(item);
      }
    }
    const all = [...local.values(), ...grouped];
    all.sort((a, b) => Number(b.current) - Number(a.current));
    labels.set(hash, all);
  }
  return labels;
}
