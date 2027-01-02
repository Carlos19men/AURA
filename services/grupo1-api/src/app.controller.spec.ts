import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health', () => {
    it('should report ok when the process is alive', () => {
      expect(appController.check()).toEqual({ status: 'ok' });
    });
  });

  describe('root', () => {
    it('should return "Hello World!" when calling getHello', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });
});
