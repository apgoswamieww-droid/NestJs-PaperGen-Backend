import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { TextbooksCoreModule } from '../../textbooks/textbooks.module.js';
import { SchoolTextbooksController } from './school-textbooks.controller.js';

@Module({
  imports: [AuthModule, TextbooksCoreModule],
  controllers: [SchoolTextbooksController],
})
export class SchoolTextbooksModule {}
