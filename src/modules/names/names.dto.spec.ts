import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GenerateLogosDto } from '../logos/logos.dto';
import { GenerateNamesDto } from './names.dto';

describe('retour de relance (noms et logos)', () => {
  it('réduit les blancs internes avant envoi au fournisseur', async () => {
    const names = plainToInstance(GenerateNamesDto, { feedback: '  plus\n\n  court\t et sérieux  ' });
    expect(names.feedback).toBe('plus court et sérieux');
    expect(await validate(names)).toHaveLength(0);
    const logos = plainToInstance(GenerateLogosDto, {
      type: 'ICON_TEXT',
      style: 'MODERN',
      feedback: '  plus\n simple  ',
    });
    expect(logos.feedback).toBe('plus simple');
    expect(await validate(logos)).toHaveLength(0);
  });

  it('un retour fait seulement d’espaces devient absent, pas une instruction vide', async () => {
    const names = plainToInstance(GenerateNamesDto, { feedback: '   \n\t ' });
    expect(names.feedback).toBeUndefined();
    expect(await validate(names)).toHaveLength(0);
    const logos = plainToInstance(GenerateLogosDto, {
      type: 'ICON_TEXT',
      style: 'MODERN',
      feedback: '   ',
    });
    expect(logos.feedback).toBeUndefined();
    expect(await validate(logos)).toHaveLength(0);
  });
});
