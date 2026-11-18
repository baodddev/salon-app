import sharp from 'sharp';
import { validateImage } from './portfolio.module';
describe('portfolio image validation', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('accepts a valid %s image', async format => {
    const buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#112233' } }).toFormat(format).toBuffer();
    const result = await validateImage({ buffer, size: buffer.length });
    expect(result.type).toBe(`image/${format}`);
    expect((await sharp(result.data).metadata()).width).toBe(2);
  });
  it('rejects missing, oversized, disguised and truncated files', async () => {
    await expect(validateImage()).rejects.toThrow();
    await expect(validateImage({ buffer: Buffer.from('<script>'), size: 8 })).rejects.toThrow();
    await expect(validateImage({ buffer: Buffer.from([255,216,255]), size: 3 })).rejects.toThrow();
    await expect(validateImage({ buffer: Buffer.from([255,216,255]), size: 400 * 1024 + 1 })).rejects.toThrow();
  });
});
