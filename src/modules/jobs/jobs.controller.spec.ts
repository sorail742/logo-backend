import { JobsController } from './jobs.controller';
import type { JobEventsService } from './job-events.service';
import type { JobsService } from './jobs.service';

describe('JobsController.setTitle — titre d’image normalisé', () => {
  it('réduit les blancs internes avant stockage', () => {
    const setTitle = jest.fn().mockResolvedValue({ id: 'a1', title: 'Affiche finale' });
    const controller = new JobsController(
      { setTitle } as unknown as JobsService,
      {} as JobEventsService,
    );

    controller.setTitle('projet-1', 'a1', { title: '  Affiche\n\t  finale  ' });

    expect(setTitle).toHaveBeenCalledWith('projet-1', 'a1', 'Affiche finale');
  });

  it('refuse toujours un titre fait seulement d’espaces', () => {
    const controller = new JobsController(
      { setTitle: jest.fn() } as unknown as JobsService,
      {} as JobEventsService,
    );

    expect(() => controller.setTitle('projet-1', 'a1', { title: '   \n\t ' })).toThrow(
      'title doit faire entre 1 et 60 caractères',
    );
  });
});

describe('JobsController.recentImages — paramètres de requête normalisés', () => {
  const ws = { canDownload: false } as never;

  it('ramène les valeurs collées à leur forme canonique avant le service', () => {
    const recentImages = jest.fn().mockResolvedValue([]);
    const controller = new JobsController(
      { recentImages } as unknown as JobsService,
      {} as JobEventsService,
    );

    controller.recentImages(
      'projet-1', ws, ' 8 ', ' RECENT ', ' WAX ', '  affiche\n  finale ',
      ' TRUE ', ' Portrait ', ' MOCK ', ' Week ', ' false ',
      ' #AABBCC , #112233 ', ' FREE ',
    );

    expect(recentImages).toHaveBeenCalledWith(
      'projet-1',
      expect.objectContaining({
        limit: 8, sort: 'recent', style: 'wax', q: 'affiche finale',
        favorite: true, aspect: 'portrait', provider: 'mock', period: 'week',
        withPalette: false, palette: ['#aabbcc', '#112233'], cost: 'free',
      }),
    );
  });

  it('traite les valeurs vides comme absentes et refuse toujours l’illisible', () => {
    const recentImages = jest.fn().mockResolvedValue([]);
    const recentPrompts = jest.fn().mockResolvedValue([]);
    const controller = new JobsController(
      { recentImages, recentPrompts } as unknown as JobsService,
      {} as JobEventsService,
    );

    controller.recentImages('projet-1', ws, '  ', ' ', undefined, '  ', ' ');
    expect(recentImages).toHaveBeenCalledWith(
      'projet-1',
      expect.objectContaining({ limit: undefined, sort: undefined, q: undefined, favorite: false }),
    );

    controller.recentPrompts('projet-1', ' 5 ');
    expect(recentPrompts).toHaveBeenCalledWith('projet-1', { limit: 5 });

    expect(() =>
      controller.recentImages('projet-1', ws, undefined, undefined, undefined, undefined, 'oui'),
    ).toThrow('favorite doit valoir true ou false');
  });
});
