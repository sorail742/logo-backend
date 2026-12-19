import { Module } from '@nestjs/common';
import { BrandKitsModule } from '../brand-kits/brand-kits.module';
import { LogosModule } from '../logos/logos.module';
import { NamesModule } from '../names/names.module';
import { SignaturesModule } from '../signatures/signatures.module';
import { SlogansModule } from '../slogans/slogans.module';
import { StudioModule } from '../studio/studio.module';
import { GenerationRunnerService } from './generation-runner.service';

/** Exécuteur de génération, importé par l'API (mode intégré) et par le worker. */
@Module({
  imports: [NamesModule, LogosModule, SlogansModule, SignaturesModule, BrandKitsModule, StudioModule],
  providers: [GenerationRunnerService],
  exports: [GenerationRunnerService],
})
export class GenerationRunnerModule {}
