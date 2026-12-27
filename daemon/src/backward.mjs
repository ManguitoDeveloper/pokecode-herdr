const MAX_LINE_BYTES = 16777216;
const NEWLINE = 0x0a;

function joinLine(parts, oversize) {
  if (oversize) return null;
  return Buffer.concat(parts);
}

async function endsUnterminated(handle, end) {
  if (end === 0) return false;
  const probe = Buffer.alloc(1);
  await handle.read(probe, 0, 1, end - 1);
  return probe[0] !== NEWLINE;
}

export async function* backwardChunks(handle, end, chunk, stats) {
  let unterminated = await endsUnterminated(handle, end);
  let position = end;
  let rest = [];
  let restBytes = 0;
  let oversize = false;
  while (position > 0) {
    const length = Math.min(chunk, position);
    position -= length;
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    stats.bytesRead += bytesRead;
    const lines = [];
    let cut = bytesRead;
    let index = cut > 0 ? buffer.lastIndexOf(NEWLINE, cut - 1) : -1;
    while (index !== -1) {
      const line = joinLine([buffer.subarray(index + 1, cut), ...rest], oversize);
      if (line === null || line.length > 0) {
        lines.push({ line, start: position + index + 1, terminated: !unterminated });
        unterminated = false;
      }
      rest = [];
      restBytes = 0;
      oversize = false;
      cut = index;
      index = cut > 0 ? buffer.lastIndexOf(NEWLINE, cut - 1) : -1;
    }
    rest.unshift(buffer.subarray(0, cut));
    restBytes += cut;
    if (restBytes > MAX_LINE_BYTES) {
      rest = [];
      oversize = true;
    }
    if (position === 0) {
      const line = joinLine(rest, oversize);
      if (line === null || line.length > 0)
        lines.push({ line, start: 0, terminated: !unterminated });
    }
    yield lines;
  }
}
