import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { TextbooksCoreModule } from '../../textbooks/textbooks.module.js';
import { AdminTextbooksController } from './admin-textbooks.controller.js';

@Module({
  imports: [AuthModule, TextbooksCoreModule],
  controllers: [AdminTextbooksController],
})
export class AdminTextbooksModule {}
