import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { JwtAuthGuard } from '@/auth/infrastructure/http/guards/jwt-auth.guard';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CurrencyController } from '@/currencies/infrastructure/http/currency.controller';

describe('Currency Endpoints Contract Tests', () => {
  let app: INestApplication;

  const pygId = '00000000-0000-4000-8000-000000000001';
  const usdId = '00000000-0000-4000-8000-000000000002';

  const mockUserCurrencyService = {
    getCurrenciesForUser: jest.fn().mockResolvedValue([
      {
        id: pygId,
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1.0,
        isBase: true,
      },
      {
        id: usdId,
        code: 'USD',
        name: 'Dólar',
        symbol: 'u$s',
        decimalPlaces: 2,
        rateToBase: 7500.0,
        isBase: false,
      },
    ]),
    upsertUserRate: jest.fn().mockImplementation(async (_userId, id, rateToBase) => {
      if (id !== usdId && id !== pygId) {
        throw new NotFoundException(`Currency with ID ${id} not found`);
      }
      if (rateToBase <= 0) {
        throw new BadRequestException('Invalid rate');
      }
      return {
        id,
        code: 'USD',
        name: 'Dólar',
        symbol: 'u$s',
        decimalPlaces: 2,
        rateToBase,
        isBase: false,
      };
    }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [CurrencyController],
      providers: [
        {
          provide: UserCurrencyService,
          useValue: mockUserCurrencyService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          const req = context.switchToHttp().getRequest();
          req.user = { id: 'user-1' };
          return true;
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/currencies', () => {
    it('should return list of currencies', async () => {
      const res = await request(app.getHttpServer()).get('/api/currencies').expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body[0].code).toBe('PYG');
      expect(mockUserCurrencyService.getCurrenciesForUser).toHaveBeenCalledWith('user-1');
    });
  });

  describe('PUT /api/currencies/:id/rate', () => {
    it('should update currency rate', async () => {
      await request(app.getHttpServer())
        .put(`/api/currencies/${usdId}/rate`)
        .send({ rateToBase: 8000.0 })
        .expect(200);
      expect(mockUserCurrencyService.upsertUserRate).toHaveBeenCalledWith('user-1', usdId, 8000.0);
    });

    it('should throw 400 if rateToBase is invalid', async () => {
      const res = await request(app.getHttpServer())
        .put(`/api/currencies/${usdId}/rate`)
        .send({ rateToBase: -50 })
        .expect(400);
      expect(res.status).toBe(400);
    });
  });
});
