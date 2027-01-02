import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { DEFAULT_PORT, EnvKey } from './common/constants/app.constants.js';
import { setupSwagger, shouldEnableSwagger } from './common/swagger/swagger.setup.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const port = configService.get<number>(EnvKey.PORT) ?? DEFAULT_PORT;
  const nodeEnv = configService.get<string>(EnvKey.NODE_ENV);

  if (shouldEnableSwagger(nodeEnv)) {
    setupSwagger(app);
  }

  await app.listen(port);
}

await bootstrap();
