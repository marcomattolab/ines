import { gunzipSync } from 'node:zlib';
import JSZip from 'jszip';
import { toOctal, buildTarHeader, buildTar, zipToTarGz } from './vosk-model';

describe('toOctal', () => {
  it('formats NUL-terminated octal fields of the requested width', () => {
    expect(toOctal(0, 12)).toBe('00000000000\0');
    expect(toOctal(644, 8)).toBe('0001204\0');
    expect(toOctal(1234, 12)).toBe('00000002322\0');
  });
});

describe('buildTarHeader', () => {
  it('writes name, size, typeflag and ustar magic', () => {
    const header = buildTarHeader('am/final.mdl', 1234, false);
    const decoder = new TextDecoder();

    expect(decoder.decode(header.subarray(0, 11))).toBe('am/final.md');
    expect(decoder.decode(header.subarray(124, 136))).toBe(toOctal(1234, 12));
    expect(header[156]).toBe(0x30); // typeflag '0' (file)
    expect(decoder.decode(header.subarray(257, 263))).toBe('ustar\0');
    expect(decoder.decode(header.subarray(263, 265))).toBe('00');
  });

  it('marks directories with typeflag 5', () => {
    const header = buildTarHeader('am/', 0, true);
    expect(header[156]).toBe(0x35); // typeflag '5' (dir)
  });

  it('is exactly 512 bytes', () => {
    expect(buildTarHeader('x', 0, false).length).toBe(512);
  });
});

describe('buildTar', () => {
  it('serializes entries with data padding and the end-of-archive blocks', () => {
    const data = new Uint8Array(600); // 600 → padded to 1024
    const tar = buildTar([
      { name: 'a/', data: new Uint8Array(0), dir: true },
      { name: 'a/b.bin', data, dir: false },
    ]);

    // 512 (dir header) + 512 (file header) + 1024 (padded data) + 1024 (end) = 3072
    expect(tar.length).toBe(3072);
  });
});

describe('zipToTarGz', () => {
  it.skipIf(typeof CompressionStream === 'undefined')(
    'converts a zip blob into a gzipped tar archive',
    async () => {
      const zip = new JSZip();
      zip.file('vosk-model-small-it-0.22/am/final.mdl', new Uint8Array([1, 2, 3]));
      zip.file('vosk-model-small-it-0.22/conf/model.conf', 'hello');
      const zipBlob = await zip.generateAsync({ type: 'blob' });

      const tarGz = await zipToTarGz(zipBlob);
      expect(tarGz.size).toBeGreaterThan(0);

      const decompressed = new Uint8Array(gunzipSync(new Uint8Array(await tarGz.arrayBuffer())));
      const name = new TextDecoder().decode(decompressed.subarray(0, 100));
      expect(name).toContain('vosk-model-small-it-0.22/');
      expect(decompressed.length).toBeGreaterThan(1024);
    },
  );
});
