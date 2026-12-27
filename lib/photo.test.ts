import sharp from "sharp";
import { expect, test } from "vitest";
import { checkedPhoto } from "./photo";
import { LONGEST } from "./shrink";

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#875" } });

test("a photo comes back as a JPEG without its location", async () => {
  const located = await picture(300, 400)
    .withExif({ IFD0: { Make: "phone" }, IFD3: { GPSLatitude: "51/1 30/1 0/1", GPSLatitudeRef: "N" } })
    .jpeg()
    .toBuffer();
  expect((await sharp(located).metadata()).exif).toBeDefined();
  const checked = await sharp((await checkedPhoto(located))!).metadata();
  expect(checked).toMatchObject({ format: "jpeg", width: 300, height: 400 });
  expect(checked.exif).toBeUndefined();
});

test("anything but a whole JPEG is refused", async () => {
  const jpeg = await picture(300, 400).jpeg().toBuffer();
  const files = [
    Buffer.alloc(0),
    Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    await picture(300, 400).png().toBuffer(),
    Buffer.concat([jpeg.subarray(0, 3), Buffer.from("not a picture after all")]),
    jpeg.subarray(0, jpeg.length / 2),
  ];
  for (const file of files) expect(await checkedPhoto(file)).toBeNull();
});

test("a small file that decodes to a huge picture is refused", async () => {
  expect(await checkedPhoto(await picture(LONGEST, LONGEST).jpeg().toBuffer())).not.toBeNull();
  expect(await checkedPhoto(await picture(LONGEST + 1, 100).jpeg().toBuffer())).toBeNull();
  // The header alone claims 65500 x 65500, so decoding it would take 12 GB.
  const claims = await picture(16, 16).jpeg().toBuffer();
  const size = claims.indexOf(Buffer.from([0xff, 0xc0])) + 5;
  claims.writeUInt16BE(65500, size);
  claims.writeUInt16BE(65500, size + 2);
  expect(await checkedPhoto(claims)).toBeNull();
});
