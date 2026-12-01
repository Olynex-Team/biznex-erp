import { Global, Module } from '@nestjs/common';
import { BiznexNestLogger } from './biznex-nest.logger';

export const BIZNEX_LOGGER = 'BIZNEX_LOGGER';

export const apiNestLogger = new BiznexNestLogger();

@Global()
@Module({
  providers: [
    {
      provide: BiznexNestLogger,
      useValue: apiNestLogger,
    },
    {
      provide: BIZNEX_LOGGER,
      useValue: apiNestLogger.getLogger(),
    },
  ],
  exports: [BiznexNestLogger, BIZNEX_LOGGER],
})
export class LoggingModule {}
