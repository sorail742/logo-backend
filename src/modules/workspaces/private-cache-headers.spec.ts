import { ApparelController } from '../apparel/apparel.controller';
import { BrandKitsController } from '../brand-kits/brand-kits.controller';
import { CommentsController } from '../comments/comments.controller';
import { JobsController } from '../jobs/jobs.controller';
import { LogosController } from '../logos/logos.controller';
import { NamesController } from '../names/names.controller';
import { ProjectsController } from '../projects/projects.controller';
import { SignaturesController } from '../signatures/signatures.controller';
import { SlogansController } from '../slogans/slogans.controller';
import { StudioController } from '../studio/studio.controller';
import { WebsitesController } from '../websites/websites.controller';
import { WorkspacesController } from './workspaces.controller';

/**
 * Lectures privées authentifiées (contenu de l'espace, liens signés) :
 * jamais servies depuis un cache, comme les réponses sensibles et à jeton.
 * Les catalogues publics (supports textile, plans, bibliothèque) restent
 * hors de cette règle.
 */
describe('Cache-Control des lectures privées', () => {
  it.each([
    ['designs textile du projet', ApparelController.prototype.list],
    ['design textile', ApparelController.prototype.get],
    ['effectif textile', ApparelController.prototype.roster],
    ['ateliers d’impression', ApparelController.prototype.printShops],
    ['chartes du projet', BrandKitsController.prototype.list],
    ['charte', BrandKitsController.prototype.get],
    ['commentaires du projet', CommentsController.prototype.list],
    ['état d’une génération', JobsController.prototype.get],
    ['logos du projet', LogosController.prototype.list],
    ['logo', LogosController.prototype.get],
    ['versions du logo', LogosController.prototype.versions],
    ['noms du projet', NamesController.prototype.list],
    ['projets de l’espace', ProjectsController.prototype.list],
    ['projet', ProjectsController.prototype.get],
    ['activité du projet', ProjectsController.prototype.activity],
    ['signatures du projet', SignaturesController.prototype.list],
    ['signature', SignaturesController.prototype.get],
    ['html de signature', SignaturesController.prototype.html],
    ['lien de fichier de signature', SignaturesController.prototype.file],
    ['slogans du projet', SlogansController.prototype.list],
    ['designs Studio du projet', StudioController.prototype.list],
    ['design Studio', StudioController.prototype.get],
    ['versions du design Studio', StudioController.prototype.listVersions],
    ['site du projet', WebsitesController.prototype.get],
    ['marque du site', WebsitesController.prototype.brand],
    ['messages du site', WebsitesController.prototype.messages],
    ['espaces de l’utilisateur', WorkspacesController.prototype.list],
    ['espace', WorkspacesController.prototype.get],
    ['membres de l’espace', WorkspacesController.prototype.members],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
