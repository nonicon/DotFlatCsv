// DotFlatCsv: flatten a JSON array of nested objects into dotted CSV.
//
// Reads the single /input/<id>.in file (MAKEFUN_INPUT_DIR when set) and
// writes /output/<id>.out (MAKEFUN_OUTPUT_DIR when set). Nested plain
// objects flatten with "."-joined keys, arrays stay as compact JSON text,
// null and missing fields are empty cells, columns sort in JavaScript's
// default string order, and a field is quoted exactly when it holds a
// comma, a double quote, a line feed, or a carriage return. Every line,
// the header included, ends with one LF.
//
// Speed notes: JSON.parse does the decoding; a trie of key paths means
// each dotted column name is built and hashed once, however many rows
// repeat it; sparse tables are emitted as comma runs between the filled
// cells instead of joining mostly-empty rows; output is written in
// chunks rather than as one whole string.

import { closeSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs';

const NEEDS_QUOTES = /[",\n\r]/;

// CSV-escape one field: quote only when needed, doubling inner quotes.
function escapeField(text) {
  if (!NEEDS_QUOTES.test(text)) return text;
  return '"' + text.replaceAll('"', '""') + '"';
}

// Column registry: dotted name -> provisional index, plus names by index.
// A null-prototype object keeps keys like "__proto__" and "constructor"
// behaving as ordinary column names. The registry also unifies a dotted
// key ("a.b") with the same nested path (a -> b): both name one column.
const columnIndex = Object.create(null);
const columnNames = [];

function registerColumn(entry) {
  let index = columnIndex[entry.name];
  if (index === undefined) {
    index = columnNames.length;
    columnIndex[entry.name] = index;
    columnNames.push(entry.name);
  }
  entry.index = index;
  return index;
}

// Flatten one object into `pairs` as [provisionalColumnIndex, cell, ...].
// `dict` is this level's trie node: key -> { name, index, child }, where
// name is the full dotted path, index its column once a leaf uses it
// (-1 until then, since an empty object names no column), and child the
// next level's dict. Repeated shapes therefore reuse one entry instead
// of rebuilding and rehashing the dotted name for every row.
function flatten(obj, dict, prefix, pairs) {
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const value = obj[key];
    let entry = dict[key];
    if (entry === undefined) {
      entry = dict[key] = {
        name: prefix === '' ? key : prefix + '.' + key,
        index: -1,
        child: null,
      };
    }
    let cell;
    if (value !== null && typeof value === 'object') {
      if (Array.isArray(value)) {
        cell = escapeField(JSON.stringify(value));
      } else {
        if (entry.child === null) entry.child = Object.create(null);
        flatten(value, entry.child, entry.name, pairs);
        continue;
      }
    } else if (typeof value === 'string') {
      cell = escapeField(value);
    } else if (value === null) {
      cell = '';
    } else {
      // Numbers and booleans: String() matches JSON.stringify's form.
      cell = String(value);
    }
    pairs.push(entry.index < 0 ? registerColumn(entry) : entry.index, cell);
  }
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

let inputFile = '';
for (const entry of readdirSync(inputDir)) {
  if (entry.endsWith('.in')) {
    inputFile = entry;
    break;
  }
}

const rows = JSON.parse(readFileSync(inputDir + '/' + inputFile, 'utf8'));

// Flatten every row once, remembering its cells by provisional index.
const rootDict = Object.create(null);
const rowPairs = new Array(rows.length);
let totalCells = 0;
for (let r = 0; r < rows.length; r++) {
  const pairs = [];
  flatten(rows[r], rootDict, '', pairs);
  rowPairs[r] = pairs;
  totalCells += pairs.length;
}
totalCells /= 2;

// Sort column names in default string order and map each provisional
// index to its final position in the header.
const sortedNames = columnNames.slice().sort();
const columnCount = sortedNames.length;
const remap = new Array(columnCount);
for (let i = 0; i < columnCount; i++) {
  remap[columnIndex[sortedNames[i]]] = i;
}

const headerCells = new Array(columnCount);
for (let i = 0; i < columnCount; i++) {
  headerCells[i] = escapeField(sortedNames[i]);
}

// Write the header and one line per row, flushing joined chunks as they
// grow so the whole output never sits in one string.
const fd = openSync(outputDir + '/' + inputFile.slice(0, -3) + '.out', 'w');
const parts = [headerCells.join(','), '\n'];
function flush() {
  if (parts.length > 8192) {
    writeSync(fd, parts.join(''));
    parts.length = 0;
  }
}

// A single reusable cell array is filled from each row's pairs and
// cleared again at the touched positions.
const cells = new Array(columnCount).fill('');
const density =
  rows.length > 0 && columnCount > 0
    ? totalCells / (rows.length * columnCount)
    : 1;

if (density >= 0.35) {
  // Dense table: join the whole cell array per row.
  for (let r = 0; r < rows.length; r++) {
    const pairs = rowPairs[r];
    for (let i = 0; i < pairs.length; i += 2) {
      cells[remap[pairs[i]]] = pairs[i + 1];
    }
    parts.push(cells.join(','), '\n');
    for (let i = 0; i < pairs.length; i += 2) {
      cells[remap[pairs[i]]] = '';
    }
    flush();
  }
} else {
  // Sparse table: sort the filled positions (insertion sort suits the
  // handful of cells per row) and emit comma runs for the empty spans.
  const touched = [];
  for (let r = 0; r < rows.length; r++) {
    const pairs = rowPairs[r];
    touched.length = 0;
    for (let i = 0; i < pairs.length; i += 2) {
      const index = remap[pairs[i]];
      cells[index] = pairs[i + 1];
      touched.push(index);
    }
    for (let a = 1; a < touched.length; a++) {
      const x = touched[a];
      let b = a - 1;
      while (b >= 0 && touched[b] > x) {
        touched[b + 1] = touched[b];
        b--;
      }
      touched[b + 1] = x;
    }
    let prev = -1;
    for (let t = 0; t < touched.length; t++) {
      const index = touched[t];
      const commas = prev < 0 ? index : index - prev;
      if (commas === 1) parts.push(',');
      else if (commas > 1) parts.push(','.repeat(commas));
      parts.push(cells[index]);
      cells[index] = '';
      prev = index;
    }
    const tail = prev < 0 ? columnCount - 1 : columnCount - 1 - prev;
    if (tail === 1) parts.push(',');
    else if (tail > 1) parts.push(','.repeat(tail));
    parts.push('\n');
    flush();
  }
}

writeSync(fd, parts.join(''));
closeSync(fd);
