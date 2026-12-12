import { Injectable } from '@nestjs/common';

@Injectable()
export class SyncnotesService {
  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCNOTES_SERVICE_NAME ?? 'g1.syncnotes',
      module: 'syncnotes',
    };
  }
}
