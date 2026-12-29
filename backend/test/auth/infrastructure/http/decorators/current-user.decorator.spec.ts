import { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { CurrentUser } from '@/auth/infrastructure/http/decorators/current-user.decorator';

describe('CurrentUser decorator', () => {
  function getParamDecoratorFactory() {
    class TestController {
      handle(@CurrentUser() _user: unknown) {
        return _user;
      }
    }

    const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, TestController, 'handle');
    const key = Object.keys(args)[0];
    return args[key].factory;
  }

  it('extracts request.user from ExecutionContext', () => {
    const factory = getParamDecoratorFactory();
    const expectedUser = { id: 'user-1', email: 'ada@contawave.dev' };
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({ user: expectedUser }),
      }),
    } as unknown as ExecutionContext;

    expect(factory(undefined, ctx)).toBe(expectedUser);
  });

  it('returns undefined when request has no attached user', () => {
    const factory = getParamDecoratorFactory();
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({}),
      }),
    } as unknown as ExecutionContext;

    expect(factory(undefined, ctx)).toBeUndefined();
  });
});
