import { Injectable } from '@nestjs/common';

@Injectable()
export class SyncacademiaService {
  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCACADEMIA_SERVICE_NAME ?? 'g1.syncacademia',
      module: 'syncacademia',
    };
  }
}
