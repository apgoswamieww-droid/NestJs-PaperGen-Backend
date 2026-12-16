import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Tenant, TenantSchema } from '../schemas/tenant.schema.js';
import { StorageAdapterService } from './storage-adapter.service.js';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Tenant.name, schema: TenantSchema }]),
  ],
  providers: [StorageAdapterService],
  exports: [StorageAdapterService],
})
export class StorageModule {}
