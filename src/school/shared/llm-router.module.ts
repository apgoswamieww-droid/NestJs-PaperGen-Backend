import { Global, Module } from '@nestjs/common';
import { LLM_ROUTER, LlmRouterService } from './llm-router.service.js';

@Global()
@Module({
  providers: [
    LlmRouterService,
    {
      provide: LLM_ROUTER,
      useExisting: LlmRouterService,
    },
  ],
  exports: [LlmRouterService, LLM_ROUTER],
})
export class LlmRouterModule {}
