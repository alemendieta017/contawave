import { config } from 'dotenv';
config({ quiet: true });
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe, Logger } from '@nestjs/common';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  logger.log('Starting NestJS application bootstrap...');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter());
  app.set('query parser', 'extended');
  app.use(cookieParser());

  const rawOrigins = process.env.CORS_ORIGIN || process.env.APP_URL || 'http://localhost:3000';
  const allowedOrigins = rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true }));

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;
  await app.listen(port, '0.0.0.0');
  logger.log(`Application is running on port ${port}: ${await app.getUrl()}`);
}
bootstrap();
