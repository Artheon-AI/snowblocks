/** Images that these checks make themselves, so nothing in them belongs to anyone. */
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

type Colour = [red: number, green: number, blue: number];

function chunk(type: string, data: Buffer) {
  const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, sum]);
}

/** A PNG of one colour that says it has this size. Without its rows it only says so. */
export function png(width: number, height: number, colour: Colour, rows = true) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    ...Array<Buffer>(rows ? width : 0).fill(Buffer.from(colour)),
  ]);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array<Buffer>(rows ? height : 0).fill(row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** What a telephone writes beside a photo. */
export const where = "GPS 50.0875 N 14.4213 E, camera 4711";

/** A photo that says where it was taken. */
export function photo() {
  const file = readFileSync("apps/server/src/pictures/fixtures/progressive.jpg");
  const about = Buffer.from(`Exif\0\0${where}`, "latin1");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(about.length + 2);
  // Right after the two bytes that begin every JPEG.
  return Buffer.concat([
    ...[file.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, about, file.subarray(2)],
  ]);
}
