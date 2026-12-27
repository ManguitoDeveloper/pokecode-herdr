const WRAP_MARGIN = 5;
const INDENT = 3;
const PLAIN = /^[\x20-\x7e]*$/;
const GAP = /^[ \t\r\n]*/;
const BLANK = /^[ \t\r\n]*$/;

const fills = (row, indent, width) => PLAIN.test(row) && row.length + indent >= width - WRAP_MARGIN;

function pastRow(command, row, from, gap) {
  for (let skip = gap; skip >= 0; skip -= 1)
    if (command.startsWith(row, from + skip)) return from + skip + row.length;
  return -1;
}

export function showsCommand(command, rows, width) {
  let at = 0;
  for (const [index, row] of rows.entries()) {
    const gap = index === 0 ? 0 : GAP.exec(command.slice(at))[0].length;
    const full = index === 0 || fills(rows[index - 1], index === 1 ? INDENT : 0, width);
    if (row === "" || (index > 0 && gap === 0 && !full)) return false;
    at = pastRow(command, row, at, gap);
    if (at === -1) return false;
  }
  return BLANK.test(command.slice(at));
}
