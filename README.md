# DotFlatCsv

[![make.fun competition](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/nonicon/DotFlatCsv/rank.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/nonicon/DotFlatCsv/reward.svg)](https://make.fun/c/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

DotFlatCsv flattens a JSON array of nested objects into one dotted CSV
table, built for speed. It is a single dependency-free Node.js program
(`main.ts`, plain JavaScript that Node 22 runs as-is) using only the
standard library.

## How it works

Each run reads the single `/input/<id>.in` file (`MAKEFUN_INPUT_DIR` when
set) and writes `/output/<id>.out` (`MAKEFUN_OUTPUT_DIR` when set):

- Nested plain objects flatten into columns named by their keys joined
  with `.` (`user.address.city`), to any depth. A key that itself holds
  a dot names the same column as the matching nested path.
- Arrays stay whole as compact JSON text; strings are written as their
  decoded text; numbers and booleans use their JSON form; `null` and
  missing fields are empty cells; an empty object names no column.
- Columns are every name any row has, once each, sorted in JavaScript's
  default string order (UTF-16 code units). Rows keep input order.
- A field is quoted exactly when it holds a comma, a double quote, a
  line feed, or a carriage return, with inner quotes doubled. Every
  line, the header included, ends with one LF; there is no BOM.

For example, `[{"id":1,"user":{"name":"Ada","age":30},"active":null},
{"id":2,"user":{"name":"Bob, Jr."},"active":true}]` becomes:

```text
active,id,user.age,user.name
,1,30,Ada
true,2,,"Bob, Jr."
```

## Speed

The program is tuned for least CPU time on multi-megabyte inputs:
`JSON.parse` does the decoding, a trie of key paths builds and hashes
each dotted column name once however many rows repeat it, sparse tables
are emitted as comma runs between filled cells instead of joining
mostly-empty rows, dense tables join a reusable cell array, and output
is written in chunks rather than assembled as one whole string.

## License

MIT. See [LICENSE](LICENSE).
