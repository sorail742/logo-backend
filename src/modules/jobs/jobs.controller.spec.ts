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
