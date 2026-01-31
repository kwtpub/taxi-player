import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AdvertisementsService } from './advertisements.service';
import { toListItem } from './dto/advertisement.dto';
import type { CreateAdvertisementRequest } from './dto/create-advertisement.dto';

type UploadedFile = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
};

@Controller('advertisements')
export class AdvertisementsController {
  constructor(private readonly advertisements: AdvertisementsService) {}

  @Get()
  async list() {
    const ads = await this.advertisements.listActive();
    const items = await Promise.all(
      ads.map(async (ad) => {
        const exists = await this.advertisements.ensureR2Status(ad);
        const fileUrl = exists
          ? await this.advertisements.getPresignedUrl(ad)
          : null;
        return toListItem(ad, fileUrl);
      }),
    );

    return items;
  }

  @Get(':id/file')
  async getFile(@Param('id') id: string) {
    const ad = await this.advertisements.getActiveOrThrow(id);
    const exists = await this.advertisements.ensureR2Status(ad);
    if (!exists) {
      throw new NotFoundException('Advertisement file not found');
    }

    const url = await this.advertisements.getPresignedUrl(ad);
    return { url };
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  async create(
    @UploadedFile() file: UploadedFile | undefined,
    @Body() body: CreateAdvertisementRequest,
  ) {
    if (!file) {
      throw new BadRequestException('Advertisement file is required');
    }

    if (!body?.title?.trim()) {
      throw new BadRequestException('Title is required');
    }

    if (!body?.expiresAt) {
      throw new BadRequestException('ExpiresAt is required');
    }

    const expiresAt = new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) {
      throw new BadRequestException('ExpiresAt must be a valid date');
    }

    const ad = await this.advertisements.createFromUpload({
      title: body.title.trim(),
      expiresAt,
      contentType: file.mimetype,
      fileName: file.originalname,
      buffer: file.buffer,
    });
    const fileUrl = await this.advertisements.getPresignedUrl(ad);

    return toListItem(ad, fileUrl);
  }
}
