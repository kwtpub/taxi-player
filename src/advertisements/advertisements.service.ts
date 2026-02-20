import { GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { Advertisement, AdvertisementStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { R2Service } from '../r2/r2.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AdvertisementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2Service,
  ) {}

  async listActive(): Promise<Advertisement[]> {
    const now = new Date();

    await this.prisma.advertisement.updateMany({
      where: {
        expiresAt: { lt: now },
        status: { not: AdvertisementStatus.EXPIRED },
      },
      data: { status: AdvertisementStatus.EXPIRED },
    });

    return this.prisma.advertisement.findMany({
      where: {
        expiresAt: { gte: now },
        OR: [
          { status: AdvertisementStatus.ACTIVE },
          { status: AdvertisementStatus.MISSING },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listAll(): Promise<Advertisement[]> {
    const now = new Date();
    await this.prisma.advertisement.updateMany({
      where: {
        expiresAt: { lt: now },
        status: { not: AdvertisementStatus.EXPIRED },
      },
      data: { status: AdvertisementStatus.EXPIRED },
    });

    return this.prisma.advertisement.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async getActiveOrThrow(id: string): Promise<Advertisement> {
    const ad = await this.prisma.advertisement.findUnique({ where: { id } });
    if (!ad) {
      throw new NotFoundException('Advertisement not found');
    }

    if (ad.expiresAt.getTime() < Date.now()) {
      if (ad.status !== AdvertisementStatus.EXPIRED) {
        await this.prisma.advertisement.update({
          where: { id: ad.id },
          data: { status: AdvertisementStatus.EXPIRED },
        });
      }
      throw new GoneException('Advertisement expired');
    }

    return ad;
  }

  async ensureR2Status(ad: Advertisement): Promise<boolean> {
    const exists = await this.r2.objectExists(ad.r2Key);
    if (!exists && ad.status !== AdvertisementStatus.MISSING) {
      await this.prisma.advertisement.update({
        where: { id: ad.id },
        data: { status: AdvertisementStatus.MISSING },
      });
    } else if (exists && ad.status === AdvertisementStatus.MISSING) {
      await this.prisma.advertisement.update({
        where: { id: ad.id },
        data: { status: AdvertisementStatus.ACTIVE },
      });
    }

    return exists;
  }

  async getPresignedUrl(ad: Advertisement): Promise<string> {
    return this.r2.getPresignedUrl(ad.r2Key);
  }

  async deactivate(id: string): Promise<Advertisement> {
    const ad = await this.prisma.advertisement.findUnique({ where: { id } });
    if (!ad) {
      throw new NotFoundException('Advertisement not found');
    }

    return this.prisma.advertisement.update({
      where: { id },
      data: {
        status: AdvertisementStatus.EXPIRED,
        expiresAt: new Date(),
      },
    });
  }

  async extend(id: string, expiresAt: Date): Promise<Advertisement> {
    const ad = await this.prisma.advertisement.findUnique({ where: { id } });
    if (!ad) {
      throw new NotFoundException('Advertisement not found');
    }

    return this.prisma.advertisement.update({
      where: { id },
      data: {
        expiresAt,
        status: AdvertisementStatus.ACTIVE,
      },
    });
  }

  async delete(id: string): Promise<Advertisement> {
    const ad = await this.prisma.advertisement.findUnique({ where: { id } });
    if (!ad) {
      throw new NotFoundException('Advertisement not found');
    }

    await this.r2.deleteObject(ad.r2Key);
    return this.prisma.advertisement.delete({ where: { id } });
  }

  async createFromTelegram(params: {
    title: string;
    expiresAt: Date;
    contentType?: string;
    fileName?: string;
    buffer: Buffer;
  }): Promise<Advertisement> {
    return this.createFromBuffer(params);
  }

  async createFromUpload(params: {
    title: string;
    expiresAt: Date;
    contentType?: string;
    fileName?: string;
    buffer: Buffer;
  }): Promise<Advertisement> {
    return this.createFromBuffer(params);
  }

  private async createFromBuffer(params: {
    title: string;
    expiresAt: Date;
    contentType?: string;
    fileName?: string;
    buffer: Buffer;
  }): Promise<Advertisement> {
    const ext = this.resolveExtension(params.contentType, params.fileName);
    const key = `advertisements/${randomUUID()}${ext}`;

    await this.r2.uploadObject({
      key,
      body: params.buffer,
      contentType: params.contentType,
    });

    return this.prisma.advertisement.create({
      data: {
        title: params.title,
        expiresAt: params.expiresAt,
        r2Key: key,
        status: AdvertisementStatus.ACTIVE,
      },
    });
  }

  private resolveExtension(contentType?: string, fileName?: string): string {
    if (fileName?.includes('.')) {
      return fileName.slice(fileName.lastIndexOf('.'));
    }

    switch (contentType) {
      case 'video/mp4':
        return '.mp4';
      case 'video/quicktime':
        return '.mov';
      case 'video/webm':
        return '.webm';
      default:
        return '';
    }
  }
}
