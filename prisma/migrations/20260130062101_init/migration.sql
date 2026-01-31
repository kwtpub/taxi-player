-- CreateEnum
CREATE TYPE "AdvertisementStatus" AS ENUM ('active', 'expired', 'missing');

-- CreateTable
CREATE TABLE "advertisements" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "r2_key" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "AdvertisementStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "advertisements_pkey" PRIMARY KEY ("id")
);
