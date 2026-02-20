import { Injectable } from '@nestjs/common';
import { promises as fs } from 'fs';
import { dirname, join, posix } from 'path';

@Injectable()
export class R2Service {
  private readonly storageDir: string;
  private readonly publicBaseUrl: string;

  constructor() {
    const baseDir = process.env.LOCAL_STORAGE_DIR ?? 'uploads';
    this.storageDir = join(process.cwd(), baseDir);
    const port = Number(process.env.PORT) || 5171;
    const rawBaseUrl =
      process.env.PUBLIC_BASE_URL ?? `http://localhost:${port}`;
    this.publicBaseUrl = this.normalizeBaseUrl(rawBaseUrl, port);
  }

  async uploadObject(params: {
    key: string;
    body: Buffer;
    contentType?: string;
  }): Promise<void> {
    const filePath = join(this.storageDir, params.key);
    await fs.mkdir(dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, params.body);
  }

  async objectExists(key: string): Promise<boolean> {
    try {
      const filePath = join(this.storageDir, key);
      await fs.stat(filePath);
      return true;
    } catch (error: any) {
      if (error?.code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  async getPresignedUrl(key: string): Promise<string> {
    const publicPath = posix.join('files', key).replace(/^files\//, '/files/');
    return `${this.publicBaseUrl}${publicPath}`;
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = join(this.storageDir, key);
    try {
      await fs.unlink(filePath);
    } catch (error: any) {
      if (error?.code === 'ENOENT') {
        return;
      }
      throw error;
    }
  }

  private normalizeBaseUrl(baseUrl: string, port: number): string {
    try {
      const parsed = new URL(baseUrl);
      if (!parsed.port && port && parsed.protocol.startsWith('http')) {
        parsed.port = String(port);
      }
      return parsed.toString().replace(/\/$/, '');
    } catch {
      return baseUrl.replace(/\/$/, '');
    }
  }
}
