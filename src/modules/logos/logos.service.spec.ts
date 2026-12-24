import { UnprocessableEntityException } from '@nestjs/common';
import { LogosService } from './logos.service';

/** En-tête PNG minimal : signature + IHDR annonçant les dimensions voulues. */
function pngDataUrl(width: number, height: number): string {
  const png = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(png, 0);
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return `data:image/png;base64,${png.toString('base64')}`;
}

describe('import de logo PNG', () => {
  const service = new LogosService(
    {} as never,
    {} as never,
    {} as never,
  );

  it('refuse un PNG minuscule annonçant plus de 64 mégapixels, avant décodage', async () => {
    await expect(
      service.importLogo('projet', { pngDataUrl: pngDataUrl(10_000, 10_000) } as never),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('refuse des dimensions nulles', async () => {
    await expect(
      service.importLogo('projet', { pngDataUrl: pngDataUrl(0, 0) } as never),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});
