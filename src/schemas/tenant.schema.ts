import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import {
  BILLING_CYCLES,
  SUBSCRIPTION_STATUSES,
  type BillingCycle,
  type SubscriptionStatus,
} from './plan.schema.js';

export const TENANT_STATUSES = ['active', 'suspended'] as const;
export const TENANT_TYPES = ['school', 'institute'] as const;
export const TENANT_BOARDS = ['cbse', 'icse', 'state', 'ib', 'other'] as const;
export const TENANT_STORAGE_MODES = ['platform_default', 's3_custom'] as const;
export const S3_PROVIDER_PRESETS = [
  'backblaze_b2',
  'cloudflare_r2',
  's3_other',
] as const;

export type TenantStatus = (typeof TENANT_STATUSES)[number];
export type TenantType = (typeof TENANT_TYPES)[number];
export type TenantBoard = (typeof TENANT_BOARDS)[number];
export type TenantStorageMode = (typeof TENANT_STORAGE_MODES)[number];
export type S3ProviderPreset = (typeof S3_PROVIDER_PRESETS)[number];

export type TenantDocument = HydratedDocument<Tenant>;

@Schema({ _id: false })
export class TenantStorageConfig {
  @Prop({
    type: String,
    required: true,
    enum: TENANT_STORAGE_MODES,
    default: 'platform_default',
  })
  provider: TenantStorageMode;

  @Prop({
    type: String,
    required: true,
    enum: S3_PROVIDER_PRESETS,
    default: 'backblaze_b2',
  })
  s3ProviderLabel: S3ProviderPreset;

  @Prop({ type: String, trim: true, default: '' })
  endpoint: string;

  @Prop({ type: String, trim: true, default: 'auto' })
  region: string;

  @Prop({ type: String, trim: true, default: '' })
  bucket: string;

  @Prop({ type: String, trim: true, default: '' })
  accessKeyId: string;

  @Prop({ type: String, default: '', select: false })
  secretAccessKeyEncrypted: string;

  @Prop({ type: String, trim: true, default: '' })
  prefix: string;

  @Prop({ type: Boolean, default: true })
  forcePathStyle: boolean;

  @Prop({ type: Date, default: null })
  updatedAt: Date | null;
}

export const TenantStorageConfigSchema =
  SchemaFactory.createForClass(TenantStorageConfig);

@Schema({ timestamps: true, collection: 'tenants' })
export class Tenant {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  slug: string;

  @Prop({
    type: String,
    required: true,
    enum: TENANT_TYPES,
    default: 'school',
  })
  type: TenantType;

  @Prop({ type: String, trim: true, default: '' })
  city: string;

  @Prop({
    type: String,
    required: true,
    enum: TENANT_STATUSES,
    default: 'active',
  })
  status: TenantStatus;

  @Prop({ type: String, required: true, default: 'starter', trim: true })
  plan: string;

  @Prop({
    type: String,
    required: true,
    enum: BILLING_CYCLES,
    default: 'monthly',
  })
  billingCycle: BillingCycle;

  @Prop({
    type: String,
    required: true,
    enum: SUBSCRIPTION_STATUSES,
    default: 'active',
  })
  subscriptionStatus: SubscriptionStatus;

  @Prop({ type: Date, default: null })
  renewalAt: Date | null;

  @Prop({ type: Date, default: null })
  trialEndsAt: Date | null;

  @Prop({ type: Number, default: null })
  priceOverride: number | null;

  @Prop({ type: String, trim: true, default: '' })
  phone: string;

  @Prop({ type: String, trim: true, lowercase: true, default: '' })
  email: string;

  @Prop({ type: String, trim: true, default: '' })
  website: string;

  @Prop({ type: String, trim: true, default: '' })
  addressLine1: string;

  @Prop({ type: String, trim: true, default: '' })
  addressLine2: string;

  @Prop({ type: String, trim: true, default: '' })
  state: string;

  @Prop({ type: String, trim: true, default: '' })
  pincode: string;

  @Prop({ type: String, trim: true, default: '' })
  country: string;

  @Prop({ type: String, trim: true, default: '' })
  tagline: string;

  @Prop({ type: String, trim: true, default: '#73113a' })
  brandColor: string;

  @Prop({ type: String, default: '', select: false })
  logo: string;

  @Prop({
    type: String,
    trim: true,
    lowercase: true,
    default: '',
    validate: {
      validator: (value: string) =>
        value === '' || (TENANT_BOARDS as readonly string[]).includes(value),
      message: `board must be empty or one of: ${TENANT_BOARDS.join(', ')}`,
    },
  })
  board: string;

  @Prop({ type: String, trim: true, default: '' })
  affiliationNumber: string;

  @Prop({ type: String, trim: true, default: '' })
  principalName: string;

  @Prop({ type: String, trim: true, default: '' })
  academicYear: string;

  @Prop({ type: String, trim: true, default: 'Asia/Kolkata' })
  timezone: string;

  @Prop({ type: TenantStorageConfigSchema, default: null })
  storageConfig: TenantStorageConfig | null;
}

export const TenantSchema = SchemaFactory.createForClass(Tenant);
