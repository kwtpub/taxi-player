import type { Advertisement, AdvertisementStatus } from '@prisma/client';

export type AdvertisementListItem = {
  id: string;
  title: string;
  expiresAt: string;
  status: AdvertisementStatus;
  fileUrl: string | null;
};

export const toListItem = (
  ad: Advertisement,
  fileUrl: string | null,
): AdvertisementListItem => ({
  id: ad.id,
  title: ad.title,
  expiresAt: ad.expiresAt.toISOString(),
  status: ad.status,
  fileUrl,
});
