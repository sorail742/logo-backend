import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSignatureDto, PublicEmailSignatureDto } from './signatures.dto';

describe('signatures.dto', () => {
  it('templateId trimé et en minuscules, espaces seuls = absent', async () => {
    const dto = plainToInstance(CreateSignatureDto, { kind: 'EMAIL', templateId: '  BANNER ', data: {} });
    expect(dto.templateId).toBe('banner');
    expect(await validate(dto)).toHaveLength(0);
    const blank = plainToInstance(CreateSignatureDto, { kind: 'EMAIL', templateId: '   ', data: {} });
    expect(blank.templateId).toBeUndefined();
    expect(await validate(blank)).toHaveLength(0);
  });

  it('templateId public normalisé de la même façon', async () => {
    const dto = plainToInstance(PublicEmailSignatureDto, { templateId: ' Classic\n', data: {}, brand: {} });
    expect(dto.templateId).toBe('classic');
    expect(await validate(dto)).toHaveLength(0);
  });

  it('type collé en minuscules normalisé, inconnu refusé', async () => {
    const dto = plainToInstance(CreateSignatureDto, { kind: ' stamp ', data: {} });
    expect(dto.kind).toBe('STAMP');
    expect(await validate(dto)).toHaveLength(0);
    const bad = plainToInstance(CreateSignatureDto, { kind: 'initiales', data: {} });
    expect((await validate(bad)).length).toBeGreaterThan(0);
  });
});
