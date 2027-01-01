// The messages of the Postgres wire protocol the replay's database reads and writes.
export type Answer = { columns?: [string, number][]; rows: string[][]; tag: string } | { error: string };

const INT32_BYTES = 4;
const INT16_BYTES = 2;
const UNSIZED = -1;

export function startupReply(): Buffer {
  return Buffer.concat([message("R", int32(0)), ready()]);
}

export function simpleAnswer(answer: Answer): Buffer {
  if ("error" in answer) return refusal(answer.error);
  const described = answer.columns ? [rowDescription(answer.columns)] : [];

  return Buffer.concat([...described, ...rowsAndTag(answer), ready()]);
}

export function extendedAnswer(answer: Answer): Buffer {
  if ("error" in answer) return refusal(answer.error);
  const described = answer.columns ? rowDescription(answer.columns) : message("n");

  return Buffer.concat([message("1"), message("2"), described, ...rowsAndTag(answer), ready()]);
}

export function cstring(body: Buffer, from: number): { text: string; end: number } {
  const zero = body.indexOf(0, from);

  return { text: body.toString("utf8", from, zero), end: zero + 1 };
}

export function boundParams(body: Buffer): string[] {
  const formats = cstring(body, cstring(body, 0).end).end;
  const counted = formats + INT16_BYTES + body.readInt16BE(formats) * INT16_BYTES;
  let offset = counted + INT16_BYTES;

  return Array.from({ length: body.readInt16BE(counted) }, () => {
    const length = body.readInt32BE(offset);
    const value = body.toString("utf8", offset + INT32_BYTES, offset + INT32_BYTES + length);

    offset += INT32_BYTES + length;

    return value;
  });
}

function rowsAndTag({ rows, tag }: { rows: string[][]; tag: string }): Buffer[] {
  return [...rows.map(dataRow), message("C", Buffer.from(`${tag}\0`))];
}

function refusal(error: string): Buffer {
  return Buffer.concat([message("E", Buffer.from(`SERROR\0CXX000\0M${error}\0\0`)), ready()]);
}

function message(type: string, body: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([Buffer.from(type), int32(body.length + INT32_BYTES), body]);
}

function ready(): Buffer {
  return message("Z", Buffer.from("I"));
}

function rowDescription(columns: [string, number][]): Buffer {
  const fields = columns.map(([name, type]) => Buffer.concat([Buffer.from(`${name}\0`), int32(0), int16(0), int32(type), int16(UNSIZED), int32(UNSIZED), int16(0)]));

  return message("T", Buffer.concat([int16(columns.length), ...fields]));
}

function dataRow(values: string[]): Buffer {
  const cells = values.map((value) => Buffer.concat([int32(Buffer.byteLength(value)), Buffer.from(value)]));

  return message("D", Buffer.concat([int16(values.length), ...cells]));
}

function int32(value: number): Buffer {
  const bytes = Buffer.alloc(INT32_BYTES);

  bytes.writeInt32BE(value);

  return bytes;
}

function int16(value: number): Buffer {
  const bytes = Buffer.alloc(INT16_BYTES);

  bytes.writeInt16BE(value);

  return bytes;
}
