import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { AutoMcqConfig } from '../../schemas/auto-mcq-config.schema.js';
import type { AutoMcqTrigger } from '../../schemas/auto-mcq-run-log.schema.js';
import { AutoMcqService } from './auto-mcq.service.js';

const STARTUP_GRACE_MS = 30_000;

@Injectable()
export class AutoMcqSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutoMcqSchedulerService.name);
  private startupTimer: NodeJS.Timeout | null = null;
  private pollInterval: NodeJS.Timeout | null = null;
  private runningSweep = false;

  constructor(
    @InjectModel(AutoMcqConfig.name)
    private readonly configModel: Model<AutoMcqConfig>,
    private readonly autoMcqService: AutoMcqService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const enabled = this.configService.get<boolean>('autoMcq.enabled') ?? false;
    if (!enabled) {
      return;
    }

    const pollMs = Math.max(
      10_000,
      this.configService.get<number>('autoMcq.pollMs') ?? 300_000,
    );

    this.startupTimer = setTimeout(() => {
      void this.sweep('startup');
    }, STARTUP_GRACE_MS);

    this.pollInterval = setInterval(() => {
      void this.sweep('hourly_cron');
    }, pollMs);

    this.logger.log(
      `Auto-MCQ scheduler armed (boot check in 30s, polling every ${Math.round(pollMs / 1000)}s).`,
    );
  }

  onModuleDestroy(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  async sweep(trigger: AutoMcqTrigger): Promise<void> {
    if (this.runningSweep) {
      return;
    }
    this.runningSweep = true;

    try {
      const enabledConfigs = await this.configModel
        .find({ enabled: true })
        .select('tenantId')
        .lean<Array<{ tenantId: AutoMcqConfig['tenantId'] }>>()
        .exec();

      for (const item of enabledConfigs) {
        try {
          const result = await this.autoMcqService.runScheduledForTenant(
            item.tenantId,
            trigger,
          );
          if (result && result.savedCount > 0) {
            this.logger.log(
              `Auto-generated ${result.savedCount} MCQs for school ${item.tenantId.toString()} (${trigger}).`,
            );
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'unknown error';
          this.logger.warn(
            `Auto-MCQ sweep failed for school ${item.tenantId.toString()}: ${msg}`,
          );
        }
      }
    } finally {
      this.runningSweep = false;
    }
  }
}
